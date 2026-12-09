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

        <div className="flex shrink-0 items-center gap-5">
          <Link
            to="/login"
            className="hidden text-[15px] font-medium text-[var(--v-nav-link)] transition-colors hover:text-[var(--v-porcelain)] sm:inline-flex"
          >
            Log in
          </Link>
          <Link to="/login?mode=signup" className="vigil-action-primary h-10 px-5 text-[14px]">
            Pair a device
          </Link>
        </div>
      </div>
    </header>
  );
}

export default LandingNav;
