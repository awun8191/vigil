/**
 * RecommendationRow — port of shell.md §5.2.
 * Route actions (You / Vigil / Dismiss) as h-36 rounded-full verb pills.
 * TODO(api): wire onAssignYou/onAssignVigil/onDismiss to the task endpoints.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOut } from 'react-native-reanimated';
import { ChevronDown } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import type { TaskSuggestion } from './taskUtils';

interface Props {
  suggestion: TaskSuggestion;
  index: number;
  reduceMotion: boolean;
  onAssignYou: (suggestion: TaskSuggestion) => void;
  onAssignVigil: (suggestion: TaskSuggestion) => void;
  onDismiss: (suggestion: TaskSuggestion) => void;
}

export function RecommendationRow({
  suggestion,
  index,
  reduceMotion,
  onAssignYou,
  onAssignVigil,
  onDismiss,
}: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const hasDetail = Boolean(suggestion.rationale ?? suggestion.evidence);
  const hint = `Suggested ${suggestion.assignee === 'vigil' ? 'for Vigil' : 'for you'}`;

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInUp.springify().stiffness(480).damping(20).mass(0.9).delay(index * 70)}
      exiting={reduceMotion ? undefined : FadeOut.duration(200)}
      style={[styles.root, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}
    >
      <View style={styles.row}>
        <Pressable
          style={styles.titleButton}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={suggestion.title}
          onPress={() => setOpen((value) => !value)}
        >
          <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
            {suggestion.title}
          </Text>
          <ChevronDown
            size={13}
            color={colors['text-muted']}
            strokeWidth={1.75}
            style={{ opacity: hasDetail ? 0.8 : 0.35, transform: [{ rotate: open ? '180deg' : '0deg' }] }}
          />
        </Pressable>
        <View style={styles.actions}>
          <Pressable
            style={[styles.pill, styles.pillYou, { borderColor: colors['border-strong'], backgroundColor: colors['surface-solid'] }]}
            accessibilityRole="button"
            accessibilityLabel={`Assign to You: ${suggestion.title}`}
            onPress={() => onAssignYou(suggestion)}
          >
            <Text style={[styles.pillText, { color: colors.text }]}>You</Text>
          </Pressable>
          <Pressable
            style={[styles.pill, { backgroundColor: colors['chrome-active-bg'] }]}
            accessibilityRole="button"
            accessibilityLabel={`Assign to Vigil: ${suggestion.title}`}
            onPress={() => onAssignVigil(suggestion)}
          >
            <Text style={[styles.pillText, { color: colors['chrome-active-ink'] }]}>Vigil</Text>
          </Pressable>
          <Pressable
            style={styles.pillDismiss}
            accessibilityRole="button"
            accessibilityLabel={`Dismiss suggestion: ${suggestion.title}`}
            onPress={() => onDismiss(suggestion)}
          >
            <Text style={[styles.pillText, { color: colors['text-muted'] }]}>Dismiss</Text>
          </Pressable>
        </View>
      </View>
      {open ? (
        <View style={[styles.detail, { borderTopColor: colors.border }]}>
          <Text style={[styles.hint, { color: colors['text-muted'] }]}>{hint}</Text>
          {suggestion.rationale ? (
            <Text style={[styles.rationale, { color: colors['text-secondary'] }]}>{suggestion.rationale}</Text>
          ) : null}
          {suggestion.evidence ? (
            <Text style={[styles.evidence, { color: colors['text-muted'] }]}>{`“${suggestion.evidence}”`}</Text>
          ) : null}
          {!hasDetail ? (
            <Text style={[styles.fallback, { color: colors['text-muted'] }]}>
              No extra detail on this suggestion.
            </Text>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderWidth: 1,
    borderRadius: 18,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  titleButton: {
    flex: 1,
    minWidth: 120,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  actions: {
    flexDirection: 'row',
    flexShrink: 0,
    alignItems: 'center',
    gap: 4,
  },
  pill: {
    height: 36,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 10,
  },
  pillYou: {
    borderWidth: 1,
  },
  pillDismiss: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    paddingHorizontal: 8,
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  detail: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  hint: {
    fontSize: 11,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.66,
  },
  rationale: {
    marginTop: 6,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
  },
  evidence: {
    marginTop: 6,
    fontSize: 12,
    fontStyle: 'italic',
    lineHeight: 17,
    fontFamily: 'Inter_400Regular',
  },
  fallback: {
    marginTop: 6,
    fontSize: 12.5,
    fontFamily: 'Inter_400Regular',
  },
});
