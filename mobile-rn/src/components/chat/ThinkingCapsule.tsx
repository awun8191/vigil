/**
 * ThinkingCapsule shell: status pill with typing dots, left timeline rail,
 * step state marks (running / pending / ok / error) and the shared tool-card
 * surface for a reasoning step, a bash card and a web search card.
 * Copy is verbatim from chat.md §6. Open motion 0.28s ease; reduced motion
 * collapses to a 0.2s opacity fade.
 */
import { useEffect, useState } from 'react';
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
  const [open, setOpen] = useState(step.state === 'ok');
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
            <Text style={styles.cardDollar} numberOfLines={1}>
              {step.kind === 'bash' ? '$' : null}
            </Text>
            <Text
              style={[styles.cardTitle, { color: colors.text }]}
              numberOfLines={1}
            >
              {step.title}
            </Text>
            <ChevronDown
              size={13}
              strokeWidth={1.5}
              color={colors['text-muted']}
            />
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
}: {
  steps: CapsuleStep[];
  colors: ThemeTokens;
  summary: string;
}) {
  const [open, setOpen] = useState(true);
  const [reduced, setReduced] = useState(false);
  const height = useSharedValue(1);
  const fade = useSharedValue(1);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
  }, []);

  useEffect(() => {
    if (reduced) {
      fade.value = withTiming(open ? 1 : 0, { duration: 200 });
      height.value = open ? 1 : 0;
    } else {
      fade.value = withTiming(open ? 1 : 0, {
        duration: 280,
        easing: Easing.ease,
      });
      height.value = withTiming(open ? 1 : 0, {
        duration: 280,
        easing: Easing.ease,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduced]);

  const drawerStyle = useAnimatedStyle(() => ({
    opacity: fade.value,
    display: height.value === 0 ? 'none' : 'flex',
  }));

  return (
    <View style={styles.root} accessibilityRole="summary" aria-label={summary}>
      <Pressable
        accessibilityRole="button"
        onPress={() => setOpen((v) => !v)}
        style={[
          styles.pill,
          {
            backgroundColor: colors['chrome-pill-bg'],
            borderColor: colors['chrome-pill-border'],
          },
        ]}
      >
        <ThinkingDots color={colors.text} />
        <Text style={[styles.pillText, { color: colors.text }]} numberOfLines={1}>
          {summary}
        </Text>
        <ChevronDown size={13} strokeWidth={1.75} color={colors['text-secondary']} />
      </Pressable>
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    marginVertical: 6,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  pillText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
    minWidth: 0,
  },
  timelineWrap: {
    overflow: 'hidden',
  },
  timeline: {
    marginTop: 10,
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
    paddingVertical: 2,
    paddingHorizontal: 0,
  },
  thoughtText: {
    fontSize: 13,
    lineHeight: 20.8,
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
