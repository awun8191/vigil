/**
 * Live tasks API + contract validators for the Tasks workspace.
 *
 * Source of truth: docs/mobile-rn-auth-and-endpoints.md §4 (Tasks group:
 * today list, task CRUD, run-now, send-to-chat, recommendations) and §5
 * (failure envelope `{code, message}`, config guard for `POST /runs`).
 *
 * Transport goes through `apiRequest` from the foundation, so the bearer
 * token and the 401 → session-store expiry flow stay untouched. Validators
 * below are strict about row identity (string id/title) but tolerant about
 * envelopes and probe-only extras, so live responses feed the UI instead
 * of failing the whole slice. Errors throw; the screen renders the error
 * card or banner with retry — never reshaped data, never fixture rows.
 */

import { apiRequest } from '@/lib/api';
import type { TaskSuggestion, Urgency, UserTask, VigilStatus, VigilTask } from './taskUtils';

/* ------------------------- wire shapes ------------------------- */

export interface WireTask {
  id: string;
  user_id: string;
  assignee: 'user' | 'vigil';
  title: string;
  notes: string | null;
  status: string;
  due_at: string | null;
  scheduled_at: string | null;
  recurrence_rule: string | null;
  instruction: string | null;
  approval_policy: string | null;
  last_run_id: string | null;
  next_run_at: string | null;
}

export interface WireRecommendation {
  id: string;
  user_id: string;
  assignee: 'user' | 'vigil';
  title: string;
  rationale: string | null;
  evidence_quote: string | null;
  source_kind: string;
  proposed_instruction: string | null;
  proposed_recurrence_rule: string | null;
  proposed_due_at: string | null;
  status: string;
}

export interface WireProbeItem {
  id: string;
  title: string;
  status: string;
  assignee: string | null;
  due_at: string | null;
  scheduled_at: string | null;
  next_run_at: string | null;
  recurrence_rule: string | null;
  approval_policy: string | null;
}

export interface WireProbe {
  status: 'ok' | 'unconfigured' | 'error';
  items: WireProbeItem[];
}

export interface ValidatedToday {
  for_you: WireProbe;
  for_vigil: WireProbe;
  blockers: WireProbe;
}

export interface SendToChatResult {
  session_id: string;
  message_id: string;
  run_id: string | null;
  summary: string;
}

/* ------------------------- small helpers ------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : null;
}

function devWarn(detail: string): void {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(`[tasks] ${detail}`);
  }
}

/** Exact server message from the `{code, message}` envelope, else fallback. */
export function serverMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const KNOWN_VIGIL_STATUSES = new Set([
  'pending',
  'in_progress',
  'awaiting_approval',
  'paused',
  'failed',
  'completed',
]);

/* ------------------------- validators ------------------------- */

function asWireTask(value: unknown, scope: string): WireTask {
  if (!isRecord(value)) throw new Error(`${scope}: task is not an object`);
  const id = asString(value.id);
  const title = asString(value.title);
  const status = asString(value.status);
  if (!id || !title || !status) {
    throw new Error(`${scope}: task needs string id/title/status`);
  }
  const assignee = value.assignee;
  if (assignee !== 'user' && assignee !== 'vigil') {
    throw new Error(`${scope}: task assignee is not user|vigil`);
  }
  return {
    id,
    user_id: asString(value.user_id) ?? '',
    assignee,
    title,
    notes: asNullableString(value.notes),
    status,
    due_at: asNullableString(value.due_at),
    scheduled_at: asNullableString(value.scheduled_at),
    recurrence_rule: asNullableString(value.recurrence_rule),
    instruction: asNullableString(value.instruction),
    approval_policy: asNullableString(value.approval_policy),
    last_run_id: asNullableString(value.last_run_id),
    next_run_at: asNullableString(value.next_run_at),
  };
}

