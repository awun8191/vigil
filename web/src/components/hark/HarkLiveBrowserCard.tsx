import { ChevronLeft, ChevronRight, Lock, Maximize2, Minimize2, RotateCw, X } from 'lucide-react';
import { useState } from 'react';

interface Props {
  url: string;
  screenshotUrl?: string;
  status?: 'active' | 'error' | 'success';
  statusText?: string;
  assistantNote?: string;
  savedLabel?: string;
  onClose?: () => void;
}

export function HarkLiveBrowserCard({
  url,
  screenshotUrl,
  onClose,
}: Props) {
  const [fullscreen, setFullscreen] = useState(false);

  const displayHost = url.replace(/^https?:\/\//i, '');

  const chromeBar = (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-solid)] px-3.5 py-2.5">
      <div className="flex items-center gap-1 text-[var(--text-muted)]">
        <span className="flex h-7 w-7 items-center justify-center rounded-full">
          <ChevronLeft size={15} />
        </span>
        <span className="flex h-7 w-7 items-center justify-center rounded-full opacity-40">
          <ChevronRight size={15} />
        </span>
        <span className="flex h-7 w-7 items-center justify-center rounded-full">
          <RotateCw size={13} />
        </span>
      </div>

      <div className="flex h-8 max-w-md flex-1 items-center justify-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--text)_6%,transparent)] px-3.5">
        <Lock size={11} className="shrink-0 text-[var(--text-muted)]" />
        <span className="truncate text-[12.5px] font-medium text-[var(--text)]">
          {displayHost || 'about:blank'}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setFullscreen((v) => !v)}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--chrome-active-bg)] px-3 text-[12px] font-medium text-[var(--chrome-active-ink)] transition-transform hover:scale-[1.02] active:scale-95"
        >
          {fullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          <span>{fullscreen ? 'Exit full screen' : 'Full screen'}</span>
        </button>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close browser window"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--text)_8%,transparent)] text-[var(--text)] hover:bg-[color-mix(in_srgb,var(--text)_14%,transparent)]"
          >
            <X size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );

  const viewport = (
    <div
      className={`relative flex w-full items-center justify-center bg-[var(--surface)] ${
        fullscreen ? 'flex-1 p-6' : 'h-[320px] p-4'
      }`}
    >
      {screenshotUrl ? (
        <img
          src={screenshotUrl}
          alt={displayHost || 'Browser viewport'}
          className="h-full w-full rounded-xl object-contain"
        />
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] px-5 py-3 text-[13px] font-medium text-[var(--text-muted)]">
          {displayHost || 'Browser session'}
        </div>
      )}
    </div>
  );

  if (fullscreen) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-[var(--surface-solid)]">
        {chromeBar}
        {viewport}
      </div>
    );
  }

  return (
    <div className="my-3 w-full max-w-2xl">
      <div className="overflow-hidden rounded-[24px] border border-[var(--border-strong)] bg-[var(--surface-solid)] shadow-[var(--shadow)]">
        {chromeBar}
        {viewport}
      </div>
    </div>
  );
}

export default HarkLiveBrowserCard;
