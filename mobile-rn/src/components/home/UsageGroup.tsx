/** Right group: Usage & Model Spend, Provider Context, Active Configs (§2.5–2.7). */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import type { ConfigRowFixture, ProviderTileFixture } from './fixtures';
import { CardEntrance } from './motion';
import { HomeCard } from './surfaces';

export interface UsageSummary {
  spent: string;
  capSuffix: string;
  progressPct: number;
  monthlyCap: string;
  runLimits: string;
}

export interface ProviderSummary {
  model: string;
  used: string;
  limitSuffix: string;
  progressPct: number;
  tiles: ProviderTileFixture[];
  compactLeft: string;
  lastCall: string;
}

export interface UsageGroupProps {
  usage: UsageSummary;
  provider: ProviderSummary;
  configs: ConfigRowFixture[];
}

function ConfigDot({ kind }: { kind: NonNullable<ConfigRowFixture['dot']> }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.dot,
        {
          backgroundColor:
            kind === 'emerald'
              ? colors['signal-emerald']
              : kind === 'amber'
                ? colors['signal-amber']
                : colors['text-muted'],
        },
      ]}
    />
  );
}

function routeForConfig(label: string): '/settings/usage' | '/settings/agents' | '/settings/security' | '/settings/connectors' | '/settings' {
  switch (label) {
    case 'Reasoning Model':
      return '/settings/usage';
    case 'Loop Limits':
    case 'Task TTLs':
      return '/settings/agents';
    case 'Sandbox Memory':
    case 'Sandbox Internet':
      return '/settings/security';
    case 'Browser Driver':
    case 'MCP Connectors':
      return '/settings/connectors';
    default:
      return '/settings';
  }
}

function ConfigRow({ row, last }: { row: ConfigRowFixture; last: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const content = (
    <>
      <Text style={[styles.configLabel, { color: colors['text-muted'] }]}>{row.label}</Text>
      <View style={styles.configValue}>
        {row.dot ? <ConfigDot kind={row.dot} /> : null}
        <Text style={[styles.configText, { color: colors.text }]} numberOfLines={1}>
          {row.value}
        </Text>
        {row.navigable ? (
          <ChevronRight size={13} strokeWidth={1.75} color={colors['text-muted']} />
        ) : null}
      </View>
    </>
  );
  if (row.navigable) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${row.label}: ${row.value}`}
        onPress={() => router.push(routeForConfig(row.label))}
        style={({ pressed }) => [
          styles.configRow,
          !last ? { borderColor: colors.border, borderBottomWidth: 1 } : undefined,
          pressed ? { opacity: 0.7 } : null,
        ]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View
      style={[
        styles.configRow,
        !last ? { borderColor: colors.border, borderBottomWidth: 1 } : undefined,
      ]}
    >
      {content}
    </View>
  );
}

export function UsageGroup({ usage, provider, configs }: UsageGroupProps) {
  const { theme, colors } = useTheme();
  const router = useRouter();
  const track = theme === 'dark' ? 'rgba(245, 247, 250, 0.10)' : 'rgba(20, 21, 23, 0.10)';

  return (
    <View style={styles.group}>
      <CardEntrance index={0}>
        <HomeCard>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Usage & Model Spend</Text>
            <Text style={[styles.cardMeta, { color: colors['text-muted'] }]}>Run Budget</Text>
          </View>
          <View style={styles.bigRow}>
            <Text
              style={[styles.bigValue, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
            >
              {usage.spent}
            </Text>
            <Text style={[styles.bigSuffix, { color: colors['text-muted'] }]}>
              {usage.capSuffix}
            </Text>
          </View>
          <View style={[styles.bar, { backgroundColor: track }]}>
            <View
              style={[
                styles.barFill,
                { backgroundColor: colors['signal-vermilion'], width: `${usage.progressPct}%` },
              ]}
            />
          </View>
          <View style={styles.twoCol}>
            <View style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.tileKicker, { color: colors['text-muted'] }]}>Monthly Cap</Text>
              <Text style={[styles.tileValue14, { color: colors.text }]}>{usage.monthlyCap}</Text>
            </View>
            <View style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.tileKicker, { color: colors['text-muted'] }]}>Run Limits</Text>
              <Text style={[styles.tileValue14, { color: colors.text }]}>{usage.runLimits}</Text>
            </View>
          </View>
        </HomeCard>
      </CardEntrance>

      <CardEntrance index={1}>
        <HomeCard>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Provider Context</Text>
            <Text style={[styles.cardMeta, { color: colors['text-muted'] }]}>{provider.model}</Text>
          </View>
          <View style={styles.bigRow}>
            <Text
              style={[styles.bigValue, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
            >
              {provider.used}
            </Text>
            <Text style={[styles.bigSuffix, { color: colors['text-muted'] }]}>
              {provider.limitSuffix}
            </Text>
          </View>
          <View style={[styles.bar, { backgroundColor: track }]}>
            <View
              style={[
                styles.barFill,
                { backgroundColor: colors.text, width: `${provider.progressPct}%` },
              ]}
            />
          </View>
          <View style={styles.threeCol}>
            {provider.tiles.map((tile) => (
              <View
                key={tile.kicker}
                style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}
              >
                <Text style={[styles.tileKicker, { color: colors['text-muted'] }]}>
                  {tile.kicker}
                </Text>
                <Text style={[styles.tileValue14, { color: colors.text }]}>{tile.value}</Text>
                <Text style={[styles.tileCaption, { color: colors['text-muted'] }]}>
                  {tile.caption}
                </Text>
              </View>
            ))}
          </View>
          <View style={[styles.footer, { borderColor: colors.border }]}>
            <Text style={[styles.footerText, { color: colors['text-muted'] }]}>
              {provider.compactLeft}
            </Text>
            <Text style={[styles.footerText, { color: colors['text-muted'] }]}>
              {provider.lastCall}
            </Text>
          </View>
        </HomeCard>
      </CardEntrance>

      <CardEntrance index={2}>
        <HomeCard>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Active Configs</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Configure settings"
              onPress={() => router.push('/settings')}
              style={({ pressed }) => (pressed ? { opacity: 0.7 } : null)}
            >
              <Text style={[styles.cardMeta, { color: colors['text-muted'] }]}>Configure</Text>
            </Pressable>
          </View>
          <View style={styles.configList}>
            {configs.map((row, i) => (
              <ConfigRow key={row.label} row={row} last={i === configs.length - 1} />
            ))}
          </View>
        </HomeCard>
      </CardEntrance>
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.24,
  },
  cardMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  bigRow: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  bigValue: {
    fontSize: 38,
    lineHeight: 38,
    letterSpacing: -0.76,
  },
  bigSuffix: {
    fontSize: 13,
    fontWeight: '500',
  },
  bar: {
    marginTop: 16,
    height: 6,
    width: '100%',
    borderRadius: 9999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 9999,
  },
  twoCol: {
    marginTop: 16,
    flexDirection: 'row',
    gap: 10,
  },
  threeCol: {
    marginTop: 16,
    gap: 10,
  },
  tile: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  tileKicker: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  tileValue14: {
    marginTop: 6,
    fontSize: 14,
    fontWeight: '600',
  },
  tileCaption: {
    marginTop: 4,
    fontSize: 11,
  },
  footer: {
    marginTop: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderTopWidth: 1,
    paddingTop: 14,
  },
  footerText: {
    fontSize: 12,
  },
  configList: {
    marginTop: 12,
  },
  configRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
  },
  configLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  configValue: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  configText: {
    fontSize: 13,
    fontWeight: '500',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
