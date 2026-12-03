/**
 * Top chrome — floating navigation bar with subtle top scrim so scrolled
 * chat/task content never clashes with the Home / Chat / Tasks pill.
 * Search button removed per design parity; Vigil logo mark sits on the left
 * and avatar/settings button on the right.
 */
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { VigilLogo } from '@/components/VigilLogo';
import { initialsForDisplayName } from '@/lib/auth';
import { useSessionStore } from '@/store/session';
import { useTheme } from '@/theme/tokens';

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
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tab,
        {
          backgroundColor: active ? colors['chrome-active-bg'] : 'transparent',
        },
        pressed && !reduceMotion ? { transform: [{ scale: 0.96 }] } : null,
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
  const { theme, colors } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);
  const userDisplayName = useSessionStore((s) => s.userDisplayName);
  const email = useSessionStore((s) => s.email);
  const avatarInitials = initialsForDisplayName(userDisplayName ?? email);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  const compact = width < 640;
  const pad = compact ? 16 : 24;
  const scrimColors: readonly [string, string, string] =
    theme === 'dark'
      ? ['rgba(26, 34, 52, 0.92)', 'rgba(26, 34, 52, 0.65)', 'rgba(26, 34, 52, 0)']
      : ['rgba(125, 160, 198, 0.88)', 'rgba(145, 178, 212, 0.55)', 'rgba(155, 184, 216, 0)'];

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <LinearGradient
        colors={scrimColors}
        locations={[0, 0.68, 1]}
        style={[styles.scrim, { height: insets.top + 84 }]}
        pointerEvents="none"
      />
      <View
        style={[
          styles.root,
          {
            paddingTop: insets.top + (compact ? 10 : 16),
            paddingLeft: insets.left + pad,
            paddingRight: insets.right + pad,
            paddingBottom: 12,
          },
        ]}
        pointerEvents="box-none"
      >
        {/* Left: Vigil logo mark (plus serif wordmark on wide screens) */}
        <View style={styles.side}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vigil, go to home"
            onPress={() => router.replace('/home')}
            style={({ pressed }) => [
              styles.brand,
              pressed && !reduceMotion ? { opacity: 0.78 } : null,
            ]}
          >
            <VigilLogo size={compact ? 34 : 28} />
            {compact ? null : (
              <View style={styles.wordmark}>
                <Text style={[styles.brandVigil, { color: colors.text, fontFamily: 'Newsreader_500Medium' }]}>
                  vigil
                </Text>
                <Text style={[styles.brandAgent, { color: colors['text-muted'], fontFamily: 'Newsreader_400Regular' }]}>
                  agent
                </Text>
              </View>
            )}
          </Pressable>
        </View>

        {/* Center: opaque-tinted pill group Home / Chat / Tasks */}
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

        {/* Right: Avatar → Settings */}
        <View style={styles.right}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile and settings"
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [
              styles.avatar,
              {
                backgroundColor: colors['avatar-bg'],
                borderColor: colors['chrome-control-border'],
              },
              pressed && !reduceMotion ? { transform: [{ scale: 0.94 }] } : null,
            ]}
          >
            <Text style={[styles.avatarText, { color: colors['avatar-fg'] }]}>
              {avatarInitials}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  side: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  wordmark: {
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
    height: 44,
    borderRadius: 9999,
    borderWidth: 1,
    padding: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 6,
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
    fontWeight: '600',
  },
  right: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  avatar: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 4,
  },
  avatarText: {
    fontSize: 12.5,
    fontWeight: '600',
    letterSpacing: 0.25,
  },
});
