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
    <div
      onClick={onPillClick}
      className="hark-card group my-2 flex max-w-xl cursor-pointer items-center justify-between gap-4 rounded-full py-2 pl-5 pr-2 transition-all duration-200 hover:border-[var(--border-strong)]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {avatarIcon ? <div className="shrink-0">{avatarIcon}</div> : null}
        <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
          {summary}
        </span>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onVerbClick?.();
        }}
        className="flex h-[34px] shrink-0 items-center rounded-full bg-[var(--chrome-active-bg)] px-[18px] text-[12.5px] font-medium text-[var(--chrome-active-ink)] transition-transform hover:scale-[1.03] active:scale-95"
      >
        {verb}
      </button>
    </div>
  );
}

export default HarkProactivityPill;
