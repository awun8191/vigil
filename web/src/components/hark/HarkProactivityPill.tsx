import type { ReactNode } from 'react';

interface Props {
  verb: string;
  summary: string;
  avatarIcon?: ReactNode;
  onVerbClick?: () => void;
  onPillClick?: () => void;
}

export function HarkProactivityPill({
  verb,
  summary,
  avatarIcon,
  onVerbClick,
  onPillClick,
}: Props) {
  return (
    <div className="hark-card group my-2 flex max-w-xl items-center justify-between gap-3 rounded-full py-2 pl-4 pr-2 transition-all duration-200 hover:border-[var(--border-strong)]">
      <button
        type="button"
        onClick={onPillClick}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-full px-1 py-0.5 text-left"
      >
        {avatarIcon ? <span className="shrink-0">{avatarIcon}</span> : null}
        <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
          {summary}
        </span>
      </button>

      <button
        type="button"
        onClick={() => onVerbClick?.()}
        className="flex h-[34px] shrink-0 cursor-pointer items-center rounded-full bg-[var(--chrome-active-bg)] px-[18px] text-[12.5px] font-medium text-[var(--chrome-active-ink)] transition-transform hover:scale-[1.03] active:scale-95"
      >
        {verb}
      </button>
    </div>
  );
}

export default HarkProactivityPill;
