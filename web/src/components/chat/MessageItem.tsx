import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ThumbsDown,
} from 'lucide-react';
import type { Artifact, RunAttachmentItem, StreamMessage } from '@/types';
import { Bubble, BubbleContent } from '@/components/ui/c-message-3-utils/bubble';
import { MarkdownContent } from './MarkdownContent';
import { ThinkingCapsule } from './ThinkingCapsule';
import {
  ArtifactCard,
  buildDeliverables,
  detectDeliverableFormat,
  type DeliverableItem,
} from './ArtifactCard';
import { LiveBrowserCard, buildBrowserPreviews } from './LiveBrowserCard';
import { useCreateErrata } from '@/queries/errata';
import { runArtifactsKey, useRunArtifacts, useRunSteps } from '@/queries/runs';

interface Props {
  message: StreamMessage;
  /** Set when this message opens a new day, rendered as a labelled divider. */
  divider?: string;
  /**
   * 0 keeps the entry instant; N staggers the pop, so a thread opened from
   * cold bounces in sequence instead of landing as one slab.
   */
  staggerIndex?: number;
  /** True only when this message belongs to the currently active streaming run. */
  isActiveRun?: boolean;
}

const metaTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

const enterSpring = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 26,
  mass: 0.9,
};

const ATTACHED_BLOCK_MARKER = '[Attached Files in /workspace]';
const DEFAULT_ATTACHMENT_PROMPT = 'Please inspect the attached file(s) and help me with them.';

