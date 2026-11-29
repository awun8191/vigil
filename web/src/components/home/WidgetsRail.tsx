import { ArrowUpRight, CalendarDays, Gauge, Hash, Mail, MessageSquarePlus, PinOff, Plus, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import type { ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import { useConnectors, useLimits } from '@/queries/settings';
import { usePinnedWidgets } from '@/components/chat/ArtifactCard';
import { useDeleteWidget, useWidgets, useWidgetsStream } from '@/queries/widgets';
import { buildThemedMicroAppSrcDoc } from '@/components/widgets/microAppTheme';
import { WidgetView } from '@/components/widgets/registry';

type IconType = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

/** A quiet counterpoint to the briefing spring: slide, settle, then stay still. */
function slideIn(reduced: boolean, delay: number) {
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, x: 18 },
    animate: { opacity: 1, x: 0 },
    transition: { duration: reduced ? 0.2 : 0.45, delay, ease: 'easeOut' as const },
  };
}

const ICONS: Record<string, IconType> = {
  mail: Mail,
  gmail: Mail,
  calendar: CalendarDays,
  slack: Hash,
  drive: Gauge,
};

function iconFor(connectorId: string): IconType {
  const key = Object.keys(ICONS).find((k) => connectorId.toLowerCase().includes(k));
  return key ? (ICONS[key] as IconType) : Gauge;
}

/** Backend connector status to a single indicator shade: status is verbal, the dot just marks it. */
function toneFor(status: string): string {
  const s = status.toLowerCase();
  if (s === 'active' || s === 'connected' || s === 'ok') return 'var(--text)';
  if (s === 'error' || s === 'revoked' || s === 'expired') return 'color-mix(in srgb, var(--text) 90%, transparent)';
  return 'color-mix(in srgb, var(--text) 30%, transparent)';
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
      <div className="truncate text-[11.5px] font-medium text-[var(--text-muted)]">{label}</div>
      <div className="mt-1.5 truncate text-[20px] font-medium tracking-heading">{value}</div>
    </div>
  );
}

