import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

import '../../../../core/di/injection.dart';
import '../../../../core/router/chat_intent.dart';
import '../../../../core/theme/kite_theme.dart';
import '../../../../core/theme/kite_tokens.dart';
import '../../../../core/utils/format.dart';
import '../../../../shared/widgets/kite_card.dart';
import '../../../../shared/widgets/kite_controls.dart';
import '../../../../shared/widgets/kite_indicators.dart';
import '../../../../shared/widgets/markdown_content.dart';
import '../../../../shared/widgets/pressable.dart';
import '../../../../shared/widgets/thinking_capsule.dart';
import '../../../chat/data/models/chat_models.dart';
import '../../bloc/tasks_bloc.dart';
import '../../data/models/task_models.dart';
import '../../data/sources/tasks_remote_source.dart';

/// Tasks workspace (`web/src/components/hark/TasksWorkspaceView.tsx`):
/// Background Jobs banner, centered `For You / For Vigil` switcher, filter,
/// Discover trigger, inline creation, and full `VigilTaskInspector`.
class TasksPage extends StatefulWidget {
  const TasksPage({super.key});

  @override
  State<TasksPage> createState() => _TasksPageState();
}

class _TasksPageState extends State<TasksPage> {
  final _titleController = TextEditingController();
  bool _showCreate = false;
  String _createAssignee = 'user';
  String _userFilter = 'open'; // 'open' | 'all' | 'completed'
  String? _expandedId;
  int _pane = 0;
  bool _discovering = false;

  @override
  void initState() {
    super.initState();
    context.read<TasksBloc>().add(const TasksStarted());
  }

  @override
  void dispose() {
    _titleController.dispose();
    super.dispose();
  }

  void _create() {
    final title = _titleController.text.trim();
    if (title.isEmpty) return;
    context.read<TasksBloc>().add(
      TaskCreated(title: title, assignee: _createAssignee),
    );
    _titleController.clear();
    setState(() => _showCreate = false);
  }

  Future<void> _discover() async {
    if (!sl.isRegistered<TasksRemoteSource>() || _discovering) return;
    setState(() => _discovering = true);
    try {
      await sl<TasksRemoteSource>().runRecommender();
      if (mounted) {
        context.read<TasksBloc>().add(const TasksRefreshRequested());
      }
    } catch (_) {
      // Errors surface via snack/state if needed.
    } finally {
      if (mounted) setState(() => _discovering = false);
    }
  }