function parseUserMessageContent(rawContent: string): {
  cleanText: string;
  parsedAttachments: RunAttachmentItem[];
  hasAttachmentMarker: boolean;
} {
  const markerIdx = rawContent.indexOf(ATTACHED_BLOCK_MARKER);
  if (markerIdx === -1) {
    return { cleanText: rawContent, parsedAttachments: [], hasAttachmentMarker: false };
  }
  const head = rawContent.slice(0, markerIdx).trim();
  const cleanText = head === DEFAULT_ATTACHMENT_PROMPT ? '' : head;
  const tail = rawContent.slice(markerIdx + ATTACHED_BLOCK_MARKER.length);
  const parsedAttachments: RunAttachmentItem[] = [];
  const lineRe = /^-\s+`([^`]+)`\s+\(path:\s+`([^`]+)`,\s+type:\s+`([^`]+)`,\s+size:\s+(\d+)\s+B\)/;
  for (const line of tail.split(/\r?\n/)) {
    const trimmed = line.trim();
    const match = lineRe.exec(trimmed);
    if (match) {
      parsedAttachments.push({
        name: match[1] ?? 'file',
        workspace_path: match[2] ?? '/workspace/file',
        content_type: match[3] ?? 'application/octet-stream',
        size_bytes: Number(match[4] ?? 0),
      });
    }
  }
  return { cleanText, parsedAttachments, hasAttachmentMarker: true };
}

type IntersectionCallback = () => void;

const LAZY_ROOT_MARGIN = '300px';
let sharedObserver: IntersectionObserver | null = null;
let sharedObserverCtor: typeof IntersectionObserver | null = null;
const observerCallbacks = new Map<Element, IntersectionCallback>();

function getSharedIntersectionObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null;
  if (sharedObserver && sharedObserverCtor === IntersectionObserver) {
    return sharedObserver;
  }
  if (sharedObserver) {
    sharedObserver.disconnect();
  }
  sharedObserverCtor = IntersectionObserver;
  sharedObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const cb = observerCallbacks.get(entry.target);
        if (cb) {
          observerCallbacks.delete(entry.target);
          sharedObserver?.unobserve(entry.target);
          cb();
        }
      }
      if (observerCallbacks.size === 0 && sharedObserver) {
        sharedObserver.disconnect();
        sharedObserver = null;
        sharedObserverCtor = null;
      }
    },
    { rootMargin: LAZY_ROOT_MARGIN },
  );
  return sharedObserver;
}

/**
 * One-way visibility latch backed by a shared IntersectionObserver (300px rootMargin).
 * Falls back to eager visibility when IntersectionObserver is unavailable (e.g. jsdom/SSR).
 */
function useLazyVisible(eager: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState<boolean>(
    () => eager || typeof IntersectionObserver === 'undefined',
  );

  useEffect(() => {
    if (visible) return undefined;
    if (eager || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const el = ref.current;
    if (!el) return undefined;

    const observer = getSharedIntersectionObserver();
    if (!observer) {
      setVisible(true);
      return undefined;
    }

    const onIntersect = () => {
      setVisible(true);
    };
    observerCallbacks.set(el, onIntersect);
    observer.observe(el);

    return () => {
      observerCallbacks.delete(el);
      observer.unobserve(el);
      if (observerCallbacks.size === 0 && sharedObserver === observer) {
        observer.disconnect();
        sharedObserver = null;
        sharedObserverCtor = null;
      }
    };
  }, [visible, eager]);

  return [ref, visible] as const;
}

/** Inline 4-point Vigil spark SVG mark (zero emoji, crisp at 14px). */
export function VigilSpark({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={`h-3.5 w-3.5 shrink-0 ${className}`}
    >
      <path d="M8 1C8.55 4.6 11.4 7.45 15 8C11.4 8.55 8.55 11.4 8 15C7.45 11.4 4.6 8.55 1 8C4.6 7.45 7.45 4.6 8 1Z" />
    </svg>
  );
}

function parseTaskRunSummary(content: string): {
  title: string;
  status: string;
  runId: string | null;
  documents: string[];
  body: string;
} | null {
  if (!content.startsWith('[TASK RUN SUMMARY |')) return null;
  const firstNewline = content.indexOf('\n');
  const headerLine = firstNewline === -1 ? content : content.slice(0, firstNewline);
  const rest = firstNewline === -1 ? '' : content.slice(firstNewline + 1);
  const titleMatch = /title=([^|\]]+)/.exec(headerLine);
  const statusMatch = /status=([^|\]]+)/.exec(headerLine);
  const runMatch = /run_id=([^|\]]+)/.exec(headerLine);
  let body = rest.trim();
  let documents: string[] = [];
  if (body.startsWith('Documents:')) {
    const docEnd = body.indexOf('\n');
    const docLine = docEnd === -1 ? body : body.slice(0, docEnd);
    documents = docLine
      .replace(/^Documents:\s*/, '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    body = docEnd === -1 ? '' : body.slice(docEnd + 1).trim();
  }
  return {
    title: (titleMatch?.[1] ?? 'Background Task').trim(),
    status: (statusMatch?.[1] ?? 'unknown').trim(),
    runId: runMatch?.[1]?.trim() ?? null,
    documents,
    body,
  };
}

export const MessageItem = memo(function MessageItem({
  message,
  divider,
  staggerIndex = 0,
  isActiveRun = false,
}: Props) {
  const mine = message.role === 'user';
  const time = metaTime(message.created_at);
  const reduced = useReducedMotion();
  const delay = staggerIndex * 0.05;

  const [copied, setCopied] = useState(false);

  const {
    cleanText: userDisplayText,
    parsedAttachments,
    hasAttachmentMarker,
  } = useMemo(
    () =>
      mine
        ? parseUserMessageContent(message.content)
        : { cleanText: message.content, parsedAttachments: [], hasAttachmentMarker: false },
    [mine, message.content],
  );

  const hasUserAttachments =
    (message.attachments?.length ?? 0) > 0 || hasAttachmentMarker;
  const needsRunData = Boolean(message.run_id) && (!mine || hasUserAttachments);
  const [containerRef, isVisible] = useLazyVisible(isActiveRun || !needsRunData);
  const shouldFetchRunData = isVisible || isActiveRun;

  const runStepsQuery = useRunSteps(
    !mine && message.run_id ? message.run_id : null,
    0,
    { enabled: shouldFetchRunData, isActive: isActiveRun },
  );
  const runArtifactsQuery = useRunArtifacts(
    message.run_id ? message.run_id : null,
    {
      enabled: shouldFetchRunData && (!mine || hasUserAttachments),
      isActive: isActiveRun,
    },
  );
  const queryClient = useQueryClient();

  // While a run streams, new deliver_file/generate_document results land in
  // steps before the artifacts row is queryable. Refetch once per new step so
  // the step-only fallback (artifactId null) upgrades to the saved row without
  // a manual refresh. Historical runs are guarded by a per-run ref so each run
  // invalidates at most once if an expected artifact row is absent.
  const invalidatedRunsRef = useRef<Set<string>>(new Set());
  const activeInvalidatedStepRef = useRef<{ runId: string; stepCount: number } | null>(null);
  const stepCount = runStepsQuery.data?.length ?? 0;
  useEffect(() => {
    const runId = message.run_id;
    if (mine || !runId || !shouldFetchRunData || stepCount === 0) return;
    if (runArtifactsQuery.isFetching || !runArtifactsQuery.isFetched) return;
    if (isActiveRun) {
      if (
        activeInvalidatedStepRef.current?.runId === runId &&
        activeInvalidatedStepRef.current.stepCount === stepCount
      ) {
        return;
      }
    } else if (invalidatedRunsRef.current.has(runId)) {
      return;
    }
    const hasUnlinkedDeliverable = (runStepsQuery.data ?? []).some((step) => {
      if (step.event_type !== 'tool_result') return false;
      const toolName = String(step.payload?.tool_name ?? '');
      if (toolName !== 'deliver_file' && toolName !== 'generate_document') return false;
      const result = step.payload?.result;
      if (typeof result !== 'object' || result === null) return false;
      const res = result as Record<string, unknown>;
      if (res.ok !== true) return false;
      const linkedId =
        typeof res.artifact_id === 'string'
          ? res.artifact_id
          : typeof res.content === 'object' && res.content !== null
            ? (res.content as Record<string, unknown>).artifact_id
            : undefined;
      if (typeof linkedId === 'string' && linkedId.length > 0) {
        return !(runArtifactsQuery.data ?? []).some((a) => a.id === linkedId);
      }
      const path =
        typeof res.artifact_ref === 'string'
          ? res.artifact_ref
          : typeof res.content === 'object' && res.content !== null &&
              typeof (res.content as Record<string, unknown>).path === 'string'
            ? String((res.content as Record<string, unknown>).path)
            : '';
      if (!path) return false;
      return !(runArtifactsQuery.data ?? []).some((a) => a.path === path);
    });
    if (hasUnlinkedDeliverable) {
      if (isActiveRun) {
        activeInvalidatedStepRef.current = { runId, stepCount };
      } else {
        invalidatedRunsRef.current.add(runId);
      }
      void queryClient.invalidateQueries({ queryKey: runArtifactsKey(runId) });
    }
  }, [
    mine,
    isActiveRun,
    shouldFetchRunData,
    message.run_id,
    stepCount,
    runStepsQuery.data,
    runArtifactsQuery.data,
    runArtifactsQuery.isFetching,
    runArtifactsQuery.isFetched,
    queryClient,
  ]);

  const mappedSteps = (runStepsQuery.data ?? [])
    .filter((step) => step.event_type !== 'message_delta')
    .map((step) => ({
      run_id: step.run_id,
      step_number: step.step_number,
      event_type: step.event_type,
      payload: step.payload,
      created_at: step.created_at,
    }));

  const deliverables = !mine && message.run_id
    ? buildDeliverables(runArtifactsQuery.data ?? [], mappedSteps)
    : [];
  const browserPreviews = !mine && message.run_id
    ? buildBrowserPreviews(mappedSteps, runArtifactsQuery.data ?? [])
    : [];

  const userAttachments: DeliverableItem[] = useMemo(() => {
    if (!mine) return [];
    const artifactAttachments: Artifact[] = (runArtifactsQuery.data ?? []).filter(
      (a) => a.kind === 'attachment',
    );
    const artifactByName = new Map<string, Artifact>();
    for (const art of artifactAttachments) {
      const base = art.path.split('/').pop() ?? art.path;
      artifactByName.set(base, art);
    }

    const sourceList =
      message.attachments && message.attachments.length > 0
        ? message.attachments
        : parsedAttachments;

    if (sourceList.length > 0) {
      return sourceList.map((item, idx) => {
        const wsBase = item.workspace_path?.split('/').pop() ?? item.name;
        const linked = artifactByName.get(item.name) ?? artifactByName.get(wsBase);
        return {
          id: linked?.id ?? `user-att-${message.id}-${idx}-${item.name}`,
          artifactId: linked?.id ?? null,
          name: item.name,
          path: linked?.path ?? item.workspace_path ?? item.name,
          sizeBytes: item.size_bytes || linked?.size_bytes || 0,
          sha256: item.sha256 ?? null,
          preview: linked?.preview ?? item.preview ?? null,
          format: detectDeliverableFormat(
            item.name,
            item.content_type?.startsWith('image/') ? 'image' : undefined,
          ),
          localUrl: item.local_preview_url ?? null,
        };
      });
    }

    return artifactAttachments.map((art) => {
      const base = art.path.split('/').pop() ?? art.path;
      return {
        id: art.id,
        artifactId: art.id,
        name: base,
        path: art.path,
        sizeBytes: art.size_bytes,
        sha256: null,
        preview: art.preview,
        format: detectDeliverableFormat(base),
      };
    });
  }, [mine, message.id, message.attachments, parsedAttachments, runArtifactsQuery.data]);

  const hasSemanticSteps = mappedSteps.some(
    (step) => step.event_type !== 'run_completed' && step.event_type !== 'run_failed',
  );

  const handleCopy = async () => {
    const textToCopy = mine ? userDisplayText || message.content : message.content;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = textToCopy;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <motion.div
      ref={containerRef}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: 0.2 } : { ...enterSpring, delay }}
      className="w-full min-w-0"
    >
      {divider ? <Divider label={divider} /> : null}

      {mine ? (
        <div className="flex w-full min-w-0 justify-end">
          <div className="group flex min-w-0 max-w-[88%] flex-col items-end gap-1.5 sm:max-w-[76%]">
            {userAttachments.length > 0 ? (
              <div className="flex flex-wrap justify-end gap-2">
                {userAttachments.map((att) => (
                  <ArtifactCard key={att.id} item={att} variant="attachment" />
                ))}
              </div>
            ) : null}

            {userDisplayText ? (
              <motion.div
                initial={reduced ? {} : { scale: 0.96 }}
                animate={{ scale: 1 }}
                transition={reduced ? { duration: 0.2 } : { ...enterSpring, delay: delay + 0.03 }}
                className="min-w-0 max-w-full"
                style={{ transformOrigin: 'bottom right' }}
              >
                <Bubble variant="user">
                  <BubbleContent>
                    <span className="block whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {userDisplayText}
                    </span>
                  </BubbleContent>
                </Bubble>
              </motion.div>
            ) : null}

            {message.local_state === 'failed' && message.failure_reason ? (
              <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[var(--signal-vermilion)]">
                <AlertCircle size={13} strokeWidth={1.75} className="shrink-0" />
                <span className="[overflow-wrap:anywhere]">{message.failure_reason}</span>
              </div>
            ) : null}

            <MessageMeta
              time={time}
              copied={copied}
              onCopy={handleCopy}
              sending={message.local_state === 'sending'}
              align="end"
            />
          </div>
        </div>
      ) : (
        <div className="flex w-full min-w-0 justify-start">
          <div className="group flex w-full min-w-0 max-w-[88%] flex-col items-start gap-1.5 sm:max-w-[78%]">
            {message.run_id && hasSemanticSteps ? (
              <div className="w-full min-w-0">
                <ThinkingCapsule
                  active={runStepsQuery.isLoading}
                  steps={mappedSteps}
                />
              </div>
            ) : null}

            {(() => {
              const taskSummary = parseTaskRunSummary(message.content);
              if (!taskSummary) {
                return (
                  <Bubble variant="assistant" className="w-fit max-w-full">
                    <MarkdownContent content={message.content} />
                  </Bubble>
                );
              }
              return (
                <div className="w-full rounded-[18px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-4 py-3.5 text-[13px] text-[var(--text)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
                    <div className="min-w-0">
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[var(--text-muted)]">
                        Task Run Summary
                      </span>
                      <div className="mt-0.5 text-[13.5px] font-semibold text-[var(--text)]">
                        {taskSummary.title}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="capitalize">{taskSummary.status.replace(/_/g, ' ')}</span>
                      {taskSummary.runId ? (
                        <span className="font-mono">· {taskSummary.runId.slice(0, 8)}</span>
                      ) : null}
                    </div>
                  </div>
                  {taskSummary.documents.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--text-muted)]">
                      {taskSummary.documents.map((doc) => (
                        <span
                          key={doc}
                          className="rounded-md border border-[var(--border)] bg-[var(--surface-solid)] px-2 py-0.5 font-mono"
                        >
                          {doc}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {taskSummary.body ? (
                    <div className="mt-2.5">
                      <MarkdownContent content={taskSummary.body} />
                    </div>
                  ) : null}
                </div>
              );
            })()}

            {browserPreviews.length > 0 ? (
              <div className="w-full min-w-0 space-y-2 pt-1">
                {browserPreviews.map((preview) => (
                  <LiveBrowserCard key={preview.id} preview={preview} />
                ))}
              </div>
            ) : null}

            {deliverables.length > 0 ? (
              <div className="w-full min-w-0 space-y-2 pt-1">
                {deliverables.map((item) => (
                  <ArtifactCard key={item.id} item={item} />
                ))}
              </div>
            ) : null}

            <MessageMeta
              time={time}
              copied={copied}
              onCopy={handleCopy}
              align="start"
              runId={message.run_id ?? null}
              messageSnippet={message.content.slice(0, 180)}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
});

function MessageMeta({
  time,
  copied,
  onCopy,
  sending = false,
  align,
  runId = null,
  messageSnippet = '',
}: {
  time: string;
  copied: boolean;
  onCopy: () => void;
  sending?: boolean;
  align: 'start' | 'end';
  runId?: string | null;
  messageSnippet?: string;
}) {
  const createErrata = useCreateErrata();
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [note, setNote] = useState('');

  const submitMiss = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = note.trim() || `User reported miss on reply: ${messageSnippet}`;
    createErrata.mutate(
      {
        body: {
          verbatim_text: cleaned,
          subsystem: 'chat',
          severity: 'medium',
          run_id: runId,
        },
        scope: `errata:msg:${runId ?? Date.now()}:${Date.now()}`,
      },
      {
        onSuccess: () => {
          setReported(true);
          setReporting(false);
          setNote('');
        },
      },
    );
  };

  return (
    <div className="space-y-1.5">
      <div
        className={`flex items-center gap-2 px-1 text-[11px] text-[var(--text-muted)] opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 ${
          align === 'end' ? 'justify-end' : 'justify-start'
        }`}
      >
        {sending ? (
          <span className="inline-flex items-center gap-1">
            <Clock size={11} strokeWidth={1.5} />
            Sending
          </span>
        ) : (
          <span className="tabular-nums">{time}</span>
        )}
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={onCopy}
          aria-label={copied ? 'Copied message' : 'Copy message'}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
        >
          {copied ? (
            <>
              <Check size={11} strokeWidth={2} className="text-[var(--text)]" />
              <span className="text-[var(--text)]">Copied</span>
            </>
          ) : (
            <>
              <Copy size={11} strokeWidth={1.5} />
              <span>Copy</span>
            </>
          )}
        </button>
        {align === 'start' ? (
          <>
            <span aria-hidden="true">·</span>
            {reported ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-[var(--signal-amber)]">
                Reported
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setReporting((prev) => !prev)}
                aria-label="Report miss"
                title="Flag response as a miss in Errata Ledger"
                className="inline-flex cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--signal-vermilion)]"
              >
                <ThumbsDown size={11} strokeWidth={1.5} />
                <span>Report miss</span>
              </button>
            )}
          </>
        ) : null}
      </div>

      {reporting && align === 'start' ? (
        <form
          onSubmit={submitMiss}
          className="flex flex-wrap items-center gap-1.5 rounded-[14px] border border-[var(--border)] bg-[var(--panel-inset-strong)] px-2.5 py-2"
        >
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What went wrong or missed the mark?"
            className="min-w-[200px] flex-1 bg-transparent text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
          />
          <button
            type="submit"
            disabled={createErrata.isPending}
            className="rounded-full bg-[var(--btn-primary-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--btn-primary-ink)] disabled:opacity-45"
          >
            Log errata
          </button>
        </form>
      ) : null}
    </div>
  );
}

function Divider({ label }: { label: string }) {
  return (
    <div className="mb-5 flex items-center gap-3 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[var(--text-muted)]">
      <span className="h-px flex-1 bg-[var(--border)]" />
      <span className="rounded-full bg-[var(--panel-inset)] px-2.5 py-1">{label}</span>
      <span className="h-px flex-1 bg-[var(--border)]" />
    </div>
  );
}

export default MessageItem;
