/** Greeting row: kicker, Newsreader h1, HarkProactivityPill (home.md §1.6). */
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/tokens';
import type { ProactivityFixture } from './fixtures';
import { HomeCard } from './surfaces';

export function GreetingRow({
  kicker,
  greeting,
  proactivity,
  onPressProactivity,
}: {
  kicker: string;
  greeting: string;
  proactivity: ProactivityFixture | null;
  onPressProactivity?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.root}>
      <View style={styles.textBlock}>
        <Text style={[styles.kicker, { color: colors['text-muted'] }]}>{kicker}</Text>
        <Text
          style={[styles.greeting, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
        >
          {greeting}
        </Text>
      </View>
      {proactivity ? (
        <HomeCard style={styles.pill}>
          <View style={styles.pillRow}>
            <Text
              numberOfLines={1}
              style={[styles.pillSummary, { color: colors.text }]}
            >
              {proactivity.summary}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={proactivity.verb}
              onPress={onPressProactivity}
              style={({ pressed }) => [
                styles.verb,
                { backgroundColor: colors['chrome-active-bg'] },
                pressed ? { opacity: 0.82 } : null,
              ]}
            >
              <Text style={[styles.verbText, { color: colors['chrome-active-ink'] }]}>
                {proactivity.verb}
              </Text>
            </Pressable>
          </View>
        </HomeCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 16,
    paddingBottom: 28,
  },
  textBlock: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 200,
  },
  kicker: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.92,
  },
  greeting: {
    marginTop: 8,
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.76,
  },
  pill: {
    borderRadius: 9999,
    paddingVertical: 8,
    paddingLeft: 20,
    paddingRight: 8,
    marginVertical: 8,
    flexGrow: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  pillSummary: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '500',
  },
  verb: {
    height: 34,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    paddingHorizontal: 18,
  },
  verbText: {
    fontSize: 12.5,
    fontWeight: '500',
  },
});
