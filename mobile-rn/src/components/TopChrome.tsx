/**
 * Top chrome — port of `HarkTopChrome` at phone width (390px).
 * Fixed top, three zones: serif brand, centre pill group, search + avatar.
 * Values from docs/mobile-rn-ui-inventory/shell.md §3.2 and home.md §4.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AVATAR_INITIALS, useTheme } from '@/theme/tokens';
import { initialsForDisplayName } from '@/lib/auth';
import { useSessionStore } from '@/store/session';

const TABS = [
  { label: 'Home', href: '/home' },
  { label: 'Chat', href: '/chat' },
  { label: 'Tasks', href: '/tasks' },
] as const;

function PillTab({
  label,
  active,
  onPress,
  reduceMotion,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  reduceMotion: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tab,
        {
          backgroundColor: active ? colors['chrome-active-bg'] : 'transparent',
        },
        pressed && !reduceMotion ? { transform: [{ scale: 0.97 }] } : null,
      ]}
    >
      <Text
        style={[
          styles.tabLabel,
          { color: active ? colors['chrome-active-ink'] : colors['chrome-inactive'] },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function TopChrome() {
  const { colors } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  // Live session identity (auth/me or pair response); 'PU' only when nothing stored.
  const userDisplayName = useSessionStore((s) => s.userDisplayName);
  const avatarInitials = userDisplayName ? initialsForDisplayName(userDisplayName) : AVATAR_INITIALS;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

  // Container padding from home.md §1.2: px-4 at 390, sm:px-6 at >=640,
  // plus the safe-area inset so the avatar never touches the screen edge.
  // Below sm the serif brand is hidden (web: `hidden sm:inline-flex`), which
  // frees the width the pill group and avatar need at 390.
  const compact = width < 640;
  const pad = compact ? 16 : 24;

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: insets.top + (compact ? 16 : 20),
          paddingLeft: insets.left + pad,
          paddingRight: insets.right + pad,
          paddingBottom: compact ? 16 : 20,
          gap: compact ? 8 : 12,
        },
      ]}
    >
      {/* Left: serif brand (Newsreader: `vigil` semibold, `agent` muted) */}
      <View style={styles.side}>
        {compact ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vigil, go to home"
            onPress={() => router.replace('/home')}
            style={styles.brand}
          >
            <Text style={[styles.brandVigil, { color: colors.text, fontFamily: 'Newsreader_500Medium' }]}>
              vigil
            </Text>
            <Text style={[styles.brandAgent, { color: colors['text-muted'], fontFamily: 'Newsreader_400Regular' }]}>
              agent
            </Text>
          </Pressable>
        )}
      </View>

      {/* Center: pill group Home / Chat / Tasks */}
      <View
        accessibilityRole="tablist"
        aria-label="Primary navigation"
        style={[
          styles.pillGroup,
          {
            backgroundColor: colors['chrome-pill-bg'],
            borderColor: colors['chrome-pill-border'],
          },
        ]}
      >
        {TABS.map((tab) => (
          <PillTab
            key={tab.label}
            label={tab.label}
            active={pathname === tab.href}
            onPress={() => router.replace(tab.href)}
            reduceMotion={reduceMotion}
          />
        ))}
      </View>

      {/* Right: search icon button + 42px avatar disc */}
      <View style={styles.right}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search"
          onPress={() => router.replace('/chat')}
          style={({ pressed }) => [
            styles.iconButton,
            {
              backgroundColor: colors['chrome-pill-bg'],
              borderColor: colors['chrome-pill-border'],
            },
            pressed && !reduceMotion ? { transform: [{ scale: 0.95 }] } : null,
          ]}
        >
          <Text style={[styles.iconGlyph, { color: colors['text-muted'] }]}>{'\u2315'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile and settings"
          onPress={() => router.replace('/settings')}
          style={({ pressed }) => [
            styles.avatar,
            {
              backgroundColor: colors['avatar-bg'],
              borderColor: colors['chrome-control-border'],
            },
            pressed && !reduceMotion ? { transform: [{ scale: 0.95 }] } : null,
          ]}
        >
          <Text style={[styles.avatarText, { color: colors['avatar-fg'] }]}>
            {avatarInitials}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  side: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  brandVigil: {
    fontSize: 22,
    fontWeight: '500',
    letterSpacing: -0.44,
    lineHeight: 22,
  },
  brandAgent: {
    fontSize: 21,
    fontStyle: 'italic',
    letterSpacing: -0.42,
    lineHeight: 21,
  },
  pillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    height: 44,
    borderRadius: 9999,
    borderWidth: 1,
    padding: 4,
  },
  tab: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    paddingHorizontal: 14,
  },
  tabLabel: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  right: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  iconButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9999,
    borderWidth: 1,
  },
  iconGlyph: {
    fontSize: 18,
    lineHeight: 20,
  },
  avatar: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    borderWidth: 1,
  },
  avatarText: {
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: 0.25,
  },
});

