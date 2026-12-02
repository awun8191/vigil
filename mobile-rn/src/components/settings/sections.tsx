/**
 * Settings section bodies — copy-exact ports of
 * docs/mobile-rn-ui-inventory/settings.md §2 (order + headings) and §5 (copy).
 *
 * System Preferences is fully built (Surface Polarity, reasoning toggle,
 * Profile, Notifications & Polling, Account, Voice). Every live value below
 * is read from the contract endpoints in `docs/mobile-rn-auth-and-endpoints.md`
 * §4 (Settings group) through `./live`; anything the contract does not map
 * stays marked TODO(api) with the exact headings.
 *
 * Wiring notes:
 * - Preferred Name persists via PUT /memory/personalization {display_name}:
 *   the settings PATCH schema documents no name field, so none is invented.
 * - Show reasoning details has no contract field and stays local.
 * - Polarity stays local (it drives useTheme); no persisted server field exists.
 */
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/lib/api';
import { useSessionStore } from '@/store/session';
import type { ThemeName, ThemeTokens } from '@/theme/tokens';
import {
  POLARITY_LABELS,
  useAppearanceStore,
  useEffectiveTheme,
} from '@/components/settings/appearanceStore';
import type { SettingsSectionId } from '@/components/settings/SectionNav';
import {
  GhostButton,
  PrimaryButton,
  ReadOnlyRow,
  SegmentedControl,
  SettingsTextInput,
  StatusLine,
  ToggleSwitch,
} from '@/components/settings/controls';
import {
  fetchChunkTotal,
  fetchConnectorAccounts,
  fetchLimits,
  fetchMcpServers,
  fetchMe,
  fetchModels,
  fetchPersonalization,
  fetchSettings,
  fetchSkills,
  fetchVault,
  installSkill,
  patchSettings,
  setSkillEnabled,
  setVaultSecret,
  deleteVaultSecret,
  syncConnectorAccount,
  testVaultSecret,
  toMessage,
  updatePersonalization,
  useLive,
} from '@/components/settings/live';
import type {
  LivePersonalization,
  LiveUserSettings,
  ReasoningEffort,
} from '@/components/settings/live';
import { HarkCard } from '@/components/ScreenScaffold';

export type SectionMeta = {
  id: SettingsSectionId;
  heading: string;
  blurb: string;
  subheads: readonly string[];
};

export const SECTION_META: readonly SectionMeta[] = [
  {
    id: 'appearance',
    heading: 'System Preferences',
    blurb: 'Pick the surface polarity and core identity preferences saved for this device.',
    subheads: ['Surface Polarity', 'Profile', 'Notifications & Polling', 'Account', 'Voice'],
  },
  {
    id: 'usage',
    heading: 'Usage & Runtime',
    blurb: 'Select the active AI platform and model, and review spend caps and sandbox resource ceilings.',
    subheads: ['AI Model'],
  },
  {
    id: 'agents',
    heading: 'Agents',
    blurb: 'Configure independent reasoning depth for the primary agent and background subagents, tune loop ceilings and expiration TTLs, and monitor active background work.',
    subheads: [
      'Reasoning Depth',
      'Agent Loops & TTLs',
      'Proactive Recommender & Escalation',
      'Background Tasks Monitor',
    ],
  },
  {
    id: 'memory',
    heading: 'Memory & Identity',
    blurb:
      'Hermes-style persistent identity and curated memory. SOUL.md defines Vigil\u2019s personality and voice in Slot #1 of the system prompt. USER.md holds your profile and Vigil\u2019s evolving opinion of how you work, and MEMORY.md stores long-term environment facts across sessions.',
    subheads: ['Curated Markdown', 'Semantic Recall', 'Long-Term Semantic Memory'],
  },
  {
    id: 'connectors',
    heading: 'Connectors & MCP',
    blurb: 'Linked accounts feed Vigil the signals it watches over.',
    subheads: [
      'Connectors',
      '1-Click MCP Preset Gallery',
      'Custom MCP Server Studio',
      'Connected MCP Servers (n)',
      'Service Connectors',
      'Default Browser & CUA Driver',
    ],
  },
  {
    id: 'skills',
    heading: 'Skills',
    blurb: 'Configure which bundled and installed skills Vigil can load during runs.',
    subheads: [],
  },
  {
    id: 'security',
    heading: 'Approvals & Sandbox',
    blurb:
      'Control sandbox network isolation and device pairing. Each container runs non-root with a read-only filesystem; toggle internet access only when runs need external packages or downloads.',
    subheads: ['Sandbox internet access'],
  },
] as const;

export function sectionMeta(id: SettingsSectionId): SectionMeta {
  return SECTION_META.find((section) => section.id === id) ?? SECTION_META[0];
}

function CardHeading({ children, colors }: { children: string; colors: ThemeTokens }) {
  return <Text style={[styles.cardHeading, { color: colors.text }]}>{children}</Text>;
}

function Blurb({ children, colors }: { children: ReactNode; colors: ThemeTokens }) {
  return <Text style={[styles.blurb, { color: colors['text-muted'] }]}>{children}</Text>;
}

function Helper({ children, colors }: { children: ReactNode; colors: ThemeTokens }) {
  return <Text style={[styles.helper, { color: colors['text-muted'] }]}>{children}</Text>;
}

function ErrorText({ message, colors }: { message: string; colors: ThemeTokens }) {
  return (
    <Text style={[styles.helper, { color: colors['signal-vermilion'] }]}>{message}</Text>
  );
}

function SavedText({ message, colors }: { message: string; colors: ThemeTokens }) {
  return <Text style={[styles.saved, { color: colors['signal-emerald'] }]}>{message}</Text>;
}

/** Placeholder block for subheads the contract does not map to an endpoint. */
function TodoCard({ heads, colors }: { heads: readonly string[]; colors: ThemeTokens }) {
  return (
    <HarkCard>
      <Text style={[styles.todoKicker, { color: colors['text-muted'] }]}>TODO(api)</Text>
      <View style={styles.smallGap} />
      {heads.map((subhead, index) => (
        <View
          key={subhead}
          style={[
            styles.subheadRow,
            index > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
          ]}
        >
          <Text style={[styles.subheadLabel, { color: colors['text-secondary'] }]}>
            {subhead}
          </Text>
        </View>
      ))}
      {heads.length === 0 ? (
        <Text style={[styles.blurb, { color: colors['text-muted'] }]}>
          {sectionMeta('skills').blurb}
        </Text>
      ) : null}
    </HarkCard>
  );
}

/** Inline server failure; 401s expire the session through the session store. */
function mutationErrorMessage(error: unknown): string | null {
  if (error instanceof ApiError && error.status === 401) {
    void useSessionStore.getState().expireSession();
    return null;
  }
  return toMessage(error);
}