  Future<void> _stopJob(TaskDto task) async {
    if (!sl.isRegistered<TasksRemoteSource>() || task.lastRunId == null) {
      return;
    }
    try {
      await sl<TasksRemoteSource>().cancelRun(task.lastRunId!);
      if (mounted) {
        context.read<TasksBloc>().add(const TasksRefreshRequested());
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.paddingOf(context).top + 74;

    return BlocListener<TasksBloc, TasksState>(
      listener: (context, state) {
        if (sl.isRegistered<AppChromeCoordinator>()) {
          final activeCount = state.forVigil
              .where(
                (t) =>
                    t.status == 'in_progress' ||
                    t.status == 'awaiting_approval',
              )
              .length;
          sl<AppChromeCoordinator>().setActiveBackgroundCount(activeCount);
        }
      },
      child: BlocBuilder<TasksBloc, TasksState>(
        builder: (context, state) {
          if (state.loading && state.tasks.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }

          final backgroundActive = state.forVigil
              .where(
                (t) =>
                    t.status == 'in_progress' ||
                    t.status == 'awaiting_approval' ||
                    t.status == 'failed',
              )
              .toList(growable: false);

          final filteredForYou = switch (_userFilter) {
            'completed' =>
              state.forYou.where((t) => t.isDone).toList(growable: false),
            'all' => state.forYou,
            _ => state.forYou.where((t) => !t.isDone).toList(growable: false),
          };
          final rows = _pane == 0 ? filteredForYou : state.forVigil;

          final headerItems = <Widget>[
            if (backgroundActive.isNotEmpty) ...[
              _BackgroundJobsBanner(
                jobs: backgroundActive,
                onInspect: (job) => setState(() {
                  _pane = 1;
                  _expandedId = job.id;
                }),
                onStop: _stopJob,
              ),
              const SizedBox(height: 16),
            ],
            Center(
              child: _PaneSwitcher(
                pane: _pane,
                forYou: state.forYou.where((t) => !t.isDone).length,
                forVigil: state.forVigil.length,
                onChanged: (i) => setState(() {
                  _pane = i;
                  _createAssignee = i == 0 ? 'user' : 'vigil';
                }),
              ),
            ),
            if (state.failure != null) ...[
              const SizedBox(height: 14),
              _ErrorBanner(
                message: state.failure!.message,
                onRetry: () => context.read<TasksBloc>().add(
                  const TasksRefreshRequested(),
                ),
              ),
            ],
            const SizedBox(height: 18),
            _HeaderRow(
              label: _pane == 0 ? 'For You' : 'For Vigil',
              isUserPane: _pane == 0,
              userFilter: _userFilter,
              onFilterChanged: (f) => setState(() => _userFilter = f),
              openCount: state.forYou.where((t) => !t.isDone).length,
              allCount: state.forYou.length,
              doneCount: state.forYou.where((t) => t.isDone).length,
              busy: state.busy,
              discovering: _discovering,
              onDiscover: _pane == 1 ? _discover : null,
              onAdd: () => setState(() {
                _createAssignee = _pane == 0 ? 'user' : 'vigil';
                _showCreate = !_showCreate;
              }),
            ),
            if (_showCreate) ...[
              const SizedBox(height: 10),
              _CreateForm(
                controller: _titleController,
                assignee: _createAssignee,
                busy: state.busy,
                onAssignee: (a) => setState(() => _createAssignee = a),
                onCreate: _create,
              ),
            ],
            const SizedBox(height: 10),
            if (rows.isEmpty) const _EmptyPane(),
          ];

          final recHeader = state.recommendations.isNotEmpty
              ? const Padding(
                  padding: EdgeInsets.only(top: 12, bottom: 10),
                  child: SectionHeading(title: 'Recommendations'),
                )
              : null;

          final totalCount =
              headerItems.length +
              rows.length +
              (recHeader != null ? 1 : 0) +
              state.recommendations.length;

          return RefreshIndicator(
            onRefresh: () async {
              final bloc = context.read<TasksBloc>()
                ..add(const TasksRefreshRequested());
              await bloc.stream.firstWhere((s) => !s.loading || s.busy);
            },
            child: ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: EdgeInsets.fromLTRB(16, topInset, 16, 36),
              itemCount: totalCount,
              itemBuilder: (context, index) {
                if (index < headerItems.length) return headerItems[index];
                final rowIdx = index - headerItems.length;
                if (rowIdx < rows.length) {
                  final task = rows[rowIdx];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: RepaintBoundary(
                      child: _TaskRow(
                        key: ValueKey(task.id),
                        task: task,
                        expanded: _expandedId == task.id,
                        onToggleExpanded: () => setState(
                          () => _expandedId =
                              _expandedId == task.id ? null : task.id,
                        ),
                        onComplete: () => context.read<TasksBloc>().add(
                          TaskCompletedToggled(
                            taskId: task.id,
                            done: !task.isDone,
                          ),
                        ),
                        onRun: () => context.read<TasksBloc>().add(
                          TaskRunNow(taskId: task.id),
                        ),
                        onDelete: () => context.read<TasksBloc>().add(
                          TaskDeleted(taskId: task.id),
                        ),
                        onRefreshTasks: () => context.read<TasksBloc>().add(
                          const TasksRefreshRequested(),
                        ),
                      ),
                    ),
                  );
                }
                final afterRows = rowIdx - rows.length;
                if (recHeader != null) {
                  if (afterRows == 0) return recHeader;
                  final rec = state.recommendations[afterRows - 1];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: RepaintBoundary(
                      child: _RecommendationRow(
                        key: ValueKey(rec.id),
                        rec: rec,
                        onAccept: () => context.read<TasksBloc>().add(
                          RecommendationAccepted(
                            recId: rec.id,
                            assignee: rec.assignee,
                          ),
                        ),
                        onDismiss: () => context.read<TasksBloc>().add(
                          RecommendationDismissed(recId: rec.id),
                        ),
                      ),
                    ),
                  );
                }
                return const SizedBox.shrink();
              },
            ),
          );
        },
      ),
    );
  }
}

