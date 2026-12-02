import { NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  Bot,
  Brain,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Link2,
  Moon,
  UserRound,
  X,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { HarkTopChrome, initialsFor } from '@/components/hark/HarkTopChrome';
import { useSession } from '@/store/useSession';
import { useTheme } from '@/store/useTheme';
import {
  AccountSection,
  AgentsSection,
  AppearanceSection,
  ConnectorsSection,
  MemorySection,
  NotificationsSection,
  PersonalizationSection,
  ProfileSection,
  SecuritySection,
  SkillsSection,
  UsageSection,
  VoiceSection,
  WatchingSection,
} from './sections';

type IconType = ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;

interface NavItemDef {
  id: string;
  label: string;
  Icon: IconType;
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'appearance', label: 'System Preferences', Icon: Settings },
  { id: 'usage', label: 'Usage & Runtime', Icon: Gauge },
  { id: 'agents', label: 'Agents', Icon: Bot },
  { id: 'memory', label: 'Memory & Identity', Icon: Brain },
  { id: 'connectors', label: 'Connectors & MCP', Icon: Link2 },
  { id: 'skills', label: 'Skills', Icon: Sparkles },
  { id: 'security', label: 'Approvals & Sandbox', Icon: ShieldCheck },
];

const SETTINGS_GROUPS: readonly (readonly string[])[] = [
  ['appearance', 'usage'],
  ['agents', 'memory', 'connectors', 'skills'],
  ['security'],
];

const LEGACY_SECTION_BODY: Record<string, () => ReactNode> = {
  agents: () => <AgentsSection />,
  memory: () => <MemorySection />,
  personalization: () => <PersonalizationSection />,
  connectors: () => <ConnectorsSection />,
  watching: () => <WatchingSection />,
  usage: () => <UsageSection />,
  skills: () => <SkillsSection />,
  security: () => <SecuritySection />,
  appearance: () => (
    <div className="space-y-10">
      <AppearanceSection />
      <ProfileSection />
      <NotificationsSection />
      <AccountSection />
      <VoiceSection />
    </div>
  ),
  profile: () => <ProfileSection />,
  notifications: () => <NotificationsSection />,
  account: () => <AccountSection />,
  voice: () => <VoiceSection />,
};

const NAV_ACTIVE_ALIAS: Record<string, string> = {
  personalization: 'memory',
  watching: 'connectors',
  profile: 'appearance',
  notifications: 'appearance',
  account: 'appearance',
  voice: 'appearance',
};

const MOBILE_QUERY = '(max-width: 1023px)';

function useIsMobile(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia(MOBILE_QUERY);
      mq.addEventListener('change', notify);
      return () => mq.removeEventListener('change', notify);
    },
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}

function DarkToggle({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Toggle dark appearance"
      onClick={onToggle}
      className={`relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors ${
        dark ? 'bg-[var(--btn-primary-bg)]' : 'bg-[color-mix(in_srgb,var(--text)_18%,transparent)]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full transition-transform ${
          dark ? 'translate-x-[21px] bg-[var(--btn-primary-ink)]' : 'translate-x-[3px] bg-white'
        }`}
      />
    </button>
  );
}

const PILL_BTN =
  'chrome-pill flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text)] transition-transform duration-200 active:scale-95';

/** Standalone mobile page: round pill buttons only, no Home/Chat/Projects navigation. */
function MobileShell({
  title,
  onBack,
  onClose,
  children,
}: {
  title?: string;
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-dvh w-full px-4 pb-12">
      <div aria-hidden="true" className="top-fade pointer-events-none fixed inset-x-0 top-0 z-20 h-24" />
      <header className="pointer-events-none sticky top-0 z-30 -mx-4 flex items-center justify-between px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className={`pointer-events-auto ${PILL_BTN}`}
          >
            <ChevronLeft size={18} strokeWidth={1.75} />
          </button>
        ) : (
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        )}
        {title ? (
          <h1 className="pointer-events-none truncate px-3 text-center text-[17px] font-semibold tracking-[-0.01em] text-[var(--text)]">
            {title}
          </h1>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className={`pointer-events-auto ${PILL_BTN}`}
        >
          <X size={18} strokeWidth={1.75} />
        </button>
      </header>
      <main className="pt-2">{children}</main>
    </div>
  );
}

function SettingsGroupCard({ children }: { children: ReactNode }) {
  return (
    <ul className="hark-card divide-y divide-[var(--border)] rounded-[26px] px-4 py-1.5">{children}</ul>
  );
}

function SettingsNavRow({
  id,
  label,
  Icon,
  active = false,
}: {
  id: string;
  label: string;
  Icon: IconType;
  active?: boolean;
}) {
  return (
    <li>
      <NavLink
        to={`/agent/settings/${id}`}
        aria-current={active ? 'page' : undefined}
        className={`flex h-12 items-center gap-3.5 rounded-[16px] px-2 text-[14.5px] font-medium transition-colors ${
          active
            ? 'text-[var(--text)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
        }`}
      >
        <Icon size={17} strokeWidth={1.65} aria-hidden="true" />
        <span className="flex-1 truncate">{label}</span>
        {active ? (
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--text)]" />
        ) : (
          <ChevronRight size={15} strokeWidth={1.8} className="text-[var(--text-muted)]" />
        )}
      </NavLink>
    </li>
  );
}

