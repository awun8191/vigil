import { MessageSquarePlus, PinOff, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useConnectors } from '@/queries/settings';
import { usePinnedWidgets } from '@/components/chat/ArtifactCard';
import { useDeleteWidget, useWidgets, useWidgetsStream } from '@/queries/widgets';
import { buildThemedMicroAppSrcDoc } from '@/components/widgets/microAppTheme';
import { WidgetView } from '@/components/widgets/registry';

/** A quiet counterpoint to the briefing spring: slide, settle, then stay still. */
function slideIn(reduced: boolean, delay: number) {
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduced ? 0.2 : 0.4, delay, ease: 'easeOut' as const },
  };
}

/** Backend connector status to a single 6px dot shade: status is verbal, the dot marks live state. */
function toneFor(status: string): string {
  const s = status.toLowerCase();
  if (s === 'active' || s === 'connected' || s === 'ok') return 'var(--text)';
  if (s === 'error' || s === 'revoked' || s === 'expired') return 'var(--signal-vermilion)';
  return 'color-mix(in srgb, var(--text) 30%, transparent)';
}

export function WidgetsRail() {
  const navigate = useNavigate();
  const connectors = useConnectors();
  const { widgets, unpinWidget } = usePinnedWidgets();
  const reduced = useReducedMotion() ?? false;

  const accounts = connectors.data ?? [];
  const panelsQuery = useWidgets();
  useWidgetsStream();
  const panels = panelsQuery.data ?? [];
  const deleteWidget = useDeleteWidget();

  return (
    <div aria-label="Widgets" className="flex flex-col gap-4">
      <motion.section {...slideIn(reduced, 0.04)} className="hark-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <div className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            Your panels
          </div>
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[var(--text)]"
          />
        </div>

        <div className="scroll-soft mt-4 max-h-[420px] space-y-2.5 overflow-y-auto pr-0.5">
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
              No panels yet. Ask Vigil to track something from chat.
            </p>
          ) : (
            panels.map((panel) => (
              <div
                key={panel.id}
                className="overflow-hidden rounded-[16px] bg-[var(--panel-inset-strong)] p-4"
              >
                <WidgetView
                  widget={panel}
                  hideIcon
                  trailing={
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          navigate('/agent/chat', {
                            state: { seed: `About my "${panel.title}" panel: ` },
                          })
                        }
                        aria-label={`Ask Vigil about ${panel.title}`}
                        title="Ask Vigil about this panel"
                        className="cursor-pointer rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[var(--text)]"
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
                    navigate('/agent/chat', {
                      state: { seed: prompt || `About my "${panel.title}" panel: ` },
                    })
                  }
                  onRefreshPanel={() => void panelsQuery.refetch()}
                />
              </div>
            ))
          )}
        </div>
      </motion.section>

      {widgets.length > 0 ? (
        <motion.section {...slideIn(reduced, 0.08)} className="hark-card rounded-[26px] p-5 sm:p-6">
          <div className="flex items-center justify-between">
            <div className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
              Pinned Micro-Apps
            </div>
            <span className="text-[12px] font-medium tabular text-[var(--text-muted)]">
              {widgets.length}
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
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

      <motion.section {...slideIn(reduced, 0.12)} className="hark-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <div className="text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            Vigil is watching
          </div>
          <button
            type="button"
            onClick={() => navigate('/agent/settings/connectors')}
            className="text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            Manage
          </button>
        </div>

        {accounts.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {accounts.map((account) => (
              <li
                key={account.id}
                className="flex items-center justify-between gap-3 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13px] font-medium text-[var(--text)]">
                    {account.account_label}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-[11.5px] font-medium text-[var(--text-muted)]">
                  <span>{account.connector_id}</span>
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: toneFor(account.status) }}
                    role="img"
                    aria-label={account.status.replace(/_/g, ' ')}
                  />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
            {connectors.isLoading ? 'Checking connectors...' : 'No connectors linked yet.'}
          </p>
        )}
      </motion.section>
    </div>
  );
}

export default WidgetsRail;