function asProbeItem(value: unknown, scope: string): WireProbeItem {
  if (!isRecord(value)) throw new Error(`${scope}: probe item is not an object`);
  const id = asString(value.id);
  const title = asString(value.title);
  const status = asString(value.status);
  if (!id || !title || !status) {
    throw new Error(`${scope}: probe item needs string id/title/status`);
  }
  // Probe-only statuses (e.g. blockers `stale`) pass through untouched;
  // the UI maps unknown vigil statuses defensively via toVigilStatus.
  return {
    id,
    title,
    status,
    assignee: asNullableString(value.assignee),
    due_at: asNullableString(value.due_at),
    scheduled_at: asNullableString(value.scheduled_at),
    next_run_at: asNullableString(value.next_run_at),
    recurrence_rule: asNullableString(value.recurrence_rule),
    approval_policy: asNullableString(value.approval_policy),
  };
}

function asProbe(value: unknown, scope: string): WireProbe {
  if (!isRecord(value)) throw new Error(`${scope}: probe is not an object`);
  const status = value.status;
  if (status !== 'ok' && status !== 'unconfigured' && status !== 'error') {
    throw new Error(`${scope}: probe status is not ok|unconfigured|error`);
  }
  const rawItems = value.items ?? [];
  if (!Array.isArray(rawItems)) throw new Error(`${scope}: probe items is not an array`);
  return {
    status,
    items: rawItems.map((item, index) => asProbeItem(item, `${scope}.items[${index}]`)),
  };
}

function asWireRecommendation(value: unknown, scope: string): WireRecommendation {
  if (!isRecord(value)) throw new Error(`${scope}: recommendation is not an object`);
  const id = asString(value.id);
  const title = asString(value.title);
  // rationale / evidence_quote are nullable on the wire; the UI type
  // already carries TaskSuggestion.rationale/evidence as nullable.
  const rationale = asNullableString(value.rationale);
  const evidenceQuote = asNullableString(value.evidence_quote);
  if (!id || !title) {
    throw new Error(`${scope}: recommendation needs string id/title`);
  }
  const assignee = value.assignee;
  if (assignee !== 'user' && assignee !== 'vigil') {
    throw new Error(`${scope}: recommendation assignee is not user|vigil`);
  }
  return {
    id,
    user_id: asString(value.user_id) ?? '',
    assignee,
    title,
    rationale,
    evidence_quote: evidenceQuote,
    source_kind: asString(value.source_kind) ?? '',
    proposed_instruction: asNullableString(value.proposed_instruction),
    proposed_recurrence_rule: asNullableString(value.proposed_recurrence_rule),
    proposed_due_at: asNullableString(value.proposed_due_at),
    status: asString(value.status) ?? '',
  };
}

/* ------------------------- mapping to UI types ------------------------- */

/**
 * The tasks contract carries no urgency field, so rails fall back to a
 * deterministic client-side derivation (overdue/failed first). Documented
 * here instead of invented per item.
 */
export function deriveUrgency(status: string, dueAt: string | null): Urgency {
  if (status === 'failed') return 'critical';
  if (dueAt) {
    const target = new Date(dueAt).getTime();
    if (!Number.isNaN(target)) {
      if (target < Date.now()) return 'critical';
      if (target - Date.now() < 6 * 3_600_000) return 'high';
    }
  }
  if (status === 'in_progress' || status === 'awaiting_approval') return 'high';
  if (status === 'paused') return 'medium';
  if (dueAt) return 'medium';
  return 'low';
}

export function toVigilStatus(status: string): VigilStatus {
  if (KNOWN_VIGIL_STATUSES.has(status)) return status as VigilStatus;
  return 'paused';
}

function validPolicy(value: string | null): VigilTask['approval_policy'] {
  if (value === 'require_approval' || value === 'pre_approved' || value === 'none') return value;
  return null;
}

export function toUserTask(task: WireTask): UserTask {
  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    due_at: task.due_at,
    completed: task.status === 'completed',
    urgency: deriveUrgency(task.status, task.due_at),
  };
}

export function toVigilTask(task: WireTask): VigilTask {
  return {
    id: task.id,
    title: task.title,
    instruction: task.instruction ?? task.title,
    status: toVigilStatus(task.status),
    recurrence_rule: task.recurrence_rule,
    approval_policy: validPolicy(task.approval_policy),
    next_run_at: task.next_run_at,
    scheduled_at: task.scheduled_at,
    last_run_id: task.last_run_id,
    output: null,
    // Inventory §4.1 block 3 fallback copy for failed jobs (run
    // transcripts stream through the runs endpoints, owned elsewhere).
    failure:
      task.status === 'failed' ? 'Background execution failed. Click Run now to retry.' : null,
    urgency: deriveUrgency(task.status, task.next_run_at ?? task.scheduled_at),
  };
}

