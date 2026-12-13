import { memo } from 'react';
import { PanelLeft, Search, UserRound } from 'lucide-react';
import { motion } from 'framer-motion';
import { useSession } from '@/store/useSession';

export type HarkNavTab = 'home' | 'chat' | 'tasks';

interface Props {
  activeTab: HarkNavTab | null;
  onTabChange: (tab: HarkNavTab) => void;
  onHomeClick?: () => void;
  onBrandClick?: () => void;
  onSearchClick?: () => void;
  onProfileClick?: () => void;
  leftRailMode?: 'widgets' | 'clock' | 'collapsed';
  showRailToggle?: boolean;
  showSearch?: boolean;
  activeBackgroundCount?: number;
}

const RAIL_LABEL: Record<'widgets' | 'clock' | 'collapsed', string> = {
  widgets: 'Panels',
  clock: 'Clock',
  collapsed: 'Hidden',
};

const TABS: { id: HarkNavTab; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'chat', label: 'Chat' },
  { id: 'tasks', label: 'Tasks' },
];

const TAB_SPRING = { type: 'spring' as const, stiffness: 500, damping: 35 };

export function initialsFor(name: string | null | undefined): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export const HarkTopChrome = memo(function HarkTopChrome({
  activeTab,
  onTabChange,
  onHomeClick,
  onBrandClick,
  onSearchClick,
  onProfileClick,
  leftRailMode = 'widgets',
  showRailToggle = false,
  showSearch = true,
  activeBackgroundCount = 0,
}: Props) {
  const device = useSession((state) => state.device);
  const initials = initialsFor(device?.user_display_name);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex items-center justify-between gap-2 px-4 py-3.5 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3 sm:px-6 sm:py-5">
      <div className="pointer-events-auto hidden items-center gap-3 sm:flex">
        {showRailToggle && onHomeClick ? (
          <button
            type="button"
            onClick={onHomeClick}
            aria-label={`Change side panel. Current view: ${RAIL_LABEL[leftRailMode]}`}
            title={`Side panel: ${RAIL_LABEL[leftRailMode]}`}
            className="chrome-pill hidden h-10 w-10 items-center justify-center rounded-full text-[var(--text)] transition-transform duration-200 hover:scale-105 active:scale-95 md:flex"
          >
            <PanelLeft size={16} strokeWidth={1.75} />
          </button>
        ) : null}

        <button
          type="button"
          onClick={onBrandClick ?? (() => onTabChange('home'))}
          className="hidden items-baseline gap-1 text-left transition-opacity hover:opacity-80 sm:inline-flex"
          style={{ fontFamily: 'var(--font-serif)' }}
        >
          <span className="text-[22px] font-medium leading-none tracking-[-0.02em] text-[var(--text)]">
            vigil
          </span>
          <span className="text-[21px] font-normal italic leading-none tracking-[-0.02em] text-[var(--text-muted)]">
            agent
          </span>
        </button>
      </div>

      <div className="pointer-events-auto justify-self-center">
        <nav aria-label="Primary navigation" className="chrome-pill flex h-[44px] items-center rounded-full p-1">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => onTabChange(tab.id)}
                className="relative z-10 flex h-9 items-center rounded-full px-3 text-[12.5px] font-medium transition-colors duration-200 sm:px-5 sm:text-[13px]"
              >
                {active ? (
                  <motion.span
                    layoutId="hark-active-tab"
                    transition={TAB_SPRING}
                    className="absolute inset-0 rounded-full bg-[var(--chrome-active-bg)] shadow-sm"
                  />
                ) : null}
                <span
                  className={`relative z-10 inline-flex items-center gap-1.5 ${
                    active
                      ? 'text-[var(--chrome-active-ink)]'
                      : 'text-[var(--chrome-inactive)] transition-colors hover:text-[var(--text)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'tasks' && activeBackgroundCount > 0 ? (
                    <span
                      title={`${activeBackgroundCount} background job${activeBackgroundCount === 1 ? '' : 's'} running`}
                      className="inline-flex items-center gap-1 text-[10.5px] font-medium"
                    >
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--signal-amber)]" />
                      <span className="tabular-nums opacity-80">{activeBackgroundCount}</span>
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="pointer-events-auto flex items-center justify-end gap-2 sm:gap-2.5">
        {showSearch && onSearchClick ? (
          <button
            type="button"
            onClick={onSearchClick}
            className="chrome-pill flex h-10 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-[var(--text)] transition-transform duration-200 hover:scale-[1.02] active:scale-95 sm:h-[42px] sm:px-4"
          >
            <Search size={14} strokeWidth={1.75} className="text-[var(--text-muted)]" />
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden rounded bg-transparent font-sans text-[11px] font-medium text-[var(--text-muted)] sm:inline">
              ⌘K
            </kbd>
            <span className="sr-only sm:hidden">Search</span>
          </button>
        ) : null}

        {onProfileClick ? (
          <button
            type="button"
            onClick={onProfileClick}
            aria-label="Profile and settings"
            className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-[var(--chrome-control-border)] bg-[var(--avatar-bg)] text-[12.5px] font-semibold tracking-[0.02em] text-[var(--avatar-fg)] shadow-[var(--shadow)] transition-transform duration-200 hover:scale-105 active:scale-95 sm:h-[42px] sm:w-[42px]"
          >
            {initials || <UserRound size={16} strokeWidth={1.6} />}
          </button>
        ) : null}
      </div>
    </header>
  );
});

export default HarkTopChrome;
