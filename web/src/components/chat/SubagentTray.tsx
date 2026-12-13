import { memo, useRef, useState } from 'react';
import { Bot, ChevronDown, ChevronUp, Download, Eye, FileText, Send, Square, X } from 'lucide-react';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import { DocumentModal } from '@/components/ui/DocumentModal';
import { ScrollableRegion } from '@/components/ui/ScrollableRegion';
import { api } from '@/lib/api';
import { useCancelRun, useRunArtifacts, useSessionSubagents, useSteerRun, useViewSubagent } from '@/queries/runs';
import type { SteeringPriority, SubagentDocumentRef, SubagentRun } from '@/types';

function extractSummaryPreview(compressed: string | null, error: string | null): string {
  if (compressed && compressed.trim()) {
    const bodyLines = compressed
      .trim()
      .split('\n')
      .filter((line) => !line.startsWith('[SUBAGENT PROVENANCE |') && !line.startsWith('Documents:'));
    const body = bodyLines.join('\n').trim();
    if (body) return body;
  }
  if (error && error.trim()) return error.trim();
  return 'Finished in background.';
}

function statusDotColor(status: SubagentRun['status']): string {
  switch (status) {
    case 'completed':
      return 'var(--signal-emerald)';
    case 'failed':
      return 'var(--signal-vermilion)';
    case 'cancelled':
      return 'var(--text-muted)';
    default:
      return 'var(--signal-amber)';
  }
}

function statusLabel(status: SubagentRun['status']): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'running':
      return 'Running';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Stopped';
  }
}

function summarizeVisible(visible: SubagentRun[]): {
  label: string;
  hasActive: boolean;
  hasFailed: boolean;
  dotColor: string;
} {
  const activeCount = visible.filter((s) => s.status === 'queued' || s.status === 'running').length;
  const completedCount = visible.filter((s) => s.status === 'completed').length;
  const failedCount = visible.filter((s) => s.status === 'failed').length;
  const cancelledCount = visible.filter((s) => s.status === 'cancelled').length;

  const hasActive = activeCount > 0;
  const hasFailed = failedCount > 0;
  const dotColor = hasActive
    ? 'var(--signal-amber)'
    : hasFailed
      ? 'var(--signal-vermilion)'
      : completedCount > 0
        ? 'var(--signal-emerald)'
        : 'var(--text-muted)';

  if (visible.length === 1) {
    const only = visible[0]!;
    return {
      label: `${only.role} · ${statusLabel(only.status)}`,
      hasActive,
      hasFailed,
      dotColor,
    };
  }

  const parts: string[] = [];
  if (activeCount > 0) parts.push(`${activeCount} running`);
  if (completedCount > 0) parts.push(`${completedCount} completed`);
  if (failedCount > 0) parts.push(`${failedCount} failed`);
  if (cancelledCount > 0) parts.push(`${cancelledCount} stopped`);

  const prefix = `${visible.length} subagents`;
  return {
    label: parts.length > 0 ? `${prefix} · ${parts.join(', ')}` : prefix,
    hasActive,
    hasFailed,
    dotColor,
  };
}

