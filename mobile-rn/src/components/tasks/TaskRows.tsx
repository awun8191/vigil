/**
 * Task rows for the For You / For Vigil groups (shell.md §4.1).
 * Static 3px urgency rails (NotificationCard pattern); status dots only on
 * For Vigil rows. TODO(api): wire mutations to the task endpoints.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeInUp,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import {
  AlertCircle,
  Check,
  ChevronDown,
  MessageSquarePlus,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react-native';

import { useTheme } from '@/theme/tokens';
import {
  deriveTaskVerb,
  formatTimestamp,
  isVigilLive,
  relativeTime,
  urgencyRailColor,
  vigilDotColor,
  type UserTask,
  type VigilTask,
} from './taskUtils';

/** 6px status dot; pulses while a Vigil job is live (static under reduced motion). */
function StatusDot({ color, pulse, reduceMotion }: { color: string; pulse: boolean; reduceMotion: boolean }) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (pulse && !reduceMotion) {
      opacity.value = withRepeat(withTiming(0.35, { duration: 1000 }), -1, true);
    } else {
      opacity.value = 1;
    }
  }, [pulse, reduceMotion, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }, style]} />;
}

function RowShell({
  children,
  railColor,
  index,
  reduceMotion,
}: {
  children: ReactNode;
  railColor: string;
  index: number;
  reduceMotion: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInUp.springify().stiffness(480).damping(20).mass(0.9).delay(index * 70)}
      exiting={reduceMotion ? undefined : FadeOut.duration(200)}
      style={[styles.shell, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}
    >
      <View style={[styles.rail, { backgroundColor: railColor }]} />
      <View style={styles.body}>{children}</View>
    </Animated.View>
  );
}

/* ---------------- For You row ---------------- */

interface UserRowProps {
  task: UserTask;
  index: number;
  reduceMotion: boolean;
  expanded: boolean;
  onToggleDone: (task: UserTask) => void;
  onToggleExpand: (task: UserTask) => void;
  onRemove: (task: UserTask) => void;
}

