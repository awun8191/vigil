import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../../core/di/injection.dart';
import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/document_modal.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/markdown_content.dart';
import '../../../../../shared/widgets/pressable.dart';
import '../../../data/models/chat_models.dart';
import '../../../data/sources/chat_remote_source.dart';

/// Floating background subagents pill & inspector drawer above `InputPill`
/// matching `web/src/components/chat/SubagentTray.tsx`.
class SubagentTray extends StatefulWidget {
  const SubagentTray({
    super.key,
    required this.sessionId,
    this.runActive = false,
  });

  final String sessionId;
  final bool runActive;

  @override
  State<SubagentTray> createState() => _SubagentTrayState();
}

class _SubagentTrayState extends State<SubagentTray> {
  final Set<String> _dismissedIds = {};
  final DateTime _mountedAt = DateTime.now();
  List<SubagentRunDto> _subagents = const [];
  bool _expanded = false;
  String? _steeringRunId;
  final _steerCtrl = TextEditingController();
  String _steerPriority = 'next_step';
  Timer? _pollTimer;

  ChatRemoteSource? get _remote =>
      sl.isRegistered<ChatRemoteSource>() ? sl<ChatRemoteSource>() : null;

  @override
  void initState() {
    super.initState();
    _syncPolling();
    _fetch();
  }

