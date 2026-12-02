/**
 * Chat skeleton — EmptyBriefing copy verbatim from
 * docs/mobile-rn-ui-inventory/shell.md §3.6. No network layer and no API
 * calls in this task: typed placeholder constants only.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Entrance, HarkCard, Kicker } from '@/components/ScreenScaffold';
import { useTheme } from '@/theme/tokens';

// Placeholder constants (no network layer in P1/P2).
const PLACEHOLDER_SUGGESTIONS = [
  'What needs me today?',
  'Draft a reply to the last email',
  'Summarise the open work',
] as const;

function timeOfDayGreeting(hour: number): string {
  if (hour < 5) return 'Late night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function ChatScreen() {
  const { colors } = useTheme();
  const greeting = timeOfDayGreeting(new Date().getHours());
  return (
    <View style={styles.root}>
      <Entrance>
        <Kicker>Chat</Kicker>
        <Text
          style={[styles.greeting, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
        >
          {greeting}.
          <Text style={{ color: colors['text-muted'] }}>{"\n"}How can I help?</Text>
        </Text>
      </Entrance>
      <HarkCard>
        <View style={styles.chips}>
          {PLACEHOLDER_SUGGESTIONS.map((suggestion) => (
            <View
              key={suggestion}
              style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.card }]}
            >
              <Text style={[styles.chipText, { color: colors['text-secondary'] }]}>
                {suggestion}
              </Text>
            </View>
          ))}
        </View>
        <Text style={[styles.helper, { color: colors['text-muted'] }]}>
          Ask below, or tap a verb to open a prepared conversation.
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
    marginTop: 12,
    fontSize: 34,
    lineHeight: 37,
    letterSpacing: -0.85,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderRadius: 9999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  helper: {
    marginTop: 20,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