export function WidgetsRail() {
  const navigate = useNavigate();
  const connectors = useConnectors();
  const limits = useLimits();
  const { widgets, unpinWidget } = usePinnedWidgets();
  const reduced = useReducedMotion() ?? false;

  const accounts = connectors.data ?? [];
  const panelsQuery = useWidgets();
  useWidgetsStream();
  const panels = panelsQuery.data ?? [];
  const deleteWidget = useDeleteWidget();

  return (
    <aside aria-label="Widgets" className="flex flex-col gap-4">
      <motion.section {...slideIn(reduced, 0.04)} className="hark-card rounded-[24px] p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[16px] font-semibold">
            Your panels
          </div>
          {panelsQuery.isSuccess && panels.length > 0 ? (
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text)]">
              {panels.length}
            </span>
          ) : null}
        </div>

        <div className="scroll-soft mt-4 max-h-[420px] space-y-3 overflow-y-auto pr-0.5">
          {panelsQuery.isPending ? (
            <p className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              Loading panels...
            </p>
          ) : panelsQuery.isError ? (
            <div className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
              <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
                Panels are unavailable right now.
              </p>
              <button
                type="button"
                onClick={() => void panelsQuery.refetch()}
                className="mt-1.5 cursor-pointer text-[13px] font-medium text-[var(--text)] hover:underline"
              >
                Retry
              </button>
            </div>
          ) : panels.length === 0 ? (
            <p className="rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              No panels yet. Ask the model to create one from chat.
            </p>
          ) : (
            panels.map((panel) => (
              <div
                key={panel.id}
                className="overflow-hidden rounded-[16px] bg-[var(--panel-inset-strong)] p-4"
              >
                <WidgetView
                  widget={panel}
                  trailing={
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/agent/chat?prompt=${encodeURIComponent(`About my "${panel.title}" panel: `)}`,
                          )
                        }
                        aria-label={`Ask Vigil about ${panel.title}`}
                        title="Ask Vigil about this panel"
                        className="cursor-pointer rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--accent)]"
                      >
                        <MessageSquarePlus size={13} strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          deleteWidget.mutate({ widgetId: panel.id, scope: `widget-delete:${panel.id}` })
                        }
                        disabled={deleteWidget.isPending}
                        aria-label={`Remove ${panel.title}`}
                        title="Remove panel"
                        className="cursor-pointer rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-50"
                      >
                        <X size={13} strokeWidth={1.75} />
                      </button>
                    </>
                  }
                  onAskVigil={(prompt) =>
                    navigate(
                      `/agent/chat?prompt=${encodeURIComponent(
                        prompt || `About my "${panel.title}" panel: `,
                      )}`,
                    )
                  }
                  onRefreshPanel={() => void panelsQuery.refetch()}
                />
              </div>
            ))
          )}
        </div>
      </motion.section>
      {widgets.length > 0 ? (
        <motion.section {...slideIn(reduced, 0.08)} className="hark-card rounded-[24px] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[16px] font-semibold">
              Pinned Micro-Apps
            </div>
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text)]">
              {widgets.length}
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {widgets.map((widget) => (
              <div
                key={widget.id}
                className="overflow-hidden rounded-[16px] bg-[var(--panel-inset-strong)] p-4"
              >
                <div className="flex items-center justify-between gap-2 pb-2">
                  <span className="truncate text-[13px] font-medium text-[var(--text)]">
                    {widget.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => unpinWidget(widget.id)}
                    aria-label={`Unpin ${widget.name}`}
                    title="Unpin widget"
                    className="cursor-pointer text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                  >
                    <PinOff size={13} strokeWidth={1.75} />
                  </button>
                </div>
                {widget.format === 'html' ? (
                  <iframe
                    sandbox="allow-scripts"
                    srcDoc={buildThemedMicroAppSrcDoc(widget.content)}
                    title={widget.name}
                    className="h-44 w-full rounded-[14px] bg-transparent"
                  />
                ) : (
                  <pre className="max-h-36 overflow-auto rounded-[14px] bg-[var(--panel-inset)] p-2 font-mono text-[11px] text-[var(--text-muted)]">
                    {widget.content || '// Content ready'}
                  </pre>
                )}
              </div>
            ))}
          </div>
        </motion.section>
      ) : null}
        <motion.section {...slideIn(reduced, 0.12)} className="hark-card rounded-[24px] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[16px] font-semibold">
              Limits
            </div>
            <span className="text-[12px] font-medium text-[var(--text-muted)]">Run budget</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <Stat
              label="Steps"
              value={limits.data ? String(limits.data.max_steps_per_run) : '-'}
            />
            <Stat
              label="Cost"
              value={limits.data ? `$${limits.data.max_cost_usd_per_run.toFixed(2)}` : '-'}
            />
            <Stat
              label="Timeout"
              value={limits.data ? `${Math.round(limits.data.run_timeout_seconds / 60)}m` : '-'}
            />
          </div>
        </motion.section>

        <motion.section {...slideIn(reduced, 0.2)} className="hark-card rounded-[24px] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[16px] font-semibold">
              Vigil is watching
            </div>
            <button
              type="button"
              onClick={() => navigate('/agent/settings')}
              className="rounded-full px-2 py-1 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
            >
              Manage
            </button>
          </div>

          {accounts.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {accounts.map((account) => {
                const Icon = iconFor(account.connector_id);
                return (
                  <li
                    key={account.id}
                    className="flex items-center justify-between rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3"
                  >
                    <span className="flex min-w-0 items-center gap-2.5 text-[13px] font-medium">
                      <Icon
                        size={15}
                        strokeWidth={1.5}
                        className="shrink-0 text-[var(--text-muted)]"
                      />
                      <span className="truncate">{account.account_label}</span>
                    </span>
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: toneFor(account.status) }}
                      role="img"
                      aria-label={account.status.replace(/_/g, ' ')}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              {connectors.isLoading ? 'Checking connectors...' : 'No connectors linked yet.'}
            </p>
          )}
        </motion.section>

        <motion.div {...slideIn(reduced, 0.28)}>
          <button
            type="button"
            onClick={() => navigate('/agent/chat')}
            className="hark-card flex h-12 w-full items-center justify-center gap-2 rounded-[24px] text-[13px] font-medium text-[var(--text)] transition-opacity hover:opacity-80"
          >
            <Plus size={16} strokeWidth={1.5} />
            Ask Vigil for something
            <ArrowUpRight size={14} strokeWidth={1.5} />
          </button>
        </motion.div>
    </aside>
  );
}

export default WidgetsRail;
