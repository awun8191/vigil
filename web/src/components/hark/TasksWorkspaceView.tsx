import { useRef, useState, type ReactNode, type TouchEvent } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  MessageSquarePlus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import { FormField } from '@/components/ui/FormField';
import { RecommendationRow } from './RecommendationRow';
import { ThinkingCapsule } from '@/components/chat/ThinkingCapsule';
import {
  useCancelRun,
  usePauseRun,
  useResumeRun,
  useRun,
  useRunMessages,
  useSteerRun,
} from '@/queries/runs';
import {
  useAcceptTaskRecommendation,
  useCreateTask,
  useDeleteTask,
  useDismissTaskRecommendation,
  useRunTaskNow,
  useRunTaskRecommender,
  useSendTaskToChat,
  useTaskRecommendations,
  useTasks,
  useUpdateTask,
} from '@/queries/tasks';
import type { TaskApprovalPolicy, TaskItem } from '@/types';

interface Props {
  onSwitchToChat?: () => void;
}

type MobileFilter = 'all' | 'user' | 'vigil' | 'done';

const squircleSelect =
  'squircle-control h-7 border border-[var(--border)] bg-transparent px-2 text-[11.5px] text-[var(--text-muted)] outline-none hover:border-[var(--border-strong)] hover:text-[var(--text)]';

const squircleHeaderBtn =
  'squircle-control inline-flex h-8 items-center gap-1.5 border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-45';

function formatTimestamp(iso: string | null): string {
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

function formatCompactDue(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfTarget - startOfToday) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString(undefined, { weekday: 'short' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function conciseLine(text: string | null | undefined, max = 56): string | null {
  const cleaned = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

/** Concentric target circle used in the swipe-right Agent reveal and desktop delegate buttons. */
function AgentTargetIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="10" cy="10" r="3" fill="currentColor" />
    </svg>
  );
}

/** Leading status circle matching the mobile reference: empty ring, spinning agent ring, amber Needs you, or filled check. */
function TaskStatusGlyph({
  task,
  delegating = false,
  onToggle,
}: {
  task: TaskItem;
  delegating?: boolean;
  onToggle?: () => void;
}) {
  const isAgent = task.assignee === 'vigil' || delegating;
  const done = task.status === 'completed';
  const running = task.status === 'in_progress' || delegating;
  const needsYou = task.status === 'awaiting_approval';
  const failed = task.status === 'failed';

  let glyph: ReactNode;
  if (done) {
    glyph = (
      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--text)] text-[var(--surface-solid)]">
        <Check size={13} strokeWidth={2.8} />
      </span>
    );
  } else if (needsYou) {
    glyph = (
      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.75px] border-[var(--signal-amber)]">
        <span className="h-2 w-2 rounded-full bg-[var(--signal-amber)]" />
      </span>
    );
  } else if (running) {
    glyph = (
      <span className="relative flex h-[22px] w-[22px] items-center justify-center">
        <span className="absolute inset-0 animate-spin rounded-full border-[1.75px] border-[var(--border-strong)] border-t-[var(--text)]" />
        <span className="h-2 w-2 rounded-full bg-[var(--text)]" />
      </span>
    );
  } else if (failed) {
    glyph = (
      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.75px] border-[var(--signal-vermilion)]">
        <span className="h-2 w-2 rounded-full bg-[var(--signal-vermilion)]" />
      </span>
    );
  } else if (isAgent) {
    glyph = (
      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] border-[var(--border-strong)] text-[var(--text-muted)]">
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
    );
  } else {
    glyph = (
      <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] border-[var(--border-strong)] transition-colors hover:border-[var(--text)]" />
    );
  }

  if (onToggle && !isAgent) {
    return (
      <button
        type="button"
        aria-label={done ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        className="flex h-8 w-8 -ml-1.5 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90"
      >
        {glyph}
      </button>
    );
  }

  return <span className="flex h-8 w-8 -ml-1.5 shrink-0 items-center justify-center">{glyph}</span>;
}

/** Concise status subtext shown directly beneath each task title. */
function TaskSubtext({ task, delegating = false }: { task: TaskItem; delegating?: boolean }) {
  if (delegating || (task.assignee === 'vigil' && task.status === 'in_progress')) {
    const detail = conciseLine(task.instruction || task.notes);
    return (
      <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">
        {detail ? `Working · ${detail}` : 'Working on this now…'}
      </p>
    );
  }

  if (task.status === 'awaiting_approval') {
    const detail = conciseLine(task.notes || task.instruction);
    return (
      <p className="mt-0.5 truncate text-[12.5px] font-medium text-[var(--signal-amber)]">
        Needs you{detail ? ` · ${detail}` : ''}
      </p>
    );
  }

  if (task.status === 'failed') {
    return (
      <p className="mt-0.5 truncate text-[12.5px] text-[var(--signal-vermilion)]">
        Stopped · tap to retry
      </p>
    );
  }

  if (task.status === 'paused') {
    return <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">Paused</p>;
  }

  if (task.status === 'completed' && task.assignee === 'vigil') {
    const detail = conciseLine(task.notes || task.done_criteria);
    return (
      <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">
        <strong className="font-semibold text-[var(--text-secondary)]">Done</strong>
        {detail ? ` · ${detail}` : ''}
      </p>
    );
  }

  const due = formatCompactDue(task.due_at);
  const note = conciseLine(task.notes);
  if (due && note) {
    return (
      <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">
        {due} · {note}
      </p>
    );
  }
  if (due || note) {
    return <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">{due ?? note}</p>;
  }
  if (task.assignee === 'vigil' && task.recurrence_rule) {
    return (
      <p className="mt-0.5 truncate text-[12.5px] text-[var(--text-muted)]">
        Scheduled · {task.recurrence_rule}
      </p>
    );
  }
  return null;
}

