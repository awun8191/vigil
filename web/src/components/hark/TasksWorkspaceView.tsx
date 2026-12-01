import { useState } from 'react';
import { Check, Pause, Play, Plus, Trash2 } from 'lucide-react';
import {
  useCreateTask,
  useDeleteTask,
  useRunTaskNow,
  useTasks,
  useToday,
  useUpdateTask,
} from '@/queries/tasks';
import type { TaskApprovalPolicy, TaskItem } from '@/types';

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

export function TasksWorkspaceView() {
  const todayQuery = useToday();
  const tasksQuery = useTasks();
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const runTaskNow = useRunTaskNow();

  const [newUserTitle, setNewUserTitle] = useState('');
  const [newUserDue, setNewUserDue] = useState('');

  const [vigilOpen, setVigilOpen] = useState(false);
  const [vigilTitle, setVigilTitle] = useState('');
  const [vigilInstruction, setVigilInstruction] = useState('');
  const [vigilCron, setVigilCron] = useState('');
  const [vigilPolicy, setVigilPolicy] = useState<TaskApprovalPolicy>('require_approval');

  const today = todayQuery.data;
  const allTasks = tasksQuery.data ?? [];
  const forYouTasks = allTasks.filter((t) => t.assignee === 'user');
  const forVigilTasks = allTasks.filter((t) => t.assignee === 'vigil');

  const openForYou = forYouTasks.filter((t) => t.status !== 'completed');
  const nextForYou = openForYou[0] ?? null;
  const nextForVigil =
    forVigilTasks.find((t) => t.status === 'pending' && t.next_run_at) ??
    forVigilTasks[0] ??
    null;

  const blockerCount = today?.blockers.items.length ?? 0;
  const calendarStatus =
    (today?.for_you.meta?.calendar_status as string | undefined) ?? 'unconfigured';
  const heartbeats =
    (today?.for_vigil.meta?.heartbeats as
      | Array<{ source: string; status: string; last_error?: string | null }>
      | undefined) ?? [];

  const todayLabel = new Date()
    .toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    })
    .toUpperCase();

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
          due_at: dueIso,
        },
        scope: `task:create:user:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setNewUserTitle('');
          setNewUserDue('');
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
    const nextStatus = task.status === 'paused' ? 'pending' : 'paused';
    updateTask.mutate({
      taskId: task.id,
      body: { status: nextStatus },
      scope: `task:pause:${task.id}:${nextStatus}`,
    });
  };

  return (
    <div className="mx-auto w-full max-w-[1120px] px-4 pb-16 pt-24 sm:px-6 sm:pt-28">
      {/* Today Banner */}
      <section className="hark-card rounded-[26px] p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
            {todayLabel}
          </p>
          <span className="text-[12px] text-[var(--text-muted)]">
            {calendarStatus === 'ok' ? 'Calendar connected' : 'Calendar not configured'}
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Next For You
            </span>
            <p className="mt-1.5 truncate text-[15px] font-medium text-[var(--text)]">
              {nextForYou ? nextForYou.title : 'No open tasks'}
            </p>
            <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
              {nextForYou ? formatTimestamp(nextForYou.due_at) : `${openForYou.length} open`}
            </span>
          </div>

          <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Next For Vigil
            </span>
            <p className="mt-1.5 truncate text-[15px] font-medium text-[var(--text)]">
              {nextForVigil ? nextForVigil.title : 'No autonomous jobs'}
            </p>
            <span className="mt-1 block text-[11.5px] text-[var(--text-muted)]">
              {nextForVigil
                ? formatTimestamp(nextForVigil.next_run_at ?? nextForVigil.scheduled_at)
                : `${forVigilTasks.length} configured`}
            </span>
          </div>

          <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
            <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
              Blockers
            </span>
            <p
              className={`mt-1.5 text-[24px] font-semibold leading-none tabular ${
                blockerCount > 0 ? 'text-[var(--signal-vermilion)]' : 'text-[var(--text)]'
              }`}
            >
              {todayQuery.isLoading ? '—' : blockerCount}
            </p>
            <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)]">
              {blockerCount > 0 ? 'Needs attention' : 'All clear'}
            </span>
          </div>
        </div>
      </section>

      {/* Two-Column Clean Typographic Task Lists */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:items-start">
        {/* For You */}
        <section className="hark-card rounded-[26px] p-5 sm:p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
              For You
            </h2>
            <span className="text-[12px] text-[var(--text-muted)] tabular">
              {openForYou.length} open
            </span>
          </div>

          <form onSubmit={handleCreateForYou} className="mt-4 flex flex-wrap gap-2">
            <input
              type="text"
              value={newUserTitle}
              onChange={(e) => setNewUserTitle(e.target.value)}
              placeholder="Add a task or reminder..."
              className="min-w-0 flex-1 rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset)] px-3 py-2 text-[13.5px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
            />
            <input
              type="datetime-local"
              value={newUserDue}
              onChange={(e) => setNewUserDue(e.target.value)}
              aria-label="Due date and time"
              className="rounded-[12px] border border-[var(--border)] bg-[var(--panel-inset)] px-2.5 py-2 text-[12px] text-[var(--text-secondary)] focus:border-[var(--border-strong)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newUserTitle.trim() || createTask.isPending}
              className="chrome-pill inline-flex h-9 items-center gap-1 rounded-[12px] px-3 text-[12.5px] font-medium text-[var(--text)] disabled:opacity-40"
            >
              <Plus size={14} />
              <span>Add</span>
            </button>
          </form>

          <ul className="mt-4 divide-y divide-[var(--border)]">
            {forYouTasks.length === 0 ? (
              <li className="py-6 text-[13px] text-[var(--text-muted)]">
                No tasks yet. Add one above or ask Vigil in Chat.
              </li>
            ) : (
              forYouTasks.map((task) => {
                const done = task.status === 'completed';
                return (
                  <li key={task.id} className="flex items-center justify-between gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => toggleUserTask(task)}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          done
                            ? 'border-[var(--text)] bg-[var(--text)] text-[var(--surface-solid)]'
                            : 'border-[var(--border-strong)]'
                        }`}
                      >
                        {done ? <Check size={11} strokeWidth={2.5} /> : null}
                      </span>
                      <span className="min-w-0">
                        <span
                          className={`block truncate text-[13.5px] font-medium ${
                            done ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]'
                          }`}
                        >
                          {task.title}
                        </span>
                        {task.due_at ? (
                          <span className="block text-[11.5px] text-[var(--text-muted)]">
                            Due {formatTimestamp(task.due_at)}
                          </span>
                        ) : null}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`Delete ${task.title}`}
                      onClick={() =>
                        deleteTask.mutate({
                          taskId: task.id,
                          scope: `task:delete:${task.id}`,
                        })
                      }
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--panel-inset)] hover:text-[var(--signal-vermilion)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </section>

        {/* For Vigil */}
        <section className="hark-card rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
              For Vigil
            </h2>
            <button
              type="button"
              onClick={() => setVigilOpen((prev) => !prev)}
              className="chrome-pill inline-flex h-8 items-center gap-1 rounded-full px-3 text-[12px] font-medium text-[var(--text)]"
            >
              <Plus size={13} />
              <span>{vigilOpen ? 'Close' : 'Schedule job'}</span>
            </button>
          </div>

          {vigilOpen ? (
            <form
              onSubmit={handleCreateForVigil}
              className="mt-4 space-y-2.5 rounded-[16px] bg-[var(--panel-inset-strong)] p-3.5"
            >
              <input
                type="text"
                value={vigilTitle}
                onChange={(e) => setVigilTitle(e.target.value)}
                placeholder="Job title (e.g. Weekly Inbox Digest)"
                className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none"
              />
              <textarea
                value={vigilInstruction}
                onChange={(e) => setVigilInstruction(e.target.value)}
                placeholder="Exact instruction for Vigil to execute..."
                rows={2}
                className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-2 text-[13px] text-[var(--text)] focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={vigilCron}
                  onChange={(e) => setVigilCron(e.target.value)}
                  placeholder="Cron (e.g. 0 8 * * 1-5)"
                  className="min-w-0 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12.5px] text-[var(--text)] focus:outline-none"
                />
                <select
                  value={vigilPolicy}
                  onChange={(e) => setVigilPolicy(e.target.value as TaskApprovalPolicy)}
                  className="rounded-[10px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[12.5px] text-[var(--text)]"
                >
                  <option value="require_approval">Require approval</option>
                  <option value="pre_approved">Pre-approved</option>
                  <option value="none">Read/local only</option>
                </select>
                <button
                  type="submit"
                  disabled={!vigilTitle.trim() || !vigilInstruction.trim() || createTask.isPending}
                  className="rounded-[10px] bg-[var(--chrome-active-bg)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--chrome-active-ink)] disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </form>
          ) : null}

          <ul className="mt-4 divide-y divide-[var(--border)]">
            {forVigilTasks.length === 0 ? (
              <li className="py-6 text-[13px] text-[var(--text-muted)]">
                No autonomous tasks scheduled yet.
              </li>
            ) : (
              forVigilTasks.map((task) => (
                <li key={task.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
                        {task.title}
                      </span>
                      <span className="rounded bg-[var(--panel-inset)] px-1.5 py-0.5 text-[10.5px] uppercase tracking-wide text-[var(--text-muted)]">
                        {task.status}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--text-muted)]">
                      {task.recurrence_rule ? `Cron: ${task.recurrence_rule} · ` : ''}
                      Next: {formatTimestamp(task.next_run_at ?? task.scheduled_at)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title={task.status === 'paused' ? 'Resume' : 'Pause'}
                      onClick={() => togglePauseVigil(task)}
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
                    >
                      {task.status === 'paused' ? <Play size={13} /> : <Pause size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runTaskNow.mutate({
                          taskId: task.id,
                          scope: `task:run:${task.id}:${Date.now()}`,
                        })
                      }
                      className="rounded-md border border-[var(--border)] px-2 py-1 text-[11.5px] font-medium text-[var(--text)] hover:border-[var(--border-strong)]"
                    >
                      Run now
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${task.title}`}
                      onClick={() =>
                        deleteTask.mutate({
                          taskId: task.id,
                          scope: `task:delete:${task.id}`,
                        })
                      }
                      className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--panel-inset)] hover:text-[var(--signal-vermilion)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>

          {heartbeats.length > 0 ? (
            <div className="mt-4 border-t border-[var(--border)] pt-3.5">
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-muted)]">
                Subsystem Liveness
              </p>
              <div className="mt-2 flex flex-wrap gap-3 text-[12px] text-[var(--text-secondary)]">
                {heartbeats.map((hb) => (
                  <span key={hb.source} className="inline-flex items-center gap-1.5">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        background:
                          hb.status === 'healthy'
                            ? 'var(--signal-emerald, #16a34a)'
                            : hb.status === 'never_ran'
                              ? 'var(--text-muted)'
                              : 'var(--signal-vermilion)',
                      }}
                    />
                    <span>
                      {hb.source}: {hb.status}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default TasksWorkspaceView;
