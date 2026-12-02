/**
 * EmptyBriefing: date line, serif greeting + "How can I help?",
 * suggestion chips and helper — copy verbatim from chat.md §1.7.
 */
import { StyleSheet, Text, View } from 'react-native';

import type { ThemeTokens } from '@/theme/tokens';

const SUGGESTIONS = [
  'What needs me today?',
  'Draft a reply to the last email',
  'Summarise the open work',
] as const;

export function EmptyState({
  colors,
  greeting,
  dateLine,
}: {
  colors: ThemeTokens;
  greeting: string;
  dateLine: string;
}) {
  return (
    <View style={styles.root}>
      <Text style={[styles.date, { color: colors['text-muted'] }]}>{dateLine}</Text>
      <Text style={[styles.heading, { color: colors.text }]}>
        {greeting}.
        <Text style={{ color: colors['text-muted'] }}>{'\n'}How can I help?</Text>
      </Text>
      <View style={styles.chips}>
        {SUGGESTIONS.map((suggestion) => (
          <View
            key={suggestion}
            style={[
              styles.chip,
              { borderColor: colors.border, backgroundColor: colors.card },
            ]}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    paddingVertical: 24,
  },
  date: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 1.38,
  },
  heading: {
    marginTop: 12,
    fontSize: 34,
    lineHeight: 37,
    letterSpacing: -0.85,
  },
  chips: {
    marginTop: 28,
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