const SWIPE_SNAP = 88;
const SWIPE_TRIGGER = 84;

/** Touch swipe-right row: reveals the white `Agent` card on the left and delegates on release or tap. */
function MobileSwipeTaskRow({
  task,
  canDelegate,
  delegating,
  onToggleUser,
  onDelegate,
  onPress,
}: {
  task: TaskItem;
  canDelegate: boolean;
  delegating: boolean;
  onToggleUser: () => void;
  onDelegate: () => void;
  onPress: () => void;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    baseOffset: number;
    lock: 'none' | 'horizontal' | 'vertical';
  } | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!canDelegate || e.touches.length !== 1) return;
    const touch = e.touches[0]!;
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      baseOffset: offsetX,
      lock: 'none',
    };
    setDragging(true);
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || !canDelegate || e.touches.length !== 1) return;
    const touch = e.touches[0]!;
    const dx = touch.clientX - g.startX;
    const dy = touch.clientY - g.startY;

    if (g.lock === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.lock = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical';
    }
    if (g.lock !== 'horizontal') return;

    const raw = g.baseOffset + dx;
    const clamped = raw <= 0 ? 0 : raw <= 96 ? raw : 96 + (raw - 96) * 0.25;
    setOffsetX(Math.min(120, clamped));
  };

  const finishSwipe = () => {
    const g = gestureRef.current;
    gestureRef.current = null;
    setDragging(false);
    if (!g || g.lock !== 'horizontal') return;

    if (offsetX >= SWIPE_TRIGGER) {
      setOffsetX(0);
      onDelegate();
    } else if (offsetX >= 42) {
      setOffsetX(SWIPE_SNAP);
    } else {
      setOffsetX(0);
    }
  };

  const done = task.status === 'completed';

  return (
    <div className="relative overflow-hidden">
      {canDelegate ? (
        <button
          type="button"
          onClick={() => {
            setOffsetX(0);
            onDelegate();
          }}
          aria-label={`Delegate ${task.title} to Agent`}
          style={{
            width: Math.max(SWIPE_SNAP, offsetX),
            opacity: offsetX > 4 ? 1 : 0,
            pointerEvents: offsetX > 12 ? 'auto' : 'none',
          }}
          className="absolute inset-y-0 left-0 flex flex-col items-center justify-center gap-1 rounded-[16px] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] transition-opacity"
        >
          <AgentTargetIcon size={18} />
          <span className="text-[11.5px] font-semibold tracking-[-0.01em]">Agent</span>
        </button>
      ) : null}

      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={finishSwipe}
        onTouchCancel={finishSwipe}
        onClick={() => {
          if (offsetX > 0) {
            setOffsetX(0);
            return;
          }
          onPress();
        }}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: dragging ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="relative flex cursor-pointer items-center gap-3.5 bg-[var(--bg)] py-3.5 pl-1 pr-2 touch-pan-y select-none"
      >
        <TaskStatusGlyph
          task={task}
          delegating={delegating}
          onToggle={task.assignee === 'user' ? onToggleUser : undefined}
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-[15px] font-medium tracking-[-0.01em] ${
              done ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'
            }`}
          >
            {task.title}
          </p>
          <TaskSubtext task={task} delegating={delegating} />
        </div>
      </div>
    </div>
  );
}

function VigilTaskInspector({
  task,
  onSwitchToChat,
  onPauseToggle,
  onStop,
  onRunNow,
  isTriggering,
  triggerError,
  onDelete,
}: {
  task: TaskItem;
  onSwitchToChat?: () => void;
  onPauseToggle: (task: TaskItem) => void;
  onStop: (task: TaskItem) => void;
  onRunNow: (task: TaskItem) => void;
  isTriggering?: boolean;
  triggerError?: string | null;
  onDelete: (task: TaskItem) => void;
}) {
  const isTaskActive = task.status === 'in_progress' || task.status === 'awaiting_approval';
  const runSub = useRun(task.last_run_id);
  const effectiveRunStatus = runSub.run?.status ?? task.status;
  const isRunLive =
    isTaskActive ||
    effectiveRunStatus === 'queued' ||
    effectiveRunStatus === 'running' ||
    effectiveRunStatus === 'awaiting_approval';
  const runMessagesQuery = useRunMessages(task.last_run_id, isRunLive);
  const steerRun = useSteerRun();
  const sendToChat = useSendTaskToChat();

  const [steerDraft, setSteerDraft] = useState('');
  const [steerStatus, setSteerStatus] = useState<string | null>(null);

  const runMessages = runMessagesQuery.data ?? [];
  const lastAssistantMsg = [...runMessages]
    .reverse()
    .find((m) => m.role === 'assistant' && Boolean(m.content && m.content.trim()));

  const handleSteer = () => {
    const cleaned = steerDraft.trim();
    if (!cleaned || !task.last_run_id) return;
    steerRun.mutate(
      {
        runId: task.last_run_id,
        body: { instruction: cleaned, priority: 'urgent' },
        scope: `task:steer:${task.id}:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setSteerDraft('');
          setSteerStatus('Steering queued');
          window.setTimeout(() => setSteerStatus(null), 2500);
        },
      },
    );
  };

  const handleAddToChat = () => {
    sendToChat.mutate(
      { taskId: task.id, scope: `task:chat:${task.id}:${Date.now()}` },
      {
        onSuccess: () => {
          onSwitchToChat?.();
        },
      },
    );
  };

  const failedStep = [...runSub.steps]
    .reverse()
    .find((s) => s.event_type === 'run_failed');
  const failedStepMessage =
    failedStep && typeof failedStep.payload?.error === 'string'
      ? failedStep.payload.error
      : failedStep && typeof failedStep.payload?.message === 'string'
        ? failedStep.payload.message
        : null;

  const failureDetail =
    triggerError ||
    (sendToChat.error instanceof Error ? sendToChat.error.message : null) ||
    failedStepMessage ||
    (task.status === 'failed' ? 'Background execution failed. Tap Run now to retry.' : null);

  return (
    <div className="mb-3 mt-1 space-y-3 rounded-[20px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-3.5 text-[12.5px]">
      {task.instruction ? (
        <div>
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Instruction
          </span>
          <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {task.instruction}
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          {isRunLive ? <RefreshCw size={11} className="animate-spin" /> : null}
          <span>Status: {effectiveRunStatus.replace(/_/g, ' ')}</span>
        </span>
        {task.recurrence_rule ? <span>· Cron: {task.recurrence_rule}</span> : null}
        <span>· Next: {formatTimestamp(task.next_run_at ?? task.scheduled_at)}</span>
        {task.last_run_id ? (
          <span className="font-mono">· Run {task.last_run_id.slice(0, 8)}</span>
        ) : null}
      </div>

      {failureDetail ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[12px] border border-[var(--tag-urgent-border)] bg-[var(--tag-urgent-bg)] px-3 py-2 text-[12px] text-[var(--signal-vermilion)]"
        >
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span>{failureDetail}</span>
        </div>
      ) : null}

      {task.last_run_id ? (
        <ThinkingCapsule
          active={isRunLive}
          steps={runSub.steps}
          paused={effectiveRunStatus === 'paused_by_user' || task.status === 'paused'}
          onPause={() => onPauseToggle(task)}
          onResume={() => onPauseToggle(task)}
          onStop={() => onStop(task)}
        />
      ) : isRunLive || isTriggering ? (
        <div className="flex items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2.5 text-[12px] text-[var(--text-secondary)]">
          <RefreshCw size={13} className="shrink-0 animate-spin text-[var(--text-muted)]" />
          <span>Queued on background worker — starting isolated agent run...</span>
        </div>
      ) : null}

      {lastAssistantMsg?.content ? (
        <div className="rounded-[14px] border border-[var(--border)] bg-[var(--surface-solid)] p-3 text-[12.5px] text-[var(--text)]">
          <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            Output
          </span>
          <MarkdownContent content={lastAssistantMsg.content} />
        </div>
      ) : null}

      {task.last_run_id && (isRunLive || task.status === 'paused') ? (
        <div className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5">
          <input
            type="text"
            aria-label="Steer isolated job"
            value={steerDraft}
            onChange={(e) => setSteerDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && steerDraft.trim()) handleSteer();
            }}
            placeholder={steerStatus ?? 'Steer this isolated job...'}
            className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <button
            type="button"
            disabled={!steerDraft.trim() || steerRun.isPending}
            onClick={handleSteer}
            className="rounded-full bg-[var(--chrome-active-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--chrome-active-ink)] disabled:opacity-40"
          >
            Steer
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={sendToChat.isPending}
            onClick={handleAddToChat}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-3 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-45"
          >
            <MessageSquarePlus size={12} />
            <span>{sendToChat.isPending ? 'Adding...' : 'Add to Chat'}</span>
          </button>

          <button
            type="button"
            disabled={isTriggering}
            onClick={() => onRunNow(task)}
            className="inline-flex h-7 items-center rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-3 text-[11.5px] font-medium text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-45"
          >
            {isTriggering ? 'Starting...' : 'Run now'}
          </button>

          <button
            type="button"
            onClick={() => onPauseToggle(task)}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border)] px-2.5 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            {task.status === 'paused' ? <Play size={11} /> : <Pause size={11} />}
            <span>{task.status === 'paused' ? 'Resume' : 'Pause'}</span>
          </button>

          {isRunLive ? (
            <button
              type="button"
              onClick={() => onStop(task)}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--tag-urgent-border)] px-2.5 text-[11px] text-[var(--signal-vermilion)] hover:bg-[var(--tag-urgent-bg)]"
            >
              <Square size={10} />
              <span>Stop</span>
            </button>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onDelete(task)}
          aria-label={`Delete ${task.title}`}
          className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--signal-vermilion)]"
        >
          <Trash2 size={12} />
          <span>Delete</span>
        </button>
      </div>
    </div>
  );
}

