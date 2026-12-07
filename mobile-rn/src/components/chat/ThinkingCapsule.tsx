/**
 * ThinkingCapsule: compact, self-sizing one-line status pill with smooth
 * typing dots (while active) or check mark (when completed).
 *
 * The loop owns the stage labels and stores them in `runs.current_stage`.
 * This component renders the latest label it already has and never opens a
 * step timeline.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { ThinkingDots } from './ThinkingDots';
import type { ThemeTokens } from '@/theme/tokens';

export function ThinkingCapsule({
  colors,
  summary,
  active = false,
}: {
  colors: ThemeTokens;
  summary: string;
  /** True while the run is actively thinking/streaming. */
  active?: boolean;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const activeSinceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      activeSinceRef.current = null;
      return;
    }
    if (activeSinceRef.current === null) {
      activeSinceRef.current = Date.now();
    }
    // Reset in a task, not in the effect body: the compiler lint rejects a
    // synchronous setState in an effect, and a stale count must not show.
    const reset = setTimeout(() => setElapsedSec(0), 0);
    const timer = setInterval(() => {
      const since = activeSinceRef.current;
      if (since !== null) {
        setElapsedSec(Math.floor((Date.now() - since) / 1000));
      }
    }, 1000);
    return () => {
      clearTimeout(reset);
      clearInterval(timer);
    };
  }, [active]);

  const pillLabel = summary + (active && elapsedSec > 0 ? ` · ${elapsedSec}s` : '');

  return (
    <View style={styles.root} accessibilityRole="summary" aria-label={pillLabel}>
      <View
        style={[
          styles.pill,
          {
            backgroundColor: colors['chrome-pill-bg'],
            borderColor: colors['chrome-pill-border'],
          },
        ]}
      >
        {active ? (
          <ThinkingDots color={colors.text} />
        ) : (
          <Check size={13} strokeWidth={2.2} color={colors['text-secondary']} />
        )}
        <Text style={[styles.pillText, { color: colors.text }]} numberOfLines={1}>
          {pillLabel}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginVertical: 4,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pillText: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
});
