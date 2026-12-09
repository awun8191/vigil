import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { releaseIdempotencyKey } from '@/lib/idempotency';
import type {
  AgentConfigResponse,
  Artifact,
  ContextUsageResponse,
  Run,
  RunMessageResponse,
  RunStatus,
  RunSteerRequest,
  RunStep,
  RunStepEvent,
  SubagentRun,
} from '@/types';

export const runKey = (runId: string) => ['runs', runId] as const;
export const runStepsKey = (runId: string) => ['runs', runId, 'steps'] as const;
export const runMessagesKey = (runId: string) => ['runs', runId, 'messages'] as const;
export const runArtifactsKey = (runId: string) => ['runs', runId, 'artifacts'] as const;
export const RUN_CONFIG_KEY = ['runs', 'default-config'] as const;
export const sessionSubagentsKey = (sessionId?: string | null) =>
  ['runs', 'subagents', sessionId ?? 'none'] as const;
export const contextUsageKey = (sessionId?: string | null) =>
  ['runs', 'context', sessionId ?? 'primary'] as const;

/** The pinned server-side default agent config, created on the first call, cached for the
 *  session. Every run creator (chat sends, card run actions) keys off the same row. */
export function useDefaultAgentConfig() {
  return useQuery<AgentConfigResponse>({
    queryKey: RUN_CONFIG_KEY,
    queryFn: () => api.getDefaultAgentConfig(),
    staleTime: Infinity,
  });
}

const TERMINAL_STATUSES: Run['status'][] = ['completed', 'failed'];

const STEP_LABELS: Record<string, string> = {
  thought: 'Thinking',
  tool_call: 'Using a tool',
  tool_result: 'Tool finished',
  approval_required: 'Waiting on you',
  steering_applied: 'Steered',
  turn_interrupted: 'Turn interrupted',
  run_paused: 'Paused',
  run_resumed: 'Resumed',
  'subagent.completed': 'Subagent finished',
  run_completed: 'Done',
  run_failed: 'Failed',
};

/** One line for the ThinkingCapsule-style step list. */
export function stepLabel(step: RunStepEvent): string {
  const base = STEP_LABELS[step.event_type] ?? step.event_type;
  const detail =
    step.payload['content'] ?? step.payload['text'] ?? step.payload['tool_name'] ?? step.payload['reason'];
  return typeof detail === 'string' && detail.length > 0
    ? `${base}: ${detail.length > 90 ? `${detail.slice(0, 90)}...` : detail}`
    : base;
}

export interface RunSubscription {
  run: Run | null;
  /** Steps received so far, oldest first, both from fetch and the stream. */
  steps: RunStepEvent[];
  connection: 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
}

/**
 * One run's live state: the run row, its steps, and the SSE subscription that keeps both
 * current.
 *
 * Fetches `GET /runs/{id}` once, then opens `GET /runs/{id}/events`. Frames carry the step
 * number as the SSE id, so a reconnect replays with `Last-Event-ID` and nothing is missed
 * between fetch and stream. A fetched snapshot can race the stream, so every frame is merged
 * by `step_number` rather than appended blindly. The subscription closes itself when the
 * backend closes the stream, which it does only on terminal statuses.
 */
