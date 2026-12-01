import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface DocumentModalProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  title?: ReactNode;
  action?: ReactNode;
  maxWidthClass?: string;
  children: ReactNode;
}

/**
 * Shared full-screen blurred modal with floating circular close pill, centered title,
 * and optional right-aligned pill action. Used consistently across desktop and mobile.
 */
export function DocumentModal({
  open,
  onClose,
  ariaLabel,
  title,
  action,
  maxWidthClass = 'max-w-5xl',
  children,
}: DocumentModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col bg-black/75 backdrop-blur-xl"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`mx-auto flex w-full ${maxWidthClass} items-center justify-between gap-3 px-3 py-3.5 sm:px-6 sm:py-4`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${ariaLabel}`}
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm transition-transform hover:scale-105 active:scale-95"
        >
          <X size={18} strokeWidth={1.85} />
        </button>

        <div className="min-w-0 flex-1 text-center">
          {typeof title === 'string' ? (
            <span className="block truncate text-[14px] font-semibold text-white">{title}</span>
          ) : (
            title
          )}
        </div>

        {action ? (
          <div className="flex shrink-0 items-center gap-2">{action}</div>
        ) : (
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        )}
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className={`mx-auto flex min-h-0 w-full ${maxWidthClass} flex-1 flex-col px-3 pb-4 sm:px-6 sm:pb-6`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export default DocumentModal;