export function UserTaskRow({ task, index, reduceMotion, expanded, onToggleDone, onToggleExpand, onRemove }: UserRowProps) {
  const { theme, colors } = useTheme();
  const due = task.due_at ? formatTimestamp(task.due_at) : null;
  return (
    <RowShell railColor={urgencyRailColor(theme, task.urgency)} index={index} reduceMotion={reduceMotion}>
      <View style={styles.topRow}>
        <Pressable
          style={[
            styles.checkbox,
            task.completed
              ? { borderColor: colors.text, backgroundColor: colors.text }
              : { borderColor: colors['border-strong'], backgroundColor: 'transparent' },
          ]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: task.completed }}
          accessibilityLabel={task.completed ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
          onPress={() => onToggleDone(task)}
        >
          {task.completed ? <Check size={12} strokeWidth={2.5} color={colors.surface} /> : null}
        </Pressable>
        <Pressable style={styles.titleButton} accessibilityRole="button" onPress={() => onToggleExpand(task)}>
          <View style={styles.titleText}>
            <Text
              numberOfLines={1}
              style={[
                styles.taskTitle,
                task.completed
                  ? { color: colors['text-muted'], textDecorationLine: 'line-through' }
                  : { color: colors.text },
              ]}
            >
              {task.title}
            </Text>
            {task.notes ? (
              <Text numberOfLines={1} style={[styles.caption, { color: colors['text-muted'] }]}>
                {task.notes}
              </Text>
            ) : null}
          </View>
          <Text style={[styles.relative, { color: colors['text-muted'] }]}>
            {task.due_at ? relativeTime(task.due_at) : ''}
          </Text>
          <ChevronDown
            size={13}
            color={colors['text-muted']}
            strokeWidth={1.75}
            style={{ opacity: task.notes || task.due_at ? 0.8 : 0.35, transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
          />
        </Pressable>
      </View>
      {expanded ? (
        <View style={[styles.expanded, { borderColor: colors.border, backgroundColor: colors['panel-inset'] }]}>
          <Text style={[styles.expandedNotes, { color: colors['text-secondary'] }]}>
            {task.notes ?? 'No notes.'}
          </Text>
          <View style={styles.expandedFooter}>
            <Text style={[styles.expandedDue, { color: colors['text-muted'] }]}>
              {due ? `Due ${due}` : 'No due date set'}
            </Text>
            <Pressable
              style={styles.remove}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${task.title}`}
              onPress={() => onRemove(task)}
            >
              <Trash2 size={12} color={colors['text-muted']} strokeWidth={1.75} />
              <Text style={[styles.removeText, { color: colors['text-muted'] }]}>Remove</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </RowShell>
  );
}

/* ---------------- For Vigil row + inspector ---------------- */

interface VigilRowProps {
  task: VigilTask;
  index: number;
  reduceMotion: boolean;
  expanded: boolean;
  triggering: boolean;
  addingToChat: boolean;
  onToggleExpand: (task: VigilTask) => void;
  onRunNow: (task: VigilTask) => void;
  onPauseToggle: (task: VigilTask) => void;
  onStop: (task: VigilTask) => void;
  onDelete: (task: VigilTask) => void;
  onAddToChat: (task: VigilTask) => void;
  onSteer: (task: VigilTask, text: string) => void;
}

export function VigilTaskRow({
  task,
  index,
  reduceMotion,
  expanded,
  triggering,
  addingToChat,
  onToggleExpand,
  onRunNow,
  onPauseToggle,
  onStop,
  onDelete,
  onAddToChat,
  onSteer,
}: VigilRowProps) {
  const { theme, colors } = useTheme();
  const [steerDraft, setSteerDraft] = useState('');
  const [steerQueued, setSteerQueued] = useState(false);
  const live = isVigilLive(task.status);
  const verb = deriveTaskVerb(task);

  const submitSteer = () => {
    if (!steerDraft.trim()) return;
    onSteer(task, steerDraft.trim());
    setSteerDraft('');
    setSteerQueued(true);
    setTimeout(() => setSteerQueued(false), 2500);
  };

  return (
    <RowShell railColor={urgencyRailColor(theme, task.urgency)} index={index} reduceMotion={reduceMotion}>
      <Pressable style={styles.topRow} accessibilityRole="button" onPress={() => onToggleExpand(task)}>
        <StatusDot color={vigilDotColor(colors, task.status)} pulse={task.status === 'in_progress'} reduceMotion={reduceMotion} />
        <View style={styles.titleText}>
          <Text numberOfLines={1} style={[styles.taskTitle, { color: colors.text }]}>
            {task.title}
          </Text>
          <Text numberOfLines={1} style={[styles.caption, { color: colors['text-muted'] }]}>
            {relativeTime(task.next_run_at ?? task.scheduled_at)}
          </Text>
        </View>
        <Text style={[styles.relative, { color: colors['text-muted'] }]}>
          {relativeTime(task.next_run_at ?? task.scheduled_at)}
        </Text>
        <View
          style={[
            styles.verb,
            live
              ? { borderColor: colors['signal-amber'] }
              : { borderColor: colors['border-strong'], backgroundColor: colors['surface-solid'] },
          ]}
        >
          <Text style={[styles.verbText, { color: colors.text }]}>{triggering ? 'Starting...' : verb}</Text>
        </View>
      </Pressable>
      {expanded ? (
        <View style={[styles.inspector, { borderColor: colors.border, backgroundColor: colors['panel-inset'] }]}>
          <Text style={[styles.label, { color: colors['text-muted'] }]}>Instruction</Text>
          <Text style={[styles.instruction, { color: colors['text-secondary'] }]}>{task.instruction}</Text>
          <View style={styles.statusLine}>
            {live ? <RefreshCw size={11} color={colors['text-muted']} strokeWidth={1.75} /> : null}
            <Text style={[styles.statusText, { color: colors['text-muted'] }]}>
              {`Status: ${task.status.replace(/_/g, ' ')}`}
              {task.recurrence_rule ? ` · Cron: ${task.recurrence_rule}` : ''}
              {` · Next: ${formatTimestamp(task.next_run_at ?? task.scheduled_at)}`}
              {task.last_run_id ? ` · Run ${task.last_run_id.slice(0, 8)}` : ''}
            </Text>
          </View>
          {task.failure || task.status === 'failed' ? (
            <View
              style={[
                styles.failure,
                { borderColor: colors['signal-vermilion'], backgroundColor: colors['panel-inset-strong'] },
              ]}
            >
              <AlertCircle size={14} color={colors['signal-vermilion']} strokeWidth={1.75} />
              <Text style={[styles.failureText, { color: colors['signal-vermilion'] }]}>
                {task.failure ?? 'Background execution failed. Click Run now to retry.'}
              </Text>
            </View>
          ) : null}
          {task.output ? (
            <View style={[styles.output, { borderColor: colors.border, backgroundColor: colors['surface-solid'] }]}>
              <Text style={[styles.label, { color: colors['text-muted'] }]}>Output</Text>
              <Text style={[styles.instruction, { color: colors.text }]}>{task.output}</Text>
            </View>
          ) : null}
          {task.status === 'paused' || live ? (
            <View style={[styles.steerRow, { borderColor: colors.border, backgroundColor: colors['surface-solid'] }]}>
              <TextInput
                style={[styles.steerInput, { color: colors.text }]}
                value={steerQueued ? 'Steering queued' : steerDraft}
                editable={!steerQueued}
                onChangeText={setSteerDraft}
                placeholder="Steer this isolated job..."
                placeholderTextColor={colors['text-muted']}
                onSubmitEditing={submitSteer}
                returnKeyType="send"
              />
              <Pressable
                style={[styles.steerButton, { backgroundColor: colors['chrome-active-bg'], opacity: steerDraft.trim() ? 1 : 0.4 }]}
                accessibilityRole="button"
                accessibilityLabel={`Steer ${task.title}`}
                disabled={!steerDraft.trim()}
                onPress={submitSteer}
              >
                <Text style={[styles.steerButtonText, { color: colors['chrome-active-ink'] }]}>Steer</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.actionsRow}>
            <Pressable
              style={[styles.actionPill, { borderColor: colors.border, backgroundColor: colors['surface-solid'] }]}
              accessibilityRole="button"
              onPress={() => onAddToChat(task)}
            >
              <MessageSquarePlus size={12} color={colors.text} strokeWidth={1.75} />
              <Text style={[styles.actionText, { color: colors.text }]}>{addingToChat ? 'Adding...' : 'Add to Chat'}</Text>
            </Pressable>
            <Pressable
              style={[styles.actionPill, { borderColor: colors.border, backgroundColor: colors['surface-solid'] }]}
              accessibilityRole="button"
              onPress={() => onRunNow(task)}
            >
              <Text style={[styles.actionText, { color: colors.text }]}>{triggering ? 'Starting...' : 'Run now'}</Text>
            </Pressable>
            <Pressable
              style={[styles.actionPill, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={task.status === 'paused' ? `Resume ${task.title}` : `Pause ${task.title}`}
              onPress={() => onPauseToggle(task)}
            >
              {task.status === 'paused' ? (
                <Play size={11} color={colors['text-muted']} strokeWidth={1.75} />
              ) : (
                <Pause size={11} color={colors['text-muted']} strokeWidth={1.75} />
              )}
              <Text style={[styles.actionText, { color: colors['text-muted'] }]}>
                {task.status === 'paused' ? 'Resume' : 'Pause'}
              </Text>
            </Pressable>
            {live ? (
              <Pressable
                style={[styles.actionPill, { borderColor: colors['signal-vermilion'] }]}
                accessibilityRole="button"
                accessibilityLabel={`Stop ${task.title}`}
                onPress={() => onStop(task)}
              >
                <Square size={10} color={colors['signal-vermilion']} strokeWidth={1.75} />
                <Text style={[styles.actionText, { color: colors['signal-vermilion'] }]}>Stop</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={styles.deletePill}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${task.title}`}
              onPress={() => onDelete(task)}
            >
              <Trash2 size={12} color={colors['text-muted']} strokeWidth={1.75} />
              <Text style={[styles.actionText, { color: colors['text-muted'] }]}>Delete</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </RowShell>
  );
}

const styles = StyleSheet.create({
  shell: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
  },
  rail: {
    width: 3,
    alignSelf: 'stretch',
  },
  body: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkbox: {
    width: 20,
    height: 20,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 6,
  },
  titleButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleText: {
    flex: 1,
    minWidth: 0,
  },
  taskTitle: {
    fontSize: 16,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
  },
  caption: {
    marginTop: 2,
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
  },
  relative: {
    flexShrink: 0,
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
  },
  expanded: {
    marginTop: 6,
    flexDirection: 'column',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  expandedNotes: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'Inter_400Regular',
  },
  expandedFooter: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  expandedDue: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
  },
  remove: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  removeText: {
    fontSize: 11.5,
    fontFamily: 'Inter_400Regular',
  },
  verb: {
    flexShrink: 0,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  verbText: {
    fontSize: 11.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  inspector: {
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  label: {
    fontSize: 10.5,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.63,
  },
  instruction: {
    marginTop: 4,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: 'Inter_400Regular',
  },
  failure: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  failureText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'Inter_400Regular',
  },
  output: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  steerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  steerInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
  },
  steerButton: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  steerButtonText: {
    fontSize: 11,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  actionPill: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
  },
  deletePill: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 8,
    marginLeft: 'auto',
  },
  actionText: {
    fontSize: 11.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
});