/* ------------------------- System Preferences ------------------------- */

function SurfacePolarityCard({ colors, theme }: { colors: ThemeTokens; theme: ThemeName }) {
  const polarity = useAppearanceStore((state) => state.polarity);
  const setPolarity = useAppearanceStore((state) => state.setPolarity);
  const selected: ThemeName = polarity ?? theme;
  return (
    <HarkCard>
      <CardHeading colors={colors}>Surface Polarity</CardHeading>
      <View style={styles.cardGap} />
      <SegmentedControl
        label="Surface Polarity"
        variant="tiles"
        options={[POLARITY_LABELS.light, POLARITY_LABELS.dark]}
        value={selected === 'light' ? POLARITY_LABELS.light : POLARITY_LABELS.dark}
        onChange={(next) =>
          setPolarity(next === POLARITY_LABELS.dark ? 'dark' : 'light')
        }
        colors={colors}
      />
    </HarkCard>
  );
}

function ReasoningCard({ colors, theme }: { colors: ThemeTokens; theme: ThemeName }) {
  const showReasoning = useAppearanceStore((state) => state.showReasoning);
  const setShowReasoning = useAppearanceStore((state) => state.setShowReasoning);
  return (
    <HarkCard>
      <View style={styles.toggleRow}>
        <Text style={[styles.toggleLabel, { color: colors.text }]}>
          Show reasoning details
        </Text>
        <ToggleSwitch
          label="Show reasoning details"
          value={showReasoning}
          onValueChange={setShowReasoning}
          colors={colors}
          theme={theme}
        />
      </View>
      <View style={styles.cardGap} />
      <Helper colors={colors}>
        Expand the live thought process and tool steps in chat. When off, only the
        status heading updates live.
      </Helper>
    </HarkCard>
  );
}

