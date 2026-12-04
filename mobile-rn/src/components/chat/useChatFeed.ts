/**
 * Live chat feed: primary-session bootstrap, cached history, send/steer/stop,
 * interactive approval + `ask_user` decisions, auto-reconnecting SSE stream,
 * and server-status watchdog so resumed runs never stall on mobile sockets.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, apiRequest, getBaseUrl } from '@/lib/api';
import { streamSse } from '@/lib/sse';
import { useSessionStore } from '@/store/session';

import type { AskDecisionExtras } from './AskUserQuestionCard';
import type { ChatMessage } from './fixtures';
import {
  applyRunFrame,
  createInitialRunState,
  isApiChatMessage,
  markApprovalDecided,
  parseRunFrame,
  toUiMessages,
  type ChatRunState,
} from './runEvents';

/* ------------------------------- wire shapes ------------------------------ */

interface ChatSessionShape {
  session_id: string;
  message_count?: number;
}

interface AgentConfigShape {
  id: string;
}

interface RunShape {
  id: string;
  status: string;
}

interface ApprovalShape {
  id: string;
  run_id: string;
  tool_name: string;
  arguments?: Record<string, unknown> | null;
  status: string;
}

interface ApprovalDecisionWire {
  approval_id?: string;
  status?: string;
  run_id?: string;
  resumed?: boolean;
}

function isChatSession(value: unknown): value is ChatSessionShape {
  if (value === null || typeof value !== 'object') return false;
  return typeof (value as Record<string, unknown>)['session_id'] === 'string';
}

function isAgentConfig(value: unknown): value is AgentConfigShape {
  if (value === null || typeof value !== 'object') return false;
  return typeof (value as Record<string, unknown>)['id'] === 'string';
}

function isRun(value: unknown): value is RunShape {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record['id'] === 'string' && typeof record['status'] === 'string'
  );
}

function isApproval(value: unknown): value is ApprovalShape {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record['id'] === 'string' &&
    typeof record['run_id'] === 'string' &&
    typeof record['tool_name'] === 'string' &&
    typeof record['status'] === 'string'
  );
}

function nowParts(): { time: string; iso: string } {
  const now = new Date();
  return {
    time: now.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }),
    iso: now.toISOString(),
  };
}

function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Check your connection and retry.';
}

const ACTIVE_RUN = new Set([
  'queued',
  'running',
  'awaiting_approval',
  'awaiting_background_job',
]);

interface ChatCacheEntry {
  tokenKey: string;
  sessionId: string;
  messages: ChatMessage[];
  fetchedAt: number;
}
let chatCache: ChatCacheEntry | null = null;
const CHAT_CACHE_TTL_MS = 30_000;

/* --------------------------------- hook ----------------------------------- */

export interface ChatFeed {
  sessionId: string | null;
  messages: ChatMessage[] | null;
  loading: boolean;
  sending: boolean;
  streaming: boolean;
  busy: boolean;
  streamedText: string;
  runState: ChatRunState | null;
  activeRunId: string | null;
  capsuleSummary: string | null;
  error: string | null;
  send: (text: string) => void;
  stop: () => void;
  retry: () => void;
  reload: () => void;
  clearError: () => void;
  decideApproval: (
    approvalId: string,
    decision: 'approved' | 'rejected',
    extras?: AskDecisionExtras,
  ) => Promise<void>;
}

function unwrapSession(value: unknown): unknown {
  if (isChatSession(value)) return value;
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const key of ['session', 'data', 'primary']) {
      if (isChatSession(record[key])) return record[key];
    }
  }
  return value;
}

function extractMessageRows(value: unknown): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['items', 'messages']) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
  }
  return null;
}

