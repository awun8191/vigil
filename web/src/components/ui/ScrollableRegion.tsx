import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';

type ScrollableTag = 'div' | 'pre';

export interface ScrollableRegionProps
  extends Omit<HTMLAttributes<HTMLElement>, 'role' | 'aria-label' | 'tabIndex'> {
  /** Semantic container element to render. Defaults to `'div'`. */
  as?: ScrollableTag;
  /** Concise accessible name for `role="region"` (WCAG ARIA14). */
  label: string;
  children?: ReactNode;
}

/**
 * Shared accessible scroll container that observes both its own box and direct
 * children via native `ResizeObserver` and applies `tabIndex={0}` only when
 * content overflows. Measurements are coalesced with `requestAnimationFrame`
 * so streaming updates do not trigger layout thrashing.
 */
export function ScrollableRegion({
  as = 'div',
  label,
  className = '',
  children,
  ...rest
}: ScrollableRegionProps) {
  const ref = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const [isScrollable, setIsScrollable] = useState(false);

  const scheduleCheck = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const el = ref.current;
      if (!el) return;
      const overflows =
        el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
      setIsScrollable((prev) => (prev === overflows ? prev : overflows));
    });
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    scheduleCheck();

    if (typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      scheduleCheck();
    });
    observerRef.current = ro;
    ro.observe(el);
    for (const child of Array.from(el.children)) {
      ro.observe(child);
    }

    return () => {
      ro.disconnect();
      observerRef.current = null;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleCheck]);

  useEffect(() => {
    const el = ref.current;
    const ro = observerRef.current;
    if (el && ro) {
      for (const child of Array.from(el.children)) {
        ro.observe(child);
      }
    }
    scheduleCheck();
  }, [children, scheduleCheck]);

  const mergedClassName = className.includes('scroll-soft')
    ? className
    : `scroll-soft ${className}`.trim();

  if (as === 'pre') {
    return (
      <pre
        ref={(node) => {
          ref.current = node;
        }}
        role="region"
        aria-label={label}
        tabIndex={isScrollable ? 0 : undefined}
        className={mergedClassName}
        {...(rest as HTMLAttributes<HTMLPreElement>)}
      >
        {children}
      </pre>
    );
  }

  return (
    <div
      ref={(node) => {
        ref.current = node;
      }}
      role="region"
      aria-label={label}
      tabIndex={isScrollable ? 0 : undefined}
      className={mergedClassName}
      {...(rest as HTMLAttributes<HTMLDivElement>)}
    >
      {children}
    </div>
  );
}

export default ScrollableRegion;
