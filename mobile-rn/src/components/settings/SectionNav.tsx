/**
 * Settings section navigation — port of `SettingsNavRow` groups (§1.3).
 *
 * Order: System Preferences (active, trailing 6px dot), Usage & Runtime,
 * Agents, Memory & Identity, Connectors & MCP, Skills, Approvals & Sandbox,
 * plus the static Dark Appearance toggle row. Icons are lucide-react-native;
 * inactive rows trail a chevron.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Bot,
  Brain,
  ChevronRight,
  Gauge,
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
  Icon: LucideIcon;
};

export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'appearance', label: 'System Preferences', Icon: SlidersHorizontal },
  { id: 'usage', label: 'Usage & Runtime', Icon: Gauge },
  { id: 'agents', label: 'Agents', Icon: Bot },
  { id: 'memory', label: 'Memory & Identity', Icon: Brain },
  { id: 'connectors', label: 'Connectors & MCP', Icon: Plug },
  { id: 'skills', label: 'Skills', Icon: Wrench },
  { id: 'security', label: 'Approvals & Sandbox', Icon: ShieldCheck },
] as const;

/** Group card membership, in order (§1.3): [appearance, usage], agents quartet, [security]. */
const NAV_GROUPS: readonly (readonly number[])[] = [
  [0, 1],
  [2, 3, 4, 5],
  [6],
] as const;

function NavRow({
  label,
  Icon,
  active,
  colors,
  onPress,
}: {
  label: string;
  Icon: LucideIcon;
  active: boolean;
  colors: ThemeTokens;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.row}
    >
      <Icon
        size={17}
        strokeWidth={1.65}
        color={active ? colors.text : colors['text-secondary']}
      />
      <Text
        numberOfLines={1}
        style={[
          styles.rowLabel,
          { color: active ? colors.text : colors['text-secondary'] },
        ]}
      >
        {label}
      </Text>
      {active ? (
        <View style={[styles.activeDot, { backgroundColor: colors.text }]} />
      ) : (
        <ChevronRight size={15} strokeWidth={1.8} color={colors['text-muted']} />
      )}
    </Pressable>
  );
}

export function SectionNav({
  active,
  onSelect,
  colors,
  theme,
  dark,
  onToggleDark,
}: {
  active: SettingsSectionId;
  onSelect: (id: SettingsSectionId) => void;
  colors: ThemeTokens;
  theme: ThemeName;
  dark: boolean;
  onToggleDark: (next: boolean) => void;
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
                <NavRow
                  label={item.label}
                  Icon={item.Icon}
                  active={item.id === active}
                  colors={colors}
                  onPress={() => onSelect(item.id)}
                />
              </View>
            );
          })}
          {groupIndex === NAV_GROUPS.length - 1 ? (
            <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
              <View style={styles.row}>
                <Moon size={17} strokeWidth={1.65} color={colors['text-secondary']} />
                <Text
                  style={[styles.rowLabel, { color: colors['text-secondary'] }]}
                >
                  Dark Appearance
                </Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  groups: {
    gap: 14,
  },
  groupCard: {
    borderWidth: 1,
    borderRadius: 26,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 48,
    borderRadius: 16,
    paddingHorizontal: 8,
  },
  rowLabel: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '500',
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