class _BackgroundJobsBanner extends StatelessWidget {
  const _BackgroundJobsBanner({
    required this.jobs,
    required this.onInspect,
    required this.onStop,
  });

  final List<TaskDto> jobs;
  final ValueChanged<TaskDto> onInspect;
  final ValueChanged<TaskDto> onStop;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text(
                'BACKGROUND JOBS',
                style: t.meta.copyWith(letterSpacing: 0.7),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Isolated worker runs',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.right,
                  style: t.bodySmall.copyWith(fontSize: 11),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          for (var i = 0; i < jobs.length; i++) ...[
            if (i > 0) Divider(color: p.border, height: 1),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child: Row(
                children: [
                  StatusDot(status: jobs[i].status, size: 7),
                  const SizedBox(width: 8),
                  Expanded(
                    child: GestureDetector(
                      onTap: () => onInspect(jobs[i]),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            jobs[i].title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: t.bodyCompact.copyWith(
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                          if (jobs[i].lastRunId != null)
                            Text(
                              'Run ${jobs[i].lastRunId!.substring(0, jobs[i].lastRunId!.length.clamp(0, 8))}',
                              style: t.meta.copyWith(fontSize: 10.5),
                            ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Pressable(
                    onTap: () => onInspect(jobs[i]),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                        border: Border.all(color: p.border),
                      ),
                      child: Text(
                        'Inspect',
                        style: t.chip.copyWith(fontSize: 11),
                      ),
                    ),
                  ),
                  if (jobs[i].status != 'failed' &&
                      jobs[i].lastRunId != null) ...[
                    const SizedBox(width: 6),
                    Pressable(
                      onTap: () => onStop(jobs[i]),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(
                            KiteTokens.radiusFull,
                          ),
                          border: Border.all(color: p.tagUrgentBorder),
                        ),
                        child: Text(
                          'Stop',
                          style: t.chip.copyWith(
                            fontSize: 11,
                            color: p.signalVermilion,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _PaneSwitcher extends StatelessWidget {
  const _PaneSwitcher({
    required this.pane,
    required this.forYou,
    required this.forVigil,
    required this.onChanged,
  });

  final int pane;
  final int forYou;
  final int forVigil;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    Widget seg(int index, String label, int count) {
      final active = pane == index;
      return GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () => onChanged(index),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          curve: kiteSpringCurve,
          height: 36,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: active ? p.btnPrimaryBg : Colors.transparent,
            borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
          ),
          child: Text(
            '$label · $count',
            style: context.kiteType.chip.copyWith(
              fontSize: 12.5,
              fontWeight: FontWeight.w500,
              color: active ? p.btnPrimaryInk : p.textMuted,
            ),
          ),
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        border: Border.all(color: p.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          seg(0, 'For You', forYou),
          seg(1, 'For Vigil', forVigil),
        ],
      ),
    );
  }
}

class _HeaderRow extends StatelessWidget {
  const _HeaderRow({
    required this.label,
    required this.isUserPane,
    required this.userFilter,
    required this.onFilterChanged,
    required this.openCount,
    required this.allCount,
    required this.doneCount,
    required this.busy,
    required this.discovering,
    required this.onAdd,
    this.onDiscover,
  });

  final String label;
  final bool isUserPane;
  final String userFilter;
  final ValueChanged<String> onFilterChanged;
  final int openCount;
  final int allCount;
  final int doneCount;
  final bool busy;
  final bool discovering;
  final VoidCallback onAdd;
  final VoidCallback? onDiscover;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Row(
      children: [
        Text(label, style: t.title),
        if (isUserPane) ...[
          const SizedBox(width: 8),
          Container(
            height: 28,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: p.border),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String>(
                value: userFilter,
                isDense: true,
                dropdownColor: p.surfaceSolid,
                style: t.bodySmall.copyWith(
                  fontSize: 11.5,
                  color: p.textMuted,
                ),
                items: [
                  DropdownMenuItem(
                    value: 'open',
                    child: Text('Open ($openCount)'),
                  ),
                  DropdownMenuItem(
                    value: 'all',
                    child: Text('All ($allCount)'),
                  ),
                  DropdownMenuItem(
                    value: 'completed',
                    child: Text('Done ($doneCount)'),
                  ),
                ],
                onChanged: (v) {
                  if (v != null) onFilterChanged(v);
                },
              ),
            ),
          ),
        ],
        const Spacer(),
        if (busy)
          const Padding(
            padding: EdgeInsets.only(right: 10),
            child: SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
          ),
        if (onDiscover != null) ...[
          KiteVerbPill(
            label: discovering ? 'Scanning…' : 'Discover',
            secondary: true,
            height: 30,
            icon: Icons.auto_awesome_outlined,
            onPressed: discovering ? null : onDiscover,
          ),
          const SizedBox(width: 6),
        ],
        KiteVerbPill(
          label: 'New',
          secondary: true,
          height: 30,
          icon: Icons.add_rounded,
          onPressed: onAdd,
        ),
      ],
    );
  }
}

class _CreateForm extends StatelessWidget {
  const _CreateForm({
    required this.controller,
    required this.assignee,
    required this.busy,
    required this.onAssignee,
    required this.onCreate,
  });

  final TextEditingController controller;
  final String assignee;
  final bool busy;
  final ValueChanged<String> onAssignee;
  final VoidCallback onCreate;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return KiteCard(
      radius: KiteTokens.radiusMd,
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: controller,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => onCreate(),
            style: t.body,
            decoration: InputDecoration(
              hintText: assignee == 'vigil'
                  ? 'What should Vigil do?'
                  : 'What should happen?',
              hintStyle: t.bodyMuted,
              isDense: true,
              filled: true,
              fillColor: p.surfaceSolid,
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 12,
                vertical: 10,
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(KiteTokens.radiusInner),
                borderSide: BorderSide(color: p.border),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(KiteTokens.radiusInner),
                borderSide: BorderSide(color: p.border),
              ),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              for (final a in const [('user', 'For You'), ('vigil', 'For Vigil')])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: GestureDetector(
                    onTap: () => onAssignee(a.$1),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: assignee == a.$1
                            ? p.panelInsetStrong
                            : Colors.transparent,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                        border: Border.all(
                          color: assignee == a.$1 ? p.borderStrong : p.border,
                        ),
                      ),
                      child: Text(
                        a.$2,
                        style: t.chip.copyWith(
                          fontSize: 11.5,
                          color: assignee == a.$1 ? p.text : p.textMuted,
                        ),
                      ),
                    ),
                  ),
                ),
              const Spacer(),
              KitePrimaryPill(
                label: 'Create',
                height: 34,
                onPressed: busy ? null : onCreate,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _TaskRow extends StatelessWidget {
  const _TaskRow({
    super.key,
    required this.task,
    required this.expanded,
    required this.onToggleExpanded,
    required this.onComplete,
    required this.onRun,
    required this.onDelete,
    required this.onRefreshTasks,
  });

  final TaskDto task;
  final bool expanded;
  final VoidCallback onToggleExpanded;
  final VoidCallback onComplete;
  final VoidCallback onRun;
  final VoidCallback onDelete;
  final VoidCallback onRefreshTasks;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return KiteCard(
      radius: KiteTokens.radiusSm,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (task.isUser)
                GestureDetector(
                  onTap: onComplete,
                  child: Container(
                    width: 20,
                    height: 20,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: task.isDone ? p.btnPrimaryBg : Colors.transparent,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(
                        color: task.isDone ? p.btnPrimaryBg : p.borderStrong,
                      ),
                    ),
                    child: task.isDone
                        ? Icon(
                            Icons.check_rounded,
                            size: 13,
                            color: p.btnPrimaryInk,
                          )
                        : null,
                  ),
                )
              else
                Padding(
                  padding: const EdgeInsets.only(right: 2),
                  child: StatusDot(status: task.status, size: 8),
                ),
              const SizedBox(width: 12),
              Expanded(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: onToggleExpanded,
                  child: Text(
                    task.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: t.bodyCompact.copyWith(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w500,
                      decoration:
                          task.isDone ? TextDecoration.lineThrough : null,
                      color: task.isDone ? p.textMuted : p.text,
                    ),
                  ),
                ),
              ),
              if (!task.isUser) ...[
                const SizedBox(width: 8),
                _RunVerb(status: task.status, onRun: onRun),
              ],
              const SizedBox(width: 2),
              GestureDetector(
                onTap: onToggleExpanded,
                child: Padding(
                  padding: const EdgeInsets.all(4),
                  child: Icon(
                    expanded
                        ? Icons.keyboard_arrow_up_rounded
                        : Icons.keyboard_arrow_down_rounded,
                    size: 18,
                    color: p.textMuted,
                  ),
                ),
              ),
            ],
          ),
          if (expanded) ...[
            const SizedBox(height: 10),
            if (task.isUser)
              _UserTaskDrawer(task: task, onDelete: onDelete)
            else
              _VigilTaskInspector(
                task: task,
                onRunNow: onRun,
                onDelete: onDelete,
                onRefreshTasks: onRefreshTasks,
              ),
          ],
        ],
      ),
    );
  }
}

