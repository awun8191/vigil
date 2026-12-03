/**
 * Dedicated Settings section screen (`/settings/[section]`).
 * Each setting category opens on its own page with Back → `/settings`,
 * Close → `/home`, and keyboard-aware scrolling.
 */
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, X } from 'lucide-react-native';

import { Entrance } from '@/components/ScreenScaffold';
import { useEffectiveTheme } from '@/components/settings/appearanceStore';
import { NAV_ITEMS } from '@/components/settings/SectionNav';
import type { SettingsSectionId } from '@/components/settings/SectionNav';
import { SECTION_BODIES, sectionMeta } from '@/components/settings/sections';

const VALID_SECTIONS = new Set<SettingsSectionId>([
  'appearance',
  'usage',
  'agents',
  'memory',
  'connectors',
  'skills',
  'security',
]);

function resolveSection(raw: string | string[] | undefined): SettingsSectionId {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (candidate && VALID_SECTIONS.has(candidate as SettingsSectionId)) {
    return candidate as SettingsSectionId;
  }
  return 'appearance';
}

function HeaderPill({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: 'back' | 'close';
  onPress: () => void;
}) {
  const { colors } = useEffectiveTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: colors['chrome-pill-bg'],
          borderColor: colors['chrome-pill-border'],
        },
        pressed ? { opacity: 0.75, transform: [{ scale: 0.94 }] } : null,
      ]}
    >
      {icon === 'back' ? (
        <ChevronLeft size={19} strokeWidth={1.9} color={colors.text} />
      ) : (
        <X size={18} strokeWidth={1.9} color={colors.text} />
      )}
    </Pressable>
  );
}

export default function SettingsSectionScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useEffectiveTheme();

  const id = resolveSection(section);
  const meta = sectionMeta(id);
  const navLabel = NAV_ITEMS.find((item) => item.id === id)?.label ?? meta.heading;
  const Body = SECTION_BODIES[id];

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/settings');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(12, insets.top + 8), paddingBottom: 10 },
        ]}
      >
        <HeaderPill label="Back to Settings" icon="back" onPress={handleBack} />
        <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.text }]}>
          {navLabel}
        </Text>
        <HeaderPill
          label="Close settings"
          icon="close"
          onPress={() => router.replace('/home')}
        />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(48, insets.bottom + 28) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Entrance>
          <View style={styles.headingBlock}>
            <Text
              style={[
                styles.pageHeading,
                { color: colors.text, fontFamily: 'Newsreader_400Regular' },
              ]}
            >
              {meta.heading}
            </Text>
            <Text style={[styles.pageBlurb, { color: colors['text-muted'] }]}>
              {meta.blurb}
            </Text>
          </View>
        </Entrance>

        <Entrance>
          <Body />
        </Entrance>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 12,
  },
  pill: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 20,
  },
  headingBlock: {
    gap: 6,
  },
  pageHeading: {
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.5,
  },
  pageBlurb: {
    fontSize: 13.5,
    lineHeight: 20,
  },
});