export function useRun(runId: string | null): RunSubscription {
  const queryClient = useQueryClient();

  const [stepsState, setStepsState] = useState<{
    runId: string | null;
    list: RunStepEvent[];
  }>({ runId: null, list: [] });
  const steps = stepsState.runId === runId ? stepsState.list : [];
  const [connection, setConnection] = useState<RunSubscription['connection']>('idle');
  const bufferRef = useRef<{ runId: string | null; items: RunStepEvent[] }>({
    runId: null,
    items: [],
  });
  const rafRef = useRef<number | null>(null);
  const streamVersionRef = useRef(0);

  // Merging on every single frame would thrash React. Frames land in a ref buffer and a
  // rAF-aligned flush publishes them at most once per animation frame.
  const flushBuffer = useCallback(() => {
    rafRef.current = null;
    const { runId: bufferedRunId, items: buffered } = bufferRef.current;
    if (!bufferedRunId || buffered.length === 0) return;
    bufferRef.current = { runId: bufferedRunId, items: [] };
    streamVersionRef.current += 1;
    setStepsState((current) => {
      const existing = current.runId === bufferedRunId ? current.list : [];
      return {
        runId: bufferedRunId,
        list: mergeSteps(existing, buffered),
      };
    });
    // Publish the same frames to the steps query cache. The browser card, the
    // thinking capsule and the artifact fallback read that cache, so without
    // this they stayed on their first snapshot until a manual refresh.
    queryClient.setQueryData<RunStepEvent[]>([...runStepsKey(bufferedRunId), 0], (current) =>
      mergeSteps(current ?? [], buffered),
    );
    // A tool result can create an artifact (browser screenshot, delivered
    // file). Refresh once per flush, not once per step.
    if (buffered.some((step) => step.event_type === 'tool_result')) {
      void queryClient.invalidateQueries({ queryKey: runArtifactsKey(bufferedRunId) });
    }
  }, [queryClient]);

  const scheduleFlush = useCallback(() => {
    if (rafRef.current !== null) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      flushBuffer();
      return;
    }
    rafRef.current = window.requestAnimationFrame(flushBuffer);
  }, [flushBuffer]);

  const runQuery = useQuery<Run>({
    queryKey: runKey(runId ?? 'none'),
    queryFn: () => api.getRun(runId as string),
    enabled: Boolean(runId),
  });

  useEffect(() => {
    if (!runId) {
      bufferRef.current = { runId: null, items: [] };
      setStepsState({ runId: null, list: [] });
      setConnection('idle');
      return undefined;
    }

    bufferRef.current = { runId, items: [] };
    setStepsState({ runId, list: [] });
    streamVersionRef.current += 1;

    // Buffered snapshot first: GET /runs/{id}/steps seeds the list, the stream then carries
    // only frames past that point.
    let cancelled = false;
    void api
      .getRunSteps(runId)
      .then((history: RunStep[]) => {
        if (cancelled) return;
        const mapped: RunStepEvent[] = history.map((step) => ({
          run_id: step.run_id,
          step_number: step.step_number,
          event_type: step.event_type,
          payload: step.payload,
          created_at: step.created_at,
        }));
        setStepsState((current) => {
          const existing = current.runId === runId ? current.list : [];
          return {
            runId,
            list: mergeSteps(existing, mapped),
          };
        });
        // Seed the shared steps cache as well, so the first streamed flush
        // merges into the history instead of replacing it.
        queryClient.setQueryData<RunStepEvent[]>([...runStepsKey(runId), 0], (current) =>
          mergeSteps(current ?? [], mapped),
        );
      })
      .catch(() => {
        // The stream replays from the cursor anyway, an unreachable history is not fatal.
      });

    const close = api.openRunStream(runId, {
      handlers: {
        onEvent(event) {
          if (cancelled) return;
          let parsed: RunStepEvent;
          try {
            parsed = JSON.parse(event.data) as RunStepEvent;
          } catch {
            return;
          }
          // Terminal frames override whatever the payload says, the SSE event name is what
          // the backend wrote and the payload mirrors it.
          const eventType: RunStepEvent['event_type'] =
            event.type === 'run_completed' || event.type === 'run_failed' ? event.type : parsed.event_type;
          const prevItems = bufferRef.current.runId === runId ? bufferRef.current.items : [];
          bufferRef.current = {
            runId,
            items: [...prevItems, { ...parsed, event_type: eventType }],
          };
          scheduleFlush();
        },
        onStateChange(state) {
          if (cancelled) return;
          setConnection(state);
        },
      },
    });

    return () => {
      cancelled = true;
      if (rafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      close();
    };
  }, [runId, queryClient, scheduleFlush]);

  // The stream carries the terminal step, but the run row was fetched once when the run was
  // created (still queued). Without this derivation the finaliser waits on a status that only
  // a later refetch would deliver, which made replies appear only after a tab refresh.
  useEffect(() => {
    if (!runId) return;
    const terminal = [...steps]
      .reverse()
      .find(
        (s) =>
          s.run_id === runId &&
          (s.event_type === 'run_completed' || s.event_type === 'run_failed'),
      );
    if (!terminal) return;
    queryClient.setQueryData<Run>(runKey(runId), (current) => {
      if (!current || TERMINAL_STATUSES.includes(current.status)) return current;
      const status: RunStatus = terminal.event_type === 'run_completed' ? 'completed' : 'failed';
      return { ...current, status };
    });
    void queryClient.invalidateQueries({ queryKey: ['runs', 'context'] });
  }, [runId, steps, queryClient]);

  return { run: runQuery.data ?? null, steps, connection };
}

/** Merge by step number, deduping re-delivered frames after a reconnect. */
function mergeSteps(current: RunStepEvent[], incoming: RunStepEvent[]): RunStepEvent[] {
  const byStep = new Map<number, RunStepEvent>();
  for (const step of current) byStep.set(step.step_number, step);
  for (const step of incoming) {
    const existing = byStep.get(step.step_number);
    if (!existing || existing.event_type !== step.event_type) byStep.set(step.step_number, step);
  }
  return [...byStep.values()].sort((a, b) => a.step_number - b.step_number);
}

export function useCancelRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ runId, scope }: { runId: string; scope: string }) =>
      api.cancelRun(runId, scope),

    onMutate: async ({ runId }) => {
      await queryClient.cancelQueries({ queryKey: runKey(runId) });
      const previous = queryClient.getQueryData<Run>(runKey(runId));
      if (previous && !TERMINAL_STATUSES.includes(previous.status)) {
        queryClient.setQueryData<Run>(runKey(runId), { ...previous, status: 'failed' });
      }
      return { previous };
    },

    onError: (_error, variables, context) => {
      if (context?.previous) queryClient.setQueryData(runKey(variables.runId), context.previous);
    },

    onSuccess: (result) => {
      queryClient.setQueryData<Run>(runKey(result.run_id), (current) =>
        current ? { ...current, status: (result.status as Run['status']) ?? current.status } : current,
      );
    },

    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
      void queryClient.invalidateQueries({ queryKey: runKey(variables.runId) });
      void queryClient.invalidateQueries({ queryKey: ['runs', 'subagents'] });
    },
  });
}

