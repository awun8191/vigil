/**
 * Settings section menu — grouped navigation cards where each item navigates
 * to its dedicated screen (`/settings/[section]`), plus the Dark Appearance
 * toggle and Sign Out action.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Bot,
  Brain,
  ChevronRight,
  Gauge,
  LogOut,
  Moon,
  Plug,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';

import type { ThemeName, ThemeTokens } from '@/theme/tokens';
import { ToggleSwitch } from '@/components/settings/controls';

export type SettingsSectionId =
  | 'appearance'
  | 'usage'
  | 'agents'
  | 'memory'
  | 'connectors'
  | 'skills'
  | 'security';

export type NavItem = {
  id: SettingsSectionId;
  label: string;
  subtitle: string;
  Icon: LucideIcon;
};

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'appearance',
    label: 'System Preferences',
    subtitle: 'Theme, profile & notifications',
    Icon: SlidersHorizontal,
  },
  {
    id: 'usage',
    label: 'AI Model & Spend',
    subtitle: 'Active model, providers & limits',
    Icon: Gauge,
  },
  {
    id: 'agents',
    label: 'Agents',
    subtitle: 'Reasoning depth, loops & TTLs',
    Icon: Bot,
  },
  {
    id: 'memory',
    label: 'Memory & Identity',
    subtitle: 'SOUL.md, USER.md, MEMORY.md & search',
    Icon: Brain,
  },
  {
    id: 'connectors',
    label: 'Connectors & Browser',
    subtitle: 'Linked accounts, MCP & browser driver',
    Icon: Plug,
  },
  {
    id: 'skills',
    label: 'Skills',
    subtitle: 'Enable, search & install skills',
    Icon: Wrench,
  },
  {
    id: 'security',
    label: 'Approvals & Sandbox',
    subtitle: 'Network isolation, device & vault keys',
    Icon: ShieldCheck,
  },
] as const;

const NAV_GROUPS: readonly (readonly number[])[] = [
  [0, 1],
  [2, 3, 4, 5],
  [6],
] as const;

function NavRow({
  item,
  colors,
  onPress,
}: {
  item: NavItem;
  colors: ThemeTokens;
  onPress: () => void;
}) {
  const { Icon } = item;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={item.label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? { opacity: 0.7 } : null]}
    >
      <View style={[styles.iconWrap, { backgroundColor: colors['panel-inset-strong'] }]}>
        <Icon size={17} strokeWidth={1.7} color={colors.text} />
      </View>
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowLabel, { color: colors.text }]}>
          {item.label}
        </Text>
        <Text numberOfLines={1} style={[styles.rowSub, { color: colors['text-muted'] }]}>
          {item.subtitle}
        </Text>
      </View>
      <ChevronRight size={16} strokeWidth={1.8} color={colors['text-muted']} />
    </Pressable>
  );
}

export function SectionNav({
  onSelect,
  colors,
  theme,
  dark,
  onToggleDark,
  onSignOut,
}: {
  onSelect: (id: SettingsSectionId) => void;
  colors: ThemeTokens;
  theme: ThemeName;
  dark: boolean;
  onToggleDark: (next: boolean) => void;
  onSignOut?: () => void;
}) {
  return (
    <View style={styles.groups}>
      {NAV_GROUPS.map((group, groupIndex) => (
        <View
          key={groupIndex}
          style={[
            styles.groupCard,
            {
              backgroundColor: colors['hark-card-bg'],
              borderColor: colors['hark-card-border'],
            },
          ]}
        >
          {group.map((itemIndex, rowIndex) => {
            const item = NAV_ITEMS[itemIndex];
            return (
              <View
                key={item.id}
                style={
                  rowIndex > 0
                    ? { borderTopWidth: 1, borderTopColor: colors.border }
                    : null
                }
              >
                <NavRow item={item} colors={colors} onPress={() => onSelect(item.id)} />
              </View>
            );
          })}
          {groupIndex === NAV_GROUPS.length - 1 ? (
            <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
              <View style={styles.row}>
                <View style={[styles.iconWrap, { backgroundColor: colors['panel-inset-strong'] }]}>
                  <Moon size={17} strokeWidth={1.7} color={colors.text} />
                </View>
                <View style={styles.rowText}>
                  <Text style={[styles.rowLabel, { color: colors.text }]}>
                    Dark Appearance
                  </Text>
                  <Text style={[styles.rowSub, { color: colors['text-muted'] }]}>
                    {dark ? 'Dusk Slate' : 'Day Sky'}
                  </Text>
                </View>
                <ToggleSwitch
                  label="Dark Appearance"
                  value={dark}
                  onValueChange={onToggleDark}
                  colors={colors}
                  theme={theme}
                />
              </View>
            </View>
          ) : null}
        </View>
      ))}

      {onSignOut ? (
        <View
          style={[
            styles.groupCard,
            {
              backgroundColor: colors['hark-card-bg'],
              borderColor: colors['hark-card-border'],
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={onSignOut}
            style={({ pressed }) => [styles.row, pressed ? { opacity: 0.7 } : null]}
          >
            <View
              style={[
                styles.iconWrap,
                { backgroundColor: 'rgba(229, 83, 45, 0.14)' },
              ]}
            >
              <LogOut size={17} strokeWidth={1.75} color={colors['signal-vermilion']} />
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.rowLabel, { color: colors['signal-vermilion'] }]}>
                Sign out
              </Text>
            </View>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  groups: {
    gap: 14,
  },
  groupCard: {
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  iconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowLabel: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
  },
});
