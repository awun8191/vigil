import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const squircleBtn =
  'squircle-control inline-flex h-7 shrink-0 items-center justify-center border px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-45';

interface Props {
  title: string;
  hint?: string | null;
  rationale?: string | null;
  evidence?: string | null;
  onAssignYou: () => void;
  onAssignVigil: () => void;
  onDismiss: () => void;
  assignPending?: boolean;
  dismissPending?: boolean;
}

/**
 * Collapsed suggestion: the title is one control, You and Vigil sit beside it,
 * and the chevron opens the rationale. Squircle corners mark these as actions.
 */
export function RecommendationRow({
  title,
  hint,
  rationale,
  evidence,
  onAssignYou,
  onAssignVigil,
  onDismiss,
  assignPending = false,
  dismissPending = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const hasDetail = Boolean(hint || rationale || evidence);

  return (
    <div className="squircle-row border border-[var(--border)] bg-[var(--panel-inset-strong)]/50">
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setOpen((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="truncate text-[13px] font-medium text-[var(--text)]">{title}</span>
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={`shrink-0 text-[var(--text-muted)] transition-transform ${open ? 'rotate-180' : ''} ${
              hasDetail ? 'opacity-80' : 'opacity-35'
            }`}
          />
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            title="Assign to You"
            aria-label="Assign to You"
            disabled={assignPending}
            onClick={onAssignYou}
            className={`${squircleBtn} border-[var(--border-strong)] bg-[var(--surface-solid)] text-[var(--text)] hover:bg-[var(--panel-inset)]`}
          >
            You
          </button>
          <button
            type="button"
            title="Assign to Vigil"
            aria-label="Assign to Vigil"
            disabled={assignPending}
            onClick={onAssignVigil}
            className={`${squircleBtn} border-transparent bg-[var(--chrome-active-bg)] text-[var(--chrome-active-ink)]`}
          >
            Vigil
          </button>
          <button
            type="button"
            title="Dismiss"
            aria-label="Dismiss"
            disabled={dismissPending}
            onClick={onDismiss}
            className={`${squircleBtn} border-[var(--border)] bg-transparent text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]`}
          >
            Dismiss
          </button>
        </div>
      </div>
      {open ? (
        <div id={detailId} className="border-t border-[var(--border)] px-3 py-2.5">
          {hint ? (
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--text-muted)]">
              {hint}
            </p>
          ) : null}
          {rationale ? (
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{rationale}</p>
          ) : null}
          {evidence ? (
            <p className="mt-1.5 text-[12px] italic leading-relaxed text-[var(--text-muted)]">
              &ldquo;{evidence}&rdquo;
            </p>
          ) : null}
          {!hasDetail ? (
            <p className="text-[12.5px] text-[var(--text-muted)]">No extra detail on this suggestion.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
