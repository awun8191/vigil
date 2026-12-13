import { useEffect, useId, useRef, useState } from 'react';
import {
  Bold,
  Check,
  Code,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  Minimize2,
  Quote,
  X,
} from 'lucide-react';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import { FormField } from '@/components/ui/FormField';
import { useApproval, useDecideApproval } from '@/queries/approvals';
import type { Approval } from '@/types';

interface Props {
  title?: string;
  to?: string | string[];
  cc?: string | string[];
  subject?: string;
  body?: string;
  threadId?: string;
  promptQuestion?: string;
  approvalId?: string | null;
  initialData?: Record<string, unknown> | null;
  initialApproval?: Approval;
  mode?: 'approval' | 'draft' | 'preview';
  onSend?: (edited?: { to: string[]; cc: string[]; subject: string; body: string }) => void;
}

function formatRecipients(val: unknown): string {
  if (Array.isArray(val)) return val.map(String).filter(Boolean).join(', ');
  if (typeof val === 'string') return val;
  return '';
}

function parseRecipients(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function HarkEmailCard({
  title,
  to: propTo,
  cc: propCc,
  subject: propSubject,
  body: propBody,
  threadId: propThreadId,
  promptQuestion,
  approvalId,
  initialData,
  initialApproval,
  mode = 'approval',
  onSend,
}: Props) {
  const effectiveId = approvalId || (initialData?.approval_id ? String(initialData.approval_id) : '');
  const toInputId = useId();
  const ccInputId = useId();
  const subjectInputId = useId();
  const approvalQuery = useApproval(mode === 'approval' && effectiveId ? effectiveId : null);
  const approval = initialApproval ?? approvalQuery.data;
  const decideMutation = useDecideApproval();

  const args =
    approval?.arguments ||
    (initialData?.arguments as Record<string, unknown>) ||
    (initialData?.args as Record<string, unknown>) ||
    {};

  const resolvedTo = propTo !== undefined ? formatRecipients(propTo) : formatRecipients(args.to);
  const resolvedCc = propCc !== undefined ? formatRecipients(propCc) : formatRecipients(args.cc);
  const resolvedSubject = propSubject ?? (typeof args.subject === 'string' ? args.subject : '');
  const resolvedBody = propBody ?? (typeof args.body === 'string' ? args.body : '');
  const resolvedThreadId = propThreadId ?? (typeof args.thread_id === 'string' ? args.thread_id : undefined);

  const [toInput, setToInput] = useState(resolvedTo);
  const [ccInput, setCcInput] = useState(resolvedCc);
  const [showCc, setShowCc] = useState(Boolean(resolvedCc));
  const [subjectInput, setSubjectInput] = useState(resolvedSubject);
  const [bodyInput, setBodyInput] = useState(resolvedBody);
  const [editing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [steeringOpen, setSteeringOpen] = useState(false);
  const [steeringNote, setSteeringNote] = useState('');
  const [localDecision, setLocalDecision] = useState<'approved' | 'rejected' | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (resolvedTo && !toInput) setToInput(resolvedTo);
    if (resolvedCc && !ccInput) {
      setCcInput(resolvedCc);
      setShowCc(true);
    }
    if (resolvedSubject && !subjectInput) setSubjectInput(resolvedSubject);
    if (resolvedBody && !bodyInput) setBodyInput(resolvedBody);
  }, [resolvedTo, resolvedCc, resolvedSubject, resolvedBody]);

  const status = localDecision || approval?.status || 'pending';
  const isPending = decideMutation.isPending;
  const isReadOnly = mode !== 'approval' || status !== 'pending';

  const applyFormat = (prefix: string, suffix = '', placeholder = 'text') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? bodyInput.length;
    const end = el.selectionEnd ?? bodyInput.length;
    const selected = bodyInput.slice(start, end) || placeholder;
    const next = bodyInput.slice(0, start) + prefix + selected + suffix + bodyInput.slice(end);
    setBodyInput(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursorPos = start + prefix.length + selected.length + suffix.length;
      el.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handleSendApproval = () => {
    const toList = parseRecipients(toInput);
    const ccList = parseRecipients(ccInput);
    if (onSend) {
      onSend({ to: toList, cc: ccList, subject: subjectInput, body: bodyInput });
    }
    if (!effectiveId) return;

    const updatedArgs: Record<string, unknown> = {
      ...args,
      to: toList,
      subject: subjectInput,
      body: bodyInput,
      body_html: undefined,
    };
    if (ccList.length > 0) updatedArgs.cc = ccList;
    if (resolvedThreadId) updatedArgs.thread_id = resolvedThreadId;

    setLocalDecision('approved');
    decideMutation.mutate(
      {
        approvalId: effectiveId,
        body: {
          decision: 'approved',
          updated_arguments: updatedArgs,
          decision_note: 'Approved and sent via inline email editor.',
        },
        scope: `approval:email-send:${effectiveId}`,
      },
      { onError: () => setLocalDecision(null) },
    );
  };

  const handleReject = (note: string) => {
    if (!effectiveId) return;
    setLocalDecision('rejected');
    decideMutation.mutate(
      {
        approvalId: effectiveId,
        body: {
          decision: 'rejected',
          decision_note: note.trim() || 'User cancelled sending this email.',
        },
        scope: `approval:email-reject:${effectiveId}`,
      },
      { onError: () => setLocalDecision(null) },
    );
  };

  const headerTitle =
    title ||
    (mode === 'draft'
      ? 'Gmail Draft Saved'
      : mode === 'preview'
        ? 'Email Message'
        : subjectInput
          ? `Send: ${subjectInput}`
          : 'Review & Send Email');

  return (
    <div className={`my-2.5 w-full ${expanded ? 'max-w-4xl' : 'max-w-2xl'}`}>
      <div className="hark-card overflow-hidden rounded-[24px] p-5">
        {/* Card Header */}
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text)]">
              {headerTitle}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              aria-label={expanded ? 'Collapse email card' : 'Expand email card'}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
            >
              {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
          </div>
        </div>

        {/* Inset Preview Container (Kite D02 / 00h) */}
        <div className="rounded-[16px] bg-[var(--panel-inset-strong)] p-4">
          <div className="space-y-1.5 text-[12.5px]">
            <div className="flex items-center gap-2">
              {isReadOnly || !editing ? (
                <>
                  <span className="w-12 shrink-0 text-[var(--text-muted)]">To</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-[var(--text)]">{toInput || '-'}</span>
                </>
              ) : (
                <>
                  <label htmlFor={toInputId} className="w-12 shrink-0 text-[var(--text-muted)]">
                    To
                  </label>
                  <input
                    id={toInputId}
                    type="text"
                    value={toInput}
                    onChange={(e) => setToInput(e.target.value)}
                    placeholder="recipient@example.com"
                    className="min-w-0 flex-1 rounded-[9px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--text)]"
                  />
                </>
              )}
              {!isReadOnly && editing && !showCc ? (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="shrink-0 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  + Cc
                </button>
              ) : null}
            </div>

            {showCc ? (
              <div className="flex items-center gap-2">
                {isReadOnly || !editing ? (
                  <>
                    <span className="w-12 shrink-0 text-[var(--text-muted)]">Cc</span>
                    <span className="min-w-0 flex-1 truncate text-[var(--text)]">{ccInput || '-'}</span>
                  </>
                ) : (
                  <>
                    <label htmlFor={ccInputId} className="w-12 shrink-0 text-[var(--text-muted)]">
                      Cc
                    </label>
                    <input
                      id={ccInputId}
                      type="text"
                      value={ccInput}
                      onChange={(e) => setCcInput(e.target.value)}
                      placeholder="cc@example.com"
                      className="min-w-0 flex-1 rounded-[9px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--text)]"
                    />
                  </>
                )}
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              {isReadOnly || !editing ? (
                <>
                  <span className="w-12 shrink-0 text-[var(--text-muted)]">Subject</span>
                  <span className="min-w-0 flex-1 font-medium text-[var(--text)]">{subjectInput || '-'}</span>
                </>
              ) : (
                <>
                  <label htmlFor={subjectInputId} className="w-12 shrink-0 text-[var(--text-muted)]">
                    Subject
                  </label>
                  <input
                    id={subjectInputId}
                    type="text"
                    value={subjectInput}
                    onChange={(e) => setSubjectInput(e.target.value)}
                    placeholder="Subject line"
                    className="min-w-0 flex-1 rounded-[9px] border border-[var(--border)] bg-[var(--surface-solid)] px-2.5 py-1 text-[12.5px] font-medium text-[var(--text)] outline-none focus:border-[var(--text)]"
                  />
                </>
              )}
            </div>
          </div>

          <div className="mt-3 border-t border-[var(--border)] pt-3">
            {!isReadOnly && editing ? (
              <>
                <div className="mb-2 flex flex-wrap items-center gap-1">
                  {[
                    { icon: Bold, label: 'Bold', fn: () => applyFormat('**', '**', 'bold text') },
                    { icon: Italic, label: 'Italic', fn: () => applyFormat('*', '*', 'italic text') },
                    { icon: List, label: 'Bullet List', fn: () => applyFormat('\n- ', '', 'list item') },
                    { icon: ListOrdered, label: 'Numbered List', fn: () => applyFormat('\n1. ', '', 'item') },
                    { icon: Quote, label: 'Quote', fn: () => applyFormat('\n> ', '', 'quoted text') },
                    { icon: Link2, label: 'Link', fn: () => applyFormat('[', '](https://example.com)', 'link text') },
                    { icon: Code, label: 'Code', fn: () => applyFormat('`', '`', 'code') },
                  ].map(({ icon: Icon, label, fn }) => (
                    <button
                      key={label}
                      type="button"
                      title={label}
                      aria-label={label}
                      onClick={fn}
                      className="flex h-7 w-7 items-center justify-center rounded-[7px] text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset)] hover:text-[var(--text)]"
                    >
                      <Icon size={13} strokeWidth={1.8} />
                    </button>
                  ))}
                </div>
                <FormField label="Email body">
                  {(fieldProps) => (
                    <textarea
                      {...fieldProps}
                      ref={textareaRef}
                      value={bodyInput}
                      onChange={(e) => setBodyInput(e.target.value)}
                      rows={expanded ? 12 : 7}
                      className="scroll-soft w-full resize-y bg-transparent text-[13px] leading-relaxed text-[var(--text)] outline-none"
                      placeholder="Write your email in rich Markdown..."
                    />
                  )}
                </FormField>
              </>
            ) : (
              <MarkdownContent content={bodyInput || '_Empty message body_'} className="text-[13px] text-[var(--text-secondary)]" />
            )}
          </div>
        </div>

        {/* Steering Input (Request Changes) */}
        {steeringOpen && status === 'pending' && mode === 'approval' ? (
          <div className="mt-3 flex items-center gap-2">
            <input
              type="text"
              aria-label="Request changes to email draft"
              value={steeringNote}
              onChange={(e) => setSteeringNote(e.target.value)}
              placeholder="Tell Vigil what to change (e.g. 'Make it shorter and remove Cc')..."
              className="min-w-0 flex-1 rounded-full border border-[var(--border-strong)] bg-[var(--panel-inset-strong)] px-4 py-2 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--text)]"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && steeringNote.trim()) {
                  handleReject(steeringNote);
                }
              }}
            />
            <button
              type="button"
              disabled={isPending || !steeringNote.trim()}
              onClick={() => handleReject(steeringNote)}
              className="h-9 shrink-0 rounded-full bg-[var(--btn-primary-bg)] px-4 text-[12px] font-semibold text-[var(--btn-primary-ink)] disabled:opacity-45"
            >
              Send Feedback
            </button>
          </div>
        ) : null}

        {/* Footer Actions */}
        {mode === 'approval' ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
            {status === 'pending' ? (
              <div className="flex w-full flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSendApproval}
                  disabled={isPending || !effectiveId || !toInput.trim()}
                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[13px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.01] active:scale-[0.98] disabled:opacity-50"
                >
                  {isPending && localDecision === 'approved' ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Check size={14} strokeWidth={2} />
                  )}
                  Approve &amp; Send
                </button>
                <button
                  type="button"
                  onClick={() => setSteeringOpen((v) => !v)}
                  disabled={isPending || !effectiveId}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--verb-pill-secondary-bg)] px-4 text-[13px] font-medium text-[var(--verb-pill-secondary-text)] transition-colors hover:bg-[var(--verb-pill-secondary-hover-bg)] disabled:opacity-50"
                >
                  Edit Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleReject('User cancelled sending this email.')}
                  disabled={isPending || !effectiveId}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--verb-pill-secondary-bg)] px-4 text-[13px] font-medium text-[var(--verb-pill-secondary-text)] transition-colors hover:bg-[var(--verb-pill-secondary-hover-bg)] disabled:opacity-50"
                >
                  Deny
                </button>
              </div>
            ) : (
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                {status === 'approved' ? (
                  <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
                    <Check size={13} strokeWidth={2} /> Email sent
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[var(--signal-vermilion)]">
                    <X size={13} strokeWidth={2} /> Cancelled / revision requested
                  </span>
                )}
              </span>
            )}
          </div>
        ) : null}
      </div>

      {promptQuestion ? (
        <div className="hark-card mt-2.5 rounded-[20px] p-3.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {promptQuestion}
        </div>
      ) : null}
    </div>
  );
}

export default HarkEmailCard;