function probeItemToUserTask(item: WireProbeItem): UserTask {
  return {
    id: item.id,
    title: item.title,
    notes: null,
    due_at: item.due_at,
    completed: item.status === 'completed',
    urgency: deriveUrgency(item.status, item.due_at),
  };
}

function probeItemToVigilTask(item: WireProbeItem): VigilTask {
  return {
    id: item.id,
    title: item.title,
    instruction: item.title,
    status: toVigilStatus(item.status),
    recurrence_rule: item.recurrence_rule,
    approval_policy: validPolicy(item.approval_policy),
    next_run_at: item.next_run_at,
    scheduled_at: item.scheduled_at,
    last_run_id: null,
    output: null,
    failure:
      item.status === 'failed' ? 'Background execution failed. Click Run now to retry.' : null,
    urgency: deriveUrgency(item.status, item.next_run_at ?? item.scheduled_at),
  };
}

export function toSuggestion(rec: WireRecommendation): TaskSuggestion {
  return {
    id: rec.id,
    title: rec.title,
    rationale: rec.rationale,
    evidence: rec.evidence_quote,
    assignee: rec.assignee === 'vigil' ? 'vigil' : 'you',
  };
}

/**
 * Today probes are the primary source for which tasks show today; the full
 * lists enrich them with detail (notes/instruction/run ids). Completed
 * tasks live outside the For You probe, so they always merge from the list.
 */
export function buildUserRows(today: ValidatedToday | null, list: WireTask[]): UserTask[] {
  const mine = list.filter((task) => task.assignee === 'user');
  if (!today) return mine.map(toUserTask);
  const byId = new Map(mine.map((task) => [task.id, task]));
  const rows: UserTask[] = [];
  for (const item of today.for_you.items) {
    const full = byId.get(item.id);
    if (full) {
      rows.push(toUserTask(full));
      byId.delete(item.id);
    } else {
      rows.push(probeItemToUserTask(item));
    }
  }
  for (const rest of byId.values()) rows.push(toUserTask(rest));
  return rows;
}

export function buildVigilRows(today: ValidatedToday | null, list: WireTask[]): VigilTask[] {
  const mine = list.filter((task) => task.assignee === 'vigil');
  if (!today) return mine.map(toVigilTask);
  const byId = new Map(mine.map((task) => [task.id, task]));
  const rows: VigilTask[] = [];
  for (const item of today.for_vigil.items) {
    const full = byId.get(item.id);
    if (full) {
      rows.push(toVigilTask(full));
      byId.delete(item.id);
    } else {
      rows.push(probeItemToVigilTask(item));
    }
  }
  for (const rest of byId.values()) rows.push(toVigilTask(rest));
  return rows;
}

/* ------------------------- fetchers ------------------------- */

/**
 * Live shape correction: `GET /tasks` and `GET /tasks/recommendations`
 * return bare arrays, but sibling endpoints (`/cards`, `/widgets`) wrap
 * rows in `{items, ...}` — accept either, never reshape the rows.
 */
function extractWireArray(raw: unknown, scope: string): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (isRecord(raw)) {
    for (const key of ['items', 'tasks', 'recommendations']) {
      if (Array.isArray(raw[key])) return raw[key] as unknown[];
    }
  }
  const detail = `${scope}: expected an array`;
  devWarn(detail);
  throw new Error(detail);
}

