/**
 * Tasks skeleton — copy verbatim from
 * docs/mobile-rn-ui-inventory/shell.md §4.1. No network layer and no API
 * calls in this task: typed placeholder constants only.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Entrance, HarkCard, Kicker } from '@/components/ScreenScaffold';
import { useTheme } from '@/theme/tokens';

export default function TasksScreen() {
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <Entrance>
        <Kicker>Tasks</Kicker>
        <Text style={[styles.heading, { color: colors.text }]}>For You</Text>
      </Entrance>
      <HarkCard>
        <Text style={[styles.empty, { color: colors['text-muted'] }]}>
          No tasks in this view.
        </Text>
      </HarkCard>
      <Text style={[styles.heading, { color: colors.text }]}>For Vigil</Text>
      <HarkCard>
        <Text style={[styles.empty, { color: colors['text-muted'] }]}>
          No autonomous jobs in this view.
        </Text>
      </HarkCard>
      <HarkCard>
        <Text style={[styles.suggestedTitle, { color: colors.text }]}>
          Suggested Tasks
        </Text>
        <Text style={[styles.suggestedSub, { color: colors['text-muted'] }]}>
          Evidence-backed suggestions from your goals and recent misses. Route each one to
          For You or For Vigil.
        </Text>
        <Text style={[styles.empty, { color: colors['text-muted'] }]}>
          No pending suggestions right now.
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
  heading: {
    fontSize: 15,
    fontWeight: '500',
    letterSpacing: -0.15,
  },
  empty: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 8,
  },
  suggestedTitle: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  suggestedSub: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
  },
});
