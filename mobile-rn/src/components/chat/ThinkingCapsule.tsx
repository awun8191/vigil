/**
 * ThinkingCapsule: compact, self-sizing status pill with smooth typing dots
 * (while active) or check mark (when completed), plus an optional expandable
 * timeline of reasoning and tool steps.
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  Check,
  ChevronDown,
  Globe,
  RotateCw,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react-native';

import { ThinkingDots } from './ThinkingDots';
import type { CapsuleStep } from './fixtures';
import type { ThemeTokens } from '@/theme/tokens';

function StepMark({ state, colors }: { state: CapsuleStep['state']; colors: ThemeTokens }) {
  if (state === 'running') {
    return <RotateCw size={12} strokeWidth={2} color={colors['text-muted']} />;
  }
  if (state === 'pending') {
    return <View style={[styles.pendingDot, { backgroundColor: colors['text-muted'] }]} />;
  }
  if (state === 'error') {
    return (
      <View style={styles.errorPill}>
        <XCircle size={11} strokeWidth={2} color="#141517" />
        <Text style={styles.errorText}>failed</Text>
      </View>
    );
  }
  return <Check size={13} strokeWidth={2} color={colors['text-muted']} />;
}

function NodeIcon({ kind, colors }: { kind: CapsuleStep['kind']; colors: ThemeTokens }) {
  if (kind === 'bash') {
    return <Terminal size={11} strokeWidth={1.75} color={colors['text-muted']} />;
  }
  if (kind === 'web') {
    return <Globe size={11} strokeWidth={1.75} color={colors['text-muted']} />;
  }
  return <ThinkingDots color={colors.text} />;
}

function ToolCard({
  step,
  colors,
}: {
  step: CapsuleStep;
  colors: ThemeTokens;
}) {
  const [open, setOpen] = useState(false);
  const expandable = step.kind !== 'thought' && Boolean(step.detail ?? step.output);

  return (
    <View
      style={[
        styles.toolCard,
        { backgroundColor: colors['panel-bg'], borderColor: colors['panel-border'] },
      ]}
    >
      {step.kind === 'thought' ? (
        <View style={styles.thoughtBody}>
          <Text style={[styles.thoughtText, { color: colors['text-secondary'] }]}>
            {step.title}
          </Text>
        </View>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => expandable && setOpen((v) => !v)}
            style={styles.cardHeader}
          >
            {step.kind === 'bash' ? (
              <Text style={styles.cardDollar} numberOfLines={1}>
                $
              </Text>
            ) : null}
            <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={1}>
              {step.title}
            </Text>
            {expandable ? (
              <ChevronDown
                size={13}
                strokeWidth={1.5}
                color={colors['text-muted']}
                style={open ? { transform: [{ rotate: '180deg' }] } : undefined}
              />
            ) : null}
          </Pressable>
          {open && (step.detail ?? step.output) ? (
            <View style={[styles.cardDrawer, { borderTopColor: colors.border }]}>
              {step.detail ? (
                <View>
                  <Text style={[styles.sectionLabel, { color: colors['text-muted'] }]}>
                    {step.kind === 'bash' ? 'Command' : 'Query'}
                  </Text>
                  <View style={[styles.monoBlock, { backgroundColor: colors['panel-inset-strong'] }]}>
                    <Text style={[styles.monoText, { color: colors.text }]}>
                      {step.detail}
                    </Text>
                  </View>
                </View>
              ) : null}
              {step.output ? (
                <View>
                  <Text style={[styles.sectionLabel, { color: colors['text-muted'] }]}>
                    Output
                  </Text>
                  <View style={[styles.monoBlock, { backgroundColor: colors['panel-inset-strong'] }]}>
                    <Text style={[styles.monoText, { color: colors['text-muted'] }]}>
                      {step.output}
                    </Text>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

export function ThinkingCapsule({
  steps,
  colors,
  summary,
  active = false,
  defaultOpen = false,
  progressKey,
}: {
  steps: CapsuleStep[];
  colors: ThemeTokens;
  summary: string;
  /** True while the run is actively thinking/streaming. */
  active?: boolean;
  defaultOpen?: boolean;
  /**
   * Opaque progress marker (e.g. streamed length plus step count). While
   * active, the capsule watches it: no change for 2.5s shows a
   * reconnecting note instead of going blank, with elapsed run time.
   */
  progressKey?: string | number;
}) {
  const hasSteps = steps.length > 0;
  const [open, setOpen] = useState(defaultOpen && hasSteps);
  const [reduced, setReduced] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stalled, setStalled] = useState(false);
  const activeSinceRef = useRef<number | null>(null);
  const lastKeyRef = useRef<string | number | null>(null);
  const lastProgressAtRef = useRef<number | null>(null);
  const fade = useSharedValue(defaultOpen && hasSteps ? 1 : 0);

  // The capsule mounts fresh for each run (parent renders it only while a
  // run is active), so the clock starts at mount and resets on its own.
  // This effect only writes refs; the ticking interval below owns state.
  useEffect(() => {
    if (!active) return;
    const now = Date.now();
    if (activeSinceRef.current === null) {
      activeSinceRef.current = now;
      lastKeyRef.current = progressKey ?? null;
      lastProgressAtRef.current = now;
    } else if (progressKey !== undefined && progressKey !== lastKeyRef.current) {
      lastKeyRef.current = progressKey;
      lastProgressAtRef.current = now;
    }
  }, [active, progressKey]);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      const since = activeSinceRef.current;
      const lastProgress = lastProgressAtRef.current;
      if (since !== null) {
        setElapsedSec(Math.floor((Date.now() - since) / 1000));
        setStalled(lastProgress !== null && Date.now() - lastProgress > 2500);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [active]);

  useEffect(() => {
    if (!hasSteps) {
      fade.value = 0;
      return;
    }
    fade.value = withTiming(open ? 1 : 0, {
      duration: reduced ? 120 : 220,
      easing: Easing.out(Easing.ease),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduced, hasSteps]);

  const drawerStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
  }));

  const pillLabel =
    summary +
    (active ? ` · ${elapsedSec}s` : '') +
    (active && stalled ? ' · Reconnecting...' : '');

  return (
    <View style={styles.root} accessibilityRole="summary" aria-label={pillLabel}>
      <Pressable
        accessibilityRole={hasSteps ? 'button' : undefined}
        disabled={!hasSteps}
        onPress={() => hasSteps && setOpen((v) => !v)}
        style={({ pressed }) => [
          styles.pill,
          {
            backgroundColor: colors['chrome-pill-bg'],
            borderColor: colors['chrome-pill-border'],
          },
          pressed && hasSteps ? { opacity: 0.8 } : null,
        ]}
      >
        {active ? (
          <ThinkingDots color={colors.text} />
        ) : (
          <Check size={13} strokeWidth={2.2} color={colors['text-secondary']} />
        )}
        <Text style={[styles.pillText, { color: colors.text }]} numberOfLines={1}>
          {pillLabel}
        </Text>
        {hasSteps ? (
          <ChevronDown
            size={13}
            strokeWidth={1.75}
            color={colors['text-secondary']}
            style={open ? { transform: [{ rotate: '180deg' }] } : undefined}
          />
        ) : null}
      </Pressable>

      {hasSteps && open ? (
        <Animated.View style={[styles.timelineWrap, drawerStyle]}>
          <View style={[styles.timeline, { borderLeftColor: colors['border-strong'] }]}>
            {steps.map((step) => (
              <View key={step.id} style={styles.item}>
                <View
                  style={[
                    styles.node,
                    {
                      backgroundColor: colors['surface-solid'],
                      borderColor: colors['border-strong'],
                    },
                  ]}
                >
                  {step.kind === 'thought' && step.state === 'running' ? (
                    <ThinkingDots color={colors.text} />
                  ) : (
                    <NodeIcon kind={step.kind} colors={colors} />
                  )}
                </View>
                <View style={styles.itemBody}>
                  <View style={styles.markRow}>
                    <StepMark state={step.state} colors={colors} />
                    {step.state === 'running' ? (
                      <ShieldAlert size={11} strokeWidth={1.75} color={colors.text} />
                    ) : null}
                  </View>
                  <ToolCard step={step} colors={colors} />
                </View>
              </View>
            ))}
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginVertical: 4,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pillText: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: '500',
  },
  timelineWrap: {
    marginTop: 8,
    width: '100%',
  },
  timeline: {
    marginLeft: 12,
    paddingLeft: 16,
    borderLeftWidth: 1,
    gap: 10,
  },
  item: {
    position: 'relative',
    minWidth: 0,
  },
  node: {
    position: 'absolute',
    left: -25,
    top: 6,
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  itemBody: {
    gap: 6,
  },
  markRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pendingDot: {
    width: 6,
    height: 6,
    borderRadius: 9999,
    opacity: 0.5,
  },
  errorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 9999,
    backgroundColor: '#E5532D',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  errorText: {
    fontFamily: 'monospace',
    fontSize: 10,
    fontWeight: '500',
    color: '#141517',
  },
  toolCard: {
    width: '100%',
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  thoughtBody: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  thoughtText: {
    fontSize: 13,
    lineHeight: 20,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cardDollar: {
    fontFamily: 'monospace',
    fontSize: 12,
    fontWeight: '600',
    color: '#9CA6BA',
  },
  cardTitle: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
    minWidth: 0,
  },
  cardDrawer: {
    borderTopWidth: 1,
    padding: 12,
    gap: 10,
  },
  sectionLabel: {
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  monoBlock: {
    borderRadius: 7,
    padding: 10,
  },
  monoText: {
    fontFamily: 'monospace',
    fontSize: 11.5,
    lineHeight: 18,
  },
});
