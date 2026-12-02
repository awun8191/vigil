/**
 * Settings skeleton — section headings verbatim from
 * docs/mobile-rn-ui-inventory/settings.md §2. No network layer and no API
 * calls in this task: typed placeholder constants only.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Entrance, HarkCard, Kicker } from '@/components/ScreenScaffold';
import { useTheme } from '@/theme/tokens';

// Placeholder constants (no network layer in P1/P2).
const PLACEHOLDER_SECTIONS = [
  'System Preferences',
  'Usage & Runtime',
  'Agents',
  'Memory & Identity',
  'Connectors & MCP',
  'Skills',
  'Approvals & Sandbox',
] as const;

export default function SettingsScreen() {
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <Entrance>
        <Kicker>Settings</Kicker>
        <Text
          style={[styles.title, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
        >
          System Preferences
        </Text>
      </Entrance>
      <HarkCard>
        {PLACEHOLDER_SECTIONS.map((section, index) => (
          <View
            key={section}
            style={[
              styles.row,
              index > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null,
            ]}
          >
            <Text style={[styles.rowLabel, { color: colors['text-secondary'] }]}>
              {section}
            </Text>
            <Text style={[styles.rowChevron, { color: colors['text-muted'] }]}>{'›'}</Text>
          </View>
        ))}
        <View style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.border }]}>
          <Text style={[styles.rowLabel, { color: colors['text-secondary'] }]}>
            Dark Appearance
          </Text>
        </View>
      </HarkCard>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 112,
    paddingBottom: 48,
    gap: 16,
  },
  title: {
    marginTop: 8,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.64,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 8,
  },
  rowLabel: {
    fontSize: 14.5,
    fontWeight: '500',
  },
  rowChevron: {
    fontSize: 18,
  },
});
