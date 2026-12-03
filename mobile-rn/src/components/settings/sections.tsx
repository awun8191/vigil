/**
 * Settings section bodies — React Query cached, dedicated-page layouts with:
 * - Polished AI Model selector (horizontal provider pills + working model search)
 * - Full-screen modal editor for SOUL.md, USER.md, MEMORY.md + working semantic search
 * - Clean radio-card Browser & CUA Driver selector
 * - Well-spaced Skills list with collapsible Git installer
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Check,
  ChevronRight,
  FileText,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react-native';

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
  deleteVaultSecret,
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
  searchMemory,
  setSkillEnabled,
  setVaultSecret,
  syncConnectorAccount,
  testVaultSecret,
  toMessage,
  updatePersonalization,
  useLive,
} from '@/components/settings/live';
import type {
  LivePersonalization,
  LiveUserSettings,
  MemorySearchResultItem,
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
    blurb: 'Surface theme, profile identity, and polling preferences.',
    subheads: ['Surface Polarity', 'Profile', 'Notifications & Polling', 'Account'],
  },
  {
    id: 'usage',
    heading: 'AI Model & Spend',
    blurb: 'Choose your active AI platform and reasoning model, and review spend caps.',
    subheads: ['AI Model', 'Spend & Limits', 'API Keys'],
  },
  {
    id: 'agents',
    heading: 'Agents',
    blurb: 'Tune reasoning depth, loop ceilings, task TTLs, and proactive recommendations.',
    subheads: ['Reasoning Depth', 'Agent Loops & TTLs', 'Proactive Recommender & Escalation'],
  },
  {
    id: 'memory',
    heading: 'Memory & Identity',
    blurb:
      'Persistent identity and long-term memory. Tap any document to open the full editor, or search semantic recall below.',
    subheads: ['Identity & Memory Docs', 'Semantic Recall', 'Long-Term Semantic Memory'],
  },
  {
    id: 'connectors',
    heading: 'Connectors & Browser',
    blurb: 'Manage linked accounts, MCP servers, and the default browser driver.',
    subheads: ['Connectors', 'Connected MCP Servers', 'Default Browser & CUA Driver'],
  },
  {
    id: 'skills',
    heading: 'Skills',
    blurb: 'Enable or disable bundled and installed skills Vigil can load during runs.',
    subheads: [],
  },
  {
    id: 'security',
    heading: 'Approvals & Sandbox',
    blurb: 'Control sandbox network isolation, device session, and encrypted vault keys.',
    subheads: ['Sandbox internet access', 'Vault Keys'],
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
      <View style={styles.smallGap} />
      <Helper colors={colors}>
        Expand the live thought process and tool steps in chat. When off, only the
        status heading updates live.
      </Helper>
    </HarkCard>
  );
}

function ProfileCard({ colors }: { colors: ThemeTokens }) {
  const me = useLive(fetchMe, 'me');
  const personalization = useLive(fetchPersonalization, 'personalization');
  const setPreferredName = useAppearanceStore((state) => state.setPreferredName);
  const email = useSessionStore((s) => s.email);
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
  const activeName = me.data?.user_display_name || liveName || email || 'Vigil User';
  const userId = me.data?.user_id ?? '—';

  const save = () => {
    const next = (value || '').trim();
    if (!next || saving) return;
    setSaving(true);
    setSaved(false);
    setError(null);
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
      <View style={styles.smallGap} />
      <Blurb colors={colors}>
        Synced with USER.md so Vigil knows who it is collaborating with across every session.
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
        placeholder="Your name"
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
      <View style={styles.cardGap} />
      <ReadOnlyRow label="Active Name" value={activeName} colors={colors} />
      {email ? <ReadOnlyRow label="Email" value={email} colors={colors} /> : null}
      <ReadOnlyRow label="User ID" value={userId} colors={colors} mono />
    </HarkCard>
  );
}

function NotificationsCard({ colors }: { colors: ThemeTokens }) {
  const settings = useLive(fetchSettings, 'settings');
  const interval =
    settings.data !== null ? `Every ${settings.data.polling_interval_seconds} seconds` : null;
  return (
    <HarkCard>
      <CardHeading colors={colors}>Notifications &amp; Polling</CardHeading>
      <View style={styles.smallGap} />
      <Blurb colors={colors}>
        Vigil checks for proactive updates and reminders on a steady cadence.
      </Blurb>
      <View style={styles.cardGap} />
      <StatusLine
        name="Check interval"
        detail={
          interval ?? (settings.status === 'error' ? settings.error ?? 'Unavailable' : 'Loading...')
        }
        dot={colors['signal-emerald']}
        colors={colors}
      />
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
    </View>
  );
}

/* ----------------------------- Usage & Runtime ----------------------------- */

