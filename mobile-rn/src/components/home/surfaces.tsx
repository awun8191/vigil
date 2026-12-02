/**
 * hark-card + chrome-pill surfaces (home.md §5).
 * hark-card: card fill, 1px border, radius 26, shadow
 * 0 16px 40px rgba(9,12,20,0.16), expo-blur intensity 24.
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';

import { useTheme } from '@/theme/tokens';

export function HomeCard({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme, colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors['hark-card-bg'], borderColor: colors['hark-card-border'] },
        style,
      ]}
    >
      <BlurView intensity={24} tint={theme === 'dark' ? 'dark' : 'light'} style={styles.blur} />
      <View>{children}</View>
    </View>
  );
}

export function ChromePill({
  children,
  onPress,
  accessibilityLabel,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme, colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[
        styles.pill,
        { backgroundColor: colors['chrome-pill-bg'], borderColor: colors['chrome-pill-border'] },
        style,
      ]}
    >
      <BlurView intensity={24} tint={theme === 'dark' ? 'dark' : 'light'} style={styles.blur} />
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 26,
    padding: 20,
    shadowColor: '#091424',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.16,
    shadowRadius: 40,
    elevation: 8,
    overflow: 'hidden',
  },
  pill: {
    borderWidth: 1,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  blur: {
    ...StyleSheet.absoluteFill,
    borderRadius: 26,
  },
});
