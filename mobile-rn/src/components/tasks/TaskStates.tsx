/**
 * Loading skeletons (home pattern: pulse cards h-44 + h-40) and the error
 * state with Retry for the Tasks workspace.
 */
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { AlertCircle } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';

function PulseBlock({ height, reduceMotion }: { height: number; reduceMotion: boolean }) {
  const { colors } = useTheme();
  const opacity = useSharedValue(0.6);
  useEffect(() => {
    if (!reduceMotion) {
      opacity.value = withRepeat(withTiming(1, { duration: 900 }), -1, true);
    } else {
      opacity.value = 1;
    }
  }, [reduceMotion, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      style={[{ height, borderRadius: 28, backgroundColor: colors['panel-inset-strong'] }, style]}
    />
  );
}

export function TasksSkeleton({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <View style={styles.stack}>
      <PulseBlock height={176} reduceMotion={reduceMotion} />
      <PulseBlock height={160} reduceMotion={reduceMotion} />
    </View>
  );
}

export function TasksError({ onRetry, message }: { onRetry: () => void; message?: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.error, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}
      accessibilityRole="alert"
    >
      <AlertCircle size={15} color={colors['signal-vermilion']} strokeWidth={1.75} />
      <Text style={[styles.errorText, { color: colors['signal-vermilion'] }]}>
        {message ?? 'Background execution failed. Click Run now to retry.'}
      </Text>
      <Pressable
        style={[styles.retry, { backgroundColor: colors['chrome-active-bg'] }]}
        accessibilityRole="button"
        accessibilityLabel="Retry loading tasks"
        onPress={onRetry}
      >
        <Text style={[styles.retryText, { color: colors['chrome-active-ink'] }]}>Retry</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  error: {
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  errorText: {
    textAlign: 'center',
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
  },
  retry: {
    height: 36,
    marginTop: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 20,
  },
  retryText: {
    fontSize: 13,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },
});
