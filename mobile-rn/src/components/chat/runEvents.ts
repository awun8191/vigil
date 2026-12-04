/**
 * Pure run-event parsing for the Chat screen — no React, no network.
 *
 * Consumes frames from `GET /runs/{run_id}/events` (see
 * backend/src/modules/runs/stream.py): the SSE `id` is the step number,
 * `event` is the step `event_type`, and `data` is JSON
 * `{run_id, step_number, event_type, payload, created_at}`.
 * Streamed subset per the contract: `run_completed`, `run_result`,
 * `approval_required`, `run_failed`, `run_paused`, `thought`.
 * `message_delta` is folded defensively (the loop records it; older
 * deployments stream it) so incremental assistant text still renders.
 *
 * Node-testable: compile this file alone with tsc and assert over
 * `parseRunFrame` / `applyRunFrame` / `toUiMessages`.
 */

import type { CapsuleStep, ChatMessage } from './fixtures';

/** One SSE frame as delivered by `src/lib/sse.ts` (`parseSseBuffer`). */
export interface RunSseFrame {
  event: string;
  data: string;
  id: string | null;
}

/** Decoded `data` payload of a run-event frame. */
export interface RunStepFrame {
  run_id: string;
  step_number: number;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

/** Approval surfaced to `InlineApprovalCard` while the run is live. */
export interface LiveApproval {
  approvalId: string;
  tool: string;
  args: string;
  decided: 'pending' | 'approved' | 'rejected';
  submittedAnswers?: Record<string, unknown>;
}

export type ChatRunStatus =
  | 'streaming'
  | 'completed'
  | 'failed'
  | 'paused'
  | 'awaiting_approval';

/** Folded UI state for one active run. */
export interface ChatRunState {
  status: ChatRunStatus;
  /** Incremental assistant text (message deltas + result frames). */
  streamedText: string;
  /** Final reply text (run_completed content). */
  finalContent: string;
  steps: CapsuleStep[];
  approvals: LiveApproval[];
  failureMessage: string | null;
  /** Machine code from the `run_failed` payload (e.g. `budget_exceeded`). */
  failureCode: string | null;
  lastStepNumber: number;
}

export function createInitialRunState(): ChatRunState {
  return {
    status: 'streaming',
    streamedText: '',
    finalContent: '',
    steps: [],
    approvals: [],
    failureMessage: null,
    failureCode: null,
    lastStepNumber: 0,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Decode one SSE frame. The SSE event name wins for the terminal frames
 * (web parity: `queries/runs.ts` overrides `payload.event_type` with the
 * SSE `event` for `run_completed` / `run_failed`). Returns null when the
 * frame carries no JSON data.
 */
export function parseRunFrame(frame: RunSseFrame): RunStepFrame | null {
  let data: unknown;
  try {
    data = JSON.parse(frame.data) as unknown;
  } catch {
    return null;
  }
  const record = asRecord(data);
  const payload = asRecord(record['payload']);
  const eventType =
    frame.event === 'run_completed' || frame.event === 'run_failed'
      ? frame.event
      : asText(record['event_type']) ?? (frame.event || 'message');
  const stepNumber =
    typeof record['step_number'] === 'number'
      ? (record['step_number'] as number)
      : frame.id !== null && /^-?\d+$/.test(frame.id)
        ? Number(frame.id)
        : 0;
  return {
    run_id: asText(record['run_id']) ?? '',
    step_number: stepNumber,
    event_type: eventType,
    payload,
    created_at: asText(record['created_at']) ?? '',
  };
}

function stepTitleForThought(payload: Record<string, unknown>): string {
  const content = asText(payload['content']) ?? asText(payload['delta']);
  if (content) return content.length > 140 ? `${content.slice(0, 140)}…` : content;
  const stage = asText(payload['stage']);
  if (stage) return stage.replace(/_/g, ' ');
  return 'Thinking...';
}

function kindForTool(toolName: string): CapsuleStep['kind'] {
  const name = toolName.toLowerCase();
  if (/(^|_)(bash|shell|exec|terminal|command)(_|$)/.test(name)) return 'bash';
  if (/search|fetch|web|exa|browse|http|url/.test(name)) return 'web';
  return 'thought';
}

function labelForTool(toolName: string): string {
  return toolName.replace(/_/g, ' ');
}

function markRunningOk(steps: CapsuleStep[]): CapsuleStep[] {
  return steps.map((step) =>
    step.state === 'running' || step.state === 'pending'
      ? { ...step, state: 'ok' as const }
      : step,
  );
}

function markRunningError(steps: CapsuleStep[]): CapsuleStep[] {
  return steps.map((step) =>
    step.state === 'running' || step.state === 'pending'
      ? { ...step, state: 'error' as const }
      : step,
  );
}

/**
 * Fold one decoded frame into the run UI state. Unknown event types are
 * ignored so a backend adding steps never breaks the feed.
 */
export function applyRunFrame(
  state: ChatRunState,
  frame: RunStepFrame,
): ChatRunState {
  const lastStepNumber = Math.max(state.lastStepNumber, frame.step_number);
  const base = { ...state, lastStepNumber };
  const payload = frame.payload;

  switch (frame.event_type) {
    case 'message_delta': {
      const delta = asText(payload['delta']);
      if (delta === null) return base;
      return { ...base, streamedText: state.streamedText + delta };
    }
    case 'thought': {
      const step: CapsuleStep = {
        id: `step-${frame.step_number}`,
        kind: 'thought',
        state: 'running',
        title: stepTitleForThought(payload),
      };
      return { ...base, steps: [...state.steps, step] };
    }
    case 'tool_call': {
      const tool =
        asText(payload['tool_name']) ??
        asText(payload['name']) ??
        'tool';
      const detail =
        asText(payload['command']) ??
        (payload['arguments'] !== undefined
          ? JSON.stringify(payload['arguments'])
          : undefined);
      const step: CapsuleStep = {
        id: `step-${frame.step_number}`,
        kind: kindForTool(tool),
        state: 'running',
        title:
          kindForTool(tool) === 'bash' && detail
            ? `$ ${detail.slice(0, 42)}${detail.length >= 42 ? '…' : ''}`
            : `Running ${labelForTool(tool)}...`,
        ...(detail !== undefined ? { detail } : {}),
      };
      return { ...base, steps: [...state.steps, step] };
    }
    case 'tool_result': {
      const output =
        asText(payload['output']) ??
        asText(payload['result']) ??
        asText(payload['content']);
      const steps = [...state.steps];
      for (let i = steps.length - 1; i >= 0; i -= 1) {
        const current = steps[i];
        if (current && current.state === 'running') {
          steps[i] = {
            ...current,
            state: 'ok',
            ...(output !== null ? { output } : {}),
          };
          break;
        }
      }
      if (state.streamedText.length === 0 && output !== null) {
        return { ...base, steps };
      }
      return { ...base, steps };
    }
    case 'approval_required': {
      const approvalId = asText(payload['approval_id']);
      const tool = asText(payload['tool_name']) ?? 'action_execution';
      const args =
        payload['arguments'] !== undefined
          ? JSON.stringify(payload['arguments'], null, 2)
          : '';
      const approvals =
        approvalId !== null &&
        !state.approvals.some((a) => a.approvalId === approvalId)
          ? [
              ...state.approvals,
              { approvalId, tool, args, decided: 'pending' as const },
            ]
          : state.approvals;
      const step: CapsuleStep = {
        id: `step-${frame.step_number}`,
        kind: kindForTool(tool),
        state: 'pending',
        title: `Waiting on approval: ${labelForTool(tool)}`,
      };
      return { ...base, status: 'awaiting_approval', approvals, steps: [...state.steps, step] };
    }
    case 'run_result': {
      // No documented payload shape; carry string content defensively.
      const content = asText(payload['content']);
      if (content === null) return base;
      return { ...base, streamedText: state.streamedText + content };
    }
    case 'run_completed': {
      const content = asText(payload['content']) ?? state.streamedText;
      return {
        ...base,
        status: 'completed',
        finalContent: content,
        streamedText: state.streamedText,
        steps: markRunningOk(state.steps),
      };
    }
    case 'run_failed': {
      const code = asText(payload['code']);
      const message =
        asText(payload['message']) ??
        asText(payload['reason']) ??
        asText(payload['error']) ??
        'The run failed.';
      // Budget trips read as a stop, not a crash: match the machine code so
      // copy stays stable while the diagnostic micros message stays server-side.
      if (code === 'budget_exceeded') {
        return {
          ...base,
          status: 'failed',
          failureCode: code,
          failureMessage: 'Stopped: this run hit its cost cap. Retry starts a fresh run.',
          steps: markRunningError(state.steps),
        };
      }
      return {
        ...base,
        status: 'failed',
        failureCode: code,
        failureMessage: message,
        steps: markRunningError(state.steps),
      };
    }
    case 'run_paused': {
      return { ...base, status: 'paused', steps: markRunningOk(state.steps) };
    }
    default:
      return base;
  }
}

/** Mark a decided approval and resume run status once all pending prompts are answered. */
export function markApprovalDecided(
  state: ChatRunState,
  approvalId: string,
  decision: 'approved' | 'rejected',
  submittedAnswers?: Record<string, unknown>,
): ChatRunState {
  const target = state.approvals.find((a) => a.approvalId === approvalId);
  const approvals = state.approvals.map((approval) =>
    approval.approvalId === approvalId
      ? {
          ...approval,
          decided: decision,
          ...(submittedAnswers ? { submittedAnswers } : {}),
        }
      : approval,
  );
  const stillWaiting = approvals.some((a) => a.decided === 'pending');
  const isAsk = target?.tool === 'ask_user';
  const resolvedTitle = isAsk
    ? decision === 'approved'
      ? 'Answered question'
      : 'Skipped question'
    : decision === 'approved'
      ? `Approved: ${labelForTool(target?.tool ?? 'action')}`
      : `Rejected: ${labelForTool(target?.tool ?? 'action')}`;

  let updatedPendingStep = false;
  const steps = state.steps.map((step) => {
    if (!updatedPendingStep && step.state === 'pending') {
      updatedPendingStep = true;
      return { ...step, state: 'ok' as const, title: resolvedTitle };
    }
    return step;
  });

  return {
    ...state,
    status:
      !stillWaiting && state.status === 'awaiting_approval'
        ? 'streaming'
        : state.status,
    approvals,
    steps,
  };
}

/** Wire shape of `GET /chat/sessions/{id}/messages` rows. */
export interface ApiChatMessage {
  id: string;
  session_id: string;
  role: string;
  content: string;
  created_at: string;
  run_id?: string | null;
}

export function isApiChatMessage(value: unknown): value is ApiChatMessage {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record['id'] === 'string' &&
    typeof record['session_id'] === 'string' &&
    typeof record['role'] === 'string' &&
    typeof record['content'] === 'string' &&
    typeof record['created_at'] === 'string'
  );
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Map history rows to UI messages. System rows have no bubble and are
 * skipped; unknown roles fall back to the assistant bubble rather than
 * dropping the turn.
 */
export function toUiMessages(rows: ApiChatMessage[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const row of rows) {
    if (row.role === 'system') continue;
    messages.push({
      id: row.id,
      role: row.role === 'user' ? 'user' : 'assistant',
      day: formatDay(row.created_at),
      text: row.content,
      time: formatTime(row.created_at),
      createdAt: row.created_at,
    });
  }
  return messages;
}
