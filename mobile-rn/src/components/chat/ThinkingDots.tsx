/**
 * Smooth thinking-dots indicator: 3 × 5px dots with staggered sinusoidal
 * opacity and gentle rise, matching the web pill feel without choppy linear jumps.
 */
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const DOTS = [0, 1, 2] as const;

function Dot({ index, color }: { index: number; color: string }) {
  const progress = useSharedValue(Platform.OS === 'web' ? 0.65 : 0);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!mounted) return;
        if (reduced) {
          progress.value = 0.65;
          return;
        }
        progress.value = withDelay(
          index * 150,
          withRepeat(
            withSequence(
              withTiming(1, { duration: 420, easing: Easing.inOut(Easing.sin) }),
              withTiming(0, { duration: 540, easing: Easing.inOut(Easing.sin) }),
            ),
            -1,
            false,
          ),
        );
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.32 + progress.value * 0.68,
    transform: [
      { translateY: -2 * progress.value },
      { scale: 0.9 + progress.value * 0.18 },
    ],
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
    gap: 4,
    height: 14,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 9999,
  },
});
