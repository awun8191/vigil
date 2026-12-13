import { useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { useApproval, useDecideApproval } from '@/queries/approvals';
import { AskUserQuestionCard } from './AskUserQuestionCard';
import { HarkEmailCard } from '@/components/hark/HarkEmailCard';
import { ScrollableRegion } from '@/components/ui/ScrollableRegion';
import type { Approval } from '@/types';

interface Props {
  approvalId?: string | null;
  initialData?: Record<string, unknown> | null;
  initialApproval?: Approval;
}

export function InlineApprovalCard({ approvalId, initialData, initialApproval }: Props) {
  const effectiveId = approvalId || (initialData?.approval_id ? String(initialData.approval_id) : '');
  const approvalQuery = useApproval(effectiveId || null);
  const approval = initialApproval ?? approvalQuery.data;
  const decideMutation = useDecideApproval();
  const [localDecision, setLocalDecision] = useState<'approved' | 'rejected' | null>(null);

  const toolName =
    approval?.tool_name ||
    (initialData?.tool_name ? String(initialData.tool_name) : '') ||
    (initialData?.tool ? String(initialData.tool) : '') ||
    'action_execution';

  const args =
    approval?.arguments ||
    (initialData?.arguments as Record<string, unknown>) ||
    (initialData?.args as Record<string, unknown>) ||
    {};

  const status = localDecision || approval?.status || 'pending';
  const isPending = decideMutation.isPending;

  const isAskUser =
    toolName === 'ask_user' ||
    typeof args.question === 'string' ||
    (Array.isArray(args.questions) && args.questions.length > 0);

  if (isAskUser) {
    return (
      <AskUserQuestionCard
        approvalId={effectiveId}
        initialData={initialData}
        initialApproval={approval}
      />
    );
  }

  if (approvalQuery.isLoading && !initialData?.tool_name && Object.keys(args).length === 0) {
    return (
      <div className="approval-surface my-2 flex items-center gap-2.5 p-5 text-[12.5px] text-[var(--text-muted)]">
        <Loader2 size={14} className="animate-spin" />
        <span>Loading prompt...</span>
      </div>
    );
  }

  if (toolName === 'gmail_send') {
    return (
      <HarkEmailCard
        mode="approval"
        approvalId={effectiveId}
        initialData={initialData}
        initialApproval={approval}
      />
    );
  }

  const handleDecision = (decision: 'approved' | 'rejected') => {
    if (!effectiveId) return;
    setLocalDecision(decision);
    decideMutation.mutate(
      {
        approvalId: effectiveId,
        body: { decision },
        scope: `approval:decide:${effectiveId}:${decision}`,
      },
      {
        onError: () => {
          setLocalDecision(null);
        },
      },
    );
  };

  return (
    <div className="approval-surface my-2.5 overflow-hidden p-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <span className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--text)]">
          Approval Required
        </span>
        <span className="shrink-0 rounded-full bg-[var(--panel-inset-strong)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
          {toolName}
        </span>
      </div>

      <div className="mt-3.5 rounded-[16px] bg-[var(--panel-inset-strong)] px-4 py-3.5">
        <div className="text-[11px] font-medium text-[var(--text-muted)]">
          {toolName}
        </div>
        {Object.keys(args).length > 0 ? (
          <ScrollableRegion
            as="pre"
            label={`${toolName} arguments`}
            className="scroll-soft mt-1.5 max-h-44 overflow-auto rounded-[8px] text-[12px] leading-relaxed text-[var(--text-secondary)]"
          >
            {JSON.stringify(args, null, 2)}
          </ScrollableRegion>
        ) : (
          <div className="mt-1.5 text-[12px] text-[var(--text-muted)]">
            No arguments passed
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        {status === 'pending' ? (
          <div className="flex w-full flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDecision('approved')}
              disabled={isPending || !effectiveId}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--btn-primary-bg)] px-5 text-[13px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.01] active:scale-[0.98] disabled:opacity-50"
            >
              {isPending && localDecision === 'approved' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Check size={14} strokeWidth={2} />
              )}
              Approve
            </button>
            <button
              type="button"
              onClick={() => handleDecision('rejected')}
              disabled={isPending || !effectiveId}
              className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-[var(--verb-pill-secondary-bg)] px-5 text-[13px] font-medium text-[var(--verb-pill-secondary-text)] transition-colors hover:bg-[var(--verb-pill-secondary-hover-bg)] active:scale-[0.98] disabled:opacity-50"
            >
              {isPending && localDecision === 'rejected' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : null}
              Deny
            </button>
          </div>
        ) : (
          <span className="text-[12px] font-medium text-[var(--text-muted)]">
            {status === 'approved' ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--text)]">
                <Check size={13} strokeWidth={2} /> Approved
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[var(--signal-vermilion)]">
                <X size={13} strokeWidth={2} /> Denied
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

export default InlineApprovalCard;
