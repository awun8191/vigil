/**
 * Tasks workspace — port of docs/mobile-rn-ui-inventory/shell.md §4.1.
 * Phone width (390): the desktop two-pane grid stacks; the documented
 * For You / For Vigil segmented switcher shows a single active pane.
 * No network layer and no API calls: typed fixtures marked TODO(api).
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react-native';

import { Entrance, Kicker } from '@/components/ScreenScaffold';
import { useTheme } from '@/theme/tokens';
import { RecommendationRow } from '@/components/tasks/RecommendationRow';
import { TasksError, TasksSkeleton } from '@/components/tasks/TaskStates';
import { UserTaskRow, VigilTaskRow } from '@/components/tasks/TaskRows';
import {
  FIXTURE_SUGGESTIONS,
  FIXTURE_USER_TASKS,
  FIXTURE_VIGIL_TASKS,
  isVigilLive,
  useReduceMotion,
  type TaskSuggestion,
  type UserTask,
  type VigilStatus,
  type VigilTask,
} from '@/components/tasks/taskUtils';

type Pane = 'user' | 'vigil';
type UserFilter = 'open' | 'all' | 'completed';
type VigilFilter = 'all' | 'active' | 'paused' | 'completed';
type LoadState = 'loading' | 'ready' | 'error';
type Policy = 'require_approval' | 'pre_approved' | 'none';

function FilterRow<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.filters}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            style={[
              styles.filterPill,
              active
                ? { backgroundColor: colors['chrome-active-bg'], borderColor: 'transparent' }
                : { backgroundColor: 'transparent', borderColor: colors.border },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Filter: ${option.label}`}
            onPress={() => onChange(option.value)}
          >
            <Text
              style={[
                styles.filterText,
                { color: active ? colors['chrome-active-ink'] : colors['text-muted'] },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TasksScreen() {
  const { colors } = useTheme();
  const reduceMotion = useReduceMotion();

  // TODO(api): replace local fixture state with the react-query tasks endpoints.
  const [status, setStatus] = useState<LoadState>('loading');
  const [pane, setPane] = useState<Pane>('user');
  const [userFilter, setUserFilter] = useState<UserFilter>('open');
  const [vigilFilter, setVigilFilter] = useState<VigilFilter>('all');
  const [userTasks, setUserTasks] = useState<UserTask[]>(FIXTURE_USER_TASKS);
  const [vigilTasks, setVigilTasks] = useState<VigilTask[]>(FIXTURE_VIGIL_TASKS);
  const [suggestions, setSuggestions] = useState<TaskSuggestion[]>(FIXTURE_SUGGESTIONS);

  const [showUserForm, setShowUserForm] = useState(false);
  const [userTitle, setUserTitle] = useState('');
  const [userNotes, setUserNotes] = useState('');
  const [showVigilForm, setShowVigilForm] = useState(false);
  const [vigilTitle, setVigilTitle] = useState('');
  const [vigilInstruction, setVigilInstruction] = useState('');
  const [vigilCron, setVigilCron] = useState('');
  const [vigilPolicy, setVigilPolicy] = useState<Policy>('require_approval');

  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [expandedVigilId, setExpandedVigilId] = useState<string | null>(null);
  const [triggeringId, setTriggeringId] = useState<string | null>(null);
  const [addingChatId, setAddingChatId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStatus('ready'), 450);
    return () => clearTimeout(timer);
  }, []);

  const openCount = userTasks.filter((task) => !task.completed).length;
  const doneCount = userTasks.length - openCount;
  const activeVigilCount = vigilTasks.filter((task) => isVigilLive(task.status)).length;
  const pausedVigilCount = vigilTasks.filter(
    (task) => task.status === 'paused' || task.status === 'failed',
  ).length;
  const doneVigilCount = vigilTasks.filter((task) => task.status === 'completed').length;
  const liveJobs = useMemo(
    () =>
      vigilTasks.filter(
        (task) => task.status === 'in_progress' || task.status === 'awaiting_approval' || task.status === 'failed',
      ),
    [vigilTasks],
  );

  const visibleUserTasks = userTasks.filter((task) => {
    if (userFilter === 'open') return !task.completed;
    if (userFilter === 'completed') return task.completed;
    return true;
  });
  const visibleVigilTasks = vigilTasks.filter((task) => {
    if (vigilFilter === 'active') return isVigilLive(task.status);
    if (vigilFilter === 'paused') return task.status === 'paused' || task.status === 'failed';
    if (vigilFilter === 'completed') return task.status === 'completed';
    return true;
  });

  const saveUserTask = () => {
    const title = userTitle.trim();
    if (!title) return;
    const notes = userNotes.trim();
    setUserTasks((prev) => [
      ...prev,
      { id: `local-${Date.now()}`, title, notes: notes || null, due_at: null, completed: false, urgency: 'medium' },
    ]);
    setUserTitle('');
    setUserNotes('');
    setShowUserForm(false);
  };

  const saveVigilTask = () => {
    const title = vigilTitle.trim();
    if (!title) return;
    const instruction = vigilInstruction.trim();
    const cron = vigilCron.trim();
    setVigilTasks((prev) => [
      ...prev,
      {
        id: `local-${Date.now()}`,
        title,
        instruction: instruction || title,
        status: 'paused' as VigilStatus,
        recurrence_rule: cron || null,
        approval_policy: vigilPolicy,
        next_run_at: null,
        scheduled_at: new Date().toISOString(),
        last_run_id: null,
        output: null,
        failure: null,
        urgency: 'medium',
      },
    ]);
    setVigilTitle('');
    setVigilInstruction('');
    setVigilCron('');
    setVigilPolicy('require_approval');
    setShowVigilForm(false);
  };

  const runVigilTask = (task: VigilTask) => {
    setTriggeringId(task.id);
    setTimeout(() => {
      setVigilTasks((prev) =>
        prev.map((entry) =>
          entry.id === task.id
            ? { ...entry, status: 'in_progress' as VigilStatus, last_run_id: `local-${Date.now()}` }
            : entry,
        ),
      );
      setTriggeringId(null);
    }, 1000);
  };

  const checkSuggestions = () => {
    if (checking) return;
    setChecking(true);
    setTimeout(() => setChecking(false), 1200);
  };

  if (status === 'loading') {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
        <Entrance>
          <Kicker>Tasks</Kicker>
          <Text style={[styles.pageTitle, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}>
            Tasks
          </Text>
        </Entrance>
        <TasksSkeleton reduceMotion={reduceMotion} />
      </ScrollView>
    );
  }

  if (status === 'error') {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
        <Entrance>
          <Kicker>Tasks</Kicker>
          <Text style={[styles.pageTitle, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}>
            Tasks
          </Text>
        </Entrance>
        <TasksError onRetry={() => setStatus('loading')} />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <Entrance>
        <Kicker>Tasks</Kicker>
        <Text style={[styles.pageTitle, { color: colors.text, fontFamily: 'Newsreader_400Regular' }]}>
          Tasks
        </Text>
      </Entrance>

      {liveJobs.length > 0 ? (
        <View style={[styles.jobs, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}>
          <View style={styles.jobsHeader}>
            <Text style={[styles.jobsTitle, { color: colors['text-muted'] }]}>Background Jobs</Text>
            <Text style={[styles.jobsNote, { color: colors['text-muted'] }]}>
              Isolated worker runs (separate from main chat context)
            </Text>
          </View>
          {liveJobs.map((job) => (
            <View key={job.id} style={[styles.jobRow, { borderTopColor: colors.border }]}>
              <View style={styles.jobLeft}>
                {job.status === 'failed' ? (
                  <AlertCircle size={13} color={colors['signal-vermilion']} strokeWidth={1.75} />
                ) : (
                  <RefreshCw size={12} color={colors['signal-amber']} strokeWidth={1.75} />
                )}
                <Text numberOfLines={1} style={[styles.jobTitle, { color: colors.text }]}>
                  {job.title}
                </Text>
                <Text style={[styles.jobStatus, { color: colors['text-muted'] }]}>
                  {job.status === 'failed'
                    ? 'Failed'
                    : job.last_run_id
                      ? `Run ${job.last_run_id.slice(0, 8)}`
                      : 'Waiting for worker'}
                </Text>
              </View>
              <View style={styles.jobActions}>
                <Pressable
                  style={[styles.jobButton, { borderColor: colors.border }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Inspect ${job.title}`}
                  onPress={() => {
                    setPane('vigil');
                    setExpandedVigilId(job.id);
                  }}
                >
                  <Text style={[styles.jobButtonText, { color: colors.text }]}>Inspect</Text>
                </Pressable>
                {job.status !== 'failed' ? (
                  <Pressable
                    style={[styles.jobButton, { borderColor: colors['signal-vermilion'] }]}
                    accessibilityRole="button"
                    accessibilityLabel={`Stop ${job.title}`}
                    onPress={() =>
                      setVigilTasks((prev) =>
                        prev.map((entry) => (entry.id === job.id ? { ...entry, status: 'idle' as VigilStatus } : entry)),
                      )
                    }
                  >
                    <Text style={[styles.jobButtonText, { color: colors['signal-vermilion'] }]}>Stop</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.switcherWrap} accessibilityRole="tablist">
        <View style={[styles.switcher, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}>
          <Pressable
            style={[
              styles.switcherButton,
              pane === 'user' ? { backgroundColor: colors['chrome-active-bg'] } : null,
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: pane === 'user' }}
            onPress={() => setPane('user')}
          >
            <Text style={[styles.switcherText, { color: pane === 'user' ? colors['chrome-active-ink'] : colors['text-muted'] }]}>
              {`For You · ${openCount}`}
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.switcherButton,
              pane === 'vigil' ? { backgroundColor: colors['chrome-active-bg'] } : null,
            ]}
            accessibilityRole="tab"
            accessibilityState={{ selected: pane === 'vigil' }}
            onPress={() => setPane('vigil')}
          >
            <Text style={[styles.switcherText, { color: pane === 'vigil' ? colors['chrome-active-ink'] : colors['text-muted'] }]}>
              {`For Vigil · ${vigilTasks.length}`}
            </Text>
          </Pressable>
        </View>
      </View>

      {pane === 'user' ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>For You</Text>
            <Pressable
              style={[styles.headerButton, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={showUserForm ? 'Close task composer' : 'Add a task'}
              onPress={() => setShowUserForm((value) => !value)}
            >
              <Plus size={12} color={colors['text-secondary']} strokeWidth={1.75} />
              <Text style={[styles.headerButtonText, { color: colors['text-secondary'] }]}>
                {showUserForm ? 'Close' : 'Add'}
              </Text>
            </Pressable>
          </View>
          <FilterRow<UserFilter>
            options={[
              { value: 'open', label: `Open (${openCount})` },
              { value: 'all', label: `All (${userTasks.length})` },
              { value: 'completed', label: `Done (${doneCount})` },
            ]}
            value={userFilter}
            onChange={setUserFilter}
          />
          {showUserForm ? (
            <View style={[styles.form, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}>
              <TextInput
                style={[styles.input, { borderColor: colors.border, backgroundColor: colors['surface-solid'], color: colors.text }]}
                value={userTitle}
                onChangeText={setUserTitle}
                placeholder="What do you need to do?"
                placeholderTextColor={colors['text-muted']}
                returnKeyType="done"
              />
              <TextInput
                style={[styles.inputSmall, { borderColor: colors.border, backgroundColor: colors['surface-solid'], color: colors.text }]}
                value={userNotes}
                onChangeText={setUserNotes}
                placeholder="Optional notes or subtext..."
                placeholderTextColor={colors['text-muted']}
                returnKeyType="done"
              />
              <Pressable
                style={[
                  styles.save,
                  { backgroundColor: colors['chrome-active-bg'], opacity: userTitle.trim() ? 1 : 0.4 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Save task"
                disabled={!userTitle.trim()}
                onPress={saveUserTask}
              >
                <Text style={[styles.saveText, { color: colors['chrome-active-ink'] }]}>Save</Text>
              </Pressable>
            </View>
          ) : null}
          {visibleUserTasks.length === 0 ? (
            <View style={[styles.empty, { borderColor: colors.border }]}>
              <Text style={[styles.emptyText, { color: colors['text-muted'] }]}>No tasks in this view.</Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visibleUserTasks.map((task, index) => (
                <UserTaskRow
                  key={task.id}
                  task={task}
                  index={index}
                  reduceMotion={reduceMotion}
                  expanded={expandedUserId === task.id}
                  onToggleDone={(entry) =>
                    setUserTasks((prev) =>
                      prev.map((item) => (item.id === entry.id ? { ...item, completed: !item.completed } : item)),
                    )
                  }
                  onToggleExpand={(entry) =>
                    setExpandedUserId((current) => (current === entry.id ? null : entry.id))
                  }
                  onRemove={(entry) => setUserTasks((prev) => prev.filter((item) => item.id !== entry.id))}
                />
              ))}
            </View>
          )}
        </View>
      ) : (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>For Vigil</Text>
            <Pressable
              style={[styles.headerButton, { borderColor: colors.border }]}
              accessibilityRole="button"
              accessibilityLabel={showVigilForm ? 'Close job scheduler' : 'Schedule a job'}
              onPress={() => setShowVigilForm((value) => !value)}
            >
              <Plus size={12} color={colors['text-secondary']} strokeWidth={1.75} />
              <Text style={[styles.headerButtonText, { color: colors['text-secondary'] }]}>
                {showVigilForm ? 'Close' : 'Schedule'}
              </Text>
            </Pressable>
          </View>
          <FilterRow<VigilFilter>
            options={[
              { value: 'all', label: `All (${vigilTasks.length})` },
              { value: 'active', label: `Active (${activeVigilCount})` },
              { value: 'paused', label: `Paused / Failed (${pausedVigilCount})` },
              { value: 'completed', label: `Done (${doneVigilCount})` },
            ]}
            value={vigilFilter}
            onChange={setVigilFilter}
          />
          {showVigilForm ? (
            <View style={[styles.form, { borderColor: colors.border, backgroundColor: colors['panel-inset-strong'] }]}>
              <TextInput
                style={[styles.input, { borderColor: colors.border, backgroundColor: colors['surface-solid'], color: colors.text }]}
                value={vigilTitle}
                onChangeText={setVigilTitle}
                placeholder="Job title (e.g. Draft Weekly Inbox Summary)"
                placeholderTextColor={colors['text-muted']}
                returnKeyType="done"
              />
              <TextInput
                style={[styles.inputSmall, { borderColor: colors.border, backgroundColor: colors['surface-solid'], color: colors.text }]}
                value={vigilInstruction}
                onChangeText={setVigilInstruction}
                multiline
                numberOfLines={2}
                placeholder="Exact instruction for Vigil to run in an isolated job..."
                placeholderTextColor={colors['text-muted']}
              />
              <TextInput
                style={[styles.inputSmall, { borderColor: colors.border, backgroundColor: colors['surface-solid'], color: colors.text }]}
                value={vigilCron}
                onChangeText={setVigilCron}
                placeholder="Cron (optional, e.g. 0 8 * * 1-5)"
                placeholderTextColor={colors['text-muted']}
                returnKeyType="done"
              />
              <View style={styles.policyRow}>
                {(
                  [
                    { value: 'require_approval', label: 'Require approval' },
                    { value: 'pre_approved', label: 'Pre-approved' },
                    { value: 'none', label: 'Read/local only' },
                  ] as readonly { value: Policy; label: string }[]
                ).map((policy) => {
                  const active = vigilPolicy === policy.value;
                  return (
                    <Pressable
                      key={policy.value}
                      style={[
                        styles.filterPill,
                        active
                          ? { backgroundColor: colors['chrome-active-bg'], borderColor: 'transparent' }
                          : { backgroundColor: 'transparent', borderColor: colors.border },
                      ]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setVigilPolicy(policy.value)}
                    >
                      <Text
                        style={[
                          styles.filterText,
                          { color: active ? colors['chrome-active-ink'] : colors['text-muted'] },
                        ]}
                      >
                        {policy.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Pressable
                style={[
                  styles.save,
                  { backgroundColor: colors['chrome-active-bg'], opacity: vigilTitle.trim() ? 1 : 0.4 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Save autonomous job"
                disabled={!vigilTitle.trim()}
                onPress={saveVigilTask}
              >
                <Text style={[styles.saveText, { color: colors['chrome-active-ink'] }]}>Save</Text>
              </Pressable>
            </View>
          ) : null}
          {visibleVigilTasks.length === 0 ? (
            <View style={[styles.empty, { borderColor: colors.border }]}>
              <Text style={[styles.emptyText, { color: colors['text-muted'] }]}>No autonomous jobs in this view.</Text>
            </View>
          ) : (
            <View style={styles.list}>
              {visibleVigilTasks.map((task, index) => (
                <VigilTaskRow
                  key={task.id}
                  task={task}
                  index={index}
                  reduceMotion={reduceMotion}
                  expanded={expandedVigilId === task.id}
                  triggering={triggeringId === task.id}
                  addingToChat={addingChatId === task.id}
                  onToggleExpand={(entry) =>
                    setExpandedVigilId((current) => (current === entry.id ? null : entry.id))
                  }
                  onRunNow={runVigilTask}
                  onPauseToggle={(entry) =>
                    setVigilTasks((prev) =>
                      prev.map((item) =>
                        item.id === entry.id
                          ? { ...item, status: (item.status === 'paused' ? 'in_progress' : 'paused') as VigilStatus }
                          : item,
                      ),
                    )
                  }
                  onStop={(entry) =>
                    setVigilTasks((prev) =>
                      prev.map((item) => (item.id === entry.id ? { ...item, status: 'idle' as VigilStatus } : item)),
                    )
                  }
                  onDelete={(entry) => setVigilTasks((prev) => prev.filter((item) => item.id !== entry.id))}
                  onAddToChat={(entry) => {
                    setAddingChatId(entry.id);
                    setTimeout(() => setAddingChatId(null), 800);
                  }}
                  onSteer={() => {}}
                />
              ))}
            </View>
          )}
        </View>
      )}

      <View style={[styles.suggested, { borderTopColor: colors.border }]}>
        <View style={styles.suggestedHeader}>
          <View style={styles.suggestedTitles}>
            <Text style={[styles.suggestedTitle, { color: colors.text }]}>Suggested Tasks</Text>
            <Text style={[styles.suggestedSub, { color: colors['text-muted'] }]}>
              Evidence-backed suggestions from your goals and recent misses. Route each one to For You or For Vigil.
            </Text>
          </View>
          <Pressable
            style={[styles.headerButton, { borderColor: colors.border }]}
            accessibilityRole="button"
            onPress={checkSuggestions}
          >
            <RefreshCw size={11} color={colors['text-secondary']} strokeWidth={1.75} />
            <Text style={[styles.headerButtonText, { color: colors['text-secondary'] }]}>
              {checking ? 'Checking...' : 'Check suggestions'}
            </Text>
          </Pressable>
        </View>
        {suggestions.length === 0 ? (
          <Text style={[styles.suggestedEmpty, { color: colors['text-muted'] }]}>
            No pending suggestions right now.
          </Text>
        ) : (
          <View style={styles.list}>
            {suggestions.map((suggestion, index) => (
              <RecommendationRow
                key={suggestion.id}
                suggestion={suggestion}
                index={index}
                reduceMotion={reduceMotion}
                onAssignYou={(entry) => {
                  setUserTasks((prev) => [
                    ...prev,
                    {
                      id: `local-${Date.now()}`,
                      title: entry.title,
                      notes: entry.rationale,
                      due_at: null,
                      completed: false,
                      urgency: 'medium',
                    },
                  ]);
                  setSuggestions((prev) => prev.filter((item) => item.id !== entry.id));
                }}
                onAssignVigil={(entry) => {
                  setVigilTasks((prev) => [
                    ...prev,
                    {
                      id: `local-${Date.now()}`,
                      title: entry.title,
                      instruction: entry.rationale ?? entry.title,
                      status: 'paused' as VigilStatus,
                      recurrence_rule: null,
                      approval_policy: 'require_approval',
                      next_run_at: null,
                      scheduled_at: new Date().toISOString(),
                      last_run_id: null,
                      output: null,
                      failure: null,
                      urgency: 'medium',
                    },
                  ]);
                  setSuggestions((prev) => prev.filter((item) => item.id !== entry.id));
                }}
                onDismiss={(entry) => setSuggestions((prev) => prev.filter((item) => item.id !== entry.id))}
              />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
  },
  container: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 1040,
    paddingHorizontal: 16,
    paddingTop: 112,
    paddingBottom: 80,
    gap: 16,
  },
  pageTitle: {
    marginTop: 8,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.64,
  },
  jobs: {
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  jobsHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    paddingBottom: 8,
  },
  jobsTitle: {
    fontSize: 11.5,
    fontWeight: '600',
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.69,
  },
  jobsNote: {
    fontSize: 11.5,
    fontFamily: 'Inter_400Regular',
  },
  jobRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderTopWidth: 1,
    paddingVertical: 8,
  },
  jobLeft: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  jobTitle: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  jobStatus: {
    flexShrink: 0,
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
  },
  jobActions: {
    flexDirection: 'row',
    gap: 8,
  },
  jobButton: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  jobButtonText: {
    fontSize: 11,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  switcherWrap: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  switcher: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  switcherButton: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  switcherText: {
    fontSize: 12.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  section: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
    letterSpacing: -0.15,
  },
  headerButton: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  headerButtonText: {
    fontSize: 12,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 4,
  },
  filterPill: {
    height: 28,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  filterText: {
    fontSize: 11.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  form: {
    gap: 10,
    borderWidth: 1,
    borderRadius: 20,
    padding: 14,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
  },
  inputSmall: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontSize: 12.5,
    fontFamily: 'Inter_400Regular',
  },
  policyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  save: {
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  saveText: {
    fontSize: 12,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  empty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
  },
  list: {
    gap: 10,
  },
  suggested: {
    marginTop: 8,
    borderTopWidth: 1,
    paddingTop: 24,
    gap: 12,
  },
  suggestedHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  suggestedTitles: {
    flex: 1,
    gap: 4,
  },
  suggestedTitle: {
    fontSize: 13.5,
    fontWeight: '500',
    fontFamily: 'Inter_500Medium',
  },
  suggestedSub: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'Inter_400Regular',
  },
  suggestedEmpty: {
    marginTop: 12,
    fontSize: 12.5,
    fontFamily: 'Inter_400Regular',
  },
});
