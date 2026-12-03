/**
 * Live chat feed: primary-session bootstrap, history, send, run streaming.
 *
 * Contract flow (`docs/mobile-rn-auth-and-endpoints.md`, Chat group):
 * `GET /chat/primary` (or `POST /chat/sessions` when none) →
 * `GET /chat/sessions/{id}/messages` → `MessageRow` list;
 * `POST /chat/sessions/{id}/messages` sends the composer text, then
 * `POST /runs` (with `GET /runs/configs/default` for the required
 * `config_id`) starts the agent turn and
 * `GET /runs/{run_id}/events` streams it through `src/lib/sse.ts`.
 *
 * Runs on plain `apiRequest` so the foundation client (`src/lib/api.ts`,
 * token + 401→auth gate) stays untouched. 401s expire the session via the
 * registered handler; transport/other errors surface as the banner with
 * retry, and an empty history renders the documented empty state.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, apiRequest, getBaseUrl } from '@/lib/api';
import { streamSse } from '@/lib/sse';
import { useSessionStore } from '@/store/session';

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
  'paused_by_user',
]);

/**
 * Module-level chat cache so navigating between Home / Chat / Tasks / Settings
 * renders the conversation instantaneously without flashing loading states.
 */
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
  capsuleSummary: string | null;
  error: string | null;
  send: (text: string) => void;
  retry: () => void;
  /** Re-run the bootstrap (primary → history → approvals → live run). */
  reload: () => void;
  clearError: () => void;
  decideApproval: (approvalId: string, decision: 'approved' | 'rejected') => void;
}

/**
 * Live shape corrections (measured against the deployment):
 * - `GET /chat/primary` returns the session object directly
 *   (`{session_id, ...}`); some deployments wrap it in a
 *   `{session|data|primary}` envelope — unwrap it, never reshape rows.
 * - `GET /chat/sessions/{id}/messages` returns a bare
 *   `ChatMessageResponse[]`; accept `{items|messages}` envelopes too.
 * - `POST .../messages` echoes one row; accept a single-row envelope
 *   (`{message|item|data}`) or a one-element array as well.
 */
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

