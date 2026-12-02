/** Mobile-only view switcher: Panels | Usage & Runtime (home.md §1.5). */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Check, ChevronDown } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import type { HomeView } from './fixtures';

const OPTIONS: { value: HomeView; label: string }[] = [
  { value: 'panels', label: 'Panels' },
  { value: 'usage', label: 'Usage & Runtime' },
];

export function ViewSwitcher({
  value,
  onChange,
}: {
  value: HomeView;
  onChange: (view: HomeView) => void;
}) {
  const { theme, colors } = useTheme();
  const [open, setOpen] = useState(false);
  const active = OPTIONS.find((o) => o.value === value) ?? OPTIONS[0];

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Home view"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={[
          styles.trigger,
          { backgroundColor: colors['chrome-pill-bg'], borderColor: colors['chrome-pill-border'] },
        ]}
      >
        <BlurView intensity={24} tint={theme === 'dark' ? 'dark' : 'light'} style={styles.blur} />
        <Text style={[styles.triggerLabel, { color: colors.text }]}>{active.label}</Text>
        <ChevronDown
          size={15}
          strokeWidth={1.75}
          color={colors.text}
          style={open ? styles.chevronOpen : styles.chevron}
        />
      </Pressable>
      {open ? (
        <View
          accessibilityRole="menu"
          accessibilityLabel="Home view"
          style={[
            styles.menu,
            {
              backgroundColor: colors['surface-solid'],
              borderColor: colors['hark-card-border'],
            },
          ]}
        >
          {OPTIONS.map((option) => (
            <Pressable
              key={option.value}
              accessibilityRole="menuitem"
              onPress={() => {
                onChange(option.value);
                setOpen(false);
              }}
              style={[
                styles.option,
                option.value === value
                  ? { backgroundColor: colors['panel-inset-strong'] }
                  : undefined,
              ]}
            >
              <Text style={[styles.optionLabel, { color: colors.text }]}>{option.label}</Text>
              {option.value === value ? (
                <Check size={14} strokeWidth={2} color={colors.text} />
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'relative',
    // Own stacking context so the open menu floats above the section cards
    // below instead of sliding under them. Spacing is owned by the
    // switcher row in home.tsx.
    zIndex: 10,
  },
  trigger: {
    height: 40,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  blur: {
    ...StyleSheet.absoluteFill,
    borderRadius: 9999,
  },
  triggerLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  chevron: {
    width: 15,
    height: 15,
    flexShrink: 0,
  },
  chevronOpen: {
    width: 15,
    height: 15,
    flexShrink: 0,
    transform: [{ rotate: '180deg' }],
  },
  menu: {
    position: 'absolute',
    left: 0,
    top: '100%',
    width: 224,
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 18,
    padding: 6,
    zIndex: 30,
    shadowColor: '#091424',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.16,
    shadowRadius: 40,
    elevation: 8,
  },
  option: {
    height: 40,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  optionLabel: {
    fontSize: 13.5,
    fontWeight: '500',
  },
});