export function TasksWorkspaceView({ onSwitchToChat }: Props) {
  const tasksQuery = useTasks();
  const recsQuery = useTaskRecommendations('pending');
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const runTaskNow = useRunTaskNow();
  const runRecommender = useRunTaskRecommender();
  const acceptRec = useAcceptTaskRecommendation();
  const dismissRec = useDismissTaskRecommendation();
  const pauseRun = usePauseRun();
  const resumeRun = useResumeRun();
  const cancelRun = useCancelRun();

  const [mobileFilter, setMobileFilter] = useState<MobileFilter>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userFilter, setUserFilter] = useState<'open' | 'all' | 'completed'>('open');
  const [vigilFilter, setVigilFilter] = useState<'all' | 'active' | 'paused' | 'completed'>('all');

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [delegatingIds, setDelegatingIds] = useState<Record<string, boolean>>({});

  const [userComposerOpen, setUserComposerOpen] = useState(false);
  const [newUserTitle, setNewUserTitle] = useState('');
  const [newUserNotes, setNewUserNotes] = useState('');
  const [newUserDue, setNewUserDue] = useState('');
  const [vigilTitleError, setVigilTitleError] = useState<string | null>(null);

  const [vigilOpen, setVigilOpen] = useState(false);
  const [vigilTitle, setVigilTitle] = useState('');
  const [vigilInstruction, setVigilInstruction] = useState('');
  const [vigilCron, setVigilCron] = useState('');
  const [vigilPolicy, setVigilPolicy] = useState<TaskApprovalPolicy>('require_approval');

  const allTasks = tasksQuery.data ?? [];
  const allForYou = allTasks.filter((t) => t.assignee === 'user');
  const allForVigil = allTasks.filter((t) => t.assignee === 'vigil');

  const openTodoCount = allTasks.filter((t) => t.status !== 'completed').length;

  const mobileTasks = [...allTasks]
    .filter((t) => {
      if (mobileFilter === 'user') return t.assignee === 'user' && t.status !== 'completed';
      if (mobileFilter === 'vigil') return t.assignee === 'vigil';
      if (mobileFilter === 'done') return t.status === 'completed';
      return true;
    })
    .sort((a, b) => {
      const aDone = a.status === 'completed' ? 1 : 0;
      const bDone = b.status === 'completed' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });

  const forYouTasks = allForYou.filter((t) => {
    if (userFilter === 'open') return t.status !== 'completed';
    if (userFilter === 'completed') return t.status === 'completed';
    return true;
  });

  const forVigilTasks = allForVigil.filter((t) => {
    if (vigilFilter === 'active') {
      return t.status === 'pending' || t.status === 'in_progress' || t.status === 'awaiting_approval';
    }
    if (vigilFilter === 'paused') return t.status === 'paused' || t.status === 'failed';
    if (vigilFilter === 'completed') return t.status === 'completed';
    return true;
  });

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDelegateToAgent = async (task: TaskItem) => {
    if (delegatingIds[task.id]) return;
    setDelegatingIds((prev) => ({ ...prev, [task.id]: true }));
    const instruction =
      task.instruction?.trim() ||
      (task.notes?.trim() ? `${task.title}\n\n${task.notes.trim()}` : task.title);

    try {
      await updateTask.mutateAsync({
        taskId: task.id,
        body: {
          assignee: 'vigil',
          instruction,
        },
        scope: `task:delegate:${task.id}:${Date.now()}`,
      });
      await runTaskNow.mutateAsync({
        taskId: task.id,
        scope: `task:run:${task.id}:${Date.now()}`,
      });
    } catch {
      // Query invalidation / error surfaces inside task inspector if needed.
    } finally {
      setDelegatingIds((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    }
  };

  const handleCreateForYou = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newUserTitle.trim();
    if (!title) return;
    const dueIso = newUserDue ? new Date(newUserDue).toISOString() : null;
    createTask.mutate(
      {
        body: {
          title,
          assignee: 'user',
          notes: newUserNotes.trim() || null,
          due_at: dueIso,
        },
        scope: `task:create:user:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setNewUserTitle('');
          setNewUserNotes('');
          setNewUserDue('');
          setUserComposerOpen(false);
        },
      },
    );
  };

  const handleCreateForVigil = (e: React.FormEvent) => {
    e.preventDefault();
    const title = vigilTitle.trim();
    const instruction = vigilInstruction.trim();
    if (!title) {
      setVigilTitleError('Enter a job title to schedule this run.');
      return;
    }
    setVigilTitleError(null);
    if (!instruction) return;
    createTask.mutate(
      {
        body: {
          title,
          assignee: 'vigil',
          instruction,
          recurrence_rule: vigilCron.trim() || null,
          approval_policy: vigilPolicy,
        },
        scope: `task:create:vigil:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setVigilTitle('');
          setVigilInstruction('');
          setVigilCron('');
          setVigilPolicy('require_approval');
          setVigilTitleError(null);
          setVigilOpen(false);
        },
      },
    );
  };

  const toggleUserTask = (task: TaskItem) => {
    const nextStatus = task.status === 'completed' ? 'pending' : 'completed';
    updateTask.mutate({
      taskId: task.id,
      body: { status: nextStatus },
      scope: `task:toggle:${task.id}:${nextStatus}`,
    });
  };

  const togglePauseVigil = (task: TaskItem) => {
    if (task.last_run_id && (task.status === 'in_progress' || task.status === 'awaiting_approval')) {
      pauseRun.mutate(task.last_run_id);
    } else if (task.last_run_id && task.status === 'paused') {
      resumeRun.mutate(task.last_run_id);
    }
    const nextStatus = task.status === 'paused' ? 'pending' : 'paused';
    updateTask.mutate({
      taskId: task.id,
      body: { status: nextStatus },
      scope: `task:pause:${task.id}:${nextStatus}`,
    });
  };

  const handleStopVigil = (task: TaskItem) => {
    if (task.last_run_id) {
      cancelRun.mutate({
        runId: task.last_run_id,
        scope: `task:stop:${task.id}:${Date.now()}`,
      });
    }
    updateTask.mutate({
      taskId: task.id,
      body: { status: 'failed' },
      scope: `task:fail:${task.id}:${Date.now()}`,
    });
  };

  const recs = recsQuery.data ?? [];

  return (
    <div className="mx-auto w-full max-w-[1080px] px-4 pb-24 pt-20 sm:px-6 sm:pt-28">
      {/* ── Mobile To-Do list with swipe-right → Agent delegation ── */}
      <div className="md:hidden">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1
              className="text-[32px] font-normal leading-none tracking-[-0.025em] text-[var(--text)]"
              style={{ fontFamily: 'var(--font-serif)' }}
            >
              To do
            </h1>
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--panel-inset-strong)] px-2 text-[12px] font-medium tabular text-[var(--text-muted)]">
              {openTodoCount}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setUserComposerOpen((prev) => !prev);
                setVigilOpen(false);
              }}
              aria-label="New task"
              className="chrome-pill flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] active:scale-95"
            >
              <Plus size={16} strokeWidth={1.85} />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label="Filter and schedule"
              className="chrome-pill flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] active:scale-95"
            >
              <MoreHorizontal size={16} strokeWidth={1.85} />
            </button>
          </div>
        </div>

        {mobileMenuOpen ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', 'All'],
                  ['user', 'To do'],
                  ['vigil', 'Agent'],
                  ['done', 'Done'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobileFilter(id)}
                  className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors ${
                    mobileFilter === id
                      ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setVigilOpen((prev) => !prev);
                setUserComposerOpen(false);
                setMobileMenuOpen(false);
              }}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)]"
            >
              Schedule agent job
            </button>
          </div>
        ) : null}

        {userComposerOpen ? (
          <form
            onSubmit={handleCreateForYou}
            className="mb-4 space-y-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-3.5"
          >
            <FormField label="Task title" required>
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={newUserTitle}
                  onChange={(e) => setNewUserTitle(e.target.value)}
                  placeholder="What needs doing?"
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13.5px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <FormField label="Notes">
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={newUserNotes}
                  onChange={(e) => setNewUserNotes(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12.5px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <div className="flex items-end gap-2">
              <FormField label="Due date" className="min-w-0 flex-1">
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="datetime-local"
                    value={newUserDue}
                    onChange={(e) => setNewUserDue(e.target.value)}
                    className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                )}
              </FormField>
              <button
                type="submit"
                disabled={!newUserTitle.trim() || createTask.isPending}
                className="shrink-0 rounded-full bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40"
              >
                Add
              </button>
            </div>
          </form>
        ) : null}

        {vigilOpen ? (
          <form
            onSubmit={handleCreateForVigil}
            className="mb-4 space-y-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-3.5"
          >
            <FormField label="Job title" required error={vigilTitleError}>
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  type="text"
                  value={vigilTitle}
                  onChange={(e) => {
                    setVigilTitle(e.target.value);
                    if (vigilTitleError) setVigilTitleError(null);
                  }}
                  placeholder="Agent task title..."
                  className={`w-full rounded-[12px] border bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none ${
                    vigilTitleError
                      ? 'border-[var(--signal-vermilion)]'
                      : 'border-[var(--border)] focus:border-[var(--border-strong)]'
                  }`}
                />
              )}
            </FormField>
            <FormField label="Instructions" required>
              {(fieldProps) => (
                <textarea
                  {...fieldProps}
                  value={vigilInstruction}
                  onChange={(e) => setVigilInstruction(e.target.value)}
                  placeholder="What should the agent do?"
                  rows={2}
                  className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              )}
            </FormField>
            <div className="flex flex-wrap items-end gap-2">
              <FormField label="Cron schedule (optional)" className="min-w-0 flex-1">
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="text"
                    value={vigilCron}
                    onChange={(e) => setVigilCron(e.target.value)}
                    placeholder="Cron (optional)"
                    className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                )}
              </FormField>
              <FormField label="Approval policy" className="shrink-0">
                {(fieldProps) => (
                  <select
                    {...fieldProps}
                    value={vigilPolicy}
                    onChange={(e) => setVigilPolicy(e.target.value as TaskApprovalPolicy)}
                    className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[12px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                  >
                    <option value="require_approval">Require approval</option>
                    <option value="pre_approved">Pre-approved</option>
                    <option value="none">Read/local only</option>
                  </select>
                )}
              </FormField>
              <button
                type="submit"
                disabled={createTask.isPending}
                className="shrink-0 rounded-full bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40"
              >
                Save
              </button>
            </div>
          </form>
        ) : null}

        {mobileTasks.length === 0 ? (
          <p className="border-t border-[var(--border)] py-10 text-center text-[13.5px] text-[var(--text-muted)]">
            Nothing here yet. Tap + to add a task, or swipe right on any item to hand it to the agent.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {mobileTasks.map((task) => {
              const expanded = Boolean(expandedIds[task.id]);
              const isDelegated = task.assignee === 'vigil';
              const isDelegating = Boolean(delegatingIds[task.id]);
              const canDelegate = !isDelegated && !isDelegating && task.status !== 'completed';
              return (
                <li key={task.id}>
                  <MobileSwipeTaskRow
                    task={task}
                    canDelegate={canDelegate}
                    delegating={isDelegating}
                    onToggleUser={() => toggleUserTask(task)}
                    onDelegate={() => void handleDelegateToAgent(task)}
                    onPress={() => toggleExpanded(task.id)}
                  />

                  {expanded ? (
                    isDelegated ? (
                      <VigilTaskInspector
                        task={task}
                        onSwitchToChat={onSwitchToChat}
                        onPauseToggle={togglePauseVigil}
                        onStop={handleStopVigil}
                        isTriggering={
                          (runTaskNow.isPending && runTaskNow.variables?.taskId === task.id) || isDelegating
                        }
                        triggerError={
                          runTaskNow.isError && runTaskNow.variables?.taskId === task.id
                            ? runTaskNow.error instanceof Error
                              ? runTaskNow.error.message
                              : 'Could not start background job'
                            : null
                        }
                        onRunNow={(item) =>
                          runTaskNow.mutate({
                            taskId: item.id,
                            scope: `task:run:${item.id}:${Date.now()}`,
                          })
                        }
                        onDelete={(item) =>
                          deleteTask.mutate(
                            { taskId: item.id, scope: `task:delete:${item.id}` },
                            { onSuccess: () => toggleExpanded(item.id) },
                          )
                        }
                      />
                    ) : (
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-3 text-[12px] text-[var(--text-muted)]">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {task.notes ? (
                            <p className="text-[var(--text-secondary)]">{task.notes}</p>
                          ) : null}
                          <p>{task.due_at ? `Due ${formatTimestamp(task.due_at)}` : 'Swipe right to delegate'}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {canDelegate ? (
                            <button
                              type="button"
                              onClick={() => void handleDelegateToAgent(task)}
                              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-3 text-[11.5px] font-semibold text-[var(--btn-primary-ink)]"
                            >
                              <AgentTargetIcon size={12} />
                              <span>Agent</span>
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() =>
                              deleteTask.mutate({
                                taskId: task.id,
                                scope: `task:delete:${task.id}`,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--signal-vermilion)]"
                          >
                            <Trash2 size={12} />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── Desktop Two-Column Refined To-Do + Agent Delegation ── */}
      <div className="hidden gap-12 md:grid md:grid-cols-2">
        {/* Left Column: To do */}
        <section>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2
                className="text-[26px] font-normal leading-none tracking-[-0.02em] text-[var(--text)]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                To do
              </h2>
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--panel-inset-strong)] px-2 text-[11.5px] font-medium tabular text-[var(--text-muted)]">
                {allForYou.filter((t) => t.status !== 'completed').length}
              </span>
              <select
                aria-label="Filter To do tasks"
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value as 'open' | 'all' | 'completed')}
                className={squircleSelect}
              >
                <option value="open">Open</option>
                <option value="all">All ({allForYou.length})</option>
                <option value="completed">Done</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setUserComposerOpen((prev) => !prev)}
              className={squircleHeaderBtn}
            >
              <Plus size={12} />
              <span>{userComposerOpen ? 'Close' : 'Add'}</span>
            </button>
          </div>

          {userComposerOpen ? (
            <form
              onSubmit={handleCreateForYou}
              className="mb-4 space-y-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-3.5"
            >
              <FormField label="Task title" required>
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="text"
                    value={newUserTitle}
                    onChange={(e) => setNewUserTitle(e.target.value)}
                    placeholder="What do you need to do?"
                    className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                )}
              </FormField>
              <FormField label="Notes">
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="text"
                    value={newUserNotes}
                    onChange={(e) => setNewUserNotes(e.target.value)}
                    placeholder="Optional notes..."
                    className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12.5px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                )}
              </FormField>
              <div className="flex flex-wrap items-end gap-2">
                <FormField label="Due date" className="min-w-0 flex-1">
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      type="datetime-local"
                      value={newUserDue}
                      onChange={(e) => setNewUserDue(e.target.value)}
                      className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  )}
                </FormField>
                <button
                  type="submit"
                  disabled={!newUserTitle.trim() || createTask.isPending}
                  className="shrink-0 rounded-full bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {forYouTasks.length === 0 ? (
              <li className="py-8 text-center text-[13px] text-[var(--text-muted)]">
                No tasks in this view.
              </li>
            ) : (
              forYouTasks.map((task) => {
                const done = task.status === 'completed';
                const expanded = Boolean(expandedIds[task.id]);
                const isDelegating = Boolean(delegatingIds[task.id]);
                return (
                  <li key={task.id}>
                    <div className="group flex items-center gap-3 py-3.5 transition-colors">
                      <TaskStatusGlyph
                        task={task}
                        delegating={isDelegating}
                        onToggle={() => toggleUserTask(task)}
                      />

                      <button
                        type="button"
                        onClick={() => toggleExpanded(task.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`truncate text-[14.5px] font-medium tracking-[-0.01em] ${
                            done ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'
                          }`}
                        >
                          {task.title}
                        </p>
                        <TaskSubtext task={task} delegating={isDelegating} />
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {!done ? (
                          <button
                            type="button"
                            disabled={isDelegating}
                            onClick={() => void handleDelegateToAgent(task)}
                            title="Hand off to Vigil Agent"
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-all hover:border-transparent hover:bg-[var(--btn-primary-bg)] hover:text-[var(--btn-primary-ink)] disabled:opacity-50"
                          >
                            <AgentTargetIcon size={13} />
                            <span>{isDelegating ? 'Handing off…' : 'Agent'}</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => toggleExpanded(task.id)}
                          aria-label={`Details for ${task.title}`}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] opacity-60 transition-opacity hover:bg-[var(--panel-inset-strong)] hover:opacity-100"
                        >
                          <ChevronDown
                            size={14}
                            className={`transition-transform ${expanded ? 'rotate-180' : ''}`}
                          />
                        </button>
                      </div>
                    </div>

                    {expanded ? (
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[12px] text-[var(--text-muted)]">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {task.notes ? (
                            <p className="text-[var(--text-secondary)]">{task.notes}</p>
                          ) : null}
                          <p>{task.due_at ? `Due ${formatTimestamp(task.due_at)}` : 'No due date set'}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            deleteTask.mutate({
                              taskId: task.id,
                              scope: `task:delete:${task.id}`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--signal-vermilion)]"
                        >
                          <Trash2 size={12} />
                          <span>Remove</span>
                        </button>
                      </div>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
        </section>

        {/* Right Column: With Agent */}
        <section>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2
                className="text-[26px] font-normal leading-none tracking-[-0.02em] text-[var(--text)]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                With Agent
              </h2>
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[var(--panel-inset-strong)] px-2 text-[11.5px] font-medium tabular text-[var(--text-muted)]">
                {allForVigil.filter((t) => t.status !== 'completed').length}
              </span>
              <select
                aria-label="Filter agent tasks"
                value={vigilFilter}
                onChange={(e) =>
                  setVigilFilter(e.target.value as 'all' | 'active' | 'paused' | 'completed')
                }
                className={squircleSelect}
              >
                <option value="all">All ({allForVigil.length})</option>
                <option value="active">Active</option>
                <option value="paused">Paused / Stopped</option>
                <option value="completed">Done</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setVigilOpen((prev) => !prev)}
              className={squircleHeaderBtn}
            >
              <Plus size={12} />
              <span>{vigilOpen ? 'Close' : 'Schedule'}</span>
            </button>
          </div>

          {vigilOpen ? (
            <form
              onSubmit={handleCreateForVigil}
              className="mb-4 space-y-2.5 rounded-[20px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-3.5"
            >
              <FormField label="Job title" required error={vigilTitleError}>
                {(fieldProps) => (
                  <input
                    {...fieldProps}
                    type="text"
                    value={vigilTitle}
                    onChange={(e) => {
                      setVigilTitle(e.target.value);
                      if (vigilTitleError) setVigilTitleError(null);
                    }}
                    placeholder="Job title (e.g. Draft Weekly Inbox Summary)"
                    className={`w-full rounded-[12px] border bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none ${
                      vigilTitleError
                        ? 'border-[var(--signal-vermilion)]'
                        : 'border-[var(--border)] focus:border-[var(--border-strong)]'
                    }`}
                  />
                )}
              </FormField>
              <FormField label="Instructions" required>
                {(fieldProps) => (
                  <textarea
                    {...fieldProps}
                    value={vigilInstruction}
                    onChange={(e) => setVigilInstruction(e.target.value)}
                    placeholder="Exact instruction for Vigil to run in an isolated job..."
                    rows={2}
                    className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                )}
              </FormField>
              <div className="flex flex-wrap items-end gap-2">
                <FormField label="Cron schedule (optional)" className="min-w-0 flex-1">
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      type="text"
                      value={vigilCron}
                      onChange={(e) => setVigilCron(e.target.value)}
                      placeholder="Cron (optional, e.g. 0 8 * * 1-5)"
                      className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  )}
                </FormField>
                <FormField label="Approval policy" className="shrink-0">
                  {(fieldProps) => (
                    <select
                      {...fieldProps}
                      value={vigilPolicy}
                      onChange={(e) => setVigilPolicy(e.target.value as TaskApprovalPolicy)}
                      className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[12px] text-[var(--text)] focus:border-[var(--border-strong)] focus:outline-none"
                    >
                      <option value="require_approval">Require approval</option>
                      <option value="pre_approved">Pre-approved</option>
                      <option value="none">Read/local only</option>
                    </select>
                  )}
                </FormField>
                <button
                  type="submit"
                  disabled={createTask.isPending}
                  className="shrink-0 rounded-full bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
            {forVigilTasks.length === 0 ? (
              <li className="py-8 text-center text-[13px] text-[var(--text-muted)]">
                Delegate any To do item with Agent, or schedule a recurring job.
              </li>
            ) : (
              forVigilTasks.map((task) => {
                const expanded = Boolean(expandedIds[task.id]);
                const isRunning = task.status === 'in_progress' || task.status === 'awaiting_approval';
                const done = task.status === 'completed';
                return (
                  <li key={task.id}>
                    <div className="flex items-center gap-3 py-3.5">
                      <TaskStatusGlyph task={task} />

                      <button
                        type="button"
                        onClick={() => toggleExpanded(task.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p
                          className={`truncate text-[14.5px] font-medium tracking-[-0.01em] ${
                            done ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'
                          }`}
                        >
                          {task.title}
                        </p>
                        <TaskSubtext task={task} />
                      </button>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isRunning ? (
                          <button
                            type="button"
                            onClick={() => toggleExpanded(task.id)}
                            className="inline-flex h-8 items-center rounded-full border border-[var(--border-strong)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--panel-inset-strong)]"
                          >
                            {task.status === 'awaiting_approval' ? 'Review' : 'Inspect'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              runTaskNow.mutate({
                                taskId: task.id,
                                scope: `task:run:${task.id}:${Date.now()}`,
                              })
                            }
                            className="inline-flex h-8 items-center rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-3 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-transparent hover:bg-[var(--btn-primary-bg)] hover:text-[var(--btn-primary-ink)]"
                          >
                            Run
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded ? (
                      <VigilTaskInspector
                        task={task}
                        onSwitchToChat={onSwitchToChat}
                        onPauseToggle={togglePauseVigil}
                        onStop={handleStopVigil}
                        isTriggering={
                          runTaskNow.isPending && runTaskNow.variables?.taskId === task.id
                        }
                        triggerError={
                          runTaskNow.isError && runTaskNow.variables?.taskId === task.id
                            ? runTaskNow.error instanceof Error
                              ? runTaskNow.error.message
                              : 'Could not start background job'
                            : null
                        }
                        onRunNow={(item) =>
                          runTaskNow.mutate({
                            taskId: item.id,
                            scope: `task:run:${item.id}:${Date.now()}`,
                          })
                        }
                        onDelete={(item) =>
                          deleteTask.mutate(
                            { taskId: item.id, scope: `task:delete:${item.id}` },
                            { onSuccess: () => toggleExpanded(item.id) },
                          )
                        }
                      />
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
        </section>
      </div>

      {/* Subtle Bottom Recommendations Strip */}
      <section className="mt-10 border-t border-[var(--border)] pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-medium text-[var(--text)]">
              Suggested Tasks
            </h3>
            <p className="text-[12px] text-[var(--text-muted)]">
              Evidence-backed suggestions from your goals and recent misses. Route each one to To do or Agent.
            </p>
          </div>
          <button
            type="button"
            disabled={runRecommender.isPending}
            onClick={() => runRecommender.mutate(true)}
            className={squircleHeaderBtn}
          >
            <RefreshCw size={11} className={runRecommender.isPending ? 'animate-spin' : undefined} />
            <span>{runRecommender.isPending ? 'Checking...' : 'Check suggestions'}</span>
          </button>
        </div>

        {recs.length === 0 ? (
          <p className="mt-3 text-[12.5px] text-[var(--text-muted)]">
            No pending suggestions right now.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {recs.map((rec) => (
              <li key={rec.id}>
                <RecommendationRow
                  title={rec.title}
                  hint={`Suggested ${rec.assignee === 'vigil' ? 'for Agent' : 'for you'}`}
                  rationale={rec.rationale}
                  evidence={rec.evidence_quote}
                  assignPending={acceptRec.isPending}
                  dismissPending={dismissRec.isPending}
                  onAssignYou={() =>
                    acceptRec.mutate({
                      recId: rec.id,
                      scope: `rec:accept:user:${rec.id}:${Date.now()}`,
                      body: { assignee: 'user' },
                    })
                  }
                  onAssignVigil={() =>
                    acceptRec.mutate({
                      recId: rec.id,
                      scope: `rec:accept:vigil:${rec.id}:${Date.now()}`,
                      body: { assignee: 'vigil', run_now: false },
                    })
                  }
                  onDismiss={() =>
                    dismissRec.mutate({
                      recId: rec.id,
                      scope: `rec:dismiss:${rec.id}:${Date.now()}`,
                    })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default TasksWorkspaceView;
