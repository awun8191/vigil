/**
 * Settings control primitives — ports of docs/mobile-rn-ui-inventory/settings.md §3.
 *
 * - SettingsTextInput: radius 12, 1px border, 14px text (§3.1).
 * - ToggleSwitch: 44×26 track, 20×20 knob, 3px→21px travel (§3.5).
 * - SegmentedControl: pill tabs h-9 (§3.6) and theme tiles h-11 radius 14 (§3.8).
 * - PrimaryButton h-9 pill, ghost pill h-8 (§3.12).
 * - ReadOnlyRow + StatusLine with 6px dot (§3.13).
 *
 * Motion: toggle thumb rides a spring (~0.2s); reduced motion collapses
 * every animation via AccessibilityInfo.
 */
import { useEffect } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { ThemeName, ThemeTokens } from '@/theme/tokens';

type Colors = ThemeTokens;

function trackOff(theme: ThemeName): string {
  return theme === 'dark' ? 'rgba(255,255,255,0.18)' : 'rgba(20,21,23,0.18)';
}

export function ToggleSwitch({
  value,
  onValueChange,
  colors,
  theme,
  label,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
  colors: Colors;
  theme: ThemeName;
  label: string;
}) {
  const offset = useSharedValue(value ? 21 : 3);

  useEffect(() => {
    const to = value ? 21 : 3;
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!mounted) return;
      offset.value = reduced
        ? withTiming(to, { duration: 1 })
        : withSpring(to, { stiffness: 600, damping: 32, mass: 0.7 });
    });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      style={[
        styles.toggleTrack,
        { backgroundColor: value ? colors['chrome-active-bg'] : trackOff(theme) },
      ]}
    >
      <Animated.View
        style={[
          styles.toggleKnob,
          { backgroundColor: value ? colors['chrome-active-ink'] : '#FFFFFF' },
          knobStyle,
        ]}
      />
    </Pressable>
  );
}

export function SegmentedControl({
  options,
  value,
  onChange,
  colors,
  variant = 'pills',
  label,
}: {
  options: readonly string[];
  value: string;
  onChange: (next: string) => void;
  colors: Colors;
  variant?: 'pills' | 'tiles';
  label: string;
}) {
  const isTiles = variant === 'tiles';
  return (
    <View
      accessibilityRole="radiogroup"
      aria-label={label}
      style={isTiles ? styles.tiles : styles.pills}
    >
      {options.map((option) => {
        const active = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={option}
            onPress={() => onChange(option)}
            style={[
              isTiles ? styles.tile : styles.pill,
              {
                backgroundColor: active
                  ? colors['chrome-active-bg']
                  : isTiles
                    ? colors['panel-inset-strong']
                    : 'transparent',
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                isTiles ? styles.tileLabel : styles.pillLabel,
                {
                  color: active ? colors['chrome-active-ink'] : colors['text-muted'],
                },
              ]}
            >
              {option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SettingsTextInput({
  value,
  onChangeText,
  placeholder,
  colors,
  mono = false,
}: {
  value: string;
  onChangeText: (next: string) => void;
  placeholder: string;
  colors: Colors;
  mono?: boolean;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors['text-muted']}
      autoCapitalize="none"
      autoCorrect={false}
      style={[
        styles.input,
        {
          borderColor: colors.border,
          backgroundColor: colors['panel-inset-strong'],
          color: colors.text,
          fontFamily: mono ? 'monospace' : undefined,
        },
      ]}
    />
  );
}

export function PrimaryButton({
  title,
  onPress,
  colors,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  colors: Colors;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.primary,
        {
          backgroundColor: colors['chrome-active-bg'],
          opacity: disabled ? 0.4 : 1,
        },
      ]}
    >
      <Text style={[styles.primaryLabel, { color: colors['chrome-active-ink'] }]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function GhostButton({
  title,
  onPress,
  colors,
}: {
  title: string;
  onPress: () => void;
  colors: Colors;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.ghost, { borderColor: colors.border }]}
    >
      <Text style={[styles.ghostLabel, { color: colors['text-muted'] }]}>{title}</Text>
    </Pressable>
  );
}

export function ReadOnlyRow({
  label,
  value,
  colors,
  mono = false,
}: {
  label: string;
  value: string;
  colors: Colors;
  mono?: boolean;
}) {
  return (
    <View style={styles.readRow}>
      <Text style={[styles.readLabel, { color: colors['text-muted'] }]}>{label}</Text>
      <Text
        numberOfLines={1}
        style={[
          styles.readValue,
          { color: colors.text, fontFamily: mono ? 'monospace' : undefined },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

export function StatusLine({
  name,
  detail,
  dot,
  colors,
}: {
  name: string;
  detail: string;
  dot: string;
  colors: Colors;
}) {
  return (
    <View
      style={[styles.status, { backgroundColor: colors['panel-inset-strong'] }]}
    >
      <Text style={[styles.statusName, { color: colors.text }]}>{name}</Text>
      <View style={styles.statusRight}>
        <View style={[styles.dot, { backgroundColor: dot }]} />
        <Text style={[styles.statusDetail, { color: colors['text-muted'] }]}>
          {detail}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  toggleTrack: {
    width: 44,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
  },
  toggleKnob: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  pills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
  },
  pill: {
    flex: 1,
    height: 36,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 10,
  },
  pillLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  tiles: {
    flexDirection: 'row',
    gap: 10,
  },
  tile: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingHorizontal: 8,
  },
  tileLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  primary: {
    height: 36,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    paddingHorizontal: 16,
  },
  primaryLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  ghost: {
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
  },
  ghostLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  readRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 12,
  },
  readLabel: {
    fontSize: 13.5,
  },
  readValue: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '500',
    textAlign: 'right',
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  statusName: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  statusRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusDetail: {
    fontSize: 12,
  },
});