function ProfileCard({ colors }: { colors: ThemeTokens }) {
  const me = useLive(fetchMe);
  const personalization = useLive(fetchPersonalization);
  const setPreferredName = useAppearanceStore((state) => state.setPreferredName);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const liveName =
    personalization.data?.display_name ?? me.data?.user_display_name ?? '';
  useEffect(() => {
    if (draft === null && liveName) setPreferredName(liveName);
  }, [draft, liveName, setPreferredName]);
  const value = draft ?? liveName;
  const activeName = me.data?.user_display_name || liveName || 'Paired user';
  const userId = me.data?.user_id ?? 'TODO(api): user-id';

  const save = () => {
    const next = (value || '').trim();
    if (!next || saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    // No name field exists on PATCH /settings: persist via PUT
    // /memory/personalization {display_name}, the contract's documented field.
    updatePersonalization({ display_name: next })
      .then((updated) => {
        setPreferredName(updated.display_name);
        setDraft(updated.display_name);
        setSaved(true);
        personalization.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setSaving(false));
  };

  return (
    <HarkCard>
      <CardHeading colors={colors}>Profile</CardHeading>
      <View style={styles.cardGap} />
      <Blurb colors={colors}>
        Your name is synced with Vigil&#8217;s persistent user profile (USER.md) so
        the agent knows who it is collaborating with across every session.
      </Blurb>
      <View style={styles.cardGap} />
      <Text style={[styles.fieldLabel, { color: colors.text }]}>Preferred Name</Text>
      <View style={styles.smallGap} />
      <SettingsTextInput
        value={value}
        onChangeText={(next) => {
          setDraft(next);
          setSaved(false);
        }}
        placeholder="Preferred Name"
        colors={colors}
      />
      <View style={styles.cardGap} />
      <PrimaryButton
        title={saving ? 'Saving...' : 'Save Name'}
        onPress={save}
        colors={colors}
        disabled={saving || !(value || '').trim()}
      />
      {saved ? (
        <View style={styles.smallGap}>
          <SavedText colors={colors} message="Saved your name to profile and USER.md." />
        </View>
      ) : null}
      {error ? (
        <View style={styles.smallGap}>
          <ErrorText colors={colors} message={error} />
        </View>
      ) : null}
      {(me.status === 'loading' || personalization.status === 'loading') && !value ? (
        <View style={styles.smallGap}>
          <Helper colors={colors}>Loading...</Helper>
        </View>
      ) : null}
      <View style={styles.cardGap} />
      <ReadOnlyRow label="Active Name" value={activeName} colors={colors} />
      <ReadOnlyRow label="User ID" value={userId} colors={colors} mono />
    </HarkCard>
  );
}

function NotificationsCard({ colors }: { colors: ThemeTokens }) {
  const settings = useLive(fetchSettings);
  const interval =
    settings.data !== null ? `Every ${settings.data.polling_interval_seconds} seconds` : null;
  return (
    <HarkCard>
      <CardHeading colors={colors}>Notifications &amp; Polling</CardHeading>
      <View style={styles.cardGap} />
      <Blurb colors={colors}>
        Vigil checks the backend on a fixed cadence for anything that needs your
        attention. Every pass can raise a card: a task worth doing, a gentle
        reminder, or something urgent.
      </Blurb>
      <View style={styles.cardGap} />
      <View style={styles.stackGap}>
        <StatusLine
          name="Check interval"
          detail={interval ?? (settings.status === 'error' ? settings.error ?? 'unknown' : 'Checking...')}
          dot={colors['text-muted']}
          colors={colors}
        />
        <StatusLine
          name="Delivery Status"
          detail="TODO(api)"
          dot={colors['text-muted']}
          colors={colors}
        />
      </View>
    </HarkCard>
  );
}

function AccountCard({ colors }: { colors: ThemeTokens }) {
  const me = useLive(fetchMe);
  const userId = me.data?.user_id ?? 'TODO(api): user-id';
  return (
    <HarkCard>
      <CardHeading colors={colors}>Account</CardHeading>
      <View style={styles.cardGap} />
      <Blurb colors={colors}>
        One account lives on the backend. Device keys are separate, so pairing
        and unpairing never touches the account itself.
      </Blurb>
      <View style={styles.cardGap} />
      {/* TODO(api): mode and device facts come from no mapped endpoint. */}
      <ReadOnlyRow label="Mode" value="TODO(api)" colors={colors} />
      <ReadOnlyRow label="User ID" value={userId} colors={colors} mono />
      <ReadOnlyRow label="Devices" value="TODO(api)" colors={colors} />
      <Helper colors={colors}>
        Simulation mode runs on fixture data. Nothing is sent to a backend and
        any pairing code is accepted.
      </Helper>
    </HarkCard>
  );
}

function VoiceCard({ colors }: { colors: ThemeTokens }) {
  return (
    <HarkCard>
      <CardHeading colors={colors}>Voice</CardHeading>
      <View style={styles.cardGap} />
      <Blurb colors={colors}>
        The chat composer takes speech through its microphone button. It listens,
        shows the live waveform, and hands the transcript to the message field,
        where you can edit it before sending. There is nothing to configure here
        yet.
      </Blurb>
    </HarkCard>
  );
}

export function SystemPreferencesBody() {
  const { theme, colors } = useEffectiveTheme();
  return (
    <View style={styles.sectionStack}>
      <SurfacePolarityCard colors={colors} theme={theme} />
      <ReasoningCard colors={colors} theme={theme} />
      <ProfileCard colors={colors} />
      <NotificationsCard colors={colors} />
      <AccountCard colors={colors} />
      <VoiceCard colors={colors} />
    </View>
  );
}

/* ----------------------------- Usage & Runtime ----------------------------- */

function UsageBody() {
  const { colors } = useEffectiveTheme();
  const settings = useLive(fetchSettings);
  const limits = useLive(fetchLimits);
  const [modelGen, setModelGen] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedModel, setSavedModel] = useState<string | null>(null);
  const models = useLive(() => fetchModels(modelGen > 0), `models-${modelGen}`);
  const [provider, setProvider] = useState<string | null>(null);
  const refreshing = modelGen > 0 && models.status === 'loading';

  const catalog = models.data;
  const activeProvider = provider ?? catalog?.active_provider ?? '';
  const providerEntry = catalog?.providers.find((p) => p.slug === activeProvider);
  const modelList = providerEntry?.models ?? [];
  const activeModel = settings.data?.preferred_model_id || catalog?.active_model_id || '';

  const refresh = () => {
    if (models.status === 'loading') return;
    setModelGen((n) => n + 1);
  };

  const selectModel = (modelId: string) => {
    setSaveError(null);
    setSavedModel(null);
    patchSettings({ preferred_model_provider: activeProvider, preferred_model_id: modelId })
      .then(() => {
        setSavedModel(`Active model updated to ${modelId}.`);
        settings.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setSaveError(message);
      });
  };

  const configured = catalog?.providers.filter((p) => p.has_key).length ?? 0;

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <CardHeading colors={colors}>AI Model</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Active reasoning model across primary runs and delegated subagents.
        </Blurb>
        <View style={styles.cardGap} />
        {models.status === 'loading' ? (
          <Helper colors={colors}>Loading...</Helper>
        ) : models.status === 'error' ? (
          <ErrorText colors={colors} message={models.error ?? 'Request failed.'} />
        ) : (
          <>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>
              Reasoning Model · {activeProvider || 'unknown'}
            </Text>
            <View style={styles.smallGap} />
            <SegmentedControl
              label="AI Model provider"
              options={(catalog?.providers ?? []).map((p) => p.slug)}
              value={activeProvider}
              onChange={setProvider}
              colors={colors}
            />
            <View style={styles.smallGap} />
            <Helper colors={colors}>
              {catalog && catalog.providers.length > 0
                ? `Live API · ${modelList.length} models`
                : 'N defaults · connect key for live /models'}
            </Helper>
            <View style={styles.smallGap} />
            {modelList.slice(0, 8).map((model) => (
              <View key={model.id} style={styles.subheadRow}>
                <Text style={[styles.subheadLabel, { color: colors['text-secondary'] }]}>
                  {model.display_name || model.id}
                </Text>
                <GhostButton
                  title={model.id === activeModel ? 'Connected' : 'Switch model'}
                  onPress={() => selectModel(model.id)}
                  colors={colors}
                />
              </View>
            ))}
            {modelList.length === 0 ? (
              <Helper colors={colors}>
                No models returned yet. Add an API key or click Refresh to query{' '}
                {activeProvider || 'the provider'} models.
              </Helper>
            ) : null}
            {savedModel ? (
              <View style={styles.smallGap}>
                <SavedText colors={colors} message={savedModel} />
              </View>
            ) : null}
            {saveError ? (
              <View style={styles.smallGap}>
                <ErrorText colors={colors} message={saveError} />
              </View>
            ) : null}
            <View style={styles.cardGap} />
            <GhostButton
              title={refreshing ? 'Syncing...' : 'Refresh'}
              onPress={refresh}
              colors={colors}
            />
          </>
        )}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Spend &amp; Limits</CardHeading>
        <View style={styles.cardGap} />
        {settings.status === 'loading' || limits.status === 'loading' ? (
          <Helper colors={colors}>Loading...</Helper>
        ) : null}
        {settings.status === 'error' ? (
          <ErrorText colors={colors} message={settings.error ?? 'Request failed.'} />
        ) : null}
        {limits.status === 'error' ? (
          <ErrorText colors={colors} message={limits.error ?? 'Request failed.'} />
        ) : null}
        {settings.data ? (
          <ReadOnlyRow
            label="Monthly spend cap"
            value={`$${settings.data.spending_cap_usd_monthly.toFixed(2)}`}
            colors={colors}
          />
        ) : null}
        {limits.data ? (
          <>
            <ReadOnlyRow
              label="Max steps / run"
              value={String(limits.data.max_steps_per_run)}
              colors={colors}
            />
            <ReadOnlyRow
              label="Max cost / run"
              value={`$${limits.data.max_cost_usd_per_run.toFixed(2)}`}
              colors={colors}
            />
            <ReadOnlyRow
              label="Run timeout"
              value={`${limits.data.run_timeout_seconds}s`}
              colors={colors}
            />
            <ReadOnlyRow
              label="Sandbox memory"
              value={limits.data.docker_memory_limit}
              colors={colors}
              mono
            />
          </>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>API Keys</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>Tap any platform to add a key</Blurb>
        <View style={styles.smallGap} />
        <Helper colors={colors}>
          {models.data ? `${configured} configured` : 'Checking...'}
        </Helper>
        <View style={styles.smallGap} />
        {(catalog?.providers ?? []).map((p) => (
          <StatusLine
            key={p.slug}
            name={p.display_name || p.slug}
            detail={p.has_key ? 'Vault' : p.supports_public_access ? 'Free tier' : 'Add key'}
            dot={
              p.has_key
                ? colors['signal-emerald']
                : p.supports_public_access
                  ? colors['signal-amber']
                  : colors['text-muted']
            }
            colors={colors}
          />
        ))}
        {/* TODO(api): key add/edit lives with the vault-backed credential dialog. */}
      </HarkCard>
    </View>
  );
}

/* --------------------------------- Agents ---------------------------------- */

const EFFORT_LABELS = ['Low', 'Medium', 'High'] as const;

function effortToLabel(effort: ReasoningEffort): string {
  return effort === 'low' ? 'Low' : effort === 'high' ? 'High' : 'Medium';
}

function labelToEffort(label: string): ReasoningEffort {
  return label === 'Low' ? 'low' : label === 'High' ? 'high' : 'medium';
}

function AgentsBody() {
  const { colors, theme } = useEffectiveTheme();
  const settings = useLive(fetchSettings);
  const [draft, setDraft] = useState<Record<string, string | number | boolean> | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const live = settings.data;
  type EffortKey = 'main_agent_reasoning_effort' | 'subagent_reasoning_effort' | 'recommender_effort';
  type LoopKey =
    | 'main_agent_max_iterations'
    | 'subagent_max_iterations'
    | 'background_task_ttl_seconds'
    | 'subagent_ttl_seconds';
  const eff = (key: EffortKey): ReasoningEffort =>
    (draft?.[key] as ReasoningEffort | undefined) ?? live?.[key] ?? 'medium';
  const num = (key: LoopKey): string => {
    const v = draft?.[key] ?? live?.[key];
    return typeof v === 'number' ? String(v) : '';
  };
  const setNum = (key: LoopKey, text: string) => {
    const parsed = Number.parseInt(text, 10);
    const nextVal: string | number = Number.isNaN(parsed) ? text : parsed;
    setDraft((prev) => ({ ...(prev ?? {}), [key]: nextVal }));
    setSaved(null);
  };

  const savePatch = (patch: Partial<LiveUserSettings>, doneMessage: string) => {
    setSaving(true);
    setError(null);
    setSaved(null);
    patchSettings(patch)
      .then(() => {
        setSaved(doneMessage);
        setDraft(null);
        settings.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setSaving(false));
  };

  const saveLoops = () => {
    const main = Number.parseInt(num('main_agent_max_iterations'), 10);
    const sub = Number.parseInt(num('subagent_max_iterations'), 10);
    const bgTtl = Number.parseInt(num('background_task_ttl_seconds'), 10);
    const subTtl = Number.parseInt(num('subagent_ttl_seconds'), 10);
    if (
      !(
        main >= 1 && main <= 200 && sub >= 1 && sub <= 100 && bgTtl >= 30 && bgTtl <= 86400 && subTtl >= 30 && subTtl <= 86400
      )
    ) {
      setError('Valid ranges: Main (1–200), Subagent (1–100), TTLs (30–86400s).');
      return;
    }
    savePatch(
      {
        main_agent_max_iterations: main,
        subagent_max_iterations: sub,
        background_task_ttl_seconds: bgTtl,
        subagent_ttl_seconds: subTtl,
      },
      'Saved agent loop limits and TTLs.',
    );
  };

  const recommenderOn =
    (draft?.recommender_enabled as boolean | undefined) ??
    live?.recommender_enabled ??
    false;
  const escalation =
    ((draft?.blocker_escalation_mode as string | undefined) ??
      live?.blocker_escalation_mode ??
      'dry-run') === 'live'
      ? 'Live'
      : 'Dry-run';

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <CardHeading colors={colors}>Reasoning Depth</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Higher reasoning improves complex planning and verification; lower
          reasoning reduces latency.
        </Blurb>
        <View style={styles.cardGap} />
        {settings.status === 'loading' ? <Helper colors={colors}>Loading...</Helper> : null}
        {settings.status === 'error' ? (
          <ErrorText colors={colors} message={settings.error ?? 'Request failed.'} />
        ) : null}
        {live ? (
          <>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Main Agent Reasoning</Text>
            <View style={styles.smallGap} />
            <Helper colors={colors}>
              Reasoning effort used for primary conversational runs.
            </Helper>
            <View style={styles.smallGap} />
            <SegmentedControl
              label="Main Agent Reasoning"
              options={[...EFFORT_LABELS]}
              value={effortToLabel(eff('main_agent_reasoning_effort'))}
              onChange={(next) => {
                const level = labelToEffort(next);
                setDraft((prev) => ({ ...(prev ?? {}), main_agent_reasoning_effort: level }));
                savePatch(
                  { main_agent_reasoning_effort: level },
                  `Main agent reasoning set to ${level}.`,
                );
              }}
              colors={colors}
            />
            <View style={styles.cardGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>
              Subagent Default Reasoning
            </Text>
            <View style={styles.smallGap} />
            <Helper colors={colors}>
              Default reasoning effort inherited by background subagents unless
              overridden at spawn time.
            </Helper>
            <View style={styles.smallGap} />
            <SegmentedControl
              label="Subagent Default Reasoning"
              options={[...EFFORT_LABELS]}
              value={effortToLabel(eff('subagent_reasoning_effort'))}
              onChange={(next) => {
                const level = labelToEffort(next);
                setDraft((prev) => ({ ...(prev ?? {}), subagent_reasoning_effort: level }));
                savePatch(
                  { subagent_reasoning_effort: level },
                  `Default subagent reasoning set to ${level}.`,
                );
              }}
              colors={colors}
            />
            <View style={styles.smallGap} />
            <Helper colors={colors}>Fastest turns · Balanced · Deep reasoning</Helper>
          </>
        ) : null}
        {saved ? (
          <View style={styles.smallGap}>
            <SavedText colors={colors} message={saved} />
          </View>
        ) : null}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Agent Loops &amp; TTLs</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Applies to new primary runs, child subagents, and background worker jobs.
        </Blurb>
        <View style={styles.cardGap} />
        {live ? (
          <>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Main Agent Loop</Text>
            <View style={styles.smallGap} />
            <SettingsTextInput
              value={num('main_agent_max_iterations')}
              onChangeText={(t) => setNum('main_agent_max_iterations', t)}
              placeholder="1–200 turns"
              colors={colors}
            />
            <View style={styles.smallGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Subagent Loop</Text>
            <View style={styles.smallGap} />
            <SettingsTextInput
              value={num('subagent_max_iterations')}
              onChangeText={(t) => setNum('subagent_max_iterations', t)}
              placeholder="1–100 turns"
              colors={colors}
            />
            <View style={styles.smallGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Background Task TTL</Text>
            <View style={styles.smallGap} />
            <SettingsTextInput
              value={num('background_task_ttl_seconds')}
              onChangeText={(t) => setNum('background_task_ttl_seconds', t)}
              placeholder="30–86400 sec"
              colors={colors}
            />
            <View style={styles.smallGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Subagent TTL</Text>
            <View style={styles.smallGap} />
            <SettingsTextInput
              value={num('subagent_ttl_seconds')}
              onChangeText={(t) => setNum('subagent_ttl_seconds', t)}
              placeholder="30–86400 sec"
              colors={colors}
            />
            <View style={styles.cardGap} />
            <View style={styles.buttonRow}>
              <GhostButton
                title="Reset"
                onPress={() => {
                  setDraft(null);
                  setError(null);
                  setSaved(null);
                }}
                colors={colors}
              />
              <PrimaryButton
                title={saving ? 'Saving...' : 'Save changes'}
                onPress={saveLoops}
                colors={colors}
                disabled={saving}
              />
            </View>
          </>
        ) : settings.status === 'error' ? (
          <ErrorText colors={colors} message={settings.error ?? 'Request failed.'} />
        ) : (
          <Helper colors={colors}>Loading...</Helper>
        )}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Proactive Recommender &amp; Escalation</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Configure daily evidence-based task suggestions and how stalled
          approvals escalate.
        </Blurb>
        <View style={styles.cardGap} />
        {live ? (
          <>
            <View style={styles.toggleRow}>
              <Text style={[styles.toggleLabel, { color: colors.text }]}>
                Daily Proactive Task Recommender
              </Text>
              <ToggleSwitch
                label="Daily Proactive Task Recommender"
                value={recommenderOn}
                onValueChange={(next) =>
                  savePatch({ recommender_enabled: next }, next ? 'Recommender on.' : 'Recommender off.')
                }
                colors={colors}
                theme={theme}
              />
            </View>
            <View style={styles.smallGap} />
            <Helper colors={colors}>
              Surfaces opt-in task suggestions from USER.md, MEMORY.md, and
              unresolved errata (never auto-creates tasks).
            </Helper>
            <View style={styles.cardGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Recommender Effort</Text>
            <View style={styles.smallGap} />
            <Helper colors={colors}>
              Uses Fast LLM by default; override model in environment with
              RECOMMENDER_LLM_MODEL.
            </Helper>
            <View style={styles.smallGap} />
            <SegmentedControl
              label="Recommender Effort"
              options={[...EFFORT_LABELS]}
              value={effortToLabel(eff('recommender_effort'))}
              onChange={(next) =>
                savePatch({ recommender_effort: labelToEffort(next) }, 'Recommender effort saved.')
              }
              colors={colors}
            />
            <View style={styles.cardGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>
              Blocker Escalation Delivery
            </Text>
            <View style={styles.smallGap} />
            <Helper colors={colors}>
              Dry-run logs stalled approvals and ask_user prompts to audit_log;
              Live also dispatches ntfy push alerts.
            </Helper>
            <View style={styles.smallGap} />
            <SegmentedControl
              label="Blocker Escalation Delivery"
              options={['Dry-run', 'Live']}
              value={escalation}
              onChange={(next) =>
                savePatch(
                  { blocker_escalation_mode: next === 'Live' ? 'live' : 'dry-run' },
                  'Escalation delivery saved.',
                )
              }
              colors={colors}
            />
          </>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Background Tasks Monitor</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>Live worker queue snapshots · auto-refreshes every 5s</Blurb>
        <View style={styles.cardGap} />
        {/* TODO(api): no contract endpoint exposes the worker queue snapshots. */}
        <Text style={[styles.todoKicker, { color: colors['text-muted'] }]}>TODO(api)</Text>
        <View style={styles.smallGap} />
        <Helper colors={colors}>No background tasks match this filter.</Helper>
      </HarkCard>
    </View>
  );
}

/* ------------------------------ Memory & Identity ------------------------------ */

const DOC_CARDS = [
  {
    key: 'soul',
    title: 'SOUL.md',
    path: '~/.vigil/SOUL.md',
    blurb: 'SOUL.md — Persona, tone, and principles',
    desc: 'Agent persona, tone, and principles.',
  },
  {
    key: 'user',
    title: 'USER.md',
    path: '~/.vigil/memories/USER.md',
    blurb: 'USER.md — Profile facts and preferences',
    desc: 'Your profile and preferences.',
  },
  {
    key: 'memory',
    title: 'MEMORY.md',
    path: '~/.vigil/memories/MEMORY.md',
    blurb: 'MEMORY.md — Durable notes and conventions',
    desc: 'Durable notes and environment facts.',
  },
] as const;

function DocEditor({
  colors,
  docKey,
  title,
  path,
  desc,
  body,
  usage,
  onSave,
  onReset,
}: {
  colors: ThemeTokens;
  docKey: 'soul' | 'user' | 'memory';
  title: string;
  path: string;
  desc: string;
  body: string;
  usage: { current: number; limit: number };
  onSave: (docKey: 'soul' | 'user' | 'memory', text: string) => void;
  onReset?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(body);
  const [busy, setBusy] = useState(false);
  const [syncedBody, setSyncedBody] = useState(body);
  if (syncedBody !== body && !editing) {
    // Render-phase adjustment: pick up freshly loaded content while closed.
    setSyncedBody(body);
    setDraft(body);
  }
  return (
    <View>
      <View style={styles.subheadRow}>
        <View style={styles.docText}>
          <Text style={[styles.subheadLabel, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.helper, { color: colors['text-muted'] }]}>{path}</Text>
        </View>
        <GhostButton
          title={editing ? 'Close' : 'Tap to edit'}
          onPress={() => setEditing((v) => !v)}
          colors={colors}
        />
      </View>
      <Helper colors={colors}>{desc}</Helper>
      <View style={styles.smallGap} />
      <Helper colors={colors}>
        {usage.current} / {usage.limit} chars
      </Helper>
      {editing ? (
        <>
          <View style={styles.smallGap} />
          <TextInput
            value={draft}
            onChangeText={setDraft}
            multiline
            numberOfLines={8}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.editorInput,
              { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'], color: colors.text },
            ]}
          />
          <View style={styles.smallGap} />
          <View style={styles.buttonRow}>
            {onReset ? (
              <GhostButton
                title="Reset"
                onPress={() => {
                  setBusy(true);
                  onReset();
                  setBusy(false);
                  setEditing(false);
                }}
                colors={colors}
              />
            ) : null}
            <PrimaryButton
              title={busy ? 'Saving...' : 'Save'}
              onPress={() => {
                setBusy(true);
                onSave(docKey, draft);
                setBusy(false);
                setEditing(false);
              }}
              colors={colors}
              disabled={busy}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

function MemoryBody() {
  const { colors } = useEffectiveTheme();
  const personalization = useLive(fetchPersonalization);
  const chunks = useLive(fetchChunkTotal);
  const [error, setError] = useState<string | null>(null);
  const [savedDoc, setSavedDoc] = useState<string | null>(null);
  const data: LivePersonalization | null = personalization.data;

  const saveDoc = (docKey: 'soul' | 'user' | 'memory', text: string) => {
    setError(null);
    setSavedDoc(null);
    const patch =
      docKey === 'soul' ? { soul_md: text } : docKey === 'user' ? { user_md: text } : { memory_md: text };
    updatePersonalization(patch)
      .then(() => {
        setSavedDoc('Done');
        personalization.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      });
  };

  const resetSoul = () => {
    setError(null);
    updatePersonalization({ reset_soul: true })
      .then(() => {
        setSavedDoc('Done');
        personalization.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      });
  };

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <Text style={[styles.todoKicker, { color: colors['text-muted'] }]}>
          Curated Markdown
        </Text>
        <View style={styles.smallGap} />
        {personalization.status === 'loading' ? (
          <Helper colors={colors}>Loading...</Helper>
        ) : personalization.status === 'error' ? (
          <ErrorText colors={colors} message={personalization.error ?? 'Request failed.'} />
        ) : data ? (
          <>
            {DOC_CARDS.map((doc) => (
              <DocEditor
                key={doc.key}
                colors={colors}
                docKey={doc.key}
                title={doc.title}
                path={doc.path}
                desc={doc.blurb}
                body={doc.key === 'soul' ? data.soul_md : doc.key === 'user' ? data.user_md : data.memory_md}
                usage={
                  doc.key === 'soul' ? data.soul_usage : doc.key === 'user' ? data.user_usage : data.memory_usage
                }
                onSave={saveDoc}
                onReset={doc.key === 'soul' ? resetSoul : undefined}
              />
            ))}
            {savedDoc ? (
              <View style={styles.smallGap}>
                <SavedText colors={colors} message={savedDoc} />
              </View>
            ) : null}
          </>
        ) : null}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Semantic Recall</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Completed conversations are chunked and embedded locally with
          pgvector. Search below to inspect top matches.
        </Blurb>
        <View style={styles.cardGap} />
        {chunks.status === 'error' ? (
          <ErrorText colors={colors} message={chunks.error ?? 'Request failed.'} />
        ) : (
          <>
            <ReadOnlyRow
              label="Indexed Chunks"
              value={chunks.data !== null ? `${chunks.data} chunks` : 'Loading...'}
              colors={colors}
            />
            <ReadOnlyRow label="Time Decay" value="30d half" colors={colors} />
          </>
        )}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Long-Term Semantic Memory</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Search indexed memory by semantic similarity and time-decay.
        </Blurb>
        <View style={styles.cardGap} />
        <SettingsTextInput
          value=""
          onChangeText={() => {}}
          placeholder="Search long-term semantic memory (min 2 chars)..."
          colors={colors}
        />
        <View style={styles.cardGap} />
        {/* TODO(api): GET /memory/search exists on the backend but the contract
            screen map wires only personalization GET/PUT and chunks GET. */}
        <Text style={[styles.todoKicker, { color: colors['text-muted'] }]}>TODO(api)</Text>
        <View style={styles.smallGap} />
        <Helper colors={colors}>
          {chunks.data === 0
            ? 'No semantic memory chunks indexed yet. Completed chat sessions are chunked automatically.'
            : 'Type at least 2 characters above to search. Only the top 50% re-ranked matches (up to 5) are displayed.'}
        </Helper>
      </HarkCard>
    </View>
  );
}

/* ------------------------------ Connectors & MCP ------------------------------ */

const DRIVER_OPTIONS = [
  { value: 'auto', label: 'Auto (Firecrawl if key set → Local CUA/CDP → MCP)' },
  { value: 'cdp', label: 'Local Chromium CUA / CDP (interactive local browser)' },
  { value: 'firecrawl', label: 'Firecrawl Cloud Browser (/v2/interact)' },
  { value: 'mcp', label: 'MCP Browser Bridge (delegates to Playwright/Puppeteer MCP)' },
  { value: 'disabled', label: 'Disabled (turn off built-in browser_* tools)' },
] as const;

const DRIVER_TOGGLES = [
  { key: 'cdp', label: 'Local CUA / CDP — Built-in Chromium interactive driver' },
  { key: 'firecrawl', label: 'Firecrawl Browser — Cloud CUA via FIRECRAWL_API_KEY' },
  { key: 'mcp', label: 'MCP Browser Bridge — Route browser_* to connected MCP' },
] as const;

function ConnectorsBody() {
  const { colors, theme } = useEffectiveTheme();
  const accounts = useLive(fetchConnectorAccounts);
  const servers = useLive(fetchMcpServers);
  const settings = useLive(fetchSettings);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [driverSaved, setDriverSaved] = useState<string | null>(null);

  const sync = (accountId: string) => {
    setSyncing(accountId);
    setError(null);
    syncConnectorAccount(accountId)
      .then(() => accounts.reload())
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setSyncing(null));
  };

  const saveDriver = (patch: Partial<LiveUserSettings>, done: string) => {
    setError(null);
    setDriverSaved(null);
    patchSettings(patch)
      .then(() => {
        setDriverSaved(done);
        settings.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      });
  };

  const disabled = settings.data?.disabled_browser_drivers ?? [];

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <CardHeading colors={colors}>Connectors</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>Linked accounts feed Vigil the signals it watches over.</Blurb>
        <View style={styles.cardGap} />
        {accounts.status === 'loading' ? (
          <Helper colors={colors}>Checking connectors...</Helper>
        ) : accounts.status === 'error' ? (
          <ErrorText colors={colors} message={accounts.error ?? 'Request failed.'} />
        ) : (accounts.data ?? []).length === 0 ? (
          <Helper colors={colors}>No connectors linked yet.</Helper>
        ) : (
          (accounts.data ?? []).map((account) => (
            <View key={account.id} style={styles.subheadRow}>
              <View style={styles.docText}>
                <Text style={[styles.subheadLabel, { color: colors.text }]}>
                  {account.account_label || account.connector_id}
                </Text>
                <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                  {account.status}
                </Text>
              </View>
              <GhostButton
                title={syncing === account.id ? 'Connecting...' : 'Refresh'}
                onPress={() => sync(account.id)}
                colors={colors}
              />
            </View>
          ))
        )}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      <TodoCard
        colors={colors}
        heads={['1-Click MCP Preset Gallery', 'Custom MCP Server Studio']}
      />

      <HarkCard>
        <Text style={[styles.todoKicker, { color: colors['text-muted'] }]}>
          Connected MCP Servers ({servers.data?.length ?? 0})
        </Text>
        <View style={styles.smallGap} />
        {servers.status === 'loading' ? (
          <Helper colors={colors}>Loading discovered tools...</Helper>
        ) : servers.status === 'error' ? (
          <ErrorText colors={colors} message={servers.error ?? 'Request failed.'} />
        ) : (servers.data ?? []).length === 0 ? (
          <Helper colors={colors}>
            No tools discovered yet. Click refresh to re-run discovery.
          </Helper>
        ) : (
          (servers.data ?? []).map((server) => (
            <View key={server.name} style={styles.subheadRow}>
              <View style={styles.docText}>
                <Text style={[styles.subheadLabel, { color: colors.text }]}>
                  {server.name}
                </Text>
                <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                  {server.transport ?? 'stdio'} · {server.enabled ? 'Enabled' : 'Discovered'}
                </Text>
              </View>
              <GhostButton title="Refresh tools" onPress={() => servers.reload()} colors={colors} />
            </View>
          ))
        )}
        {/* TODO(api): per-tool Auto (Local) / Approve (External) pills and
            refresh/discovery POSTs are outside the contract screen map. */}
      </HarkCard>

      <TodoCard colors={colors} heads={['Service Connectors']} />

      <HarkCard>
        <CardHeading colors={colors}>Default Browser &amp; CUA Driver</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Choose which browser backend the agent uses by default for built-in
          browser_* tools, and enable or disable individual drivers.
        </Blurb>
        <View style={styles.cardGap} />
        {settings.status === 'loading' ? <Helper colors={colors}>Loading...</Helper> : null}
        {settings.status === 'error' ? (
          <ErrorText colors={colors} message={settings.error ?? 'Request failed.'} />
        ) : null}
        {settings.data ? (
          <>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>
              Default browser driver
            </Text>
            <View style={styles.smallGap} />
            {DRIVER_OPTIONS.map((option) => (
              <View key={option.value} style={styles.toggleRow}>
                <Text style={[styles.toggleLabel, { color: colors.text }]}>
                  {option.label}
                </Text>
                <ToggleSwitch
                  label={option.label}
                  value={settings.data?.default_browser_driver === option.value}
                  onValueChange={(next) => {
                    if (next)
                      saveDriver({ default_browser_driver: option.value }, 'Default driver saved.');
                  }}
                  colors={colors}
                  theme={theme}
                />
              </View>
            ))}
            <View style={styles.cardGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>
              Enabled browser drivers
            </Text>
            <View style={styles.smallGap} />
            {DRIVER_TOGGLES.map((toggle) => {
              const on = !disabled.includes(toggle.key);
              return (
                <View key={toggle.key} style={styles.toggleRow}>
                  <Text style={[styles.toggleLabel, { color: colors.text }]}>
                    {toggle.label}
                  </Text>
                  <ToggleSwitch
                    label={toggle.label}
                    value={on}
                    onValueChange={(next) => {
                      const nextDisabled = next
                        ? disabled.filter((d) => d !== toggle.key)
                        : [...disabled, toggle.key];
                      saveDriver({ disabled_browser_drivers: nextDisabled }, 'Driver list saved.');
                    }}
                    colors={colors}
                    theme={theme}
                  />
                </View>
              );
            })}
            {driverSaved ? (
              <View style={styles.smallGap}>
                <SavedText colors={colors} message={driverSaved} />
              </View>
            ) : null}
          </>
        ) : null}
      </HarkCard>
    </View>
  );
}

/* ---------------------------------- Skills ---------------------------------- */

function SkillsBody() {
  const { colors, theme } = useEffectiveTheme();
  const skills = useLive(fetchSkills);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repoUrl, setRepoUrl] = useState('');
  const [commit, setCommit] = useState('');
  const [installing, setInstalling] = useState(false);

  const list = skills.data ?? [];
  const enabled = list.filter((s) => s.enabled).length;
  const visible = list.filter((skill) => {
    if (filter === 'Enabled' && !skill.enabled) return false;
    if (filter === 'Disabled' && skill.enabled) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      skill.name.toLowerCase().includes(q) || skill.description.toLowerCase().includes(q)
    );
  });

  const toggle = (skillId: string, next: boolean) => {
    setBusy(skillId);
    setError(null);
    setSkillEnabled(skillId, next)
      .then(() => skills.reload())
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setBusy(null));
  };

  const install = () => {
    if (!repoUrl.trim() || !commit.trim() || installing) {
      setError('Provide both a Git repository URL and a pinned commit SHA.');
      return;
    }
    setInstalling(true);
    setError(null);
    installSkill(repoUrl.trim(), commit.trim())
      .then(() => {
        setRepoUrl('');
        setCommit('');
        skills.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setInstalling(false));
  };

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <View style={styles.toggleRow}>
          <Text style={[styles.toggleLabel, { color: colors.text }]}>Install from Git</Text>
          <GhostButton title="Cancel" onPress={() => { setRepoUrl(''); setCommit(''); }} colors={colors} />
        </View>
        <View style={styles.smallGap} />
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Repository URL</Text>
        <View style={styles.smallGap} />
        <SettingsTextInput
          value={repoUrl}
          onChangeText={setRepoUrl}
          placeholder="https://github.com/owner/skill-repo.git"
          colors={colors}
        />
        <View style={styles.smallGap} />
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Pinned Commit SHA</Text>
        <View style={styles.smallGap} />
        <SettingsTextInput
          value={commit}
          onChangeText={setCommit}
          placeholder="40-character commit SHA"
          colors={colors}
          mono
        />
        <View style={styles.smallGap} />
        <PrimaryButton
          title={installing ? 'Installing...' : 'Install skill'}
          onPress={install}
          colors={colors}
          disabled={installing}
        />
      </HarkCard>

      <HarkCard>
        <Blurb colors={colors}>
          {skills.data
            ? `${enabled} of ${list.length} skills enabled. Disabled skills are hidden from the agent and blocked from loading.`
            : 'Configure which bundled and installed skills Vigil can load during runs.'}
        </Blurb>
        <View style={styles.cardGap} />
        <SettingsTextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search skills..."
          colors={colors}
        />
        <View style={styles.smallGap} />
        <SegmentedControl
          label="Skill filter"
          options={['All', 'Enabled', 'Disabled']}
          value={filter}
          onChange={setFilter}
          colors={colors}
        />
        <View style={styles.cardGap} />
        {skills.status === 'loading' ? (
          <Helper colors={colors}>Loading skills...</Helper>
        ) : skills.status === 'error' ? (
          <ErrorText colors={colors} message={skills.error ?? 'Request failed.'} />
        ) : visible.length === 0 ? (
          <Helper colors={colors}>No matching skills found.</Helper>
        ) : (
          visible.map((skill) => (
            <View key={skill.id} style={styles.toggleRow}>
              <View style={styles.docText}>
                <Text style={[styles.subheadLabel, { color: colors.text }]}>{skill.name}</Text>
                <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                  v{skill.version}
                  {skill.source === 'builtin' ? ' · Built-in' : ''}
                  {busy === skill.id ? ' · Saving...' : ''}
                </Text>
              </View>
              <ToggleSwitch
                label={skill.name}
                value={skill.enabled}
                onValueChange={(next) => toggle(skill.id, next)}
                colors={colors}
                theme={theme}
              />
            </View>
          ))
        )}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>
    </View>
  );
}

/* ----------------------------- Approvals & Sandbox ----------------------------- */

function SecurityBody() {
  const { colors, theme } = useEffectiveTheme();
  const settings = useLive(fetchSettings);
  const me = useLive(fetchMe);
  const vault = useLive(fetchVault);
  const logout = useSessionStore((s) => s.logout);
  const [keyName, setKeyName] = useState('');
  const [keyValue, setKeyValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  const sandboxOn = settings.data?.sandbox_internet_enabled ?? false;
  const approvals = settings.data?.approval_defaults ?? {};
  const deviceName = me.data?.device_name ?? 'Not paired';
  const lastSeen = me.data?.last_seen_at
    ? `Last seen ${new Date(me.data.last_seen_at).toLocaleString()}`
    : 'Not paired';

  const toggleSandbox = (next: boolean) => {
    setError(null);
    patchSettings({ sandbox_internet_enabled: next })
      .then(() => settings.reload())
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      });
  };

  const saveKey = () => {
    if (!keyName.trim() || !keyValue || busy) {
      setError('Provide both a key name and a secret value.');
      return;
    }
    setBusy(true);
    setError(null);
    setSavedKey(null);
    setVaultSecret(keyName.trim().toUpperCase(), keyValue)
      .then(() => {
        setSavedKey(`Saved: ${keyName.trim().toUpperCase()} set. Enter a new value to replace it.`);
        setKeyValue('');
        vault.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setBusy(false));
  };

  const removeKey = (name: string) => {
    setError(null);
    deleteVaultSecret(name)
      .then(() => vault.reload())
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      });
  };

  const testKey = () => {
    if (!keyName.trim() || !keyValue || testing) return;
    setTesting(true);
    setError(null);
    testVaultSecret(keyName.trim().toUpperCase(), keyValue)
      .then(() => setSavedKey(`${keyName.trim().toUpperCase()} ✓`))
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setTesting(false));
  };

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <View style={styles.toggleRow}>
          <Text style={[styles.toggleLabel, { color: colors.text }]}>
            Sandbox internet access
          </Text>
          <ToggleSwitch
            label="Sandbox internet access"
            value={sandboxOn}
            onValueChange={toggleSandbox}
            colors={colors}
            theme={theme}
          />
        </View>
        <View style={styles.smallGap} />
        <Helper colors={colors}>{sandboxOn ? 'Bridge online' : 'Isolated'}</Helper>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>
          Allow shell commands inside /workspace (such as pip or npm) to make
          outbound requests. Applies on the next turn.
        </Blurb>
        <View style={styles.cardGap} />
        <ReadOnlyRow label="Paired" value={deviceName} colors={colors} />
        <ReadOnlyRow label="Device ID" value={me.data?.device_id ?? 'TODO(api)'} colors={colors} mono />
        <Helper colors={colors}>{lastSeen}</Helper>
        <View style={styles.smallGap} />
        <GhostButton title="Unpair device" onPress={() => void logout()} colors={colors} />
        <View style={styles.cardGap} />
        {Object.keys(approvals).length === 0 ? (
          <ReadOnlyRow label="Approval defaults" value="TODO(api)" colors={colors} />
        ) : (
          Object.entries(approvals).map(([tool, policy]) => (
            <ReadOnlyRow key={tool} label={`Approval · ${tool}`} value={policy} colors={colors} />
          ))
        )}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Vault Keys</CardHeading>
        <View style={styles.cardGap} />
        <Blurb colors={colors}>
          Keys are stored encrypted and never shown again.
        </Blurb>
        <View style={styles.cardGap} />
        {vault.status === 'loading' ? <Helper colors={colors}>Loading...</Helper> : null}
        {vault.status === 'error' ? (
          <ErrorText colors={colors} message={vault.error ?? 'Request failed.'} />
        ) : null}
        {(vault.data ?? []).map((secret) => (
          <View key={secret.key_name} style={styles.subheadRow}>
            <View style={styles.docText}>
              <Text
                style={[
                  styles.subheadLabel,
                  { color: colors.text, fontFamily: 'monospace' },
                ]}
              >
                {secret.key_name}
              </Text>
              <Text
                style={[
                  styles.helper,
                  { color: colors['text-muted'], fontFamily: 'monospace' },
                ]}
              >
                {secret.masked_value}
              </Text>
            </View>
            <GhostButton
              title="Disconnect"
              onPress={() => removeKey(secret.key_name)}
              colors={colors}
            />
          </View>
        ))}
        <View style={styles.cardGap} />
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Connect key</Text>
        <View style={styles.smallGap} />
        <SettingsTextInput
          value={keyName}
          onChangeText={setKeyName}
          placeholder="e.g. GROQ_API_KEY"
          colors={colors}
          mono
        />
        <View style={styles.smallGap} />
        <SettingsTextInput
          value={keyValue}
          onChangeText={setKeyValue}
          placeholder="Paste secret token..."
          colors={colors}
          mono
        />
        <View style={styles.smallGap} />
        <View style={styles.buttonRow}>
          <GhostButton title={testing ? 'Testing...' : 'Test'} onPress={testKey} colors={colors} />
          <PrimaryButton
            title={busy ? 'Saving...' : 'Save'}
            onPress={saveKey}
            colors={colors}
            disabled={busy}
          />
        </View>
        {savedKey ? (
          <View style={styles.smallGap}>
            <SavedText colors={colors} message={savedKey} />
          </View>
        ) : null}
      </HarkCard>
    </View>
  );
}

export function PlaceholderSection({ meta }: { meta: SectionMeta }) {
  const { colors } = useEffectiveTheme();
  return (
    <View style={styles.sectionStack}>
      <TodoCard colors={colors} heads={meta.subheads} />
    </View>
  );
}

export const SECTION_BODIES: Record<SettingsSectionId, () => React.JSX.Element> = {
  appearance: SystemPreferencesBody,
  usage: UsageBody,
  agents: AgentsBody,
  memory: MemoryBody,
  connectors: ConnectorsBody,
  skills: SkillsBody,
  security: SecurityBody,
};

const styles = StyleSheet.create({
  sectionStack: {
    gap: 20,
  },
  cardGap: {
    height: 12,
  },
  smallGap: {
    height: 8,
  },
  stackGap: {
    gap: 10,
  },
  cardHeading: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.15,
  },
  blurb: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  helper: {
    fontSize: 12,
    lineHeight: 17,
  },
  fieldLabel: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  toggleLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  saved: {
    fontSize: 12,
    fontWeight: '500',
  },
  todoKicker: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.92,
  },
  subheadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  subheadLabel: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  docText: {
    flex: 1,
    paddingRight: 12,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editorInput: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 13.5,
    lineHeight: 20,
    minHeight: 120,
    textAlignVertical: 'top',
  },
});
