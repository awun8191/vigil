import { MessageSquarePlus, Plus, X } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import type { DeliverableItem } from '@/components/chat/ArtifactCard';
import { ArtifactCard, usePinnedWidgets } from '@/components/chat/ArtifactCard';
import { useDeleteWidget, useWidgets, useWidgetsStream } from '@/queries/widgets';
import { WidgetView } from '@/components/widgets/registry';

/** A quiet counterpoint to the briefing spring: slide, settle, then stay still. */
function slideIn(reduced: boolean, delay: number) {
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduced ? 0.2 : 0.4, delay, ease: 'easeOut' as const },
  };
}

export function WidgetsRail({ onCreatePanel }: { onCreatePanel?: () => void } = {}) {
  const navigate = useNavigate();
  const { widgets } = usePinnedWidgets();
  const reduced = useReducedMotion() ?? false;

  const panelsQuery = useWidgets();
  useWidgetsStream();
  const panels = panelsQuery.data ?? [];
  const deleteWidget = useDeleteWidget();

  return (
    <div aria-label="Widgets" className="flex flex-col gap-4">
      <motion.section {...slideIn(reduced, 0.04)} className="hark-card rounded-[26px] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
            <span>Your panels</span>
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
            />
          </div>
          {onCreatePanel ? (
            <button
              type="button"
              onClick={onCreatePanel}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[12px] border border-[var(--border-strong)] bg-[var(--panel-inset)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] active:scale-95"
            >
              <Plus size={13} strokeWidth={2} className="text-[var(--accent)]" />
              <span>New panel</span>
            </button>
          ) : null}
        </div>

        <div className="scroll-soft mt-4 max-h-[420px] space-y-2.5 overflow-y-auto pr-0.5">
          {panelsQuery.isPending ? (
            <p className="rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] leading-relaxed text-[var(--text-muted)]">
              Loading panels...
            </p>
          ) : panelsQuery.isError ? (
            <div className="rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3.5">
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
            <p className="rounded-[18px] border border-dashed border-[var(--border-strong)] bg-[var(--panel-inset)] px-4 py-4 text-[13px] leading-relaxed text-[var(--text-muted)]">
              No panels yet. Tap New panel or ask Vigil to track something from chat.
            </p>
          ) : (
            panels.map((panel) => (
              <div
                key={panel.id}
                className="overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] p-4 transition-colors hover:border-[var(--border-strong)]"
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
              Pinned
            </div>
            <span className="text-[12px] font-medium tabular text-[var(--text-muted)]">
              {widgets.length}
            </span>
          </div>

          <div className="mt-2 -mb-2">
            {widgets.map((widget) => (
              <ArtifactCard
                key={widget.id}
                compact
                item={{
                  id: widget.id,
                  artifactId: widget.artifactId,
                  name: widget.name,
                  path: widget.name,
                  sizeBytes: 0,
                  sha256: null,
                  preview: widget.content || null,
                  format: widget.format as DeliverableItem['format'],
                }}
              />
            ))}
          </div>
        </motion.section>
      ) : null}
    </div>
  );
}

export default WidgetsRail;
