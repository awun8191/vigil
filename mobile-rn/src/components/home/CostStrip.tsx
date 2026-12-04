/**
 * Cost strip: one honest spend line, details behind a tap. Backend caps stay
 * as guardrails (a trip hard-fails the run); this is display minimalism only.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronDown } from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import { HomeCard } from './surfaces';

export function CostStrip({
  model,
  usageLabel,
  usagePct,
  lastCall,
  compactLeft,
  spendKicker,
  spendValue,
  spendRatio,
  runLimits,
}: {
  model: string;
  usageLabel: string;
  usagePct: number;
  lastCall: string;
  compactLeft: string;
  spendKicker: string;
  spendValue: string;
  /** Spent over monthly cap (0-1+) when the spend endpoint resolves, else null. */
  spendRatio: number | null;
  runLimits: string;
}) {
  const { theme, colors } = useTheme();
  const [open, setOpen] = useState(false);
  const track = theme === 'dark' ? 'rgba(245, 247, 250, 0.10)' : 'rgba(20, 21, 23, 0.10)';
  const nearCap = spendRatio !== null && spendRatio >= 0.8;

  return (
    <HomeCard>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${spendKicker}: ${spendValue}${nearCap ? ', near cap' : ''}. ${open ? 'Collapse' : 'Expand'} cost and context details.`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={({ pressed }) => [styles.line, pressed ? { opacity: 0.75 } : null]}
      >
        <Text style={[styles.lineText, { color: colors.text }]} numberOfLines={1}>
          {spendKicker} {spendValue}
          {nearCap ? (
            <Text style={{ color: colors['signal-amber'] }}> · Near cap</Text>
          ) : null}
        </Text>
        <ChevronDown
          size={14}
          strokeWidth={1.75}
          color={colors['text-muted']}
          style={open ? { transform: [{ rotate: '180deg' }] } : undefined}
        />
      </Pressable>

      {open ? (
        <View>
          <View style={styles.detailHead}>
            <Text style={[styles.meta, { color: colors['text-muted'] }]} numberOfLines={1}>
              {model}
            </Text>
          </View>
          <View style={styles.bigRow}>
            <Text
              style={[styles.bigValue, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}
            >
              {usageLabel}
            </Text>
          </View>
          <View style={[styles.bar, { backgroundColor: track }]}>
            <View
              style={[styles.barFill, { backgroundColor: colors.text, width: `${usagePct}%` }]}
            />
          </View>
          <View style={styles.grid}>
            <View style={[styles.cell, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.kicker, { color: colors['text-muted'] }]}>Last call</Text>
              <Text style={[styles.value, { color: colors.text }]} numberOfLines={2}>
                {lastCall}
              </Text>
            </View>
            <View style={[styles.cell, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.kicker, { color: colors['text-muted'] }]}>Compaction</Text>
              <Text style={[styles.value, { color: colors.text }]} numberOfLines={2}>
                {compactLeft}
              </Text>
            </View>
            <View style={[styles.cell, { backgroundColor: colors['panel-inset-strong'] }]}>
              <Text style={[styles.kicker, { color: colors['text-muted'] }]}>Run limits</Text>
              <Text style={[styles.value, { color: colors.text }]} numberOfLines={1}>
                {runLimits}
              </Text>
            </View>
          </View>
        </View>
      ) : null}
    </HomeCard>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 28,
  },
  lineText: {
    flexShrink: 1,
    fontSize: 13.5,
    fontWeight: '600',
    letterSpacing: -0.14,
  },
  detailHead: {
    marginTop: 12,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  meta: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'right',
  },
  bigRow: {
    marginTop: 8,
  },
  bigValue: {
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.44,
  },
  bar: {
    marginTop: 12,
    height: 6,
    width: '100%',
    borderRadius: 9999,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 9999,
  },
  grid: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  cell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '47%',
    minWidth: 140,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  kicker: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  value: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '600',
  },
});
