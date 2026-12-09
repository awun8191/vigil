import { Link } from 'react-router-dom';
import { Wordmark } from './Marks';

const LINKS = [
  { label: 'Product', href: '#product' },
  { label: 'How it works', href: '#how' },
  { label: 'Connectors', href: '#connectors' },
  { label: 'FAQ', href: '#faq' },
] as const;

/** Flat top navigation: wordmark left, section links centre, Log in and the
 *  primary action right. Static by design. */
export function LandingNav() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-white/[0.06] bg-[var(--v-canvas)]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-[66px] w-full max-w-[1280px] items-center justify-between px-5 sm:px-8">
        <Link to="/" aria-label="Vigil home" className="flex shrink-0 items-center">
          <Wordmark />
        </Link>

        <nav className="hidden items-center gap-8 md:flex" aria-label="Sections">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-[15px] font-medium text-[var(--v-nav-link)] transition-colors hover:text-[var(--v-porcelain)]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div
            role="group"
            aria-label="Access Vigil"
            className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] p-1 backdrop-blur"
          >
            <Link
              to="/login"
              className="inline-flex h-8 items-center rounded-full bg-[var(--v-porcelain-fill)] px-3.5 text-[13px] font-semibold text-[var(--v-on-porcelain)] transition-transform hover:bg-white active:scale-[0.97] sm:px-4 sm:text-[13.5px]"
            >
              Sign in
            </Link>
            <Link
              to="/login?mode=pair"
              className="inline-flex h-8 items-center rounded-full px-3 text-[13px] font-medium text-[var(--v-text-secondary)] transition-colors hover:text-[var(--v-porcelain)] sm:px-3.5 sm:text-[13.5px]"
            >
              Pair
            </Link>
          </div>
        </div>
      </div>
    </header>
  );
}

export default LandingNav;