export async function fetchTaskList(assignee: 'user' | 'vigil'): Promise<WireTask[]> {
  const raw = await apiRequest<unknown>('/tasks', { query: { assignee, limit: 100 } });
  let rows: unknown[];
  try {
    rows = extractWireArray(raw, `tasks/list (assignee=${assignee})`);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
  try {
    return rows.map((item, index) => asWireTask(item, `tasks/list[${index}]`));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    devWarn(detail);
    throw error instanceof Error ? error : new Error(detail);
  }
}

export async function fetchToday(): Promise<ValidatedToday> {
  const raw = await apiRequest<unknown>('/tasks/today');
  try {
    if (!isRecord(raw)) throw new Error('tasks/today: expected an object');
    // `blockers` is absent on some deployments; default it instead of
    // failing the whole workspace (the UI renders no blockers pane).
    const blockersRaw = raw.blockers;
    return {
      for_you: asProbe(raw.for_you, 'tasks/today.for_you'),
      for_vigil: asProbe(raw.for_vigil, 'tasks/today.for_vigil'),
      blockers:
        blockersRaw === undefined || blockersRaw === null
          ? { status: 'unconfigured' as const, items: [] }
          : asProbe(blockersRaw, 'tasks/today.blockers'),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    devWarn(detail);
    throw error instanceof Error ? error : new Error(detail);
  }
}

export async function fetchRecommendations(): Promise<WireRecommendation[]> {
  const raw = await apiRequest<unknown>('/tasks/recommendations', {
    query: { status: 'pending', limit: 20 },
  });
  let rows: unknown[];
  try {
    rows = extractWireArray(raw, 'tasks/recommendations');
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
  try {
    return rows.map((item, index) => asWireRecommendation(item, `tasks/recommendations[${index}]`));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    devWarn(detail);
    throw error instanceof Error ? error : new Error(detail);
  }
}

export function runRecommendations(): Promise<unknown> {
  return apiRequest<unknown>('/tasks/recommendations/run', {
    method: 'POST',
    query: { force: true },
  });
}

export function acceptRecommendation(recId: string, assignee: 'user' | 'vigil'): Promise<unknown> {
  return apiRequest<unknown>(`/tasks/recommendations/${encodeURIComponent(recId)}/accept`, {
    method: 'POST',
    body: assignee === 'vigil' ? { assignee, run_now: false } : { assignee },
  });
}

export function dismissRecommendation(recId: string): Promise<unknown> {
  return apiRequest<unknown>(`/tasks/recommendations/${encodeURIComponent(recId)}/dismiss`, {
    method: 'POST',
  });
}

export function createTask(body: Record<string, string | null>): Promise<unknown> {
  return apiRequest<unknown>('/tasks', { method: 'POST', body });
}

export function updateTask(taskId: string, body: Record<string, string | null>): Promise<unknown> {
  return apiRequest<unknown>(`/tasks/${encodeURIComponent(taskId)}`, { method: 'PATCH', body });
}

export function deleteTask(taskId: string): Promise<unknown> {
  return apiRequest<unknown>(`/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
}

export function runTaskNow(taskId: string): Promise<unknown> {
  return apiRequest<unknown>(`/tasks/${encodeURIComponent(taskId)}/run-now`, { method: 'POST' });
}

export function cancelRun(runId: string): Promise<unknown> {
  return apiRequest<unknown>(`/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
}

export async function sendTaskToChat(taskId: string): Promise<SendToChatResult> {
  const raw = await apiRequest<unknown>(`/tasks/${encodeURIComponent(taskId)}/send-to-chat`, {
    method: 'POST',
  });
  if (!isRecord(raw)) throw new Error('tasks/send-to-chat: expected an object');
  const sessionId = asString(raw.session_id);
  const messageId = asString(raw.message_id);
  const summary = asString(raw.summary);
  if (!sessionId || !messageId || !summary) {
    throw new Error('tasks/send-to-chat: needs string session_id/message_id/summary');
  }
  return {
    session_id: sessionId,
    message_id: messageId,
    run_id: asNullableString(raw.run_id),
    summary,
  };
}

/**
 * Config guard (contract §5): `POST /runs` requires `config_id`, resolved
 * via `GET /runs/configs/default`. No tasks-screen mutation sends a
 * config_id today — verified against `backend/src/modules/tasks/router.py`
 * (run-now, accept with run_now, send-to-chat and CRUD take no config) —
 * so this is the preflight helper for any future run-triggering call that
 * needs one. Exact server errors propagate to the caller untouched.
 */
export async function fetchDefaultRunConfig(): Promise<{ id: string }> {
  const raw = await apiRequest<unknown>('/runs/configs/default');
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) {
    throw new Error('runs/configs/default: expected an object with a string id');
  }
  return { id: raw.id };
}
