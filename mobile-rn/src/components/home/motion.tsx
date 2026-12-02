/**
 * Motion wrappers for the Home screen.
 * CardEntrance: opacity 0->1, translateY 18->0, scale 0.96->1,
 * spring {stiffness:480, damping:20, mass:0.9}, stagger 0.07s per index.
 * SectionEntrance: 0.4s easeOut slide-in with per-section delay.
 * Reduced motion: 0.2s opacity-only fades (home.md §7).
 */
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

const SPRING = { stiffness: 480, damping: 20, mass: 0.9 };

export function CardEntrance({ index, children }: { index: number; children: ReactNode }) {
  // Web: initialise to the final state so content is visible even if the
  // Reanimated web runtime never runs an animation.
  const opacity = useSharedValue(Platform.OS === 'web' ? 1 : 0);
  const translateY = useSharedValue(Platform.OS === 'web' ? 0 : 18);
  const scale = useSharedValue(Platform.OS === 'web' ? 1 : 0.96);

  useEffect(() => {
    // Web: no Reanimated entrance is scheduled; final state is already set.
    if (Platform.OS === 'web') return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!mounted) return;
      if (reduced) {
        opacity.value = withTiming(1, { duration: 200 });
        translateY.value = 0;
        scale.value = 1;
        return;
      }
      const delay = index * 70;
      opacity.value = withDelay(delay, withSpring(1, SPRING));
      translateY.value = withDelay(delay, withSpring(0, SPRING));
      scale.value = withDelay(delay, withSpring(1, SPRING));
    }).catch(() => false);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}

export function SectionEntrance({ delay, children }: { delay: number; children: ReactNode }) {
  // Web: initialise to the final state so content is visible even if the
  // Reanimated web runtime never runs an animation.
  const opacity = useSharedValue(Platform.OS === 'web' ? 1 : 0);
  const translateY = useSharedValue(Platform.OS === 'web' ? 0 : 12);

  useEffect(() => {
    // Web: no Reanimated entrance is scheduled; final state is already set.
    if (Platform.OS === 'web') return;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!mounted) return;
      const duration = reduced ? 200 : 400;
      const easing = Easing.out(Easing.ease);
      if (reduced) {
        opacity.value = withTiming(1, { duration });
        translateY.value = 0;
        return;
      }
      opacity.value = withDelay(delay, withTiming(1, { duration, easing }));
      translateY.value = withDelay(delay, withTiming(0, { duration, easing }));
    }).catch(() => false);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delay]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}