function extractSingleMessage(value: unknown): unknown {
  if (isApiChatMessage(value)) return value;
  if (Array.isArray(value) && value.length > 0) return value[0];
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['message', 'item', 'data']) {
      if (isApiChatMessage(record[key])) return record[key];
    }
  }
  return value;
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
  const finalizedRef = useRef<string | null>(null);
  const lastPromptRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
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
    setRunState(next);
  }, []);

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((current) => (current ? [...current, message] : [message]));
  }, []);

  const failWith = useCallback((cause: unknown) => {
    // 401s already expired the session through the api auth-failure handler.
    if (cause instanceof ApiError && cause.status === 401) return;
    if (mountedRef.current) setError(messageOf(cause));
  }, []);

  const loadMessages = useCallback(
    async (target: string) => {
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
          // Shape mismatch on a 200: surface it through the banner and
          // render the documented empty state, never fixture rows.
          setMessages([]);
          setError('The conversation history had an unexpected format. Retry to reload.');
        }
      } catch (cause) {
        if (mountedRef.current) setMessages([]);
        failWith(cause);
      }
    },
    [failWith],
  );

  const openStream = useCallback(
    (runId: string, lastEventId: number) => {
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      const token = useSessionStore.getState().token;
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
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
          setRunStateBoth(
            applyRunFrame(runStateRef.current ?? createInitialRunState(), frame),
          );
        },
        onDone: () => {
          if (finalizedRef.current === runId) return;
          finalizedRef.current = runId;
          const finished = runStateRef.current;
          activeRunIdRef.current = null;
          if (mountedRef.current) setActiveRunId(null);
          if (!finished || !mountedRef.current) return;
          if (finished.status === 'completed') {
            const text =
              finished.finalContent ||
              finished.streamedText ||
              'The run finished without producing a reply.';
            const { time, iso } = nowParts();
            appendMessage({
              id: `run-${runId}`,
              role: 'assistant',
              text,
              time,
              createdAt: iso,
              ...(finished.steps.length > 0 ? { steps: finished.steps } : {}),
            });
            // Reconcile with the persisted history (dedupe by id).
            void loadMessages(sessionIdRef.current ?? '');
          } else if (finished.status === 'failed') {
            setError(
              finished.failureMessage ??
                'The run failed. Check your connection and retry.',
            );
          }
        },
        onError: (streamError) => {
          if (!mountedRef.current) return;
          if (/401/.test(streamError.message)) {
            void useSessionStore.getState().expireSession();
            return;
          }
          setError(messageOf(streamError));
        },
      });
    },
    [appendMessage, loadMessages, setRunStateBoth],
  );

  const resumeRun = useCallback(
    async (runId: string) => {
      finalizedRef.current = null;
      activeRunIdRef.current = runId;
      setActiveRunId(runId);
      let folded = createInitialRunState();
      try {
        const steps = await apiRequest<unknown>(`/runs/${runId}/steps`);
        if (Array.isArray(steps)) {
          for (const step of steps) {
            if (step === null || typeof step !== 'object') continue;
            const record = step as Record<string, unknown>;
            const eventType =
              typeof record['event_type'] === 'string'
                ? (record['event_type'] as string)
                : 'message';
            const frame = parseRunFrame({
              event: eventType,
              data: JSON.stringify({
                run_id: record['run_id'] ?? runId,
                step_number: record['step_number'] ?? 0,
                event_type: eventType,
                payload: record['payload'] ?? {},
                created_at: record['created_at'] ?? '',
              }),
              id:
                typeof record['step_number'] === 'number'
                  ? String(record['step_number'] as number)
                  : null,
            });
            if (frame) folded = applyRunFrame(folded, frame);
          }
        }
      } catch {
        // The stream replays from the cursor anyway; history is best-effort.
      }
      if (!mountedRef.current) return;
      // A terminal catch-up means there is nothing to subscribe to.
      if (
        folded.status === 'completed' ||
        folded.status === 'failed'
      ) {
        activeRunIdRef.current = null;
        setActiveRunId(null);
        return;
      }
      setRunStateBoth(folded.lastStepNumber > 0 ? folded : createInitialRunState());
      openStream(runId, folded.lastStepNumber);
    },
    [openStream, setRunStateBoth],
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

      // Re-subscribe after a reload when the newest run in this session is still live,
      // and ONLY surface pending approvals that belong to that active run.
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
        // 404 means the session has no runs yet — the normal empty state.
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
          // Queue is best-effort; live SSE frames still drive approval cards.
        }
      }

      if (!cancelled && mountedRef.current) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrapKey, ensureSession, loadMessages, resumeRun, setRunStateBoth, tokenKey]);

  const send = useCallback(
    (text: string) => {
      const content = text.trim();
      if (!content || sending || activeRunIdRef.current) return;
      lastPromptRef.current = content;
      setError(null);
      setSending(true);
      void (async () => {
        const target = await ensureSession();
        if (!target) {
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
        try {
          // Contract send endpoint: persists the user turn, echo returns.
          const echo = extractSingleMessage(
            await apiRequest<unknown>(
              `/chat/sessions/${target}/messages`,
              { method: 'POST', body: { content } },
            ),
          );
          if (mountedRef.current) {
            if (isApiChatMessage(echo)) {
              const [mapped] = toUiMessages([echo]);
              setMessages((current) =>
                current
                  ? current.map((message) =>
                      message.id === localId
                        ? {
                            ...message,
                            id: mapped?.id ?? localId,
                            sending: undefined,
                          }
                        : message,
                    )
                  : current,
              );
            } else {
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
          }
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
          finalizedRef.current = null;
          activeRunIdRef.current = run.id;
          if (mountedRef.current) {
            setActiveRunId(run.id);
            setRunStateBoth(createInitialRunState());
          } else {
            runStateRef.current = createInitialRunState();
          }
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
          if (mountedRef.current) setSending(false);
        }
      })();
    },
    [appendMessage, ensureSession, failWith, openStream, sending, setRunStateBoth],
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
    // Nothing loaded yet (or nothing ever sent): the banner Retry reloads
    // the thread instead of re-sending a prompt that was never sent.
    if (messagesRef.current === null) {
      reload();
      return;
    }
    const last = lastPromptRef.current;
    if (last) send(last);
    else reload();
  }, [reload, send, sending]);

  const clearError = useCallback(() => setError(null), []);

  const decideApproval = useCallback(
    (approvalId: string, decision: 'approved' | 'rejected') => {
      void (async () => {
        try {
          await apiRequest<unknown>(`/approvals/${approvalId}/decision`, {
            method: 'POST',
            body: { decision },
          });
        } catch (cause) {
          // A second decision answers 409: the card still shows decided.
          if (!(cause instanceof ApiError && cause.status === 409)) {
            failWith(cause);
            return;
          }
        }
        if (mountedRef.current) {
          setRunStateBoth(markApprovalDecided(runStateRef.current ?? createInitialRunState(), approvalId, decision));
        } else {
          runStateRef.current = markApprovalDecided(
            runStateRef.current ?? createInitialRunState(),
            approvalId,
            decision,
          );
        }
      })();
    },
    [failWith, setRunStateBoth],
  );

  const streaming =
    activeRunId !== null &&
    runState !== null &&
    (runState.status === 'streaming' || runState.status === 'awaiting_approval');

  let capsuleSummary: string | null = null;
  if (runState && runState.steps.length > 0) {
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
    capsuleSummary,
    error,
    send,
    retry,
    reload,
    clearError,
    decideApproval,
  };
}
