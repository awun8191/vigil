import { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  MessageSquarePlus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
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

const KNOWN_VERBS: ReadonlyArray<{ verb: string; re: RegExp }> = [
  { verb: 'Draft', re: /\b(draft|write|compose)\b/i },
  { verb: 'Send', re: /\b(send|email|reply|notify|message)\b/i },
  { verb: 'Review', re: /\b(review|audit|inspect|check|monitor|triage)\b/i },
  { verb: 'Plan', re: /\b(plan|schedule|organize|prepare|outline)\b/i },
  { verb: 'Book', re: /\b(book|reserve|rsvp)\b/i },
];

function deriveTaskVerb(task: TaskItem): string {
  if (task.status === 'in_progress') return 'Running';
  if (task.status === 'awaiting_approval') return 'Review';
  if (task.status === 'paused') return 'Paused';
  if (task.status === 'failed') return 'Retry';
  const text = `${task.title} ${task.instruction ?? ''}`;
  for (const entry of KNOWN_VERBS) {
    if (entry.re.test(text)) return entry.verb;
  }
  return 'Run';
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
    (task.status === 'failed' ? 'Background execution failed. Click Run now to retry.' : null);

  return (
    <div className="mt-2 space-y-3 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-3.5 text-[12.5px]">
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
          defaultOpen={isRunLive || task.status === 'awaiting_approval'}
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
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--tag-urgent-border)] px-2.5 text-[11.5px] text-[var(--signal-vermilion)] hover:bg-[var(--tag-urgent-bg)]"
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

  const [mobilePane, setMobilePane] = useState<'user' | 'vigil'>('user');
  const [userFilter, setUserFilter] = useState<'open' | 'all' | 'completed'>('open');
  const [vigilFilter, setVigilFilter] = useState<'all' | 'active' | 'paused' | 'completed'>('all');

  const [expandedUserIds, setExpandedUserIds] = useState<Record<string, boolean>>({});
  const [expandedVigilId, setExpandedVigilId] = useState<string | null>(null);

  const [userComposerOpen, setUserComposerOpen] = useState(false);
  const [newUserTitle, setNewUserTitle] = useState('');
  const [newUserNotes, setNewUserNotes] = useState('');
  const [newUserDue, setNewUserDue] = useState('');

  const [vigilOpen, setVigilOpen] = useState(false);
  const [vigilTitle, setVigilTitle] = useState('');
  const [vigilInstruction, setVigilInstruction] = useState('');
  const [vigilCron, setVigilCron] = useState('');
  const [vigilPolicy, setVigilPolicy] = useState<TaskApprovalPolicy>('require_approval');

  const allTasks = tasksQuery.data ?? [];
  const allForYou = allTasks.filter((t) => t.assignee === 'user');
  const allForVigil = allTasks.filter((t) => t.assignee === 'vigil');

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
    if (!title || !instruction) return;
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

  const handleTriggerOrInspectVigil = (task: TaskItem) => {
    if (task.status === 'in_progress' || task.status === 'awaiting_approval') {
      setExpandedVigilId((prev) => (prev === task.id ? null : task.id));
      return;
    }
    runTaskNow.mutate(
      {
        taskId: task.id,
        scope: `task:run:${task.id}:${Date.now()}`,
      },
      {
        onSuccess: () => setExpandedVigilId(task.id),
      },
    );
  };

  const recs = recsQuery.data ?? [];
  const backgroundActiveTasks = allForVigil.filter(
    (t) => t.status === 'in_progress' || t.status === 'awaiting_approval' || t.status === 'failed',
  );

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
      {backgroundActiveTasks.length > 0 ? (
        <div className="mb-6 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
            <span>Background Jobs</span>
            <span className="font-normal normal-case tracking-normal">
              Isolated worker runs (separate from main chat context)
            </span>
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {backgroundActiveTasks.map((jobTask) => {
              const failed = jobTask.status === 'failed';
              return (
                <li
                  key={jobTask.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-1 last:pb-0 text-[12.5px]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobilePane('vigil');
                      setExpandedVigilId(jobTask.id);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left hover:opacity-80"
                  >
                    {failed ? (
                      <AlertCircle size={13} className="shrink-0 text-[var(--signal-vermilion)]" />
                    ) : (
                      <RefreshCw size={12} className="shrink-0 animate-spin text-[var(--signal-amber,#d97706)]" />
                    )}
                    <span className="truncate font-medium text-[var(--text)]">{jobTask.title}</span>
                    <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                      {failed
                        ? 'Failed'
                        : jobTask.last_run_id
                          ? `Run ${jobTask.last_run_id.slice(0, 8)}`
                          : 'Waiting for worker'}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMobilePane('vigil');
                        setExpandedVigilId(jobTask.id);
                      }}
                      className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] hover:border-[var(--border-strong)]"
                    >
                      Inspect
                    </button>
                    {!failed ? (
                      <button
                        type="button"
                        onClick={() => handleStopVigil(jobTask)}
                        className="rounded-full border border-[var(--tag-urgent-border)] px-2.5 py-0.5 text-[11px] text-[var(--signal-vermilion)]"
                      >
                        Stop
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {/* Mobile-only pane switcher matching phone wireframe */}
      <div className="mb-6 flex justify-center md:hidden">
        <div className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--panel-inset-strong)] p-1">
          <button
            type="button"
            onClick={() => setMobilePane('user')}
            className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors ${
              mobilePane === 'user'
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            For You · {allForYou.filter((t) => t.status !== 'completed').length}
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('vigil')}
            className={`rounded-full px-4 py-1.5 text-[12.5px] font-medium transition-colors ${
              mobilePane === 'vigil'
                ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            For Vigil · {allForVigil.length}
          </button>
        </div>
      </div>

      {/* Main Two-Column Open Canvas (Desktop side-by-side, Mobile single active pane) */}
      <div className="grid gap-8 md:grid-cols-2 md:gap-10">
        {/* Left Column: For You */}
        <section className={mobilePane === 'user' ? 'block' : 'hidden md:block'}>
          <div className="mb-4 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-medium tracking-[-0.01em] text-[var(--text)]">
                For You
              </h2>
              <select
                aria-label="Filter For You tasks"
                value={userFilter}
                onChange={(e) => setUserFilter(e.target.value as 'open' | 'all' | 'completed')}
                className="rounded-full border border-[var(--border)] bg-transparent px-2.5 py-0.5 text-[11.5px] text-[var(--text-muted)] outline-none hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              >
                <option value="open">Open ({allForYou.filter((t) => t.status !== 'completed').length})</option>
                <option value="all">All ({allForYou.length})</option>
                <option value="completed">Done ({allForYou.filter((t) => t.status === 'completed').length})</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setUserComposerOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <Plus size={12} />
              <span>{userComposerOpen ? 'Close' : 'Add'}</span>
            </button>
          </div>

          {userComposerOpen ? (
            <form
              onSubmit={handleCreateForYou}
              className="mb-4 space-y-2 rounded-[20px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-3.5"
            >
              <input
                type="text"
                value={newUserTitle}
                onChange={(e) => setNewUserTitle(e.target.value)}
                placeholder="What do you need to do?"
                className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none"
              />
              <input
                type="text"
                value={newUserNotes}
                onChange={(e) => setNewUserNotes(e.target.value)}
                placeholder="Optional notes or subtext..."
                className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12.5px] text-[var(--text)] focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="datetime-local"
                  value={newUserDue}
                  onChange={(e) => setNewUserDue(e.target.value)}
                  className="min-w-0 flex-1 rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text-muted)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newUserTitle.trim() || createTask.isPending}
                  className="rounded-full bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-medium text-[var(--btn-primary-ink)] disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <ul className="space-y-2.5">
            {forYouTasks.length === 0 ? (
              <li className="rounded-[18px] border border-dashed border-[var(--border)] px-4 py-6 text-center text-[13px] text-[var(--text-muted)]">
                No tasks in this view.
              </li>
            ) : (
              forYouTasks.map((task) => {
                const done = task.status === 'completed';
                const expanded = Boolean(expandedUserIds[task.id]);
                const hasSubtext = Boolean(task.notes || task.due_at);
                return (
                  <li key={task.id}>
                    <div className="flex items-center gap-3 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)]/60 px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)]">
                      <button
                        type="button"
                        aria-label={done ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
                        onClick={() => toggleUserTask(task)}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border transition-colors ${
                          done
                            ? 'border-[var(--text)] bg-[var(--text)] text-[var(--surface)]'
                            : 'border-[var(--border-strong)] bg-transparent'
                        }`}
                      >
                        {done ? <Check size={12} strokeWidth={2.5} /> : null}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedUserIds((prev) => ({ ...prev, [task.id]: !prev[task.id] }))
                        }
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                      >
                        <span
                          className={`truncate text-[13.5px] font-medium ${
                            done ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'
                          }`}
                        >
                          {task.title}
                        </span>
                        <ChevronDown
                          size={13}
                          className={`shrink-0 text-[var(--text-muted)] transition-transform ${
                            expanded ? 'rotate-180' : ''
                          } ${hasSubtext ? 'opacity-80' : 'opacity-35'}`}
                        />
                      </button>
                    </div>

                    {expanded ? (
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset)] px-4 py-2.5 text-[12px] text-[var(--text-muted)]">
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

        {/* Right Column: For Vigil */}
        <section className={mobilePane === 'vigil' ? 'block' : 'hidden md:block'}>
          <div className="mb-4 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-medium tracking-[-0.01em] text-[var(--text)]">
                For Vigil
              </h2>
              <select
                aria-label="Filter For Vigil jobs"
                value={vigilFilter}
                onChange={(e) =>
                  setVigilFilter(e.target.value as 'all' | 'active' | 'paused' | 'completed')
                }
                className="rounded-full border border-[var(--border)] bg-transparent px-2.5 py-0.5 text-[11.5px] text-[var(--text-muted)] outline-none hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              >
                <option value="all">All ({allForVigil.length})</option>
                <option value="active">
                  Active ({allForVigil.filter((t) => ['pending', 'in_progress', 'awaiting_approval'].includes(t.status)).length})
                </option>
                <option value="paused">
                  Paused / Failed ({allForVigil.filter((t) => ['paused', 'failed'].includes(t.status)).length})
                </option>
                <option value="completed">
                  Done ({allForVigil.filter((t) => t.status === 'completed').length})
                </option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setVigilOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--border)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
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
              <input
                type="text"
                value={vigilTitle}
                onChange={(e) => setVigilTitle(e.target.value)}
                placeholder="Job title (e.g. Draft Weekly Inbox Summary)"
                className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none"
              />
              <textarea
                value={vigilInstruction}
                onChange={(e) => setVigilInstruction(e.target.value)}
                placeholder="Exact instruction for Vigil to run in an isolated job..."
                rows={2}
                className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={vigilCron}
                  onChange={(e) => setVigilCron(e.target.value)}
                  placeholder="Cron (optional, e.g. 0 8 * * 1-5)"
                  className="min-w-0 flex-1 rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text)] focus:outline-none"
                />
                <select
                  value={vigilPolicy}
                  onChange={(e) => setVigilPolicy(e.target.value as TaskApprovalPolicy)}
                  className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[12px] text-[var(--text)]"
                >
                  <option value="require_approval">Require approval</option>
                  <option value="pre_approved">Pre-approved</option>
                  <option value="none">Read/local only</option>
                </select>
                <button
                  type="submit"
                  disabled={!vigilTitle.trim() || !vigilInstruction.trim() || createTask.isPending}
                  className="rounded-full bg-[var(--btn-primary-bg)] px-4 py-1.5 text-[12px] font-medium text-[var(--btn-primary-ink)] disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <ul className="space-y-2.5">
            {forVigilTasks.length === 0 ? (
              <li className="rounded-[18px] border border-dashed border-[var(--border)] px-4 py-6 text-center text-[13px] text-[var(--text-muted)]">
                No autonomous jobs in this view.
              </li>
            ) : (
              forVigilTasks.map((task) => {
                const expanded = expandedVigilId === task.id;
                const isRunning = task.status === 'in_progress' || task.status === 'awaiting_approval';
                const verb = deriveTaskVerb(task);
                return (
                  <li key={task.id}>
                    <div
                      className={`flex items-center justify-between gap-3 rounded-[18px] border px-3.5 py-2 transition-colors ${
                        expanded
                          ? 'border-[var(--border-strong)] bg-[var(--panel-inset)]'
                          : 'border-[var(--border)] bg-[var(--panel-inset-strong)]/60 hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedVigilId(expanded ? null : task.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 py-0.5 text-left"
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            task.status === 'in_progress' ? 'animate-pulse' : ''
                          }`}
                          style={{
                            background:
                              task.status === 'completed'
                                ? 'var(--signal-emerald, #16a34a)'
                                : task.status === 'failed'
                                  ? 'var(--signal-vermilion)'
                                  : isRunning
                                    ? 'var(--signal-amber, #d97706)'
                                    : 'var(--text-muted)',
                          }}
                        />
                        <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
                          {task.title}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleTriggerOrInspectVigil(task)}
                        className={`shrink-0 rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors ${
                          isRunning
                            ? 'border-[var(--signal-amber, #d97706)] text-[var(--text)]'
                            : 'border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--text)] hover:bg-[var(--chrome-active-bg)] hover:text-[var(--chrome-active-ink)]'
                        }`}
                      >
                        {verb}
                      </button>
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
                            { onSuccess: () => setExpandedVigilId(null) },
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

      {/* Subtle Bottom Recommendations Strip (no blocky wrapper, no sparkles) */}
      <section className="mt-10 border-t border-[var(--border)] pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-medium text-[var(--text)]">
              Suggested Tasks
            </h3>
            <p className="text-[12px] text-[var(--text-muted)]">
              Evidence-backed suggestions from your goals and recent misses. Route each one to For You or For Vigil.
            </p>
          </div>
          <button
            type="button"
            disabled={runRecommender.isPending}
            onClick={() => runRecommender.mutate(true)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border)] px-3 text-[11.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text)] disabled:opacity-45"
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
          <ul className="mt-4 space-y-2.5">
            {recs.map((rec) => (
              <li
                key={rec.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)]/50 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-medium text-[var(--text)]">{rec.title}</span>
                    <span className="rounded-full bg-[var(--panel-inset)] px-2 py-0.5 text-[10.5px] uppercase tracking-wide text-[var(--text-muted)]">
                      Suggested: {rec.assignee === 'vigil' ? 'For Vigil' : 'For You'}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--text-secondary)]">{rec.rationale}</p>
                  <p className="mt-0.5 text-[11.5px] italic text-[var(--text-muted)]">
                    &ldquo;{rec.evidence_quote}&rdquo;
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={acceptRec.isPending}
                    onClick={() =>
                      acceptRec.mutate({
                        recId: rec.id,
                        scope: `rec:accept:user:${rec.id}:${Date.now()}`,
                        body: { assignee: 'user' },
                      })
                    }
                    className="rounded-full border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)] hover:bg-[var(--panel-inset)] disabled:opacity-45"
                  >
                    Assign to You
                  </button>
                  <button
                    type="button"
                    disabled={acceptRec.isPending}
                    onClick={() =>
                      acceptRec.mutate({
                        recId: rec.id,
                        scope: `rec:accept:vigil:${rec.id}:${Date.now()}`,
                        body: { assignee: 'vigil', run_now: false },
                      })
                    }
                    className="rounded-full bg-[var(--chrome-active-bg)] px-3 py-1 text-[11.5px] font-medium text-[var(--chrome-active-ink)] disabled:opacity-45"
                  >
                    Assign to Vigil
                  </button>
                  <button
                    type="button"
                    disabled={dismissRec.isPending}
                    onClick={() =>
                      dismissRec.mutate({ recId: rec.id, scope: `rec:dismiss:${rec.id}:${Date.now()}` })
                    }
                    className="rounded-full px-2.5 py-1 text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-45"
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default TasksWorkspaceView;