export function usePauseRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.pauseRun(runId),
    onSuccess: (run) => {
      queryClient.setQueryData<Run>(runKey(run.id), run);
      void queryClient.invalidateQueries({ queryKey: runKey(run.id) });
    },
  });
}

export function useResumeRun() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => api.resumeRun(runId),
    onSuccess: (run) => {
      queryClient.setQueryData<Run>(runKey(run.id), run);
      void queryClient.invalidateQueries({ queryKey: runKey(run.id) });
    },
  });
}

export function useSessionSubagents(sessionId?: string | null) {
  const queryClient = useQueryClient();

  const query = useQuery<SubagentRun[]>({
    queryKey: sessionSubagentsKey(sessionId),
    queryFn: () => api.listSessionSubagents(sessionId as string),
    enabled: Boolean(sessionId),
    staleTime: 10_000,
  });

  useEffect(() => {
    if (!sessionId) return undefined;
    const close = api.openSubagentStream(sessionId, {
      handlers: {
        onEvent: (event) => {
          if (event.type !== 'subagent.updated' && event.type !== 'subagent.completed') {
            return;
          }
          try {
            const incoming = JSON.parse(event.data) as Partial<SubagentRun> & {
              run_id?: string;
            };
            if (!incoming.run_id) return;
            queryClient.setQueryData<SubagentRun[]>(sessionSubagentsKey(sessionId), (current) => {
              const list = current ?? [];
              const idx = list.findIndex((item) => item.run_id === incoming.run_id);
              if (idx === -1) {
                return [
                  ...list,
                  {
                    id: incoming.id ?? incoming.run_id!,
                    run_id: incoming.run_id!,
                    parent_run_id: incoming.parent_run_id ?? '',
                    session_id: incoming.session_id ?? sessionId,
                    role: incoming.role ?? 'subagent',
                    task_prompt: incoming.task_prompt ?? null,
                    reasoning_effort: incoming.reasoning_effort ?? null,
                    status: incoming.status ?? 'queued',
                    full_output: null,
                    compressed_summary: incoming.compressed_summary ?? null,
                    error: incoming.error ?? null,
                    step_count: incoming.step_count ?? 0,
                    token_usage: incoming.token_usage ?? {},
                    cost_micros: incoming.cost_micros ?? 0,
                    cost_usd: incoming.cost_usd ?? 0,
                    documents: incoming.documents ?? [],
                    viewed_at: incoming.viewed_at ?? null,
                    injected_at: incoming.injected_at ?? null,
                    created_at: incoming.created_at ?? new Date().toISOString(),
                    completed_at: incoming.completed_at ?? null,
                  },
                ];
              }
              return list.map((item, i) =>
                i === idx
                  ? {
                      ...item,
                      ...incoming,
                    }
                  : item,
              );
            });
          } catch {
            void queryClient.invalidateQueries({ queryKey: sessionSubagentsKey(sessionId) });
          }
        },
      },
    });
    return close;
  }, [sessionId, queryClient]);

  return query;
}

export function useViewSubagent(sessionId?: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (runId: string) => api.viewSubagentRun(runId),
    onSuccess: (updated) => {
      queryClient.setQueryData<SubagentRun[]>(sessionSubagentsKey(sessionId), (current) =>
        current
          ? current.map((item) => (item.run_id === updated.run_id ? updated : item))
          : [updated],
      );
    },
  });
}

export function useSteerRun() {
  return useMutation({
    mutationFn: ({
      runId,
      body,
      scope,
    }: {
      runId: string;
      body: RunSteerRequest;
      scope: string;
    }) => api.steerRun(runId, body, scope),
    onSettled: (_data, _error, variables) => {
      releaseIdempotencyKey(variables.scope);
    },
  });
}

export function useRunSteps(runId: string | null, sinceStep = 0) {
  return useQuery<RunStepEvent[]>({
    queryKey: [...runStepsKey(runId ?? 'none'), sinceStep],
    queryFn: () => api.getRunSteps(runId as string, sinceStep),
    enabled: Boolean(runId),
  });
}

export function useRunMessages(runId: string | null, active = false) {
  return useQuery<RunMessageResponse[]>({
    queryKey: runMessagesKey(runId ?? 'none'),
    queryFn: () => api.getRunMessages(runId as string),
    enabled: Boolean(runId),
    refetchInterval: active ? 4_000 : false,
  });
}

export function useRunArtifacts(runId: string | null) {
  return useQuery<Artifact[]>({
    queryKey: runArtifactsKey(runId ?? 'none'),
    queryFn: () => api.listRunArtifacts(runId as string),
    enabled: Boolean(runId),
  });
}

export function useContextUsage(sessionId?: string | null) {
  return useQuery<ContextUsageResponse>({
    queryKey: contextUsageKey(sessionId),
    queryFn: () => api.getContextUsage(sessionId ?? undefined),
    staleTime: 5_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
}
