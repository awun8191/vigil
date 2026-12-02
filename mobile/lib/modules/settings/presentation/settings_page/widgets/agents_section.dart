import 'package:flutter/material.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/settings_models.dart';
import '../../../data/settings_repository.dart';
import 'settings_primitives.dart';

/// Matches `AgentsSection` (`web/src/components/settings/sections.tsx:2086-2610`):
/// - `Reasoning Depth` (`Main Agent Reasoning` + `Subagent Default Reasoning` with Low/Medium/High)
/// - `Agent Loops & TTLs` editable `ConfigMetricTile`s (`Main Agent Loop`, `Subagent Loop`, `Background Task TTL`, `Subagent TTL`, `Reset`, `Save changes`)
/// - `Proactive Recommender & Escalation` (`Daily Proactive Task Recommender`, `Recommender Effort`, `Blocker Escalation Delivery` dry-run | live)
/// - `Background Tasks Monitor` (queue stat tiles, `SegmentedTabs`, jobs list with cancel CTA).
class AgentsSection extends StatefulWidget {
  const AgentsSection({super.key});

  @override
  State<AgentsSection> createState() => _AgentsSectionState();
}

enum _JobFilter { all, locked, pending, failed, completed }

class _AgentsSectionState extends State<AgentsSection> {
  SettingsRepository? get _repo =>
      sl.isRegistered<SettingsRepository>() ? sl<SettingsRepository>() : null;

  UserSettingsDto _settings = const UserSettingsDto();
  SystemLimitsDto _limits = const SystemLimitsDto();
  QueueStatsDto _stats = const QueueStatsDto();
  List<JobItemDto> _jobs = const [];
  _JobFilter _jobFilter = _JobFilter.all;
  bool _loading = true;
  bool _savingLimits = false;

  final _mainCtrl = TextEditingController();
  final _subCtrl = TextEditingController();
  final _bgTtlCtrl = TextEditingController();
  final _subTtlCtrl = TextEditingController();