/** Full-page desktop Settings & Memory Hub matching Kite D05 / D06. */
export function SettingsPage() {
  const { section } = useParams();
  const navigate = useNavigate();
  const device = useSession((state) => state.device);
  const theme = useTheme((state) => state.theme);
  const setTheme = useTheme((state) => state.setTheme);

  const isMobile = useIsMobile();
  const rowOf = (id: string) => NAV_ITEMS.find((n) => n.id === id)!;

  const renderGroupedNavigation = (activeId?: string) => (
    <div className="space-y-3.5">
      {SETTINGS_GROUPS.map((group, idx) => {
        const isLast = idx === SETTINGS_GROUPS.length - 1;
        return (
          <SettingsGroupCard key={group.join('-')}>
            {group.map((id) => {
              const item = rowOf(id);
              return (
                <SettingsNavRow
                  key={id}
                  id={item.id}
                  label={item.label}
                  Icon={item.Icon}
                  active={activeId === item.id}
                />
              );
            })}
            {isLast ? (
              <li className="flex h-12 items-center justify-between px-2 text-[14.5px] font-medium text-[var(--text)]">
                <span className="flex items-center gap-3.5">
                  <Moon size={17} strokeWidth={1.65} aria-hidden="true" />
                  Dark Appearance
                </span>
                <DarkToggle
                  dark={theme === 'dark'}
                  onToggle={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                />
              </li>
            ) : null}
          </SettingsGroupCard>
        );
      })}
    </div>
  );

  if (isMobile) {
    const displayNameM = device?.user_display_name || 'Paired user';
    if (!section || !(section in LEGACY_SECTION_BODY)) {
      return (
        <MobileShell onClose={() => navigate('/agent')}>
          <div className="flex items-center gap-3.5 pb-6 pt-2">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[var(--avatar-bg)] text-[16px] font-semibold text-[var(--avatar-fg)]">
              {initialsFor(device?.user_display_name) || <UserRound size={22} strokeWidth={1.6} />}
            </span>
            <div className="min-w-0">
              <div
                className="truncate text-[26px] font-normal leading-tight tracking-[-0.02em] text-[var(--text)]"
                style={{ fontFamily: 'var(--font-serif)' }}
              >
                {displayNameM}
              </div>
              <div className="truncate text-[13px] text-[var(--text-muted)]">
                {device?.device_name || 'This device'} · Self-hosted
              </div>
            </div>
          </div>
          {renderGroupedNavigation()}
        </MobileShell>
      );
    }
    const activeId = NAV_ACTIVE_ALIAS[section] ?? section;
    const title = NAV_ITEMS.find((item) => item.id === activeId)?.label;
    return (
      <MobileShell title={title} onBack={() => navigate('/agent/settings')} onClose={() => navigate('/agent')}>
        <div key={section}>{LEGACY_SECTION_BODY[section]!()}</div>
      </MobileShell>
    );
  }

  if (!section || !(section in LEGACY_SECTION_BODY)) {
    return <Navigate to="/agent/settings/appearance" replace />;
  }

  const activeNavId = NAV_ACTIVE_ALIAS[section] ?? section;
  const renderBody = LEGACY_SECTION_BODY[section]!;

  const displayName = device?.user_display_name || 'Paired user';
  const subtitle = `${device?.device_name || 'This device'} · Self-hosted`;

  return (
    <div className="relative min-h-dvh w-full">
      <HarkTopChrome
        activeTab={null}
        onTabChange={(tab) => navigate('/agent', { state: { tab } })}
        onBrandClick={() => navigate('/agent', { state: { tab: 'home' } })}
        onProfileClick={() => navigate('/agent')}
        showSearch={false}
      />

      <main className="mx-auto grid w-full max-w-[1340px] gap-8 px-4 pb-16 pt-24 sm:px-6 sm:pt-28 lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start">
        {/* Left Settings Nav Rail sharing the same grouped card system */}
        <aside aria-label="Settings navigation" className="space-y-4">
          <div className="flex items-center gap-3 px-1">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--avatar-bg)] text-[13px] font-semibold text-[var(--avatar-fg)]">
              {initialsFor(device?.user_display_name) || <UserRound size={17} strokeWidth={1.6} />}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-[var(--text)]">
                {displayName}
              </div>
              <div className="truncate text-[12px] text-[var(--text-muted)]">
                {subtitle}
              </div>
            </div>
          </div>

          <nav aria-label="Settings sections">
            {renderGroupedNavigation(activeNavId)}
          </nav>
        </aside>

        {/* Right Content Area */}
        <section className="min-w-0" key={section}>
          {renderBody()}
        </section>
      </main>
    </div>
  );
}

export default SettingsPage;