function foldStepRecords(
  base: ChatRunState,
  runId: string,
  stepsRaw: unknown,
): ChatRunState {
  if (!Array.isArray(stepsRaw)) return base;
  let folded = base;
  for (const step of stepsRaw) {
    if (step === null || typeof step !== 'object') continue;
    const record = step as Record<string, unknown>;
    const stepNum =
      typeof record['step_number'] === 'number' ? record['step_number'] : 0;
    if (stepNum > 0 && stepNum <= folded.lastStepNumber) continue;
    const eventType =
      typeof record['event_type'] === 'string'
        ? (record['event_type'] as string)
        : 'message';
    const frame = parseRunFrame({
      event: eventType,
      data: JSON.stringify({
        run_id: record['run_id'] ?? runId,
        step_number: stepNum,
        event_type: eventType,
        payload: record['payload'] ?? {},
        created_at: record['created_at'] ?? '',
      }),
      id: stepNum > 0 ? String(stepNum) : null,
    });
    if (frame) folded = applyRunFrame(folded, frame);
  }
  return folded;
}

export function useChatFeed(): ChatFeed {
  const tokenKey = useSessionStore((s) => s.token ?? '');
  const initialCache =
    chatCache && chatCache.tokenKey === tokenKey ? chatCache : null;

  const [sessionId, setSessionId] = useState<string | null>(
    initialCache?.sessionId ?? null,
  );
  const [messages, setMessages] = useState<ChatMessage[] | null>(
    initialCache?.messages ?? null,
  );
  const [loading, setLoading] = useState(initialCache === null);
  const [sending, setSending] = useState(false);
  const [bootstrapKey, setBootstrapKey] = useState(0);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runState, setRunState] = useState<ChatRunState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sessionIdRef = useRef<string | null>(initialCache?.sessionId ?? null);
  const messagesRef = useRef<ChatMessage[] | null>(initialCache?.messages ?? null);
  const activeRunIdRef = useRef<string | null>(null);
  const runStateRef = useRef<ChatRunState | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalizedRef = useRef<string | null>(null);
  const lastPromptRef = useRef<string | null>(null);
  const sendInFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const lastDeltaAtRef = useRef(0);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Render-path trace: proves stall (no frames, watchdog rescues) versus
  // chunky render (frames flowing, UI batching). Read via adb logcat with
  // tag `VigilStream`. Lines are terse and transition-only, no per-token spam.
  const streamStatsRef = useRef({
    frames: 0,
    deltas: 0,
    syncs: 0,
    stepsSeen: 0,
    openedAt: 0,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      streamAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
    if (sessionIdRef.current && messages !== null && tokenKey) {
      chatCache = {
        tokenKey,
        sessionId: sessionIdRef.current,
        messages,
        fetchedAt: Date.now(),
      };
    }
  }, [messages, tokenKey]);

  const setRunStateBoth = useCallback((next: ChatRunState | null) => {
    runStateRef.current = next;
    if (mountedRef.current) setRunState(next);
  }, []);

  const setActiveRunIdBoth = useCallback((next: string | null) => {
    activeRunIdRef.current = next;
    if (mountedRef.current) setActiveRunId(next);
  }, []);

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((current) => (current ? [...current, message] : [message]));
  }, []);

  const failWith = useCallback((cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 401) return;
    if (mountedRef.current) setError(messageOf(cause));
  }, []);

  const loadMessages = useCallback(
    async (target: string) => {
      if (!target) return;
      try {
        const raw = await apiRequest<unknown>(
          `/chat/sessions/${target}/messages`,
          { query: { limit: 100 } },
        );
        if (!mountedRef.current) return;
        const rows = extractMessageRows(raw);
        if (rows !== null && rows.every(isApiChatMessage)) {
          setMessages(toUiMessages(rows));
        } else {
          setMessages([]);
          setError('The conversation history had an unexpected format. Retry to reload.');
        }
      } catch (cause) {
        if (mountedRef.current && messagesRef.current === null) setMessages([]);
        failWith(cause);
      }
    },
    [failWith],
  );

  const finalizeRun = useCallback(
    async (runId: string, finished: ChatRunState | null) => {
      if (finalizedRef.current === runId) return;
      finalizedRef.current = runId;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      streamAbortRef.current?.abort();
      setActiveRunIdBoth(null);

      if (!mountedRef.current) return;
      if (finished?.status === 'completed') {
        const text = finished.finalContent || finished.streamedText;
        if (text) {
          const { time, iso } = nowParts();
          appendMessage({
            id: `run-${runId}`,
            role: 'assistant',
            text,
            time,
            createdAt: iso,
            ...(finished.steps.length > 0 ? { steps: finished.steps } : {}),
          });
        }
        setRunStateBoth(null);
        await loadMessages(sessionIdRef.current ?? '');
      } else if (finished?.status === 'failed') {
        setRunStateBoth(null);
        setError(
          finished.failureMessage ??
            'The run failed. Check your connection and retry.',
        );
      } else {
        setRunStateBoth(null);
        await loadMessages(sessionIdRef.current ?? '');
      }
    },
    [appendMessage, loadMessages, setActiveRunIdBoth, setRunStateBoth],
  );

  /**
   * Authoritative server sync for an active run: folds any missed steps and
   * checks `GET /runs/{id}` so stalled/buffered mobile SSE sockets never trap
   * the UI in `awaiting_approval` or `streaming`.
   */
  const syncRunFromServer = useCallback(
    async (runId: string): Promise<string | null> => {
      const streamStats = streamStatsRef.current;
      streamStats.syncs += 1;
      try {
        const [runRaw, stepsRaw] = await Promise.all([
          apiRequest<unknown>(`/runs/${runId}`, { timeoutMs: 10_000 }),
          apiRequest<unknown>(`/runs/${runId}/steps`, { timeoutMs: 10_000 }).catch(
            () => null,
          ),
        ]);
        if (!mountedRef.current) return null;
        let current = runStateRef.current ?? createInitialRunState();
        if (stepsRaw !== null) {
          current = foldStepRecords(current, runId, stepsRaw);
          if (current.steps.length !== streamStats.stepsSeen) {
            streamStats.stepsSeen = current.steps.length;
            console.log(
              `[VigilStream] run ${runId} sync #${streamStats.syncs}: ` +
                `${streamStats.stepsSeen} steps folded, ` +
                `${streamStats.frames} frames / ${streamStats.deltas} deltas so far`,
            );
          }
          // Preserve locally submitted decision markers so an answered card never flickers back to pending.
          const prevApprovals = runStateRef.current?.approvals ?? [];
          if (prevApprovals.length > 0 && current.approvals.length > 0) {
            current = {
              ...current,
              approvals: current.approvals.map((a) => {
                const prev = prevApprovals.find((p) => p.approvalId === a.approvalId);
                return prev && prev.decided !== 'pending' ? prev : a;
              }),
            };
          }
          setRunStateBoth(current);
        }

        if (!isRun(runRaw)) return null;
        if (runRaw.status === 'completed') {
          await finalizeRun(runId, { ...current, status: 'completed' });
          return 'completed';
        }
        if (runRaw.status === 'failed') {
          await finalizeRun(runId, { ...current, status: 'failed' });
          return 'failed';
        }
        if (!ACTIVE_RUN.has(runRaw.status)) {
          // e.g. cancelled or paused_by_user — unlock composer immediately.
          await finalizeRun(runId, null);
          return runRaw.status;
        }
        if (
          runRaw.status === 'running' &&
          current.status === 'awaiting_approval' &&
          !current.approvals.some((a) => a.decided === 'pending')
        ) {
          setRunStateBoth({ ...current, status: 'streaming' });
        }
        return runRaw.status;
      } catch {
        return null;
      }
    },
    [finalizeRun, setRunStateBoth],
  );

  const openStream = useCallback(
    (runId: string, lastEventId: number, attempt = 0) => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      const token = useSessionStore.getState().token;
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const stats = streamStatsRef.current;
      stats.frames = 0;
      stats.deltas = 0;
      stats.syncs = 0;
      stats.stepsSeen = runStateRef.current?.steps.length ?? 0;
      stats.openedAt = Date.now();
      console.log(`[VigilStream] run ${runId} stream open (cursor ${lastEventId})`);

      const handleDisconnect = () => {
        if (!mountedRef.current || controller.signal.aborted) return;
        if (finalizedRef.current === runId) return;
        const snapshot = runStateRef.current;
        if (snapshot?.status === 'completed' || snapshot?.status === 'failed') {
          void finalizeRun(runId, snapshot);
          return;
        }
        // Stream ended before a terminal frame (e.g. idle timeout while waiting
        // on ask_user or Modal request boundary): sync from server and reconnect.
        void (async () => {
          const status = await syncRunFromServer(runId);
          if (
            !mountedRef.current ||
            controller.signal.aborted ||
            finalizedRef.current === runId ||
            activeRunIdRef.current !== runId
          ) {
            return;
          }
          if (status === null || ACTIVE_RUN.has(status)) {
            if (attempt >= 8) return;
            const delay = Math.min(8_000, 600 * Math.pow(1.6, attempt));
            reconnectTimerRef.current = setTimeout(() => {
              if (!mountedRef.current || activeRunIdRef.current !== runId) return;
              const cursor = runStateRef.current?.lastStepNumber ?? lastEventId;
              openStream(runId, cursor, attempt + 1);
            }, delay);
          }
        })();
      };

      void streamSse(`${getBaseUrl()}/runs/${runId}/events`, {
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(lastEventId > 0 ? { lastEventId: String(lastEventId) } : {}),
        signal: controller.signal,
        onEvent: (event) => {
          const frame = parseRunFrame({
            event: event.event,
            data: event.data,
            id: event.id,
          });
          if (!frame) return;
          if (frame.run_id && frame.run_id !== runId) return;
          const trace = streamStatsRef.current;
          trace.frames += 1;
          if (frame.event_type === 'message_delta') trace.deltas += 1;
          // Heartbeat every 25 deltas: deltas flowing means the backend emits
          // and the socket is alive, so a blank screen is render, not stall.
          if (trace.deltas > 0 && trace.deltas % 25 === 0) {
            console.log(
              `[VigilStream] run ${runId}: ${trace.frames} frames / ` +
                `${trace.deltas} deltas in ${Date.now() - trace.openedAt}ms`,
            );
          }
          // Throttle incremental deltas: fold into ref now, flush UI at most
          // every 80ms so a 48-char/0.08s batch burst does not setState per token.
          if (frame.event_type === 'message_delta') {
            const next = applyRunFrame(
              runStateRef.current ?? createInitialRunState(),
              frame,
            );
            runStateRef.current = next;
            lastDeltaAtRef.current = Date.now();
            if (flushTimerRef.current) return;
            flushTimerRef.current = setTimeout(() => {
              flushTimerRef.current = null;
              if (!mountedRef.current) return;
              if (activeRunIdRef.current !== runId) return;
              setRunStateBoth(runStateRef.current);
            }, 80);
            return;
          }
          if (flushTimerRef.current) {
            clearTimeout(flushTimerRef.current);
            flushTimerRef.current = null;
          }
          const next = applyRunFrame(
            runStateRef.current ?? createInitialRunState(),
            frame,
          );
          setRunStateBoth(next);
          if (next.status === 'completed' || next.status === 'failed') {
            void finalizeRun(runId, next);
          }
        },
        onDone: () => {
          const done = streamStatsRef.current;
          console.log(
            `[VigilStream] run ${runId} stream closed after ` +
              `${done.frames} frames / ${done.deltas} deltas / ${done.syncs} syncs`,
          );
          handleDisconnect();
        },
        onError: (streamError) => {
          if (!mountedRef.current || controller.signal.aborted) return;
          const failed = streamStatsRef.current;
          console.log(
            `[VigilStream] run ${runId} stream error after ` +
              `${failed.frames} frames / ${failed.deltas} deltas: ${streamError.message}`,
          );
          if (/401/.test(streamError.message)) {
            void useSessionStore.getState().expireSession();
            return;
          }
          handleDisconnect();
        },
      });
    },
    [finalizeRun, setRunStateBoth, syncRunFromServer],
  );

  // Watchdog poll while a run is active so buffered/half-open mobile SSE sockets
  // always catch completion or step progress within ~2.5s. Skipped while
  // deltas are flowing so SSE remains the single driver during streaming.
  useEffect(() => {
    if (!activeRunId) return undefined;
    const interval = setInterval(() => {
      if (activeRunIdRef.current === activeRunId) {
        if (Date.now() - lastDeltaAtRef.current < 3000) return;
        void syncRunFromServer(activeRunId);
      }
    }, 2_500);
    return () => clearInterval(interval);
  }, [activeRunId, syncRunFromServer]);

  const resumeRun = useCallback(
    async (runId: string) => {
      finalizedRef.current = null;
      setActiveRunIdBoth(runId);
      let folded = createInitialRunState();
      try {
        const steps = await apiRequest<unknown>(`/runs/${runId}/steps`);
        folded = foldStepRecords(folded, runId, steps);
      } catch {
        // Stream replays from cursor anyway.
      }
      if (!mountedRef.current) return;
      if (folded.status === 'completed' || folded.status === 'failed') {
        setActiveRunIdBoth(null);
        setRunStateBoth(null);
        return;
      }
      setRunStateBoth(folded.lastStepNumber > 0 ? folded : createInitialRunState());
      openStream(runId, folded.lastStepNumber);
    },
    [openStream, setActiveRunIdBoth, setRunStateBoth],
  );

  const ensureSession = useCallback(async (): Promise<string> => {
    if (sessionIdRef.current) return sessionIdRef.current;
    try {
      const primary = unwrapSession(await apiRequest<unknown>('/chat/primary'));
      if (isChatSession(primary)) {
        sessionIdRef.current = primary.session_id;
        if (mountedRef.current) setSessionId(primary.session_id);
        return primary.session_id;
      }
      throw new Error('The primary conversation had an unexpected format.');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        try {
          const created = unwrapSession(
            await apiRequest<unknown>('/chat/sessions', {
              method: 'POST',
              body: { title: null },
            }),
          );
          if (isChatSession(created)) {
            sessionIdRef.current = created.session_id;
            if (mountedRef.current) setSessionId(created.session_id);
            return created.session_id;
          }
          throw new Error('Could not start a conversation.');
        } catch (inner) {
          failWith(inner);
          throw inner;
        }
      }
      failWith(cause);
      throw cause;
    }
  }, [failWith]);

  // Bootstrap: primary session → history → live run → pending approvals for that live run.
  useEffect(() => {
    let cancelled = false;
    const isFreshCache =
      bootstrapKey === 0 &&
      chatCache !== null &&
      chatCache.tokenKey === tokenKey &&
      Date.now() - chatCache.fetchedAt < CHAT_CACHE_TTL_MS;

    void (async () => {
      let target: string;
      try {
        target = await ensureSession();
      } catch {
        if (!cancelled && mountedRef.current) {
          if (messagesRef.current === null) setMessages([]);
          setLoading(false);
        }
        return;
      }
      if (cancelled || !mountedRef.current) return;
      if (!isFreshCache) {
        await loadMessages(target);
      }
      if (cancelled || !mountedRef.current) return;

      let liveRunId: string | null = null;
      try {
        const latest = await apiRequest<unknown>('/runs/latest', {
          query: { session_id: target },
        });
        if (
          !cancelled &&
          mountedRef.current &&
          isRun(latest) &&
          ACTIVE_RUN.has(latest.status)
        ) {
          liveRunId = latest.id;
          await resumeRun(latest.id);
        }
      } catch {
        // 404 means the session has no runs yet.
      }

      if (liveRunId && !cancelled && mountedRef.current) {
        try {
          const raw = await apiRequest<unknown>('/approvals');
          const pending = Array.isArray(raw) ? raw : extractMessageRows(raw);
          if (pending !== null && mountedRef.current) {
            const matching = pending
              .filter(isApproval)
              .filter(
                (item) =>
                  item.status === 'pending' && item.run_id === liveRunId,
              );
            if (matching.length > 0) {
              const base = runStateRef.current ?? createInitialRunState();
              const existingIds = new Set(base.approvals.map((a) => a.approvalId));
              const additions = matching
                .filter((item) => !existingIds.has(item.id))
                .map((item) => ({
                  approvalId: item.id,
                  tool: item.tool_name,
                  args:
                    item.arguments !== undefined && item.arguments !== null
                      ? JSON.stringify(item.arguments, null, 2)
                      : '',
                  decided: 'pending' as const,
                }));
              if (additions.length > 0) {
                setRunStateBoth({
                  ...base,
                  status: 'awaiting_approval',
                  approvals: [...base.approvals, ...additions],
                });
              }
            }
          }
        } catch {
          // Live SSE frames and step catch-up still drive approval cards.
        }
      }

      if (!cancelled && mountedRef.current) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrapKey, ensureSession, loadMessages, resumeRun, setRunStateBoth, tokenKey]);

  const decideApproval = useCallback(
    async (
      approvalId: string,
      decision: 'approved' | 'rejected',
      extras?: AskDecisionExtras,
    ) => {
      let decisionRes: ApprovalDecisionWire | null = null;
      try {
        decisionRes = await apiRequest<ApprovalDecisionWire>(
          `/approvals/${approvalId}/decision`,
          {
            method: 'POST',
            body: {
              decision,
              ...(extras?.answers ? { answers: extras.answers } : {}),
              ...(extras?.decisionNote ? { decision_note: extras.decisionNote } : {}),
            },
          },
        );
      } catch (cause) {
        // 409 means this approval was already decided server-side: proceed to resume/sync!
        if (!(cause instanceof ApiError && cause.status === 409)) {
          failWith(cause);
          throw cause;
        }
      }

      const nextState = markApprovalDecided(
        runStateRef.current ?? createInitialRunState(),
        approvalId,
        decision,
        extras?.answers,
      );
      setRunStateBoth(nextState);

      const resumedRunId =
        (typeof decisionRes?.run_id === 'string' && decisionRes.run_id
          ? decisionRes.run_id
          : null) ?? activeRunIdRef.current;

      if (resumedRunId) {
        finalizedRef.current = null;
        setActiveRunIdBoth(resumedRunId);
        // Open a fresh stream from the latest step cursor so a dead/idle socket
        // from the pause window never blocks the resumed run.
        openStream(resumedRunId, nextState.lastStepNumber);
      }
    },
    [failWith, openStream, setActiveRunIdBoth, setRunStateBoth],
  );

  const stop = useCallback(() => {
    const runId = activeRunIdRef.current;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    streamAbortRef.current?.abort();
    setActiveRunIdBoth(null);
    setRunStateBoth(null);
    setSending(false);
    if (!runId) return;
    finalizedRef.current = runId;
    void (async () => {
      try {
        await apiRequest(`/runs/${runId}/cancel`, { method: 'POST' });
      } catch {
        // Run may already be terminal.
      }
      if (sessionIdRef.current) {
        await loadMessages(sessionIdRef.current);
      }
    })();
  }, [loadMessages, setActiveRunIdBoth, setRunStateBoth]);

  const send = useCallback(
    (text: string) => {
      const content = text.trim();
      // Ref guard, not the `sending` state closure: two taps inside one render
      // frame both see `sending === false` and would post twice.
      if (!content || sending || sendInFlightRef.current) return;
      sendInFlightRef.current = true;

      // If an `ask_user` prompt is currently waiting for an answer and the user
      // types directly into the bottom composer, treat their message as the answer!
      const pendingAsk = runStateRef.current?.approvals.find(
        (a) => a.decided === 'pending' && a.tool === 'ask_user',
      );
      if (pendingAsk) {
        const answers = { answer: content };
        void decideApproval(pendingAsk.approvalId, 'approved', {
          answers,
          decisionNote: JSON.stringify({ answers }),
        }).finally(() => {
          sendInFlightRef.current = false;
        });
        return;
      }

      // If a run is actively executing, steer it instead of dropping the user's input.
      if (activeRunIdRef.current) {
        const runId = activeRunIdRef.current;
        setSending(true);
        void (async () => {
          try {
            await apiRequest(`/runs/${runId}/steer`, {
              method: 'POST',
              body: { instruction: content, priority: 'urgent' },
            });
          } catch (cause) {
            failWith(cause);
          } finally {
            sendInFlightRef.current = false;
            if (mountedRef.current) setSending(false);
          }
        })();
        return;
      }

      lastPromptRef.current = content;
      setError(null);
      setSending(true);
      void (async () => {
        let target: string;
        try {
          target = await ensureSession();
        } catch {
          sendInFlightRef.current = false;
          if (mountedRef.current) setSending(false);
          return;
        }
        const { time, iso } = nowParts();
        const localId = `local-user-${Date.now()}`;
        appendMessage({
          id: localId,
          role: 'user',
          text: content,
          time,
          createdAt: iso,
          sending: true,
        });
        // Single-writer contract (web parity): the run owns the persisted user
        // row via `initial_prompt` (backend `start_run` appends it). Posting to
        // `/chat/sessions/{id}/messages` as well wrote the same turn twice and
        // the history reload after finalize rendered two identical bubbles.
        // The optimistic local carries the turn until that reload swaps it.
        try {
          const config = await apiRequest<unknown>('/runs/configs/default');
          const configId = isAgentConfig(config) ? config.id : null;
          if (!configId) throw new Error('The agent configuration is unavailable.');
          const run = await apiRequest<unknown>('/runs', {
            method: 'POST',
            body: {
              config_id: configId,
              session_id: target,
              initial_prompt: content,
            },
          });
          if (!isRun(run)) throw new Error('The run did not start.');
          if (mountedRef.current) {
            setMessages((current) =>
              current
                ? current.map((message) =>
                    message.id === localId
                      ? { ...message, sending: undefined }
                      : message,
                  )
                : current,
            );
          }
          finalizedRef.current = null;
          setActiveRunIdBoth(run.id);
          setRunStateBoth(createInitialRunState());
          openStream(run.id, 0);
        } catch (cause) {
          if (mountedRef.current) {
            if (!(cause instanceof ApiError && cause.status === 401)) {
              setMessages((current) =>
                current
                  ? current.map((message) =>
                      message.id === localId
                        ? {
                            ...message,
                            sending: undefined,
                            failed: messageOf(cause),
                          }
                        : message,
                    )
                  : current,
              );
            }
          }
          failWith(cause);
        } finally {
          sendInFlightRef.current = false;
          if (mountedRef.current) setSending(false);
        }
      })();
    },
    [
      appendMessage,
      decideApproval,
      ensureSession,
      failWith,
      openStream,
      sending,
      setActiveRunIdBoth,
      setRunStateBoth,
    ],
  );

  const reload = useCallback(() => {
    if (activeRunIdRef.current) return;
    chatCache = null;
    sessionIdRef.current = null;
    finalizedRef.current = null;
    lastPromptRef.current = null;
    setError(null);
    setMessages(null);
    setLoading(true);
    setRunStateBoth(null);
    setBootstrapKey((key) => key + 1);
  }, [setRunStateBoth]);

  const retry = useCallback(() => {
    if (sending || activeRunIdRef.current) return;
    if (messagesRef.current === null) {
      reload();
      return;
    }
    const last = lastPromptRef.current;
    if (last) send(last);
    else reload();
  }, [reload, send, sending]);

  const clearError = useCallback(() => setError(null), []);

  const streaming =
    activeRunId !== null &&
    runState !== null &&
    (runState.status === 'streaming' || runState.status === 'awaiting_approval');

  const awaitingUser =
    streaming &&
    runState?.status === 'awaiting_approval' &&
    runState.approvals.some((a) => a.decided === 'pending');

  let capsuleSummary: string | null = null;
  if (awaitingUser) {
    const hasAsk = runState?.approvals.some(
      (a) => a.decided === 'pending' && a.tool === 'ask_user',
    );
    capsuleSummary = hasAsk ? 'Waiting for your answer...' : 'Waiting for approval...';
  } else if (runState && runState.steps.length > 0) {
    if (runState.status === 'paused') {
      capsuleSummary = 'Paused by user';
    } else if (streaming) {
      capsuleSummary =
        runState.streamedText.length > 0 ? 'Synthesizing response...' : 'Thinking...';
    } else {
      const count = runState.steps.length;
      capsuleSummary =
        runState.status === 'failed' && runState.steps.length === 0
          ? null
          : `Executed ${count} action${count === 1 ? '' : 's'}`;
    }
  } else if (streaming) {
    capsuleSummary = 'Thinking...';
  }

  return {
    sessionId,
    messages,
    loading,
    sending,
    streaming,
    busy: sending || streaming,
    streamedText: runState?.streamedText ?? '',
    runState,
    activeRunId,
    capsuleSummary,
    error,
    send,
    stop,
    retry,
    reload,
    clearError,
    decideApproval,
  };
}
