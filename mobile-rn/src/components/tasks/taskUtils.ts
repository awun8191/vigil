/**
 * Typed fixtures + web-faithful helpers for the Tasks workspace.
 *
 * Source: docs/mobile-rn-ui-inventory/shell.md §4.1 (TasksWorkspaceView),
 * §5.2 (RecommendationRow), §11 (tokens), web/src/lib/format.ts
 * (relativeTime), web/src/styles/tokens.css (urgency tokens).
 *
 * TODO(api): replace the FIXTURE_* constants below with the react-query
 * tasks endpoints. No network code in this task.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

import type { ThemeName, ThemeTokens } from '@/theme/tokens';

export type Urgency = 'critical' | 'high' | 'medium' | 'low';
export type VigilStatus =
  | 'pending'
  | 'in_progress'
  | 'awaiting_approval'
  | 'paused'
  | 'failed'
  | 'completed'
  | 'idle';

export interface UserTask {
  id: string;
  title: string;
  notes: string | null;
  due_at: string | null;
  completed: boolean;
  urgency: Urgency;
}

export interface VigilTask {
  id: string;
  title: string;
  instruction: string;
  status: VigilStatus;
  recurrence_rule: string | null;
  approval_policy: 'require_approval' | 'pre_approved' | 'none' | null;
  next_run_at: string | null;
  scheduled_at: string | null;
  last_run_id: string | null;
  output: string | null;
  failure: string | null;
  urgency: Urgency;
}

export interface TaskSuggestion {
  id: string;
  title: string;
  rationale: string | null;
  evidence: string | null;
  assignee: 'you' | 'vigil';
}

const HOUR = 3_600_000;
const isoOffset = (ms: number): string => new Date(Date.now() + ms).toISOString();

/** TODO(api): GET /tasks (personal). Offsets keep relative-time copy live. */
export const FIXTURE_USER_TASKS: UserTask[] = [
  {
    id: 'user-1',
    title: 'Reply to Sarah about the Q4 budget',
    notes: 'She asked for the revised line items before end of day.',
    due_at: isoOffset(2 * HOUR),
    completed: false,
    urgency: 'high',
  },
  {
    id: 'user-2',
    title: 'Book the dentist appointment',
    notes: null,
    due_at: isoOffset(-40 * 60_000),
    completed: false,
    urgency: 'critical',
  },
  {
    id: 'user-3',
    title: 'File the hosting receipt',
    notes: 'Same provider as the last three years.',
    due_at: null,
    completed: true,
    urgency: 'low',
  },
];

/** TODO(api): GET /tasks (autonomous / Vigil). */
export const FIXTURE_VIGIL_TASKS: VigilTask[] = [
  {
    id: 'vigil-1',
    title: 'Draft Weekly Inbox Summary',
    instruction: 'Summarise unread threads from the last 7 days into a short briefing.',
    status: 'in_progress',
    recurrence_rule: '0 8 * * 1-5',
    approval_policy: 'require_approval',
    next_run_at: isoOffset(3 * HOUR),
    scheduled_at: isoOffset(-HOUR),
    last_run_id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    output: null,
    failure: null,
    urgency: 'medium',
  },
  {
    id: 'vigil-2',
    title: 'Monitor invoice renewals',
    instruction: 'Watch for the charges coming quietly and flag anything over $50.',
    status: 'awaiting_approval',
    recurrence_rule: null,
    approval_policy: 'require_approval',
    next_run_at: null,
    scheduled_at: isoOffset(-2 * HOUR),
    last_run_id: 'b2c3d4e5f60718293a4b5c6d7e8f90a1',
    output: null,
    failure: null,
    urgency: 'high',
  },
  {
    id: 'vigil-3',
    title: 'Nightly calendar triage',
    instruction: 'Declined meetings that matter, double bookings, and gaps to protect.',
    status: 'failed',
    recurrence_rule: '0 22 * * *',
    approval_policy: 'pre_approved',
    next_run_at: null,
    scheduled_at: isoOffset(-5 * HOUR),
    last_run_id: null,
    output: null,
    failure: 'Background execution failed. Click Run now to retry.',
    urgency: 'critical',
  },
  {
    id: 'vigil-4',
    title: 'Summarise open work',
    instruction: 'List open threads and blockers every morning.',
    status: 'completed',
    recurrence_rule: '0 7 * * *',
    approval_policy: 'none',
    next_run_at: isoOffset(20 * HOUR),
    scheduled_at: isoOffset(-26 * HOUR),
    last_run_id: 'c3d4e5f60718293a4b5c6d7e8f90a1b2',
    output: '3 threads open, 1 blocked on approval.',
    failure: null,
    urgency: 'low',
  },
];

