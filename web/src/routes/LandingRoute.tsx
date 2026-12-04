import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { API_BASE } from '@/lib/api';

/** Origin of an absolute API base. Same-origin `/api/v1` has nothing to show. */
function apiOrigin(base: string): string | null {
  if (!base.startsWith('http')) return null;
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

const rise = { type: 'spring' as const, stiffness: 140, damping: 20 };

function LandingNav() {
  const reduced = useReducedMotion();

  return (
    <motion.header
      initial={reduced ? false : { opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={rise}
      className="fixed inset-x-0 top-0 z-40 px-4 py-4 sm:px-6 sm:py-5"
    >
      <div className="chrome-pill mx-auto flex h-13 w-full max-w-5xl items-center justify-between rounded-full px-5">
        <Link
          to="/"
          className="flex items-baseline gap-1 transition-opacity hover:opacity-80"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          <span className="text-[20px] font-medium leading-none tracking-[-0.02em] text-[var(--text)]">
            vigil
          </span>
          <span className="text-[19px] font-normal italic leading-none tracking-[-0.02em] text-[var(--text-muted)]">
            agent
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            to="/login"
            className="inline-flex h-9 items-center rounded-full px-3.5 text-[13px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
          >
            Sign in
          </Link>
          <Link
            to="/login?mode=signup"
            className="inline-flex h-9 items-center rounded-full bg-[var(--btn-primary-bg)] px-4 text-[13px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            Sign up
          </Link>
        </div>
      </div>
    </motion.header>
  );
}

function Hero() {
  const reduced = useReducedMotion();
  const origin = apiOrigin(API_BASE);

  return (
    <section className="flex min-h-dvh flex-col items-center justify-center px-6 pt-20 pb-16 text-center">
      <motion.div
        initial={reduced ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={rise}
        className="mx-auto flex max-w-2xl flex-col items-center"
      >
        <h1
          className="flex items-baseline justify-center gap-2.5 text-[clamp(3.25rem,8vw,5.75rem)] leading-none tracking-[-0.03em]"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          <span className="font-medium text-[var(--text)]">vigil</span>
          <span className="font-normal italic text-[var(--text-muted)]">agent</span>
        </h1>

        <p className="mt-4 text-[15px] font-medium tracking-[-0.01em] text-[var(--text-muted)] sm:text-[16px]">
          Open-source Hark Pro
        </p>

        <p className="mt-6 max-w-md text-[15px] leading-relaxed text-[var(--text-secondary)] sm:text-[16px]">
          A proactive AI assistant with approval-gated execution and local memory.
        </p>

        <div className="mt-8 flex items-center justify-center gap-3">
          <Link
            to="/login?mode=signup"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--btn-primary-bg)] px-6 text-[14px] font-semibold text-[var(--btn-primary-ink)] transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            Get started
            <ArrowRight size={15} strokeWidth={1.75} />
          </Link>
        </div>

        {origin ? (
          <a
            href={`${origin}/api/v1/health`}
            className="mt-6 font-mono text-[12px] text-[var(--text-muted)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:text-[var(--text)]"
          >
            {origin.replace(/^https:\/\//, '')}
          </a>
        ) : null}
      </motion.div>
    </section>
  );
}

/** Public landing page at `/`. */
export function LandingRoute() {
  return (
    <div className="relative min-h-dvh">
      <LandingNav />
      <main>
        <Hero />
      </main>
    </div>
  );
}

export default LandingRoute;
