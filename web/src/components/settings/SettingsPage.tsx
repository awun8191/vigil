import { NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  Brain,
  Gauge,
  KeyRound,
  Link2,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import { HarkTopChrome } from '@/components/hark/HarkTopChrome';
import { useSession } from '@/store/useSession';
import { useTheme } from '@/store/useTheme';
import {
  AccountSection,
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
  group: 'primary' | 'secondary';
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'memory', label: 'Memory & Identity', Icon: Brain, group: 'primary' },
  { id: 'connectors', label: 'Connectors & MCP', Icon: Link2, group: 'primary' },
  { id: 'usage', label: 'Usage & Runtime', Icon: Gauge, group: 'primary' },
  { id: 'skills', label: 'Skills', Icon: Sparkles, group: 'primary' },
  { id: 'security', label: 'Approvals & Sandbox', Icon: ShieldCheck, group: 'secondary' },
  { id: 'appearance', label: 'System Preferences', Icon: Settings, group: 'secondary' },
];

const LEGACY_SECTION_BODY: Record<string, () => ReactNode> = {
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

/** Full-page desktop Settings & Memory Hub matching Kite D05 / D06. */
export function SettingsPage() {
  const { section } = useParams();
  const navigate = useNavigate();
  const device = useSession((state) => state.device);
  const theme = useTheme((state) => state.theme);
  const setTheme = useTheme((state) => state.setTheme);

  if (!section || !(section in LEGACY_SECTION_BODY)) {
    return <Navigate to="/agent/settings/memory" replace />;
  }

  const activeNavId = NAV_ACTIVE_ALIAS[section] ?? section;
  const renderBody = LEGACY_SECTION_BODY[section]!;
  const primaryItems = NAV_ITEMS.filter((item) => item.group === 'primary');
  const secondaryItems = NAV_ITEMS.filter((item) => item.group === 'secondary');

  const displayName = (device?.user_display_name || 'Paired user').toUpperCase();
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
        {/* Left Settings Nav Rail (D05 / D06) */}
        <aside aria-label="Settings navigation" className="space-y-4">
          <div className="px-1.5">
            <div className="truncate text-[13.5px] font-semibold tracking-[0.04em] text-[var(--text)]">
              {displayName}
            </div>
            <div className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
              {subtitle}
            </div>
          </div>

          <nav
            aria-label="Settings sections"
            className="hark-card rounded-[26px] p-2.5"
          >
            <ul className="space-y-1">
              {primaryItems.map(({ id, label, Icon }) => {
                const active = activeNavId === id;
                return (
                  <li key={id}>
                    <NavLink
                      to={`/agent/settings/${id}`}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-11 items-center gap-3 rounded-[16px] px-3.5 text-[13.5px] font-medium transition-all ${
                        active
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>

            <div aria-hidden="true" className="mx-2 my-2 border-t border-[var(--border)]" />

            <ul className="space-y-1">
              {secondaryItems.map(({ id, label, Icon }) => {
                const active = activeNavId === id;
                return (
                  <li key={id}>
                    <NavLink
                      to={`/agent/settings/${id}`}
                      aria-current={active ? 'page' : undefined}
                      className={`flex h-11 items-center gap-3 rounded-[16px] px-3.5 text-[13.5px] font-medium transition-all ${
                        active
                          ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-ink)] shadow-sm'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>

            <div aria-hidden="true" className="mx-2 my-2 border-t border-[var(--border)]" />

            <button
              type="button"
              onClick={() => navigate('/agent/settings/connectors', { state: { focusVault: true } })}
              className="flex h-10 w-full items-center gap-3 rounded-[16px] px-3.5 text-[13px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--panel-inset-strong)] hover:text-[var(--text)]"
            >
              <KeyRound size={15} strokeWidth={1.6} aria-hidden="true" />
              <span className="truncate">API Key Vault</span>
            </button>
          </nav>

          {/* Bottom quick surface polarity switch (matches D05 toggle card) */}
          <div className="hark-card flex items-center justify-between rounded-[24px] px-4 py-3.5">
            <span className="text-[13px] font-medium text-[var(--text)]">Dark Appearance</span>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              aria-label="Toggle dark appearance"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className={`relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors ${
                theme === 'dark'
                  ? 'bg-[var(--btn-primary-bg)]'
                  : 'bg-[color-mix(in_srgb,var(--text)_18%,transparent)]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full transition-transform ${
                  theme === 'dark'
                    ? 'translate-x-[21px] bg-[var(--btn-primary-ink)]'
                    : 'translate-x-[3px] bg-white'
                }`}
              />
            </button>
          </div>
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
