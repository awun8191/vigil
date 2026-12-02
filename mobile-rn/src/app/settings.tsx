/**
 * Settings screen at phone width — mobile shell from
 * docs/mobile-rn-ui-inventory/settings.md §1.4.
 *
 * Sticky pill header (back | active section title | close), content column
 * with the page heading in Newsreader plus the intro blurb, the section menu,
 * then every section stacked as hark-cards. Section entrances reuse the shared
 * 0.4s ease-out motion; the nav scrolls to each section.
 */
import { useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, X } from 'lucide-react-native';

import { Entrance } from '@/components/ScreenScaffold';
import {
  useAppearanceStore,
  useEffectiveTheme,
} from '@/components/settings/appearanceStore';
import {
  NAV_ITEMS,
  SectionNav,
} from '@/components/settings/SectionNav';
import type { SettingsSectionId } from '@/components/settings/SectionNav';
import {
  PlaceholderSection,
  SystemPreferencesBody,
  sectionMeta,
} from '@/components/settings/sections';

const SECTION_ORDER: readonly SettingsSectionId[] = [
  'appearance',
  'usage',
  'agents',
  'memory',
  'connectors',
  'skills',
  'security',
];

function PillButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { colors } = useEffectiveTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.pill,
        {
          backgroundColor: colors['chrome-pill-bg'],
          borderColor: colors['chrome-pill-border'],
        },
      ]}
    >
      {label === 'Back' ? (
        <ChevronLeft size={18} strokeWidth={1.75} color={colors.text} />
      ) : (
        <X size={18} strokeWidth={1.75} color={colors.text} />
      )}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme, colors } = useEffectiveTheme();
  const setPolarity = useAppearanceStore((state) => state.setPolarity);
  const [active, setActive] = useState<SettingsSectionId>('appearance');
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionY = useRef<Record<string, number>>({});

  const meta = sectionMeta(active);

  const selectSection = (id: SettingsSectionId) => {
    setActive(id);
    const y = sectionY.current[id];
    if (typeof y === 'number') {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }
  };

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollRef}
        stickyHeaderIndices={[0]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.header,
            { paddingTop: Math.max(16, insets.top), paddingBottom: 12 },
          ]}
        >
          <PillButton label="Back" onPress={() => router.back()} />
          <Text
            numberOfLines={1}
            style={[styles.headerTitle, { color: colors.text }]}
          >
            {NAV_ITEMS.find((item) => item.id === active)?.label ?? meta.heading}
          </Text>
          <PillButton label="Close settings" onPress={() => router.replace('/home')} />
        </View>

        <View style={styles.body}>
          <Entrance>
            <View style={styles.headingBlock}>
              <Text style={[styles.kicker, { color: colors['text-muted'] }]}>
                Settings
              </Text>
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
            <SectionNav
              active={active}
              onSelect={selectSection}
              colors={colors}
              theme={theme}
              dark={theme === 'dark'}
              onToggleDark={(next) => setPolarity(next ? 'dark' : 'light')}
            />
          </Entrance>

          {SECTION_ORDER.map((id) => (
            <View
              key={id}
              onLayout={(event) => {
                sectionY.current[id] = event.nativeEvent.layout.y;
              }}
            >
              <Entrance>
                <View style={styles.sectionHeading}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    {sectionMeta(id).heading}
                  </Text>
                  <Text style={[styles.sectionBlurb, { color: colors['text-muted'] }]}>
                    {sectionMeta(id).blurb}
                  </Text>
                </View>
                <View style={styles.sectionBody}>
                  {id === 'appearance' ? (
                    <SystemPreferencesBody />
                  ) : (
                    <PlaceholderSection meta={sectionMeta(id)} />
                  )}
                </View>
              </Entrance>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 48,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 8,
  },
  pill: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    borderWidth: 1,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.17,
    paddingHorizontal: 12,
  },
  body: {
    paddingTop: 8,
    gap: 20,
  },
  headingBlock: {
    gap: 8,
  },
  kicker: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.92,
  },
  pageHeading: {
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.52,
  },
  pageBlurb: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  sectionHeading: {
    gap: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.16,
  },
  sectionBlurb: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  sectionBody: {
    gap: 20,
  },
});