class _UserTaskDrawer extends StatelessWidget {
  const _UserTaskDrawer({required this.task, required this.onDelete});

  final TaskDto task;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: p.panelInset,
        borderRadius: BorderRadius.circular(KiteTokens.radiusInner),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (task.notes?.isNotEmpty ?? false) ...[
            Text(
              task.notes!,
              style: t.bodyCompact.copyWith(color: p.textSecondary),
            ),
            const SizedBox(height: 8),
          ],
          Row(
            children: [
              _MetaLabel('Status', task.status.replaceAll('_', ' ')),
              if (task.dueAt != null) ...[
                const SizedBox(width: 12),
                _MetaLabel('Due', relativeTime(task.dueAt)),
              ],
              const Spacer(),
              KiteTextButton(
                label: 'Delete',
                icon: Icons.delete_outline,
                color: p.signalVermilion,
                onPressed: onDelete,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _VigilTaskInspector extends StatefulWidget {
  const _VigilTaskInspector({
    required this.task,
    required this.onRunNow,
    required this.onDelete,
    required this.onRefreshTasks,
  });

  final TaskDto task;
  final VoidCallback onRunNow;
  final VoidCallback onDelete;
  final VoidCallback onRefreshTasks;

  @override
  State<_VigilTaskInspector> createState() => _VigilTaskInspectorState();
}

class _VigilTaskInspectorState extends State<_VigilTaskInspector> {
  final _steerCtrl = TextEditingController();
  List<RunStepDto> _steps = const [];
  String? _output;
  String? _steerNotice;

  bool get _isLive =>
      widget.task.status == 'in_progress' ||
      widget.task.status == 'awaiting_approval';

  @override
  void initState() {
    super.initState();
    _loadRun();
  }

  @override
  void didUpdateWidget(_VigilTaskInspector oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.task.lastRunId != widget.task.lastRunId ||
        oldWidget.task.status != widget.task.status) {
      _loadRun();
    }
  }

  @override
  void dispose() {
    _steerCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadRun() async {
    final runId = widget.task.lastRunId;
    if (runId == null || !sl.isRegistered<TasksRemoteSource>()) return;
    final remote = sl<TasksRemoteSource>();
    try {
      final results = await Future.wait([
        remote.getRunSteps(runId).catchError((Object _) => const <RunStepDto>[]),
        remote.getLatestRunOutput(runId).catchError((Object _) => null),
      ]);
      if (!mounted) return;
      setState(() {
        _steps = results[0] as List<RunStepDto>;
        _output = results[1] as String?;
      });
    } catch (_) {}
  }

  Future<void> _steer() async {
    final text = _steerCtrl.text.trim();
    final runId = widget.task.lastRunId;
    if (text.isEmpty ||
        runId == null ||
        !sl.isRegistered<TasksRemoteSource>()) {
      return;
    }
    try {
      await sl<TasksRemoteSource>().steerRun(runId, text);
      if (!mounted) return;
      _steerCtrl.clear();
      setState(() => _steerNotice = 'Steering queued');
      Future<void>.delayed(const Duration(seconds: 2), () {
        if (mounted) setState(() => _steerNotice = null);
      });
    } catch (_) {}
  }

  Future<void> _pauseOrResume() async {
    final runId = widget.task.lastRunId;
    if (runId == null || !sl.isRegistered<TasksRemoteSource>()) return;
    final remote = sl<TasksRemoteSource>();
    if (widget.task.status == 'paused') {
      await remote.resumeRun(runId);
    } else {
      await remote.pauseRun(runId);
    }
    widget.onRefreshTasks();
  }

  Future<void> _stop() async {
    final runId = widget.task.lastRunId;
    if (runId == null || !sl.isRegistered<TasksRemoteSource>()) return;
    await sl<TasksRemoteSource>().cancelRun(runId);
    widget.onRefreshTasks();
  }

  Future<void> _sendToChat() async {
    if (!sl.isRegistered<TasksRemoteSource>()) return;
    await sl<TasksRemoteSource>().sendToChat(widget.task.id);
    if (mounted) {
      GoRouter.maybeOf(context)?.go('/chat');
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final task = widget.task;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: p.panelInset,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: p.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if ((task.instruction ?? task.notes)?.isNotEmpty ?? false) ...[
            Text('INSTRUCTION', style: t.meta.copyWith(letterSpacing: 0.7)),
            const SizedBox(height: 4),
            Text(
              task.instruction ?? task.notes!,
              style: t.bodyCompact.copyWith(color: p.textSecondary),
            ),
            const SizedBox(height: 10),
          ],
          Wrap(
            spacing: 10,
            runSpacing: 4,
            children: [
              _MetaLabel('Status', task.status.replaceAll('_', ' ')),
              if (task.recurrenceRule != null)
                _MetaLabel('Cron', task.recurrenceRule!),
              if (task.lastRunId != null)
                _MetaLabel(
                  'Run',
                  task.lastRunId!.substring(
                    0,
                    task.lastRunId!.length.clamp(0, 8),
                  ),
                ),
            ],
          ),
          if (_steps.isNotEmpty || _isLive) ...[
            const SizedBox(height: 10),
            ThinkingCapsule(
              active: _isLive,
              steps: _steps,
              label: _isLive ? 'Running isolated job' : 'Run trace',
            ),
          ],
          if (_output != null && _output!.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: p.surfaceSolid,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: p.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('OUTPUT', style: t.meta.copyWith(letterSpacing: 0.7)),
                  const SizedBox(height: 6),
                  MarkdownContent(data: _output!, selectable: true),
                ],
              ),
            ),
          ],
          if (task.lastRunId != null &&
              (_isLive || task.status == 'paused')) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.fromLTRB(12, 4, 6, 4),
              decoration: BoxDecoration(
                color: p.surfaceSolid,
                borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                border: Border.all(color: p.border),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _steerCtrl,
                      onSubmitted: (_) => _steer(),
                      style: t.bodyCompact,
                      decoration: InputDecoration(
                        hintText: _steerNotice ?? 'Steer this isolated job…',
                        hintStyle: t.bodySmall,
                        isDense: true,
                        border: InputBorder.none,
                      ),
                    ),
                  ),
                  KiteVerbPill(label: 'Steer', height: 28, onPressed: _steer),
                ],
              ),
            ),
          ],
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (_isLive || task.status == 'paused') ...[
                KiteVerbPill(
                  label: task.status == 'paused' ? 'Resume' : 'Pause',
                  secondary: true,
                  height: 30,
                  onPressed: _pauseOrResume,
                ),
                KiteVerbPill(
                  label: 'Stop',
                  secondary: true,
                  height: 30,
                  onPressed: _stop,
                ),
              ] else
                KiteVerbPill(
                  label: 'Run now',
                  height: 30,
                  onPressed: widget.onRunNow,
                ),
              if (task.lastRunId != null)
                KiteVerbPill(
                  label: 'Add to chat',
                  secondary: true,
                  height: 30,
                  onPressed: _sendToChat,
                ),
              KiteTextButton(
                label: 'Delete',
                icon: Icons.delete_outline,
                color: p.signalVermilion,
                onPressed: widget.onDelete,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _RunVerb extends StatelessWidget {
  const _RunVerb({required this.status, required this.onRun});

  final String status;
  final VoidCallback onRun;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final (label, color) = switch (status) {
      'in_progress' => ('Running', p.signalAmber),
      'awaiting_approval' => ('Review', p.signalAmber),
      'paused' => ('Paused', p.textMuted),
      'failed' => ('Retry', p.signalVermilion),
      'completed' => ('Done', p.signalEmerald),
      _ => ('Run', p.text),
    };
    return GestureDetector(
      onTap: status == 'in_progress' ? null : onRun,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
          border: Border.all(color: color.withValues(alpha: 0.5)),
        ),
        child: Text(
          label,
          style: t.chip.copyWith(fontSize: 11.5, color: color),
        ),
      ),
    );
  }
}