  @override
  void didUpdateWidget(SubagentTray oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.sessionId != widget.sessionId) {
      _dismissedIds.clear();
      _subagents = const [];
      _syncPolling();
      _fetch();
    } else if (oldWidget.runActive != widget.runActive) {
      _syncPolling();
      _fetch();
    }
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _steerCtrl.dispose();
    super.dispose();
  }

  void _syncPolling() {
    final shouldPoll = widget.runActive || _subagents.any((s) => s.isActive);
    if (shouldPoll && _pollTimer == null) {
      _pollTimer = Timer.periodic(const Duration(seconds: 6), (_) => _fetch());
    } else if (!shouldPoll && _pollTimer != null) {
      _pollTimer?.cancel();
      _pollTimer = null;
    }
  }

  Future<void> _fetch() async {
    final remote = _remote;
    if (remote == null || widget.sessionId.isEmpty) return;
    try {
      final list = await remote.listSubagents(sessionId: widget.sessionId);
      if (mounted) {
        setState(() => _subagents = list);
        _syncPolling();
      }
    } catch (_) {
      // Quietly ignore transient network/offline errors.
    }
  }

  List<SubagentRunDto> get _visible => _subagents.where((item) {
    if (item.isActive) return true;
    if (_dismissedIds.contains(item.runId)) return false;
    if (item.viewedAt != null || item.injectedAt != null) {
      final ts = item.completedAt ?? item.createdAt;
      if (ts != null && ts.isBefore(_mountedAt)) return false;
    }
    return true;
  }).toList(growable: false);

  Color _statusDot(KitePalette p, String status) => switch (status) {
    'completed' => p.signalEmerald,
    'failed' => p.signalVermilion,
    'cancelled' => p.textMuted,
    _ => p.signalAmber,
  };

  String _statusLabel(String status) => switch (status) {
    'queued' => 'Queued',
    'running' => 'Running',
    'completed' => 'Completed',
    'failed' => 'Failed',
    'cancelled' => 'Stopped',
    _ => status,
  };

  Future<void> _openInspect(SubagentRunDto sub) async {
    var snapshot = sub;
    try {
      snapshot = await _remote?.viewSubagent(sub.runId) ?? sub;
    } catch (_) {}
    if (!mounted) return;
    await DocumentModal.show<void>(
      context,
      title: 'Subagent · ${snapshot.role}',
      child: _SubagentProvenanceSheet(run: snapshot),
    );
    _fetch();
  }

  Future<void> _sendSteer(String runId) async {
    final text = _steerCtrl.text.trim();
    if (text.isEmpty || _remote == null) return;
    try {
      await _remote!.steerRun(
        runId: runId,
        instruction: text,
        priority: _steerPriority,
      );
      if (mounted) {
        _steerCtrl.clear();
        setState(() => _steeringRunId = null);
      }
      _fetch();
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final visible = _visible;
    if (visible.isEmpty) return const SizedBox.shrink();

    final p = context.kite;
    final t = context.kiteType;
    final activeCount = visible.where((s) => s.isActive).length;
    final hasActive = activeCount > 0;
    final finished = visible.where((s) => !s.isActive).toList(growable: false);

    final summaryText = visible.length == 1
        ? '${visible.first.role} · ${_statusLabel(visible.first.status)}'
        : '${visible.length} subagents · ${hasActive ? '$activeCount running' : '${finished.length} finished'}';
    final dotColor = hasActive
        ? p.signalAmber
        : visible.any((s) => s.status == 'failed')
        ? p.signalVermilion
        : p.signalEmerald;

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
      child: !_expanded
          ? Center(
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: p.surfaceSolid,
                  borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  border: Border.all(color: p.border),
                  boxShadow: p.cardShadow,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Pressable(
                      onTap: () => setState(() => _expanded = true),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.smart_toy_outlined,
                            size: 14,
                            color: p.textMuted,
                          ),
                          const SizedBox(width: 7),
                          Container(
                            width: 7,
                            height: 7,
                            decoration: BoxDecoration(
                              color: dotColor,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 7),
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 210),
                            child: Text(
                              summaryText,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: t.chip.copyWith(fontSize: 12),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Icon(
                            Icons.keyboard_arrow_up_rounded,
                            size: 16,
                            color: p.textMuted,
                          ),
                        ],
                      ),
                    ),
                    if (!hasActive && finished.isNotEmpty) ...[
                      const SizedBox(width: 6),
                      Pressable(
                        onTap: () => setState(() {
                          for (final s in finished) {
                            _dismissedIds.add(s.runId);
                          }
                        }),
                        child: Icon(
                          Icons.close_rounded,
                          size: 14,
                          color: p.textMuted,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            )
          : KiteCard(
              radius: 22,
              color: p.surfaceSolid,
              padding: EdgeInsets.zero,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 9,
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Pressable(
                            onTap: () => setState(() => _expanded = false),
                            child: Row(
                              children: [
                                Icon(
                                  Icons.smart_toy_outlined,
                                  size: 14,
                                  color: p.textMuted,
                                ),
                                const SizedBox(width: 7),
                                Container(
                                  width: 7,
                                  height: 7,
                                  decoration: BoxDecoration(
                                    color: dotColor,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                                const SizedBox(width: 7),
                                Expanded(
                                  child: Text(
                                    summaryText,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: t.chip.copyWith(fontSize: 12),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        if (finished.isNotEmpty)
                          Pressable(
                            onTap: () => setState(() {
                              for (final s in finished) {
                                _dismissedIds.add(s.runId);
                              }
                              if (finished.length == visible.length) {
                                _expanded = false;
                              }
                            }),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 4,
                              ),
                              child: Text(
                                'Clear finished',
                                style: t.meta.copyWith(
                                  fontSize: 11,
                                  color: p.textMuted,
                                ),
                              ),
                            ),
                          ),
                        Pressable(
                          onTap: () => setState(() => _expanded = false),
                          child: Icon(
                            Icons.keyboard_arrow_down_rounded,
                            size: 17,
                            color: p.textMuted,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Divider(color: p.border, height: 1),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 220),
                    child: ListView.separated(
                      shrinkWrap: true,
                      padding: EdgeInsets.zero,
                      itemCount: visible.length,
                      separatorBuilder: (_, _) =>
                          Divider(color: p.border, height: 1),
                      itemBuilder: (ctx, idx) {
                        final sub = visible[idx];
                        final isSteering = _steeringRunId == sub.runId;
                        return Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Container(
                                    width: 7,
                                    height: 7,
                                    decoration: BoxDecoration(
                                      color: _statusDot(p, sub.status),
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                  const SizedBox(width: 7),
                                  Expanded(
                                    child: Text(
                                      '${sub.role} · ${_statusLabel(sub.status)}${sub.stepCount > 0 ? ' (${sub.stepCount})' : ''}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: t.bodyCompact.copyWith(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  if (sub.isActive) ...[
                                    Pressable(
                                      onTap: () => setState(() {
                                        _steeringRunId = isSteering
                                            ? null
                                            : sub.runId;
                                        _steerCtrl.clear();
                                      }),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 4,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.panelInsetStrong,
                                          borderRadius: BorderRadius.circular(
                                            KiteTokens.radiusFull,
                                          ),
                                        ),
                                        child: Text(
                                          isSteering ? 'Close' : 'Steer',
                                          style: t.chip.copyWith(fontSize: 11),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Pressable(
                                      onTap: () => _remote
                                          ?.cancelRun(runId: sub.runId)
                                          .then((_) => _fetch()),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 4,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.signalVermilion.withValues(
                                            alpha: 0.14,
                                          ),
                                          borderRadius: BorderRadius.circular(
                                            KiteTokens.radiusFull,
                                          ),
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
                                  ] else
                                    Pressable(
                                      onTap: () => _openInspect(sub),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 4,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.btnPrimaryBg,
                                          borderRadius: BorderRadius.circular(
                                            KiteTokens.radiusFull,
                                          ),
                                        ),
                                        child: Text(
                                          'View',
                                          style: t.chip.copyWith(
                                            fontSize: 11,
                                            color: p.btnPrimaryInk,
                                          ),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                              if (sub.isActive && isSteering) ...[
                                const SizedBox(height: 8),
                                Row(
                                  children: [
                                    Expanded(
                                      child: TextField(
                                        controller: _steerCtrl,
                                        style: t.bodyCompact.copyWith(
                                          fontSize: 12,
                                        ),
                                        onSubmitted: (_) =>
                                            _sendSteer(sub.runId),
                                        decoration: InputDecoration(
                                          isDense: true,
                                          hintText: 'Steer subagent mid-run...',
                                          filled: true,
                                          fillColor: p.panelInset,
                                          contentPadding:
                                              const EdgeInsets.symmetric(
                                                horizontal: 10,
                                                vertical: 8,
                                              ),
                                          border: OutlineInputBorder(
                                            borderRadius: BorderRadius.circular(
                                              KiteTokens.radiusFull,
                                            ),
                                            borderSide: BorderSide(
                                              color: p.border,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Pressable(
                                      onTap: () => setState(() {
                                        _steerPriority =
                                            _steerPriority == 'next_step'
                                            ? 'urgent'
                                            : 'next_step';
                                      }),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                          vertical: 6,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.panelInsetStrong,
                                          borderRadius: BorderRadius.circular(
                                            KiteTokens.radiusFull,
                                          ),
                                        ),
                                        child: Text(
                                          _steerPriority == 'urgent'
                                              ? 'Urgent'
                                              : 'Next',
                                          style: t.chip.copyWith(fontSize: 10.5),
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 6),
                                    Pressable(
                                      onTap: () => _sendSteer(sub.runId),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 6,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.btnPrimaryBg,
                                          borderRadius: BorderRadius.circular(
                                            KiteTokens.radiusFull,
                                          ),
                                        ),
                                        child: Text(
                                          'Send',
                                          style: t.chip.copyWith(
                                            fontSize: 11,
                                            color: p.btnPrimaryInk,
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}

class _SubagentProvenanceSheet extends StatelessWidget {
  const _SubagentProvenanceSheet({required this.run});

  final SubagentRunDto run;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return KiteCard(
      radius: 26,
      color: p.surfaceSolid,
      padding: const EdgeInsets.all(18),
      child: ListView(
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: p.panelInset,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('PROVENANCE', style: t.eyebrow),
                const SizedBox(height: 8),
                Text(
                  'Run ${run.runId.length > 12 ? run.runId.substring(0, 12) : run.runId} · ${run.status} · ${run.stepCount} steps · \$${run.costUsd.toStringAsFixed(4)}',
                  style: t.mono.copyWith(fontSize: 11.5, color: p.textSecondary),
                ),
                const SizedBox(height: 4),
                Text(
                  'Reasoning: ${run.reasoningEffort ?? 'default'} · ${run.injectedAt != null ? 'Summary injected' : 'Queued for follow-up'}',
                  style: t.bodySmall.copyWith(fontSize: 12),
                ),
              ],
            ),
          ),
          if (run.compressedSummary != null &&
              run.compressedSummary!.isNotEmpty) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: p.panelInsetStrong,
                borderRadius: BorderRadius.circular(18),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('COMPRESSED SUMMARY', style: t.eyebrow),
                  const SizedBox(height: 8),
                  MarkdownContent(data: run.compressedSummary!, selectable: true),
                ],
              ),
            ),
          ],
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: p.panelInset,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: p.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('FULL OUTPUT', style: t.eyebrow),
                const SizedBox(height: 8),
                if (run.error != null && run.error!.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(
                      run.error!,
                      style: t.bodySmall.copyWith(color: p.signalVermilion),
                    ),
                  ),
                MarkdownContent(
                  data: (run.fullOutput?.isNotEmpty == true)
                      ? run.fullOutput!
                      : '(No output produced.)',
                  selectable: true,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
