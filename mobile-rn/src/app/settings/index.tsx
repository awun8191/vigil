/**
 * Settings index screen (`/settings`) — dedicated menu hub.
 * Tapping any row pushes `/settings/[section]` as its own page rather than
 * scrolling a giant monolithic document.
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, X } from 'lucide-react-native';

import { Entrance, HarkCard } from '@/components/ScreenScaffold';
import {
  useAppearanceStore,
  useEffectiveTheme,
} from '@/components/settings/appearanceStore';
import { SectionNav } from '@/components/settings/SectionNav';
import type { SettingsSectionId } from '@/components/settings/SectionNav';
import { initialsForDisplayName } from '@/lib/auth';
import { useSessionStore } from '@/store/session';

function HeaderPill({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: 'back' | 'close';
  onPress: () => void;
}) {
  const { colors } = useEffectiveTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        {
          backgroundColor: colors['chrome-pill-bg'],
          borderColor: colors['chrome-pill-border'],
        },
        pressed ? { opacity: 0.75, transform: [{ scale: 0.94 }] } : null,
      ]}
    >
      {icon === 'back' ? (
        <ChevronLeft size={19} strokeWidth={1.9} color={colors.text} />
      ) : (
        <X size={18} strokeWidth={1.9} color={colors.text} />
      )}
    </Pressable>
  );
}

export default function SettingsIndexScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme, colors } = useEffectiveTheme();
  const setPolarity = useAppearanceStore((state) => state.setPolarity);
  const userDisplayName = useSessionStore((s) => s.userDisplayName);
  const email = useSessionStore((s) => s.email);
  const logout = useSessionStore((s) => s.logout);

  const displayName = userDisplayName || email || 'Vigil Account';
  const initials = initialsForDisplayName(userDisplayName ?? email);

  const openSection = (id: SettingsSectionId) => {
    router.push({ pathname: '/settings/[section]', params: { section: id } });
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/home');
    }
  };

  return (
    <View style={styles.root}>
      {/* Fixed header clear of system status bar */}
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(12, insets.top + 8), paddingBottom: 10 },
        ]}
      >
        <HeaderPill label="Back" icon="back" onPress={handleBack} />
        <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.text }]}>
          Settings
        </Text>
        <HeaderPill
          label="Close settings"
          icon="close"
          onPress={() => router.replace('/home')}
        />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(40, insets.bottom + 24) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <Entrance>
          <HarkCard style={styles.profileCard}>
            <View style={styles.profileRow}>
              <View
                style={[
                  styles.avatar,
                  {
                    backgroundColor: colors['avatar-bg'],
                    borderColor: colors['chrome-control-border'],
                  },
                ]}
              >
                <Text style={[styles.avatarText, { color: colors['avatar-fg'] }]}>
                  {initials}
                </Text>
              </View>
              <View style={styles.profileInfo}>
                <Text numberOfLines={1} style={[styles.profileName, { color: colors.text }]}>
                  {displayName}
                </Text>
                {email && email !== displayName ? (
                  <Text
                    numberOfLines={1}
                    style={[styles.profileEmail, { color: colors['text-muted'] }]}
                  >
                    {email}
                  </Text>
                ) : null}
              </View>
            </View>
          </HarkCard>
        </Entrance>

        <Entrance>
          <SectionNav
            onSelect={openSection}
            colors={colors}
            theme={theme}
            dark={theme === 'dark'}
            onToggleDark={(next) => setPolarity(next ? 'dark' : 'light')}
            onSignOut={() => void logout()}
          />
        </Entrance>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 12,
  },
  pill: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    borderWidth: 1,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 16,
  },
  profileCard: {
    padding: 16,
    borderRadius: 24,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '600',
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  profileName: {
    fontSize: 16,
    fontWeight: '600',
  },
  profileEmail: {
    fontSize: 13,
  },
});
