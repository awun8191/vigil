/** Left group: Your panels, Today stats, Memory & Compaction (home.md §2.1–2.4). */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight, Plus } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import type { MemoryTileFixture, PanelFixture, StatFixture } from './fixtures';
import { CardEntrance } from './motion';
import { ChromePill, HomeCard } from './surfaces';

export type PanelsStatus = 'loading' | 'error' | 'ready';

export interface PanelsGroupProps {
  panels: PanelFixture[];
  panelsStatus: PanelsStatus;
  panelsError?: string | null;
  onRetryPanels?: () => void;
  stats: StatFixture[];
  memoryMeta: string;
  memoryTiles: MemoryTileFixture[];
}

function SectionLabel({ label, action }: { label: string; action?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={styles.sectionRow}>
      <Text style={[styles.sectionLabel, { color: colors['text-muted'] }]}>{label}</Text>
      {action}
    </View>
  );
}

function CardHeader({ title, meta }: { title: string; meta?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.cardHeader}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>{title}</Text>
      {meta ? <Text style={[styles.cardMeta, { color: colors['text-muted'] }]}>{meta}</Text> : null}
    </View>
  );
}

export function PanelsGroup({
  panels,
  panelsStatus,
  panelsError,
  onRetryPanels,
  stats,
  memoryMeta,
  memoryTiles,
}: PanelsGroupProps) {
  const { colors } = useTheme();
  const router = useRouter();
  const totalOpen = stats.reduce((sum, s) => sum + (Number.parseInt(s.value, 10) || 0), 0);

  return (
    <View style={styles.group}>
      <SectionLabel
        label="Panels"
        action={
          <ChromePill
            accessibilityLabel="Create a new panel"
            onPress={() => router.replace('/chat')}
            style={styles.createPill}
          >
            <View style={styles.createRow}>
              <Plus size={13} strokeWidth={1.75} color={colors.text} />
              <Text style={[styles.createLabel, { color: colors.text }]}>Create a new panel</Text>
            </View>
          </ChromePill>
        }
      />

      <CardEntrance index={0}>
        <HomeCard>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Your panels</Text>
            <View style={[styles.dot, { backgroundColor: colors.text }]} />
          </View>
          {panelsStatus === 'loading' ? (
            <View style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.tileDetail, { color: colors['text-muted'] }]}>
                Loading panels...
              </Text>
            </View>
          ) : panelsStatus === 'error' ? (
            <View style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.tileDetail, { color: colors['text-muted'] }]}>
                Panels are unavailable right now.{panelsError ? ` ${panelsError}` : ''}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading panels"
                onPress={onRetryPanels}
              >
                <Text style={[styles.retry, { color: colors.text }]}>Retry</Text>
              </Pressable>
            </View>
          ) : panels.length === 0 ? (
            <View style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.tileDetail, { color: colors['text-muted'] }]}>
                No panels yet. Ask Vigil to track something from chat.
              </Text>
            </View>
          ) : (
            panels.map((panel) => (
              <View
                key={panel.id}
                style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}
              >
                <Text style={[styles.tileTitle, { color: colors.text }]}>{panel.title}</Text>
                <Text style={[styles.tileDetail, { color: colors['text-muted'] }]}>
                  {panel.detail}
                </Text>
              </View>
            ))
          )}
        </HomeCard>
      </CardEntrance>

      <CardEntrance index={1}>
        <HomeCard>
          <View style={styles.cardHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Today</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Tasks"
              onPress={() => router.replace('/tasks')}
              style={({ pressed }) => (pressed ? { opacity: 0.7 } : null)}
            >
              <Text style={[styles.cardAction, { color: colors.text }]}>Open Tasks</Text>
            </Pressable>
          </View>
          <View style={styles.stats}>
            {stats.map((stat) => (
              <Pressable
                key={stat.label}
                accessibilityRole="button"
                accessibilityLabel={stat.label}
                onPress={() => router.replace('/tasks')}
                style={({ pressed }) => [
                  styles.stat,
                  { backgroundColor: colors['panel-inset-strong'] },
                  pressed ? { opacity: 0.8 } : null,
                ]}
              >
                <View style={styles.statRow}>
                  <Text style={[styles.statLabel, { color: colors['text-muted'] }]}>
                    {stat.label}
                  </Text>
                  <ChevronRight size={13} strokeWidth={1.75} color={colors['text-muted']} />
                </View>
                <Text style={[styles.statValue, { color: colors.text }]}>{stat.value}</Text>
                <Text style={[styles.statCaption, { color: colors['text-muted'] }]}>
                  {stat.caption}
                </Text>
              </Pressable>
            ))}
          </View>
          {totalOpen === 0 ? (
            <Text style={[styles.empty, { color: colors['text-muted'] }]}>
              No open tasks in your personal queue right now.
            </Text>
          ) : null}
        </HomeCard>
      </CardEntrance>

      <CardEntrance index={2}>
        <HomeCard>
          <CardHeader title="Memory & Compaction" meta={memoryMeta} />
          <View style={styles.stats}>
            {memoryTiles.map((tile) => (
              <View
                key={tile.kicker}
                style={[styles.tile, { backgroundColor: colors['panel-inset-strong'] }]}
              >
                <Text style={[styles.statLabel, { color: colors['text-muted'] }]}>
                  {tile.kicker}
                </Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{tile.value}</Text>
                <Text style={[styles.statCaption, { color: colors['text-muted'] }]}>
                  {tile.caption}
                </Text>
              </View>
            ))}
          </View>
          <View style={[styles.footer, { borderColor: colors.border }]}>
            <Text style={[styles.footerText, { color: colors['text-muted'] }]}>
              Embedder: bge-small-en-v1.5
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Inspect Memory"
              onPress={() => router.push('/settings/memory')}
              style={({ pressed }) => (pressed ? { opacity: 0.7 } : null)}
            >
              <Text style={[styles.cardAction, { color: colors.text }]}>Inspect Memory</Text>
            </Pressable>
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
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 0.92,
  },
  createPill: {
    height: 32,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  createLabel: {
    fontSize: 12,
    fontWeight: '500',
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
  cardAction: {
    fontSize: 12.5,
    fontWeight: '500',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tile: {
    borderRadius: 16,
    padding: 16,
    marginTop: 10,
  },
  tileTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: -0.14,
  },
  tileDetail: {
    marginTop: 4,
    fontSize: 12,
  },
  retry: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '500',
  },
  stats: {
    gap: 12,
    marginTop: 16,
  },
  stat: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statLabel: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  statValue: {
    marginTop: 10,
    fontSize: 24,
    fontWeight: '600',
    letterSpacing: -0.48,
    lineHeight: 24,
  },
  statCaption: {
    marginTop: 8,
    fontSize: 11.5,
  },
  empty: {
    marginTop: 14,
    fontSize: 12.5,
  },
  footer: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 14,
  },
  footerText: {
    fontSize: 12,
  },
});