  String? _reasoningFeedback;
  bool _reasoningError = false;
  String? _limitsFeedback;
  bool _limitsError = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _mainCtrl.dispose();
    _subCtrl.dispose();
    _bgTtlCtrl.dispose();
    _subTtlCtrl.dispose();
    super.dispose();
  }

  void _syncDrafts(UserSettingsDto s, SystemLimitsDto l) {
    _mainCtrl.text =
        '${s.mainAgentMaxIterations > 0 ? s.mainAgentMaxIterations : l.maxStepsPerRun}';
    _subCtrl.text = '${s.subagentMaxIterations}';
    _bgTtlCtrl.text = '${s.backgroundTaskTtlSeconds}';
    _subTtlCtrl.text = '${s.subagentTtlSeconds}';
  }

  Future<void> _load() async {
    final repo = _repo;
    if (repo == null) {
      setState(() => _loading = false);
      return;
    }
    try {
      final results = await Future.wait([
        repo.getUserSettings().catchError((Object _) => const UserSettingsDto()),
        repo.getLimits().catchError((Object _) => const SystemLimitsDto()),
        repo.getQueueStats().catchError((Object _) => const QueueStatsDto()),
        repo
            .listJobs(
              status: _jobFilter == _JobFilter.all ? null : _jobFilter.name,
            )
            .catchError((Object _) => const <JobItemDto>[]),
      ]);
      if (!mounted) return;
      final s = results[0] as UserSettingsDto;
      final l = results[1] as SystemLimitsDto;
      _syncDrafts(s, l);
      setState(() {
        _settings = s;
        _limits = l;
        _stats = results[2] as QueueStatsDto;
        _jobs = results[3] as List<JobItemDto>;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _refreshJobs() async {
    final repo = _repo;
    if (repo == null) return;
    final results = await Future.wait([
      repo.getQueueStats().catchError((Object _) => _stats),
      repo
          .listJobs(
            status: _jobFilter == _JobFilter.all ? null : _jobFilter.name,
          )
          .catchError((Object _) => _jobs),
    ]);
    if (!mounted) return;
    setState(() {
      _stats = results[0] as QueueStatsDto;
      _jobs = results[1] as List<JobItemDto>;
    });
  }

  Future<void> _patch(Map<String, dynamic> body, {String? okMessage}) async {
    final repo = _repo;
    if (repo == null) return;
    try {
      final next = await repo.updateUserSettings(body);
      if (!mounted) return;
      setState(() {
        _settings = next;
        if (okMessage != null) {
          _reasoningError = false;
          _reasoningFeedback = okMessage;
        }
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _reasoningError = true;
          _reasoningFeedback = '$e';
        });
      }
    }
  }

  Future<void> _saveLimits() async {
    final repo = _repo;
    if (repo == null || _savingLimits) return;
    final mainMax = int.tryParse(_mainCtrl.text.trim());
    final subMax = int.tryParse(_subCtrl.text.trim());
    final bgTtl = int.tryParse(_bgTtlCtrl.text.trim());
    final subTtl = int.tryParse(_subTtlCtrl.text.trim());

    if (mainMax == null ||
        mainMax < 1 ||
        mainMax > 200 ||
        subMax == null ||
        subMax < 1 ||
        subMax > 100 ||
        bgTtl == null ||
        bgTtl < 30 ||
        bgTtl > 86400 ||
        subTtl == null ||
        subTtl < 30 ||
        subTtl > 86400) {
      setState(() {
        _limitsError = true;
        _limitsFeedback =
            'Valid ranges: Main (1–200), Subagent (1–100), TTLs (30–86400s).';
      });
      return;
    }
    setState(() {
      _savingLimits = true;
      _limitsFeedback = null;
    });
    try {
      final next = await repo.updateUserSettings({
        'main_agent_max_iterations': mainMax,
        'subagent_max_iterations': subMax,
        'background_task_ttl_seconds': bgTtl,
        'subagent_ttl_seconds': subTtl,
      });
      if (!mounted) return;
      _syncDrafts(next, _limits);
      setState(() {
        _settings = next;
        _savingLimits = false;
        _limitsError = false;
        _limitsFeedback = 'Saved agent loop limits and TTLs.';
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _savingLimits = false;
          _limitsError = true;
          _limitsFeedback = '$e';
        });
      }
    }
  }

  String _formatDurationHint(String raw) {
    final sec = int.tryParse(raw.trim());
    if (sec == null || sec <= 0) return '';
    if (sec >= 3600) {
      final h = sec ~/ 3600;
      final m = ((sec % 3600) / 60).round();
      return m > 0 ? '${h}h ${m}m' : '${h}h';
    }
    if (sec >= 60) return '${(sec / 60).round()}m';
    return '${sec}s';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    if (_loading) {
      return const Padding(
        padding: EdgeInsets.all(32),
        child: Center(child: CircularProgressIndicator()),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // 1. Reasoning Depth
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Reasoning Depth', style: t.cardTitle.copyWith(fontSize: 15)),
              const SizedBox(height: 3),
              Text(
                'Higher reasoning improves complex planning and verification; lower reasoning reduces latency.',
                style: t.bodySmall.copyWith(fontSize: 12),
              ),
              const SizedBox(height: 14),
              _EffortRow(
                title: 'Main Agent Reasoning',
                description: 'Reasoning effort used for primary conversational runs.',
                value: _settings.mainAgentReasoningEffort,
                onChanged: (v) => _patch(
                  {'main_agent_reasoning_effort': v},
                  okMessage: 'Main agent reasoning set to $v.',
                ),
              ),
              const SizedBox(height: 10),
              _EffortRow(
                title: 'Subagent Default Reasoning',
                description:
                    'Default reasoning effort inherited by background subagents.',
                value: _settings.subagentReasoningEffort,
                onChanged: (v) => _patch(
                  {'subagent_reasoning_effort': v},
                  okMessage: 'Default subagent reasoning set to $v.',
                ),
              ),
              if (_reasoningFeedback != null) ...[
                const SizedBox(height: 10),
                SettingsFeedbackBanner(
                  message: _reasoningFeedback!,
                  isError: _reasoningError,
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 2. Agent Loops & TTLs
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Agent Loops & TTLs',
                          style: t.cardTitle.copyWith(fontSize: 15),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Applies to new primary runs, child subagents, and background worker jobs.',
                          style: t.bodySmall.copyWith(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: _MetricTile(
                      label: 'Main Agent Loop',
                      hint: '1–200',
                      unit: 'turns',
                      controller: _mainCtrl,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _MetricTile(
                      label: 'Subagent Loop',
                      hint: '1–100',
                      unit: 'turns',
                      controller: _subCtrl,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: _MetricTile(
                      label: 'Background Task TTL',
                      hint: _formatDurationHint(_bgTtlCtrl.text),
                      unit: 'sec',
                      controller: _bgTtlCtrl,
                      onChanged: (_) => setState(() {}),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _MetricTile(
                      label: 'Subagent TTL',
                      hint: _formatDurationHint(_subTtlCtrl.text),
                      unit: 'sec',
                      controller: _subTtlCtrl,
                      onChanged: (_) => setState(() {}),
                    ),
                  ),
                ],
              ),
              if (_limitsFeedback != null) ...[
                const SizedBox(height: 10),
                SettingsFeedbackBanner(
                  message: _limitsFeedback!,
                  isError: _limitsError,
                ),
              ],
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  Pressable(
                    onTap: () => setState(() => _syncDrafts(_settings, _limits)),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      child: Text(
                        'Reset',
                        style: t.chip.copyWith(fontSize: 12, color: p.textMuted),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Pressable(
                    onTap: _savingLimits ? null : _saveLimits,
                    scale: 0.96,
                    child: Container(
                      height: 36,
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      decoration: BoxDecoration(
                        color: p.btnPrimaryBg,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        _savingLimits ? 'Saving...' : 'Save changes',
                        style: t.chip.copyWith(
                          fontSize: 12.5,
                          color: p.btnPrimaryInk,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 3. Proactive Recommender & Escalation
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Proactive Recommender & Escalation',
                style: t.cardTitle.copyWith(fontSize: 15),
              ),
              const SizedBox(height: 3),
              Text(
                'Configure daily evidence-based task suggestions and how stalled approvals escalate.',
                style: t.bodySmall.copyWith(fontSize: 12),
              ),
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                decoration: BoxDecoration(
                  color: p.panelInset,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Daily Proactive Task Recommender',
                            style: t.bodyCompact.copyWith(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            'Surfaces opt-in task suggestions from USER.md, MEMORY.md, and unresolved errata.',
                            style: t.bodySmall.copyWith(fontSize: 11.5),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 10),
                    SettingsToggleSwitch(
                      checked: _settings.recommenderEnabled,
                      onToggle: () => _patch({
                        'recommender_enabled': !_settings.recommenderEnabled,
                      }),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              _EffortRow(
                title: 'Recommender Effort',
                description: 'Uses Fast LLM by default unless overridden.',
                value: _settings.recommenderEffort,
                onChanged: (v) => _patch({'recommender_effort': v}),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                decoration: BoxDecoration(
                  color: p.panelInset,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Blocker Escalation Delivery',
                      style: t.bodyCompact.copyWith(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'Dry-run logs stalled approvals to audit_log; Live also dispatches ntfy push alerts.',
                      style: t.bodySmall.copyWith(fontSize: 11.5),
                    ),
                    const SizedBox(height: 10),
                    SettingsSegmentedTabs<String>(
                      options: const [
                        ('dry-run', 'Dry-run'),
                        ('live', 'Live'),
                      ],
                      value: _settings.blockerEscalationMode,
                      onChanged: (m) => _patch({'blocker_escalation_mode': m}),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // 4. Background Tasks Monitor
        KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Background Tasks Monitor',
                          style: t.cardTitle.copyWith(fontSize: 15),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'Live worker queue snapshots',
                          style: t.bodySmall.copyWith(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  Pressable(
                    onTap: _refreshJobs,
                    child: Container(
                      height: 32,
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        color: p.panelInsetStrong,
                        borderRadius: BorderRadius.circular(
                          KiteTokens.radiusFull,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.refresh_rounded,
                            size: 13,
                            color: p.textMuted,
                          ),
                          const SizedBox(width: 5),
                          Text('Refresh', style: t.chip.copyWith(fontSize: 11.5)),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Expanded(
                    child: _QueueStatTile(
                      label: 'Running',
                      count: _stats.locked,
                      dotColor: p.signalAmber,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _QueueStatTile(
                      label: 'Pending',
                      count: _stats.pending,
                      dotColor: p.textMuted,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: _QueueStatTile(
                      label: 'Done',
                      count: _stats.completed,
                      dotColor: p.signalEmerald,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: _QueueStatTile(
                      label: 'Failed',
                      count: _stats.failed,
                      dotColor: p.signalVermilion,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              SettingsSegmentedTabs<_JobFilter>(
                value: _jobFilter,
                onChanged: (next) {
                  setState(() => _jobFilter = next);
                  _refreshJobs();
                },
                options: const [
                  (_JobFilter.all, 'All'),
                  (_JobFilter.locked, 'Running'),
                  (_JobFilter.pending, 'Pending'),
                  (_JobFilter.failed, 'Failed'),
                  (_JobFilter.completed, 'Done'),
                ],
              ),
              const SizedBox(height: 12),
              if (_jobs.isEmpty)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 18,
                  ),
                  decoration: BoxDecoration(
                    color: p.panelInsetStrong,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Text(
                    'No background tasks match this filter.',
                    textAlign: TextAlign.center,
                    style: t.bodySmall.copyWith(fontSize: 12.5),
                  ),
                )
              else
                for (final job in _jobs) ...[
                  Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 11,
                    ),
                    decoration: BoxDecoration(
                      color: p.panelInsetStrong,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Container(
                                    width: 6,
                                    height: 6,
                                    decoration: BoxDecoration(
                                      color: job.status == 'completed'
                                          ? p.signalEmerald
                                          : job.status == 'failed'
                                          ? p.signalVermilion
                                          : job.status == 'locked'
                                          ? p.signalAmber
                                          : p.textMuted,
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                  const SizedBox(width: 7),
                                  Flexible(
                                    child: Text(
                                      job.displayLabel,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: t.bodyCompact.copyWith(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w500,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    job.status == 'locked'
                                        ? 'running'
                                        : job.status,
                                    style: t.meta.copyWith(
                                      fontSize: 11,
                                      color: p.textMuted,
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${job.type} · ${job.attempts}/${job.maxAttempts} attempts',
                                style: t.mono.copyWith(
                                  fontSize: 11,
                                  color: p.textMuted,
                                ),
                              ),
                              if (job.lastError != null &&
                                  job.lastError!.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 3),
                                  child: Text(
                                    job.lastError!,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: t.bodySmall.copyWith(
                                      fontSize: 11.5,
                                      color: p.signalVermilion,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                        if (job.isActive) ...[
                          const SizedBox(width: 8),
                          Pressable(
                            onTap: () => _repo
                                ?.cancelJob(job.id)
                                .then((_) => _refreshJobs()),
                            child: Container(
                              height: 30,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 11,
                              ),
                              decoration: BoxDecoration(
                                color: p.signalVermilion.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(
                                  KiteTokens.radiusFull,
                                ),
                              ),
                              alignment: Alignment.center,
                              child: Text(
                                'Cancel',
                                style: t.chip.copyWith(
                                  fontSize: 11.5,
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
        ),
      ],
    );
  }
}

class _EffortRow extends StatelessWidget {
  const _EffortRow({
    required this.title,
    required this.description,
    required this.value,
    required this.onChanged,
  });

  final String title;
  final String description;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: p.panelInset,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: t.bodyCompact.copyWith(
              fontSize: 13.5,
              fontWeight: FontWeight.w500,
            ),
          ),
          const SizedBox(height: 2),
          Text(description, style: t.bodySmall.copyWith(fontSize: 11.5)),
          const SizedBox(height: 10),
          SettingsSegmentedTabs<String>(
            options: const [
              ('low', 'Low'),
              ('medium', 'Medium'),
              ('high', 'High'),
            ],
            value: value,
            onChanged: onChanged,
          ),
        ],
      ),
    );
  }
}

class _MetricTile extends StatelessWidget {
  const _MetricTile({
    required this.label,
    required this.hint,
    required this.unit,
    required this.controller,
    this.onChanged,
  });

  final String label;
  final String hint;
  final String unit;
  final TextEditingController controller;
  final ValueChanged<String>? onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: t.meta.copyWith(fontSize: 11.5, color: p.textMuted),
                ),
              ),
              if (hint.isNotEmpty)
                Text(
                  hint,
                  style: t.meta.copyWith(fontSize: 11, color: p.textMuted),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Expanded(
                child: TextField(
                  controller: controller,
                  keyboardType: TextInputType.number,
                  onChanged: onChanged,
                  style: t.serifGreeting.copyWith(fontSize: 22),
                  decoration: const InputDecoration(
                    isDense: true,
                    border: InputBorder.none,
                    contentPadding: EdgeInsets.zero,
                  ),
                ),
              ),
              Text(
                unit,
                style: t.meta.copyWith(fontSize: 12, color: p.textMuted),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _QueueStatTile extends StatelessWidget {
  const _QueueStatTile({
    required this.label,
    required this.count,
    required this.dotColor,
  });

  final String label;
  final int count;
  final Color dotColor;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: dotColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: t.meta.copyWith(fontSize: 11.5, color: p.textMuted),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text('$count', style: t.cardTitle.copyWith(fontSize: 18)),
        ],
      ),
    );
  }
}