function UsageBody() {
  const { colors } = useEffectiveTheme();
  const settings = useLive(fetchSettings, 'settings');
  const limits = useLive(fetchLimits, 'limits');
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedModel, setSavedModel] = useState<string | null>(null);
  const [savingModelId, setSavingModelId] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);

  const models = useLive(() => fetchModels(false), 'models');

  const catalog = models.data;
  const activeProvider =
    selectedProvider ??
    settings.data?.preferred_model_provider ??
    catalog?.active_provider ??
    '';
  const providerEntry = catalog?.providers.find((p) => p.slug === activeProvider);
  const allModels = useMemo(() => providerEntry?.models ?? [], [providerEntry?.models]);
  const activeModel = settings.data?.preferred_model_id || catalog?.active_model_id || '';

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return allModels;
    return allModels.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        (m.display_name && m.display_name.toLowerCase().includes(q)),
    );
  }, [allModels, modelSearch]);

  const handleRefreshCatalog = async () => {
    if (refreshingModels) return;
    setRefreshingModels(true);
    setSaveError(null);
    try {
      await fetchModels(true);
      models.reload();
    } catch (err) {
      const msg = mutationErrorMessage(err);
      if (msg) setSaveError(msg);
    } finally {
      setRefreshingModels(false);
    }
  };

  const selectModel = (modelId: string) => {
    setSaveError(null);
    setSavedModel(null);
    setSavingModelId(modelId);
    patchSettings({ preferred_model_provider: activeProvider, preferred_model_id: modelId })
      .then(() => {
        setSavedModel(`Active model set to ${modelId}`);
        settings.reload();
        models.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setSaveError(message);
      })
      .finally(() => setSavingModelId(null));
  };

  const configured = catalog?.providers.filter((p) => p.has_key).length ?? 0;

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <View style={styles.headerActionRow}>
          <View style={styles.docText}>
            <CardHeading colors={colors}>AI Model</CardHeading>
            <Helper colors={colors}>
              {activeModel ? `Current: ${activeModel}` : 'Select a provider and primary model'}
            </Helper>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh model catalog"
            onPress={() => void handleRefreshCatalog()}
            style={({ pressed }) => [
              styles.iconPill,
              { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] },
              pressed ? { opacity: 0.7 } : null,
            ]}
          >
            <RefreshCw size={14} strokeWidth={1.8} color={colors.text} />
            <Text style={[styles.iconPillText, { color: colors.text }]}>
              {refreshingModels ? 'Syncing...' : 'Refresh'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.cardGap} />

        {models.status === 'loading' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors['text-muted']} />
            <Helper colors={colors}>Loading providers &amp; models...</Helper>
          </View>
        ) : models.status === 'error' ? (
          <ErrorText colors={colors} message={models.error ?? 'Failed to load models.'} />
        ) : (
          <>
            <Text style={[styles.sectionKicker, { color: colors['text-muted'] }]}>
              Provider
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.providerStrip}
            >
              {(catalog?.providers ?? []).map((p) => {
                const isSelected = p.slug === activeProvider;
                const dotColor = p.has_key
                  ? colors['signal-emerald']
                  : p.supports_public_access
                    ? colors['signal-amber']
                    : colors['text-muted'];
                return (
                  <Pressable
                    key={p.slug}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      setSelectedProvider(p.slug);
                      setModelSearch('');
                      setSavedModel(null);
                    }}
                    style={({ pressed }) => [
                      styles.providerChip,
                      isSelected
                        ? {
                            backgroundColor: colors['chrome-active-bg'],
                            borderColor: 'transparent',
                          }
                        : {
                            backgroundColor: colors['panel-inset-strong'],
                            borderColor: colors.border,
                          },
                      pressed ? { opacity: 0.78 } : null,
                    ]}
                  >
                    <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
                    <Text
                      style={[
                        styles.providerChipText,
                        {
                          color: isSelected
                            ? colors['chrome-active-ink']
                            : colors.text,
                        },
                      ]}
                    >
                      {p.display_name || p.slug}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.cardGap} />

            {/* Working primary model search */}
            <View
              style={[
                styles.searchWrap,
                {
                  borderColor: colors.border,
                  backgroundColor: colors['panel-inset-strong'],
                },
              ]}
            >
              <Search size={15} strokeWidth={1.8} color={colors['text-muted']} />
              <TextInput
                value={modelSearch}
                onChangeText={setModelSearch}
                placeholder={`Search ${allModels.length} ${providerEntry?.display_name || activeProvider} models...`}
                placeholderTextColor={colors['text-muted']}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.searchInput, { color: colors.text }]}
              />
              {modelSearch.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear model search"
                  onPress={() => setModelSearch('')}
                  hitSlop={8}
                >
                  <X size={15} strokeWidth={1.8} color={colors['text-muted']} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.smallGap} />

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

            {filteredModels.length === 0 ? (
              <View style={styles.emptyBox}>
                <Helper colors={colors}>
                  {allModels.length === 0
                    ? `No models returned for ${providerEntry?.display_name || activeProvider}. Add an API key in Approvals & Sandbox or tap Refresh.`
                    : `No models match "${modelSearch}".`}
                </Helper>
              </View>
            ) : (
              <View style={styles.modelList}>
                {filteredModels.slice(0, 40).map((model, idx) => {
                  const isActive =
                    model.id === activeModel &&
                    (!settings.data?.preferred_model_provider ||
                      settings.data.preferred_model_provider === activeProvider);
                  const isSavingThis = savingModelId === model.id;
                  return (
                    <Pressable
                      key={model.id}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isActive }}
                      onPress={() => !isActive && !isSavingThis && selectModel(model.id)}
                      style={({ pressed }) => [
                        styles.modelRow,
                        idx > 0
                          ? { borderTopWidth: 1, borderTopColor: colors.border }
                          : null,
                        pressed && !isActive ? { opacity: 0.72 } : null,
                      ]}
                    >
                      <View style={styles.modelInfo}>
                        <View style={styles.modelTitleRow}>
                          <Text
                            numberOfLines={1}
                            style={[styles.modelName, { color: colors.text }]}
                          >
                            {model.display_name || model.id}
                          </Text>
                          {model.free ? (
                            <View
                              style={[
                                styles.miniBadge,
                                { backgroundColor: 'rgba(22, 163, 74, 0.16)' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.miniBadgeText,
                                  { color: colors['signal-emerald'] },
                                ]}
                              >
                                Free
                              </Text>
                            </View>
                          ) : null}
                          {model.vision ? (
                            <View
                              style={[
                                styles.miniBadge,
                                { backgroundColor: colors['panel-inset-strong'] },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.miniBadgeText,
                                  { color: colors['text-muted'] },
                                ]}
                              >
                                Vision
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        {model.display_name && model.display_name !== model.id ? (
                          <Text
                            numberOfLines={1}
                            style={[styles.modelId, { color: colors['text-muted'] }]}
                          >
                            {model.id}
                          </Text>
                        ) : null}
                      </View>

                      {isSavingThis ? (
                        <ActivityIndicator size="small" color={colors.text} />
                      ) : isActive ? (
                        <View
                          style={[
                            styles.activeBadge,
                            { backgroundColor: colors['chrome-active-bg'] },
                          ]}
                        >
                          <Check
                            size={12}
                            strokeWidth={2.4}
                            color={colors['chrome-active-ink']}
                          />
                          <Text
                            style={[
                              styles.activeBadgeText,
                              { color: colors['chrome-active-ink'] },
                            ]}
                          >
                            Active
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={[styles.radioCircle, { borderColor: colors['border-strong'] }]}
                        />
                      )}
                    </Pressable>
                  );
                })}
                {filteredModels.length > 40 ? (
                  <Helper colors={colors}>
                    Showing 40 of {filteredModels.length} models — type above to narrow results.
                  </Helper>
                ) : null}
              </View>
            )}
          </>
        )}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Spend &amp; Limits</CardHeading>
        <View style={styles.smallGap} />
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
        <CardHeading colors={colors}>API Key Status</CardHeading>
        <View style={styles.smallGap} />
        <Helper colors={colors}>
          {models.data
            ? `${configured} provider key${configured === 1 ? '' : 's'} configured. Manage keys in Approvals & Sandbox.`
            : 'Checking providers...'}
        </Helper>
        <View style={styles.cardGap} />
        <View style={styles.stackGap}>
          {(catalog?.providers ?? []).map((p) => (
            <StatusLine
              key={p.slug}
              name={p.display_name || p.slug}
              detail={
                p.has_key ? 'Connected' : p.supports_public_access ? 'Free tier' : 'Not set'
              }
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
        </View>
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
  const settings = useLive(fetchSettings, 'settings');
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
    return typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '';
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
        main >= 1 &&
        main <= 200 &&
        sub >= 1 &&
        sub <= 100 &&
        bgTtl >= 30 &&
        bgTtl <= 86400 &&
        subTtl >= 30 &&
        subTtl <= 86400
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
        <View style={styles.smallGap} />
        <Blurb colors={colors}>
          Higher reasoning improves complex planning; lower reasoning reduces latency.
        </Blurb>
        <View style={styles.cardGap} />
        {settings.status === 'loading' ? <Helper colors={colors}>Loading...</Helper> : null}
        {settings.status === 'error' ? (
          <ErrorText colors={colors} message={settings.error ?? 'Request failed.'} />
        ) : null}
        {live ? (
          <>
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Main Agent</Text>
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
              Subagent Default
            </Text>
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
        <View style={styles.smallGap} />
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
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Background Task TTL (sec)</Text>
            <View style={styles.smallGap} />
            <SettingsTextInput
              value={num('background_task_ttl_seconds')}
              onChangeText={(t) => setNum('background_task_ttl_seconds', t)}
              placeholder="30–86400"
              colors={colors}
            />
            <View style={styles.smallGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Subagent TTL (sec)</Text>
            <View style={styles.smallGap} />
            <SettingsTextInput
              value={num('subagent_ttl_seconds')}
              onChangeText={(t) => setNum('subagent_ttl_seconds', t)}
              placeholder="30–86400"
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
        {live ? (
          <>
            <View style={styles.toggleRow}>
              <View style={styles.docText}>
                <Text style={[styles.toggleLabel, { color: colors.text }]}>
                  Daily Task Recommender
                </Text>
                <Helper colors={colors}>
                  Surfaces opt-in task suggestions from USER.md and MEMORY.md.
                </Helper>
              </View>
              <ToggleSwitch
                label="Daily Task Recommender"
                value={recommenderOn}
                onValueChange={(next) =>
                  savePatch(
                    { recommender_enabled: next },
                    next ? 'Recommender enabled.' : 'Recommender disabled.',
                  )
                }
                colors={colors}
                theme={theme}
              />
            </View>
            <View style={styles.cardGap} />
            <Text style={[styles.fieldLabel, { color: colors.text }]}>Recommender Effort</Text>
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
    </View>
  );
}

/* ------------------------------ Memory & Identity ------------------------------ */

type DocKey = 'soul' | 'user' | 'memory';

const DOC_CARDS: readonly {
  key: DocKey;
  title: string;
  desc: string;
}[] = [
  {
    key: 'soul',
    title: 'SOUL.md',
    desc: 'Agent persona, voice, and core principles.',
  },
  {
    key: 'user',
    title: 'USER.md',
    desc: 'Your profile, preferences, and working style.',
  },
  {
    key: 'memory',
    title: 'MEMORY.md',
    desc: 'Durable notes and long-term environment facts.',
  },
] as const;

function DocEditorModal({
  visible,
  title,
  initialValue,
  limit,
  canReset,
  saving,
  colors,
  onClose,
  onSave,
  onReset,
}: {
  visible: boolean;
  title: string;
  initialValue: string;
  limit: number;
  canReset: boolean;
  saving: boolean;
  colors: ThemeTokens;
  onClose: () => void;
  onSave: (text: string) => void;
  onReset?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(initialValue);

  const overLimit = limit > 0 && draft.length > limit;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={[styles.modalRoot, { backgroundColor: colors['surface-solid'] }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View
          style={[
            styles.modalHeader,
            {
              borderBottomColor: colors.border,
              paddingTop: Platform.OS === 'ios' ? 16 : Math.max(16, insets.top + 8),
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close editor"
            onPress={onClose}
            style={({ pressed }) => [styles.modalAction, pressed ? { opacity: 0.6 } : null]}
          >
            <X size={20} strokeWidth={1.9} color={colors.text} />
          </Pressable>
          <View style={styles.modalTitleWrap}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>{title}</Text>
            <Text
              style={[
                styles.modalSub,
                { color: overLimit ? colors['signal-vermilion'] : colors['text-muted'] },
              ]}
            >
              {draft.length.toLocaleString()} / {limit.toLocaleString()} chars
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Save ${title}`}
            disabled={saving || overLimit}
            onPress={() => onSave(draft)}
            style={({ pressed }) => [
              styles.modalSavePill,
              {
                backgroundColor: colors['chrome-active-bg'],
                opacity: saving || overLimit ? 0.45 : pressed ? 0.8 : 1,
              },
            ]}
          >
            <Text style={[styles.modalSaveText, { color: colors['chrome-active-ink'] }]}>
              {saving ? 'Saving...' : 'Save'}
            </Text>
          </Pressable>
        </View>

        <TextInput
          value={draft}
          onChangeText={setDraft}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          textAlignVertical="top"
          placeholder={`Write ${title} contents...`}
          placeholderTextColor={colors['text-muted']}
          style={[
            styles.modalTextArea,
            {
              color: colors.text,
              paddingBottom: Math.max(24, insets.bottom + 16),
            },
          ]}
        />

        {canReset && onReset ? (
          <View
            style={[
              styles.modalFooter,
              {
                borderTopColor: colors.border,
                paddingBottom: Math.max(16, insets.bottom + 10),
              },
            ]}
          >
            <GhostButton title="Reset to default SOUL.md" onPress={onReset} colors={colors} />
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function MemoryBody() {
  const { colors } = useEffectiveTheme();
  const personalization = useLive(fetchPersonalization, 'personalization');
  const chunks = useLive(fetchChunkTotal, 'chunks');
  const [activeDoc, setActiveDoc] = useState<DocKey | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedDoc, setSavedDoc] = useState<string | null>(null);

  // Semantic search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<MemorySearchResultItem[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const data: LivePersonalization | null = personalization.data;

  const handleSearchChange = (next: string) => {
    setSearchQuery(next);
    if (next.trim().length < 2) {
      setSearchResults(null);
      setSearchError(null);
      setSearching(false);
    }
  };

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError(null);
      searchMemory(q, 5)
        .then((res) => {
          if (cancelled) return;
          setSearchResults(res.results ?? []);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          const msg = mutationErrorMessage(err);
          if (msg) setSearchError(msg);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const saveDoc = (docKey: DocKey, text: string) => {
    setError(null);
    setSavedDoc(null);
    setSavingDoc(true);
    const patch =
      docKey === 'soul'
        ? { soul_md: text }
        : docKey === 'user'
          ? { user_md: text }
          : { memory_md: text };
    updatePersonalization(patch)
      .then(() => {
        setSavedDoc(`Saved ${docKey.toUpperCase()}.md`);
        setActiveDoc(null);
        personalization.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setSavingDoc(false));
  };

  const resetSoul = () => {
    setError(null);
    setSavingDoc(true);
    updatePersonalization({ reset_soul: true })
      .then(() => {
        setSavedDoc('Reset SOUL.md to default.');
        setActiveDoc(null);
        personalization.reload();
      })
      .catch((err: unknown) => {
        const message = mutationErrorMessage(err);
        if (message) setError(message);
      })
      .finally(() => setSavingDoc(false));
  };

  const activeDocMeta = DOC_CARDS.find((d) => d.key === activeDoc) ?? null;
  const activeDocBody =
    !data || !activeDoc
      ? ''
      : activeDoc === 'soul'
        ? data.soul_md
        : activeDoc === 'user'
          ? data.user_md
          : data.memory_md;
  const activeDocLimit =
    !data || !activeDoc
      ? 4000
      : activeDoc === 'soul'
        ? data.soul_usage.limit
        : activeDoc === 'user'
          ? data.user_usage.limit
          : data.memory_usage.limit;

  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <CardHeading colors={colors}>Identity &amp; Memory</CardHeading>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>Tap any document to view and edit in full screen.</Blurb>
        <View style={styles.cardGap} />
        {personalization.status === 'loading' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors['text-muted']} />
            <Helper colors={colors}>Loading documents...</Helper>
          </View>
        ) : personalization.status === 'error' ? (
          <ErrorText colors={colors} message={personalization.error ?? 'Request failed.'} />
        ) : data ? (
          <View style={styles.docList}>
            {DOC_CARDS.map((doc, idx) => {
              const usage =
                doc.key === 'soul'
                  ? data.soul_usage
                  : doc.key === 'user'
                    ? data.user_usage
                    : data.memory_usage;
              const pct = Math.min(100, Math.round((usage.current / Math.max(1, usage.limit)) * 100));
              return (
                <Pressable
                  key={doc.key}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${doc.title}`}
                  onPress={() => setActiveDoc(doc.key)}
                  style={({ pressed }) => [
                    styles.docRow,
                    idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
                    pressed ? { opacity: 0.72 } : null,
                  ]}
                >
                  <View style={[styles.docIcon, { backgroundColor: colors['panel-inset-strong'] }]}>
                    <FileText size={16} strokeWidth={1.75} color={colors.text} />
                  </View>
                  <View style={styles.docText}>
                    <Text style={[styles.docTitle, { color: colors.text }]}>{doc.title}</Text>
                    <Text style={[styles.helper, { color: colors['text-muted'] }]}>{doc.desc}</Text>
                    <View style={styles.usageRow}>
                      <View style={[styles.usageTrack, { backgroundColor: colors['panel-inset-strong'] }]}>
                        <View
                          style={[
                            styles.usageFill,
                            { backgroundColor: colors.text, width: `${Math.max(3, pct)}%` },
                          ]}
                        />
                      </View>
                      <Text style={[styles.usageLabel, { color: colors['text-muted'] }]}>
                        {usage.current} / {usage.limit}
                      </Text>
                    </View>
                  </View>
                  <ChevronRight size={16} strokeWidth={1.8} color={colors['text-muted']} />
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {savedDoc ? (
          <View style={styles.smallGap}>
            <SavedText colors={colors} message={savedDoc} />
          </View>
        ) : null}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Long-Term Semantic Memory</CardHeading>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>
          Search indexed conversation chunks by semantic similarity and time-decay.
        </Blurb>
        <View style={styles.cardGap} />
        {chunks.status !== 'error' ? (
          <View style={styles.inlineStats}>
            <ReadOnlyRow
              label="Indexed Chunks"
              value={chunks.data !== null ? `${chunks.data} chunks` : 'Loading...'}
              colors={colors}
            />
            <ReadOnlyRow label="Time Decay" value="30d half-life" colors={colors} />
          </View>
        ) : (
          <ErrorText colors={colors} message={chunks.error ?? 'Request failed.'} />
        )}
        <View style={styles.smallGap} />
        <View
          style={[
            styles.searchWrap,
            {
              borderColor: colors.border,
              backgroundColor: colors['panel-inset-strong'],
            },
          ]}
        >
          <Search size={15} strokeWidth={1.8} color={colors['text-muted']} />
          <TextInput
            value={searchQuery}
            onChangeText={handleSearchChange}
            placeholder="Search semantic memory (min 2 chars)..."
            placeholderTextColor={colors['text-muted']}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear memory search"
              onPress={() => handleSearchChange('')}
              hitSlop={8}
            >
              <X size={15} strokeWidth={1.8} color={colors['text-muted']} />
            </Pressable>
          ) : null}
        </View>
        <View style={styles.smallGap} />
        {searching ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors['text-muted']} />
            <Helper colors={colors}>Searching...</Helper>
          </View>
        ) : searchError ? (
          <ErrorText colors={colors} message={searchError} />
        ) : searchResults !== null ? (
          searchResults.length === 0 ? (
            <Helper colors={colors}>No matching memory chunks found.</Helper>
          ) : (
            <View style={styles.searchResults}>
              {searchResults.map((item, idx) => (
                <View
                  key={item.id || String(idx)}
                  style={[
                    styles.memoryHit,
                    { backgroundColor: colors['panel-inset-strong'], borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.memoryHitText, { color: colors.text }]} numberOfLines={5}>
                    {item.content}
                  </Text>
                  {typeof item.score === 'number' ? (
                    <Text style={[styles.memoryHitMeta, { color: colors['text-muted'] }]}>
                      Match {(item.score * 100).toFixed(0)}%
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )
        ) : (
          <Helper colors={colors}>
            {chunks.data === 0
              ? 'No semantic memory chunks indexed yet. Completed chats are indexed automatically.'
              : 'Type at least 2 characters above to search indexed memory.'}
          </Helper>
        )}
      </HarkCard>

      {activeDocMeta ? (
        <DocEditorModal
          key={activeDocMeta.key}
          visible={activeDoc !== null}
          title={activeDocMeta.title}
          initialValue={activeDocBody}
          limit={activeDocLimit}
          canReset={activeDoc === 'soul'}
          saving={savingDoc}
          colors={colors}
          onClose={() => setActiveDoc(null)}
          onSave={(text) => saveDoc(activeDocMeta.key, text)}
          onReset={activeDoc === 'soul' ? resetSoul : undefined}
        />
      ) : null}
    </View>
  );
}

/* ------------------------------ Connectors & MCP ------------------------------ */

const DRIVER_OPTIONS = [
  {
    value: 'auto',
    title: 'Auto',
    subtitle: 'Firecrawl if key is set, then Local Chromium, then MCP',
  },
  {
    value: 'cdp',
    title: 'Local Chromium (CDP)',
    subtitle: 'Interactive built-in Chromium browser driver',
  },
  {
    value: 'firecrawl',
    title: 'Firecrawl Cloud',
    subtitle: 'Cloud browser via FIRECRAWL_API_KEY',
  },
  {
    value: 'mcp',
    title: 'MCP Browser Bridge',
    subtitle: 'Delegates browser tools to connected MCP servers',
  },
  {
    value: 'disabled',
    title: 'Disabled',
    subtitle: 'Turn off built-in browser tools',
  },
] as const;

const DRIVER_TOGGLES = [
  { key: 'cdp', title: 'Local Chromium (CDP)', subtitle: 'Built-in interactive browser' },
  { key: 'firecrawl', title: 'Firecrawl Cloud', subtitle: 'Cloud CUA via FIRECRAWL_API_KEY' },
  { key: 'mcp', title: 'MCP Browser Bridge', subtitle: 'Route browser tools to MCP' },
] as const;

function ConnectorsBody() {
  const { colors, theme } = useEffectiveTheme();
  const accounts = useLive(fetchConnectorAccounts, 'accounts');
  const servers = useLive(fetchMcpServers, 'mcp');
  const settings = useLive(fetchSettings, 'settings');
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
        <CardHeading colors={colors}>Linked Accounts</CardHeading>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>Linked accounts feed Vigil the signals it watches over.</Blurb>
        <View style={styles.cardGap} />
        {accounts.status === 'loading' ? (
          <Helper colors={colors}>Checking connectors...</Helper>
        ) : accounts.status === 'error' ? (
          <ErrorText colors={colors} message={accounts.error ?? 'Request failed.'} />
        ) : (accounts.data ?? []).length === 0 ? (
          <Helper colors={colors}>No connectors linked yet.</Helper>
        ) : (
          (accounts.data ?? []).map((account, idx) => (
            <View
              key={account.id}
              style={[
                styles.spacedRow,
                idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
              ]}
            >
              <View style={styles.docText}>
                <Text style={[styles.subheadLabel, { color: colors.text }]}>
                  {account.account_label || account.connector_id}
                </Text>
                <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                  {account.status}
                </Text>
              </View>
              <GhostButton
                title={syncing === account.id ? 'Syncing...' : 'Sync'}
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

      <HarkCard>
        <View style={styles.headerActionRow}>
          <CardHeading colors={colors}>
            {`MCP Servers (${servers.data?.length ?? 0})`}
          </CardHeading>
          <GhostButton title="Refresh" onPress={() => servers.reload()} colors={colors} />
        </View>
        <View style={styles.cardGap} />
        {servers.status === 'loading' ? (
          <Helper colors={colors}>Loading MCP servers...</Helper>
        ) : servers.status === 'error' ? (
          <ErrorText colors={colors} message={servers.error ?? 'Request failed.'} />
        ) : (servers.data ?? []).length === 0 ? (
          <Helper colors={colors}>No MCP servers connected yet.</Helper>
        ) : (
          (servers.data ?? []).map((server, idx) => (
            <View
              key={server.name}
              style={[
                styles.spacedRow,
                idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
              ]}
            >
              <View style={styles.docText}>
                <Text style={[styles.subheadLabel, { color: colors.text }]}>{server.name}</Text>
                <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                  {server.transport ?? 'stdio'} · {server.enabled ? 'Enabled' : 'Disabled'}
                </Text>
              </View>
            </View>
          ))
        )}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Default Browser Driver</CardHeading>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>
          Choose the primary browser backend used for built-in web automation tools.
        </Blurb>
        <View style={styles.cardGap} />
        {settings.status === 'loading' ? <Helper colors={colors}>Loading...</Helper> : null}
        {settings.status === 'error' ? (
          <ErrorText colors={colors} message={settings.error ?? 'Request failed.'} />
        ) : null}
        {settings.data ? (
          <View style={styles.radioList}>
            {DRIVER_OPTIONS.map((option) => {
              const selected = settings.data?.default_browser_driver === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (!selected) {
                      saveDriver(
                        { default_browser_driver: option.value },
                        `Default driver set to ${option.title}.`,
                      );
                    }
                  }}
                  style={({ pressed }) => [
                    styles.radioCard,
                    {
                      backgroundColor: selected
                        ? colors['panel-inset-strong']
                        : 'transparent',
                      borderColor: selected ? colors['border-strong'] : colors.border,
                    },
                    pressed ? { opacity: 0.78 } : null,
                  ]}
                >
                  <View style={styles.docText}>
                    <Text style={[styles.radioTitle, { color: colors.text }]}>
                      {option.title}
                    </Text>
                    <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                      {option.subtitle}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.radioOuter,
                      {
                        borderColor: selected
                          ? colors['chrome-active-bg']
                          : colors['border-strong'],
                      },
                    ]}
                  >
                    {selected ? (
                      <View
                        style={[
                          styles.radioInner,
                          { backgroundColor: colors['chrome-active-bg'] },
                        ]}
                      />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </HarkCard>

      {settings.data ? (
        <HarkCard>
          <CardHeading colors={colors}>Enabled Drivers</CardHeading>
          <View style={styles.smallGap} />
          <Blurb colors={colors}>Toggle individual browser drivers on or off.</Blurb>
          <View style={styles.cardGap} />
          {DRIVER_TOGGLES.map((toggle, idx) => {
            const on = !disabled.includes(toggle.key);
            return (
              <View
                key={toggle.key}
                style={[
                  styles.spacedRow,
                  idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
                ]}
              >
                <View style={styles.docText}>
                  <Text style={[styles.subheadLabel, { color: colors.text }]}>
                    {toggle.title}
                  </Text>
                  <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                    {toggle.subtitle}
                  </Text>
                </View>
                <ToggleSwitch
                  label={toggle.title}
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
        </HarkCard>
      ) : null}
    </View>
  );
}

/* ---------------------------------- Skills ---------------------------------- */

function SkillsBody() {
  const { colors, theme } = useEffectiveTheme();
  const skills = useLive(fetchSkills, 'skills');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showInstaller, setShowInstaller] = useState(false);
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
        setShowInstaller(false);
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
      {/* Collapsible Git installer */}
      <HarkCard>
        <View style={styles.headerActionRow}>
          <View style={styles.docText}>
            <CardHeading colors={colors}>
              {skills.data ? `${enabled} of ${list.length} enabled` : 'Installed Skills'}
            </CardHeading>
            <Helper colors={colors}>
              Disabled skills are hidden from Vigil during runs.
            </Helper>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showInstaller ? 'Close installer' : 'Install from Git'}
            onPress={() => setShowInstaller((v) => !v)}
            style={({ pressed }) => [
              styles.iconPill,
              { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] },
              pressed ? { opacity: 0.72 } : null,
            ]}
          >
            {showInstaller ? (
              <X size={14} strokeWidth={1.8} color={colors.text} />
            ) : (
              <Plus size={14} strokeWidth={1.8} color={colors.text} />
            )}
            <Text style={[styles.iconPillText, { color: colors.text }]}>
              {showInstaller ? 'Close' : 'Install'}
            </Text>
          </Pressable>
        </View>

        {showInstaller ? (
          <View style={[styles.installerBox, { borderTopColor: colors.border }]}>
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
            <View style={styles.cardGap} />
            <PrimaryButton
              title={installing ? 'Installing...' : 'Install skill'}
              onPress={install}
              colors={colors}
              disabled={installing}
            />
          </View>
        ) : null}

        <View style={styles.cardGap} />

        <View
          style={[
            styles.searchWrap,
            {
              borderColor: colors.border,
              backgroundColor: colors['panel-inset-strong'],
            },
          ]}
        >
          <Search size={15} strokeWidth={1.8} color={colors['text-muted']} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search skills..."
            placeholderTextColor={colors['text-muted']}
            autoCapitalize="none"
            autoCorrect={false}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear skill search"
              onPress={() => setQuery('')}
              hitSlop={8}
            >
              <X size={15} strokeWidth={1.8} color={colors['text-muted']} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.smallGap} />

        <SegmentedControl
          label="Skill filter"
          options={['All', 'Enabled', 'Disabled']}
          value={filter}
          onChange={setFilter}
          colors={colors}
        />

        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      {skills.status === 'loading' ? (
        <HarkCard>
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors['text-muted']} />
            <Helper colors={colors}>Loading skills...</Helper>
          </View>
        </HarkCard>
      ) : skills.status === 'error' ? (
        <HarkCard>
          <ErrorText colors={colors} message={skills.error ?? 'Request failed.'} />
        </HarkCard>
      ) : visible.length === 0 ? (
        <HarkCard>
          <Helper colors={colors}>No matching skills found.</Helper>
        </HarkCard>
      ) : (
        <View style={styles.skillCards}>
          {visible.map((skill) => (
            <HarkCard key={skill.id} style={styles.skillCard}>
              <View style={styles.skillTopRow}>
                <View style={styles.docText}>
                  <View style={styles.modelTitleRow}>
                    <Text style={[styles.skillName, { color: colors.text }]}>
                      {skill.name}
                    </Text>
                    <View
                      style={[
                        styles.miniBadge,
                        { backgroundColor: colors['panel-inset-strong'] },
                      ]}
                    >
                      <Text style={[styles.miniBadgeText, { color: colors['text-muted'] }]}>
                        v{skill.version}
                      </Text>
                    </View>
                    {skill.source === 'builtin' ? (
                      <View
                        style={[
                          styles.miniBadge,
                          { backgroundColor: colors['panel-inset-strong'] },
                        ]}
                      >
                        <Text style={[styles.miniBadgeText, { color: colors['text-muted'] }]}>
                          Built-in
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {skill.description ? (
                    <Text
                      numberOfLines={3}
                      style={[styles.skillDesc, { color: colors['text-secondary'] }]}
                    >
                      {skill.description}
                    </Text>
                  ) : null}
                  {busy === skill.id ? (
                    <Text style={[styles.helper, { color: colors['text-muted'] }]}>
                      Saving...
                    </Text>
                  ) : null}
                </View>
                <ToggleSwitch
                  label={skill.name}
                  value={skill.enabled}
                  onValueChange={(next) => toggle(skill.id, next)}
                  colors={colors}
                  theme={theme}
                />
              </View>
            </HarkCard>
          ))}
        </View>
      )}
    </View>
  );
}

/* ----------------------------- Approvals & Sandbox ----------------------------- */

function SecurityBody() {
  const { colors, theme } = useEffectiveTheme();
  const settings = useLive(fetchSettings, 'settings');
  const me = useLive(fetchMe, 'me');
  const vault = useLive(fetchVault, 'vault');
  const logout = useSessionStore((s) => s.logout);
  const [keyName, setKeyName] = useState('');
  const [keyValue, setKeyValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  const sandboxOn = settings.data?.sandbox_internet_enabled ?? false;
  const approvals = settings.data?.approval_defaults ?? {};
  const rawDevice = me.data?.device_name ?? '';
  const deviceLabel = rawDevice.startsWith('supabase:') ? 'Account session' : rawDevice || 'Active session';
  const lastSeen = me.data?.last_seen_at
    ? `Last active ${new Date(me.data.last_seen_at).toLocaleString()}`
    : '';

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
        setSavedKey(`Saved ${keyName.trim().toUpperCase()}.`);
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
      .then(() => setSavedKey(`${keyName.trim().toUpperCase()} verified`))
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
          <View style={styles.docText}>
            <Text style={[styles.toggleLabel, { color: colors.text }]}>
              Sandbox internet access
            </Text>
            <Helper colors={colors}>
              {sandboxOn ? 'Bridge online' : 'Isolated network'}
            </Helper>
          </View>
          <ToggleSwitch
            label="Sandbox internet access"
            value={sandboxOn}
            onValueChange={toggleSandbox}
            colors={colors}
            theme={theme}
          />
        </View>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>
          Allow shell commands inside /workspace (such as pip or npm) to make outbound requests.
        </Blurb>
        <View style={styles.cardGap} />
        <ReadOnlyRow label="Session" value={deviceLabel} colors={colors} />
        {lastSeen ? <Helper colors={colors}>{lastSeen}</Helper> : null}
        <View style={styles.cardGap} />
        <GhostButton title="Sign out" onPress={() => void logout()} colors={colors} />
        {Object.keys(approvals).length > 0 ? (
          <>
            <View style={styles.cardGap} />
            {Object.entries(approvals).map(([tool, policy]) => (
              <ReadOnlyRow key={tool} label={`Approval · ${tool}`} value={policy} colors={colors} />
            ))}
          </>
        ) : null}
        {error ? (
          <View style={styles.smallGap}>
            <ErrorText colors={colors} message={error} />
          </View>
        ) : null}
      </HarkCard>

      <HarkCard>
        <CardHeading colors={colors}>Vault Keys</CardHeading>
        <View style={styles.smallGap} />
        <Blurb colors={colors}>
          API keys are stored encrypted and never displayed in plain text again.
        </Blurb>
        <View style={styles.cardGap} />
        {vault.status === 'loading' ? <Helper colors={colors}>Loading...</Helper> : null}
        {vault.status === 'error' ? (
          <ErrorText colors={colors} message={vault.error ?? 'Request failed.'} />
        ) : null}
        {(vault.data ?? []).map((secret, idx) => (
          <View
            key={secret.key_name}
            style={[
              styles.spacedRow,
              idx > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
            ]}
          >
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
              title="Remove"
              onPress={() => removeKey(secret.key_name)}
              colors={colors}
            />
          </View>
        ))}
        <View style={styles.cardGap} />
        <Text style={[styles.fieldLabel, { color: colors.text }]}>Add or update key</Text>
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
        <View style={styles.cardGap} />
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
    gap: 16,
  },
  cardGap: {
    height: 14,
  },
  smallGap: {
    height: 8,
  },
  stackGap: {
    gap: 10,
  },
  cardHeading: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  sectionKicker: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
  },
  blurb: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  helper: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  fieldLabel: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  headerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  iconPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 9999,
    borderWidth: 1,
  },
  iconPillText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  saved: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  spacedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
  },
  subheadLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  docText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  providerStrip: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 9999,
    borderWidth: 1,
  },
  providerChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: 14,
  },
  emptyBox: {
    paddingVertical: 14,
  },
  modelList: {
    marginTop: 4,
  },
  modelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
  },
  modelInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  modelTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  modelName: {
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },
  modelId: {
    fontSize: 12,
    fontFamily: 'monospace',
  },
  miniBadge: {
    borderRadius: 9999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  miniBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  activeBadgeText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.75,
  },
  docList: {
    marginTop: 2,
  },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  docIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTitle: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  usageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  usageTrack: {
    flex: 1,
    height: 4,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  usageFill: {
    height: '100%',
    borderRadius: 9999,
  },
  usageLabel: {
    fontSize: 11,
    fontFamily: 'monospace',
  },
  inlineStats: {
    marginBottom: 4,
  },
  searchResults: {
    gap: 10,
    marginTop: 4,
  },
  memoryHit: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    gap: 6,
  },
  memoryHitText: {
    fontSize: 13,
    lineHeight: 19,
  },
  memoryHitMeta: {
    fontSize: 11,
    fontWeight: '600',
  },
  modalRoot: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  modalAction: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitleWrap: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  modalSub: {
    fontSize: 11.5,
    fontFamily: 'monospace',
  },
  modalSavePill: {
    height: 34,
    paddingHorizontal: 16,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSaveText: {
    fontSize: 13,
    fontWeight: '600',
  },
  modalTextArea: {
    flex: 1,
    padding: 16,
    fontSize: 14,
    lineHeight: 22,
    fontFamily: 'monospace',
  },
  modalFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    alignItems: 'flex-start',
  },
  radioList: {
    gap: 10,
  },
  radioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
  },
  radioTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  installerBox: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
  },
  skillCards: {
    gap: 12,
  },
  skillCard: {
    padding: 16,
    borderRadius: 20,
  },
  skillTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 14,
  },
  skillName: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  skillDesc: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
  },
});
