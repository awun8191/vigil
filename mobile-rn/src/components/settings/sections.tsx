/**
 * Settings section bodies — copy-exact ports of
 * docs/mobile-rn-ui-inventory/settings.md §2 (order + headings) and §5 (copy).
 *
 * System Preferences is fully built (Surface Polarity, reasoning toggle,
 * Profile, Notifications & Polling, Account, Voice). Every other section
 * renders its heading, blurb, and one placeholder card marked TODO(api) so
 * the navigation structure is complete without a network layer.
 */
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { ThemeName, ThemeTokens } from '@/theme/tokens';
import {
  POLARITY_LABELS,
  useAppearanceStore,
  useEffectiveTheme,
} from '@/components/settings/appearanceStore';
import type { SettingsSectionId } from '@/components/settings/SectionNav';
import {
  PrimaryButton,
  ReadOnlyRow,
  SegmentedControl,
  SettingsTextInput,
  StatusLine,
  ToggleSwitch,
} from '@/components/settings/controls';
import { HarkCard } from '@/components/ScreenScaffold';

// TODO(api): replace every fixture below with backend reads/writes.
const FIXTURE_USER_ID = 'TODO(api): user-id';
const FIXTURE_ACTIVE_NAME = 'Paired user';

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

function Blurb({ children, colors }: { children: string; colors: ThemeTokens }) {
  return <Text style={[styles.blurb, { color: colors['text-muted'] }]}>{children}</Text>;
}

function Helper({ children, colors }: { children: string; colors: ThemeTokens }) {
  return <Text style={[styles.helper, { color: colors['text-muted'] }]}>{children}</Text>;
}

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
  const preferredName = useAppearanceStore((state) => state.preferredName);
  const setPreferredName = useAppearanceStore((state) => state.setPreferredName);
  const [draft, setDraft] = useState(preferredName);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = () => {
    setSaving(true);
    setSaved(false);
    // TODO(api): write the preferred name to the backend profile + USER.md.
    setTimeout(() => {
      setPreferredName(draft);
      setSaving(false);
      setSaved(true);
    }, 400);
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
        value={draft}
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
        disabled={saving}
      />
      {saved ? (
        <View style={styles.smallGap}>
          <Text style={[styles.saved, { color: colors['signal-emerald'] }]}>
            Saved your name to profile and USER.md.
          </Text>
        </View>
      ) : null}
      <View style={styles.cardGap} />
      <ReadOnlyRow
        label="Active Name"
        value={preferredName || FIXTURE_ACTIVE_NAME}
        colors={colors}
      />
      <ReadOnlyRow label="User ID" value={FIXTURE_USER_ID} colors={colors} mono />
    </HarkCard>
  );
}

function NotificationsCard({ colors }: { colors: ThemeTokens }) {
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
      {/* TODO(api): poll cadence + delivery status come from the backend. */}
      <View style={styles.stackGap}>
        <StatusLine
          name="Check interval"
          detail="Checking..."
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
  return (
    <HarkCard>
      <CardHeading colors={colors}>Account</CardHeading>
      <View style={styles.cardGap} />
      <Blurb colors={colors}>
        One account lives on the backend. Device keys are separate, so pairing
        and unpairing never touches the account itself.
      </Blurb>
      <View style={styles.cardGap} />
      {/* TODO(api): mode, user id, and device facts come from the backend. */}
      <ReadOnlyRow label="Mode" value="TODO(api)" colors={colors} />
      <ReadOnlyRow label="User ID" value={FIXTURE_USER_ID} colors={colors} mono />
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

export function PlaceholderSection({ meta }: { meta: SectionMeta }) {
  const { colors } = useEffectiveTheme();
  return (
    <View style={styles.sectionStack}>
      <HarkCard>
        <Text style={[styles.todoKicker, { color: colors['text-muted'] }]}>
          TODO(api)
        </Text>
        <View style={styles.smallGap} />
        {meta.subheads.map((subhead, index) => (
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
        {meta.subheads.length === 0 ? (
          <Text style={[styles.blurb, { color: colors['text-muted'] }]}>
            {meta.blurb}
          </Text>
        ) : null}
      </HarkCard>
    </View>
  );
}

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
});
