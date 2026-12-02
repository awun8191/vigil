/**
 * thinking-dots: 3 × 4px dots, 3px gap, 1.2s loop, delays 0 / 0.16s / 0.32s,
 * opacity 0.35 → 1 with a 2px rise at 30% (tokens.css `.thinking-dots`).
 */
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const DOTS = [0, 1, 2] as const;
const LOOP_MS = 1200;
const HALF_MS = LOOP_MS / 2;

function Dot({ index, color }: { index: number; color: string }) {
  // Web: static mid state instead of a repeating loop, so the dots are
  // visible even if the Reanimated web runtime never runs animations.
  const progress = useSharedValue(Platform.OS === 'web' ? 0.6 : 0);

  useEffect(() => {
    // Web: keep the static mid state; schedule no repeating animation.
    if (Platform.OS === 'web') return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!mounted) return;
      if (reduced) {
        progress.value = 0.6;
        return;
      }
      progress.value = withDelay(
        index * 160,
        withRepeat(
          withSequence(
            withTiming(1, { duration: HALF_MS * 0.6 }),
            withTiming(0, { duration: HALF_MS * 1.4 }),
          ),
          -1,
          false,
        ),
      );
    }).catch(() => false);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.35 + progress.value * 0.65,
    transform: [{ translateY: -2 * progress.value }],
    backgroundColor: color,
  }));

  return <Animated.View style={[styles.dot, style]} />;
}

export function ThinkingDots({ color }: { color: string }) {
  return (
    <View style={styles.row} accessibilityLabel="Thinking">
      {DOTS.map((index) => (
        <Dot key={index} index={index} color={color} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 12,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 9999,
  },
});
