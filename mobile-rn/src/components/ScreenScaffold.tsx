/**
 * Shared skeleton-screen pieces — kicker, hark-card surface, and the
 * 0.4s ease-out translateY(12px → 0) header entrance from parity §1.6.
 * Reduced motion is honoured via AccessibilityInfo.
 */
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme/tokens';

export function Kicker({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Text style={[styles.kicker, { color: colors['text-muted'] }]}>{children}</Text>
  );
}

export function HarkCard({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors['hark-card-bg'],
          borderColor: colors['hark-card-border'],
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Entrance wrapper: opacity 0→1, translateY 12→0 over 0.4s ease-out. */
export function Entrance({ children }: { children: ReactNode }) {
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
      const duration = reduced ? 1 : 400;
      const easing = Easing.out(Easing.ease);
      opacity.value = withTiming(1, { duration, easing });
      translateY.value = withTiming(0, { duration, easing });
    }).catch(() => false);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  kicker: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.92,
  },
  card: {
    borderWidth: 1,
    borderRadius: 26,
    padding: 20,
    shadowColor: '#091424',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.16,
    shadowRadius: 40,
    elevation: 8,
  },
});