class _RecommendationRow extends StatelessWidget {
  const _RecommendationRow({
    super.key,
    required this.rec,
    required this.onAccept,
    required this.onDismiss,
  });

  final TaskRecommendationDto rec;
  final VoidCallback onAccept;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    return KiteCard(
      radius: KiteTokens.radiusSm,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              KiteTag(
                label: rec.assignee == 'user' ? 'For you' : 'For Vigil',
                tone: rec.assignee == 'user'
                    ? KiteTagTone.neutral
                    : KiteTagTone.proactive,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  rec.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: t.bodyCompact.copyWith(fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            rec.rationale,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: t.bodySmall,
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              KiteVerbPill(label: 'Accept', height: 30, onPressed: onAccept),
              const SizedBox(width: 8),
              KiteVerbPill(
                label: 'Dismiss',
                height: 30,
                secondary: true,
                onPressed: onDismiss,
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MetaLabel extends StatelessWidget {
  const _MetaLabel(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    return Text(
      '${label.toUpperCase()} · ${value.toUpperCase()}',
      style: t.meta.copyWith(letterSpacing: 0.6),
    );
  }
}

class _EmptyPane extends StatelessWidget {
  const _EmptyPane();

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 16),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(KiteTokens.radiusSm),
        border: Border.all(color: p.border),
      ),
      alignment: Alignment.center,
      child: Text(
        'Nothing here yet.',
        style: context.kiteType.bodySmall,
      ),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: p.tagUrgentBg,
        borderRadius: BorderRadius.circular(KiteTokens.radiusSm),
        border: Border.all(color: p.tagUrgentBorder),
      ),
      child: Row(
        children: [
          Icon(Icons.error_outline, size: 16, color: p.signalVermilion),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: t.bodySmall.copyWith(color: p.signalVermilion),
            ),
          ),
          KiteTextButton(label: 'Retry', onPressed: onRetry),
        ],
      ),
    );
  }
}
