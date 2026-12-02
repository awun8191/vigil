/**
 * Home skeleton — copy verbatim from docs/mobile-rn-ui-inventory/home.md §9
 * and §3.1. No network layer and no API calls in this task: typed
 * placeholder constants only.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Entrance, HarkCard, Kicker } from '@/components/ScreenScaffold';
import { useTheme } from '@/theme/tokens';

// Placeholder constants (no network layer in P1/P2).
const PLACEHOLDER_STATS = [
  { label: 'For You', value: '0', caption: 'Open personal items' },
  { label: 'For Vigil', value: '0', caption: 'No jobs queued' },
  { label: 'Blockers', value: '0', caption: 'All clear' },
] as const;

export default function HomeScreen() {
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <Entrance>
        <Kicker>Today</Kicker>
        <Text
          style={[styles.greeting, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
        >
          You&apos;re all caught up.
        </Text>
        <Text style={[styles.sub, { color: colors['text-muted'] }]}>
          Vigil is monitoring in the background.
        </Text>
      </Entrance>
      <HarkCard>
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Today</Text>
          <Text style={[styles.cardAction, { color: colors.text }]}>Open Tasks</Text>
        </View>
        {PLACEHOLDER_STATS.map((stat) => (
          <View
            key={stat.label}
            style={[styles.stat, { backgroundColor: colors['panel-inset-strong'] }]}
          >
            <Text style={[styles.statLabel, { color: colors['text-muted'] }]}>
              {stat.label}
            </Text>
            <Text style={[styles.statValue, { color: colors.text }]}>{stat.value}</Text>
            <Text style={[styles.statCaption, { color: colors['text-muted'] }]}>
              {stat.caption}
            </Text>
          </View>
        ))}
        <Text style={[styles.empty, { color: colors['text-muted'] }]}>
          No open tasks in your personal queue right now.
        </Text>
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
  greeting: {
    marginTop: 8,
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.76,
  },
  sub: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 22,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.24,
  },
  cardAction: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  stat: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 12,
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  statValue: {
    marginTop: 10,
    fontSize: 24,
    fontWeight: '600',
    letterSpacing: -0.48,
    lineHeight: 24,
  },
  statCaption: {
    marginTop: 8,
    fontSize: 11.5,
  },
  empty: {
    marginTop: 14,
    fontSize: 12.5,
  },
});