async function triggerArtifactDownload(artifactId: string, filename: string): Promise<void> {
  const blob = await api.downloadArtifactBlob(artifactId);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'document';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function mergeDocuments(
  docs: SubagentDocumentRef[] | undefined,
  artifacts: Array<{ id: string; kind: string; path: string }> | undefined,
): SubagentDocumentRef[] {
  const map = new Map<string, SubagentDocumentRef>();
  for (const d of docs ?? []) {
    const key = d.artifact_id ? `art:${d.artifact_id}` : `path:${d.path ?? d.name}`;
    map.set(key, d);
  }
  for (const art of artifacts ?? []) {
    const name = art.path.split('/').pop() || art.path;
    map.set(`art:${art.id}`, {
      name,
      path: art.path,
      artifact_id: art.id,
      kind: art.kind,
      relation: 'generated',
    });
  }
  return [...map.values()];
}

export const SubagentTray = memo(function SubagentTray({
  sessionId,
}: {
  sessionId: string | null;
}) {
  const { data: subagents = [] } = useSessionSubagents(sessionId);
  const cancelRun = useCancelRun();
  const steerRun = useSteerRun();
  const viewSubagent = useViewSubagent(sessionId);

  const mountedAtRef = useRef<number>(Date.now());
  const [expanded, setExpanded] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Record<string, true>>({});
  const [steeringRunId, setSteeringRunId] = useState<string | null>(null);
  const [steerInput, setSteerInput] = useState('');
  const [steerPriority, setSteerPriority] = useState<SteeringPriority>('next_step');
  const [viewedRun, setViewedRun] = useState<SubagentRun | null>(null);
  const viewedArtifacts = useRunArtifacts(viewedRun?.run_id ?? null);

  const visible = subagents.filter((item) => {
    const isActive = item.status === 'queued' || item.status === 'running';
    if (isActive) return true;
    if (dismissedIds[item.run_id]) return false;
    // Hide already viewed/injected historical runs from prior page loads so old badges don't pile up
    if (item.viewed_at !== null || item.injected_at !== null) {
      const ts = Date.parse(item.completed_at ?? item.created_at);
      if (Number.isFinite(ts) && ts < mountedAtRef.current) return false;
    }
    return true;
  });

  if (visible.length === 0) return null;

  const summary = summarizeVisible(visible);
  const finishedItems = visible.filter(
    (s) => s.status === 'completed' || s.status === 'failed' || s.status === 'cancelled',
  );

  const handleDismissAllFinished = () => {
    setDismissedIds((prev) => {
      const next = { ...prev };
      for (const item of finishedItems) {
        next[item.run_id] = true;
      }
      return next;
    });
    if (finishedItems.length === visible.length) {
      setExpanded(false);
    }
  };

  const handleOpenView = async (sub: SubagentRun) => {
    setViewedRun(sub);
    try {
      const updated = await viewSubagent.mutateAsync(sub.run_id);
      setViewedRun(updated);
    } catch {
      // Keep local snapshot open if view persistence fails cleanly
    }
  };

  const handleSendSteer = async (runId: string) => {
    const text = steerInput.trim();
    if (!text) return;
    try {
      await steerRun.mutateAsync({
        runId,
        body: { instruction: text, priority: steerPriority },
        scope: `steer:${runId}:${Date.now()}`,
      });
      setSteerInput('');
      setSteeringRunId(null);
    } catch {
      // Mutation error stays contained
    }
  };

  const modalDocs = viewedRun ? mergeDocuments(viewedRun.documents, viewedArtifacts.data) : [];

  return (
    <>
      <div className="mb-2 flex flex-col items-center" aria-label="Background subagents">
        {!expanded ? (
          <div className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-solid)] px-3 py-1.5 text-[12px] text-[var(--text)] shadow-[var(--shadow)] backdrop-blur-md">
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-expanded={false}
              className="flex min-w-0 cursor-pointer items-center gap-2 text-left"
            >
              <Bot size={13} className="shrink-0 text-[var(--text-muted)]" />
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${summary.hasActive ? 'animate-pulse' : ''}`}
                style={{ background: summary.dotColor }}
              />
              <span className="truncate font-medium">{summary.label}</span>
              <ChevronUp size={13} className="shrink-0 text-[var(--text-muted)]" />
            </button>
            {!summary.hasActive && finishedItems.length > 0 ? (
              <button
                type="button"
                aria-label="Dismiss finished subagents"
                onClick={handleDismissAllFinished}
                className="ml-0.5 rounded-full p-0.5 text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]"
              >
                <X size={12} />
              </button>
            ) : null}
          </div>
        ) : (
          <div className="w-full overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--surface-solid)] shadow-[var(--shadow)] backdrop-blur-xl">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2">
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-expanded={true}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-[12px] font-medium text-[var(--text)]"
              >
                <Bot size={13} className="shrink-0 text-[var(--text-muted)]" />
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${summary.hasActive ? 'animate-pulse' : ''}`}
                  style={{ background: summary.dotColor }}
                />
                <span className="truncate">{summary.label}</span>
              </button>
              <div className="flex shrink-0 items-center gap-1">
                {finishedItems.length > 0 ? (
                  <button
                    type="button"
                    onClick={handleDismissAllFinished}
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]"
                  >
                    Clear finished
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label="Collapse subagents"
                  onClick={() => setExpanded(false)}
                  className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]"
                >
                  <ChevronDown size={14} />
                </button>
              </div>
            </div>

            <div className="max-h-[260px] divide-y divide-[var(--border)] overflow-y-auto">
              {visible.map((sub) => {
                const isActive = sub.status === 'queued' || sub.status === 'running';
                const isSteering = steeringRunId === sub.run_id;
                const preview = extractSummaryPreview(sub.compressed_summary, sub.error);
                const docs = sub.documents ?? [];

                return (
                  <div key={sub.run_id} className="px-3.5 py-2.5 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 shrink-0 rounded-full ${isActive ? 'animate-pulse' : ''}`}
                          style={{ background: statusDotColor(sub.status) }}
                        />
                        <span className="truncate font-semibold text-[var(--text)]">
                          {sub.role}
                        </span>
                        <span className="shrink-0 rounded-full bg-[var(--panel-inset-strong)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                          {statusLabel(sub.status)}
                        </span>
                        {sub.reasoning_effort ? (
                          <span className="shrink-0 rounded-full bg-[var(--panel-inset)] px-2 py-0.5 text-[10.5px] capitalize text-[var(--text-muted)]">
                            {sub.reasoning_effort}
                          </span>
                        ) : null}
                        {sub.step_count > 0 ? (
                          <span className="shrink-0 text-[11px] tabular text-[var(--text-muted)]">
                            {sub.step_count} {sub.step_count === 1 ? 'step' : 'steps'}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isActive ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSteeringRunId(isSteering ? null : sub.run_id);
                                setSteerInput('');
                              }}
                              className="rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] transition-opacity hover:opacity-85"
                            >
                              {isSteering ? 'Close' : 'Steer'}
                            </button>
                            <button
                              type="button"
                              disabled={cancelRun.isPending}
                              onClick={() =>
                                cancelRun.mutate({
                                  runId: sub.run_id,
                                  scope: `subagent:cancel:${sub.run_id}`,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--tag-urgent-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--signal-vermilion)] transition-opacity hover:opacity-85 disabled:opacity-40"
                            >
                              <Square size={10} fill="currentColor" />
                              Stop
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleOpenView(sub)}
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--btn-primary-ink)] transition-opacity hover:opacity-90"
                            >
                              <Eye size={11} />
                              View
                            </button>
                            <button
                              type="button"
                              aria-label={`Dismiss ${sub.role} subagent badge`}
                              onClick={() =>
                                setDismissedIds((prev) => ({ ...prev, [sub.run_id]: true }))
                              }
                              className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]"
                            >
                              <X size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {!isActive ? (
                      <p className="mt-1.5 line-clamp-3 whitespace-pre-line pl-4 text-[11.5px] leading-snug text-[var(--text-muted)]">
                        {preview}
                      </p>
                    ) : null}

                    {docs.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 pl-4">
                        {docs.map((doc) => {
                          const key = doc.artifact_id ?? doc.path ?? doc.name;
                          return doc.artifact_id ? (
                            <button
                              key={key}
                              type="button"
                              onClick={() => void triggerArtifactDownload(doc.artifact_id!, doc.name)}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text)] hover:bg-[var(--panel-inset-strong)]"
                            >
                              <FileText size={10} className="text-[var(--text-muted)]" />
                              <span className="max-w-[160px] truncate">{doc.name}</span>
                              <Download size={10} className="text-[var(--text-muted)]" />
                            </button>
                          ) : (
                            <span
                              key={key}
                              title={doc.path ?? doc.name}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]"
                            >
                              <FileText size={10} />
                              <span className="max-w-[160px] truncate">{doc.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    ) : null}

                    {isActive && isSteering ? (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={steerInput}
                          onChange={(e) => setSteerInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && steerInput.trim()) {
                              e.preventDefault();
                              void handleSendSteer(sub.run_id);
                            }
                          }}
                          placeholder="Steer subagent mid-run..."
                          className="h-8 min-w-[180px] flex-1 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-3 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
                        />
                        <select
                          aria-label="Steering priority"
                          value={steerPriority}
                          onChange={(e) => setSteerPriority(e.target.value as SteeringPriority)}
                          className="h-8 rounded-full border border-[var(--border)] bg-[var(--panel-inset)] px-2.5 text-[11px] text-[var(--text)] outline-none"
                        >
                          <option value="next_step">Next turn</option>
                          <option value="urgent">Urgent</option>
                        </select>
                        <button
                          type="button"
                          disabled={steerRun.isPending || !steerInput.trim()}
                          onClick={() => void handleSendSteer(sub.run_id)}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--btn-primary-bg)] px-3 text-[11px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-40"
                        >
                          <Send size={11} />
                          Send
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <DocumentModal
        open={viewedRun !== null}
        onClose={() => setViewedRun(null)}
        ariaLabel="Subagent output and provenance"
        title={viewedRun ? `Subagent · ${viewedRun.role}` : 'Subagent'}
        maxWidthClass="max-w-3xl"
      >
        {viewedRun ? (
          <div className="space-y-4 overflow-y-auto rounded-[26px] border border-[var(--border)] bg-[var(--panel-bg)] p-5 text-[13px] text-[var(--text)] shadow-2xl">
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel-inset)] p-4 text-[12px]">
              <div className="font-semibold text-[var(--text)]">Provenance</div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                <div>
                  <dt className="text-[11px] text-[var(--text-muted)]">Subagent Run</dt>
                  <dd className="font-mono text-[11.5px]">{viewedRun.run_id.slice(0, 12)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--text-muted)]">Status</dt>
                  <dd>{statusLabel(viewedRun.status)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--text-muted)]">Reasoning</dt>
                  <dd className="capitalize">{viewedRun.reasoning_effort ?? 'default'}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--text-muted)]">Steps</dt>
                  <dd className="tabular">
                    {viewedRun.step_count} steps
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--text-muted)]">Context Injection</dt>
                  <dd>
                    {viewedRun.injected_at
                      ? 'Compressed summary injected'
                      : 'Queued for next follow-up'}
                  </dd>
                </div>
                {viewedRun.completed_at ? (
                  <div>
                    <dt className="text-[11px] text-[var(--text-muted)]">Completed</dt>
                    <dd>{new Date(viewedRun.completed_at).toLocaleTimeString()}</dd>
                  </div>
                ) : null}
              </dl>
            </div>

            {modalDocs.length > 0 ? (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel-inset)] p-4">
                <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Referenced &amp; Generated Documents
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {modalDocs.map((doc) => {
                    const key = doc.artifact_id ?? doc.path ?? doc.name;
                    return (
                      <div
                        key={key}
                        className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel-bg)] px-3 py-1 text-[12px]"
                      >
                        <FileText size={13} className="text-[var(--text-muted)]" />
                        <span className="font-medium">{doc.name}</span>
                        <span className="text-[10.5px] uppercase text-[var(--text-muted)]">
                          {doc.relation}
                        </span>
                        {doc.artifact_id ? (
                          <button
                            type="button"
                            onClick={() => void triggerArtifactDownload(doc.artifact_id!, doc.name)}
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--panel-inset-strong)] px-2 py-0.5 text-[11px] font-medium hover:opacity-85"
                          >
                            <Download size={11} />
                            Download
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {viewedRun.compressed_summary ? (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel-inset-strong)] p-4">
                <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Compressed Provenance Summary (Used for Follow-up Context)
                </div>
                <ScrollableRegion
                  label="Compressed provenance summary"
                  className="scroll-soft mt-2 max-h-[28vh] overflow-y-auto rounded-[10px] text-[12.5px]"
                >
                  <MarkdownContent content={viewedRun.compressed_summary} />
                </ScrollableRegion>
              </div>
            ) : null}

            <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel-bg)] p-4">
              <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Archived Full Output (Excluded from Compaction)
              </div>
              {viewedRun.error ? (
                <p className="mt-2 whitespace-pre-wrap text-[12.5px] text-[var(--signal-vermilion)]">
                  {viewedRun.error}
                </p>
              ) : null}
              <ScrollableRegion
                label="Archived full output"
                className="scroll-soft mt-2 max-h-[45vh] overflow-y-auto rounded-[10px] text-[13px]"
              >
                <MarkdownContent content={viewedRun.full_output || '(No output produced.)'} />
              </ScrollableRegion>
            </div>
          </div>
        ) : null}
      </DocumentModal>
    </>
  );
});