/** TODO(api): GET /tasks/recommendations. */
export const FIXTURE_SUGGESTIONS: TaskSuggestion[] = [
  {
    id: 'sug-1',
    title: 'Prep notes for the design sync',
    rationale: 'Evidence-backed: the design sync starts soon and prep notes are missing.',
    evidence: 'Calendar shows a sync in 30 minutes with no prep attached.',
    assignee: 'you',
  },
  {
    id: 'sug-2',
    title: 'Watch the hosting renewal price',
    rationale: 'Evidence-backed: hosting renews on Friday and the price changed last year.',
    evidence: 'Same provider as the last three years; last invoice was 12% higher.',
    assignee: 'vigil',
  },
];

/** Port of web/src/lib/format.ts `formatTimestamp` (Due/Next lines). */
export function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Unscheduled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unscheduled';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Port of web/src/lib/format.ts `relativeTime`:
 * `in 2h`, `overdue 40m`, `in 3d`. Short, calm, no exclamation.
 */
export function relativeTime(iso: string | null, now: number = Date.now()): string {
  if (!iso) return '';
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return '';

  const deltaMs = target - now;
  const overdue = deltaMs < 0;
  const abs = Math.abs(deltaMs);

  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  let magnitude: string;
  if (abs < minute) {
    magnitude = 'now';
  } else if (abs < hour) {
    magnitude = `${Math.round(abs / minute)}m`;
  } else if (abs < day) {
    magnitude = `${Math.round(abs / hour)}h`;
  } else if (abs < 7 * day) {
    magnitude = `${Math.round(abs / day)}d`;
  } else {
    return new Date(target).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  if (magnitude === 'now') return overdue ? 'just now' : 'in a moment';
  return overdue ? `overdue ${magnitude}` : `in ${magnitude}`;
}

/** Port of TasksWorkspaceView `deriveTaskVerb`. */
export function deriveTaskVerb(task: Pick<VigilTask, 'status' | 'title' | 'instruction'>): string {
  if (task.status === 'in_progress') return 'Running';
  if (task.status === 'awaiting_approval') return 'Review';
  if (task.status === 'paused') return 'Paused';
  if (task.status === 'failed') return 'Retry';
  const text = `${task.title} ${task.instruction ?? ''}`;
  const known: readonly { verb: string; re: RegExp }[] = [
    { verb: 'Draft', re: /\b(draft|write|compose)\b/i },
    { verb: 'Send', re: /\b(send|email|reply|notify|message)\b/i },
    { verb: 'Review', re: /\b(review|audit|inspect|check|monitor|triage)\b/i },
    { verb: 'Plan', re: /\b(plan|schedule|organize|prepare|outline)\b/i },
    { verb: 'Book', re: /\b(book|reserve|rsvp)\b/i },
  ];
  for (const entry of known) {
    if (entry.re.test(text)) return entry.verb;
  }
  return 'Run';
}

const URGENCY_FALLBACK: Record<Urgency, Record<ThemeName, string>> = {
  // tokens.css: critical/high are #E5532D in both themes;
  // medium/low swap between themes.
  critical: { dark: '#E5532D', light: '#E5532D' },
  high: { dark: '#E5532D', light: '#E5532D' },
  medium: { dark: '#9CA6BA', light: '#646E7D' },
  low: { dark: '#646E7D', light: '#9CA6BA' },
};

/** 3px left urgency rail colour (NotificationCard pattern, tokens.css values). */
export function urgencyRailColor(theme: ThemeName, urgency: Urgency): string {
  return URGENCY_FALLBACK[urgency][theme];
}

/** For Vigil status dots: emerald / vermilion / amber / muted (shell.md §4.1). */
export function vigilDotColor(colors: ThemeTokens, status: VigilStatus): string {
  if (status === 'completed') return colors['signal-emerald'];
  if (status === 'failed') return colors['signal-vermilion'];
  if (status === 'in_progress' || status === 'awaiting_approval') return colors['signal-amber'];
  return colors['text-muted'];
}

export function isVigilLive(status: VigilStatus): boolean {
  return status === 'in_progress' || status === 'awaiting_approval';
}

/** Reduced-motion flag (parity §1.6: web clamps all animation under prefers-reduced-motion). */
export function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted) setReduced(value);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return reduced;
}
