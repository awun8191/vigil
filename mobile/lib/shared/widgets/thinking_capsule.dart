import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/di/injection.dart';
import '../../core/router/chat_intent.dart';
import '../../core/theme/kite_theme.dart';
import '../../modules/chat/data/models/chat_models.dart';
import 'kite_card.dart';
import 'kite_indicators.dart';
import 'pressable.dart';

/// Frosted status capsule & semantic left-rail step timeline matching
/// `web/src/components/chat/ThinkingCapsule.tsx`:
/// - Pairs `tool_call` + `tool_result` by `tool_call_id` or `tool_name`
/// - Respects `AppChromeCoordinator.showReasoningDetails` toggle
/// - Renders live elapsed seconds counter + `Pause` / `Resume` / `Stop` controls when active
/// - Always surfaces `approval_required` alerts even if reasoning trace is collapsed.
class ThinkingCapsule extends StatefulWidget {
  const ThinkingCapsule({
    super.key,
    this.label = 'Thinking',
    this.active = true,
    this.paused = false,
    this.steps = const [],
    this.defaultOpen = false,
    this.onPause,
    this.onResume,
    this.onStop,
  });

  final String label;
  final bool active;
  final bool paused;
  final List<RunStepDto> steps;
  final bool defaultOpen;
  final VoidCallback? onPause;
  final VoidCallback? onResume;
  final VoidCallback? onStop;

  @override
  State<ThinkingCapsule> createState() => _ThinkingCapsuleState();
}

class _TimelineEntry {
  _TimelineEntry({
    required this.kind,
    required this.title,
    this.detail,
    this.completed = false,
    this.failed = false,
  });

  final String kind; // 'thought' | 'tool' | 'approval'
  final String title;
  final String? detail;
  bool completed;
  bool failed;
}

class _ThinkingCapsuleState extends State<ThinkingCapsule> {
  late bool _open = widget.defaultOpen || widget.active;
  int _elapsedSeconds = 0;
  Timer? _ticker;

  @override
  void initState() {
    super.initState();
    _syncTicker();
  }

  @override
  void didUpdateWidget(ThinkingCapsule oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.active != oldWidget.active) {
      _syncTicker();
      if (widget.active) _open = true;
    }
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  void _syncTicker() {
    _ticker?.cancel();
    _ticker = null;
    if (!widget.active) {
      _elapsedSeconds = 0;
      return;
    }
    final startedAt = DateTime.now();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {
        _elapsedSeconds = DateTime.now().difference(startedAt).inSeconds;
      });
    });
  }

  List<_TimelineEntry> _buildTimeline() {
    final items = <_TimelineEntry>[];
    final byCallId = <String, int>{};

    for (final s in widget.steps) {
      if (s.eventType == 'message_delta' ||
          s.eventType == 'run_completed' ||
          s.eventType == 'run_failed') {
        continue;
      }
      if (s.eventType == 'thought') {
        final content =
            (s.payload['content'] ??
                    s.payload['thought'] ??
                    s.payload['summary'] ??
                    s.payload['text'] ??
                    s.payload['delta'])
                ?.toString()
                .trim();
        if (content == null || content.isEmpty) continue;
        if (items.isNotEmpty &&
            items.last.kind == 'thought' &&
            items.last.title == content) {
          continue;
        }
        items.add(_TimelineEntry(kind: 'thought', title: content));
      } else if (s.eventType == 'tool_call') {
        final callId = s.payload['tool_call_id']?.toString();
        final tool = (s.payload['tool_name'] ?? s.payload['tool'] ?? 'tool')
            .toString();
        final args = s.payload['arguments'];
        String? detail;
        if (tool == 'bash' && args is Map && args['command'] is String) {
          detail = '\$ ${args['command']}';
        } else if (args is Map && args.isNotEmpty) {
          detail = args.keys.take(3).join(', ');
        }
        final entry = _TimelineEntry(
          kind: 'tool',
          title: tool.replaceAll('_', ' '),
          detail: detail,
        );
        if (callId != null) byCallId[callId] = items.length;
        items.add(entry);
      } else if (s.eventType == 'tool_result') {
        final callId = s.payload['tool_call_id']?.toString();
        final result = s.payload['result'];
        final isError = result is Map && result['ok'] == false;
        final idx = callId != null ? byCallId[callId] : null;
        if (idx != null && idx < items.length) {
          items[idx].completed = true;
          items[idx].failed = isError;
        } else {
          final tool = (s.payload['tool_name'] ?? 'tool').toString();
          items.add(
            _TimelineEntry(
              kind: 'tool',
              title: tool.replaceAll('_', ' '),
              completed: true,
              failed: isError,
            ),
          );
        }
      } else if (s.eventType == 'approval_required') {
        final tool = (s.payload['tool_name'] ?? 'action').toString();
        items.add(
          _TimelineEntry(
            kind: 'approval',
            title: 'Waiting for approval · $tool',
          ),
        );
      }
    }
    return items;
  }

  String _summaryLabel(List<_TimelineEntry> items) {
    final toolCount = items.where((e) => e.kind == 'tool').length;
    if (widget.active) {
      if (widget.paused) return 'Paused by user';
      if (items.isNotEmpty) {
        final latest = items.last;
        if (latest.kind == 'tool' && !latest.completed) {
          return 'Running ${latest.title}...';
        }
        if (latest.kind == 'tool' && latest.completed) {
          return 'Synthesizing response...';
        }
      }
      return widget.label;
    }
    if (toolCount > 0) {
      return toolCount == 1
          ? 'Executed 1 action'
          : 'Executed $toolCount actions';
    }
    if (items.isNotEmpty) return 'Thought process';
    return widget.label;
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final coordinator = sl.isRegistered<AppChromeCoordinator>()
        ? sl<AppChromeCoordinator>()
        : null;
    final showDetails = coordinator?.showReasoningDetails ?? true;

    final items = _buildTimeline();
    final visibleItems = showDetails
        ? items
        : items.where((i) => i.kind == 'approval').toList(growable: false);
    final canExpand = showDetails && items.isNotEmpty;
    final showTrace =
        showDetails ? (_open && visibleItems.isNotEmpty) : visibleItems.isNotEmpty;

    return Align(
      alignment: Alignment.centerLeft,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Wrap(
            spacing: 6,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Pressable(
                onTap: canExpand ? () => setState(() => _open = !_open) : null,
                scale: 0.98,
                child: GlassPill(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 8,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (widget.active && !widget.paused)
                        const ThinkingDots()
                      else
                        Icon(
                          widget.paused
                              ? Icons.pause_circle_outline_rounded
                              : Icons.auto_awesome_outlined,
                          size: 13,
                          color: p.textMuted,
                        ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          _summaryLabel(items),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodyCompact.copyWith(
                            fontSize: 12.5,
                            color: p.textSecondary,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                      if (widget.active && _elapsedSeconds > 0) ...[
                        const SizedBox(width: 6),
                        Text(
                          '· ${_elapsedSeconds}s',
                          style: t.meta.copyWith(
                            fontSize: 11.5,
                            color: p.textMuted,
                          ),
                        ),
                      ],
                      if (canExpand) ...[
                        const SizedBox(width: 6),
                        AnimatedRotation(
                          turns: _open ? 0.5 : 0,
                          duration: const Duration(milliseconds: 160),
                          child: Icon(
                            Icons.keyboard_arrow_down_rounded,
                            size: 15,
                            color: p.textMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              if (widget.active && !widget.paused && widget.onPause != null)
                _ControlPill(
                  icon: Icons.pause_rounded,
                  label: 'Pause',
                  onTap: widget.onPause!,
                ),
              if (widget.active && widget.paused && widget.onResume != null)
                _ControlPill(
                  icon: Icons.play_arrow_rounded,
                  label: 'Resume',
                  onTap: widget.onResume!,
                ),
              if (widget.active && widget.onStop != null)
                _ControlPill(
                  icon: Icons.stop_rounded,
                  label: 'Stop',
                  onTap: widget.onStop!,
                  danger: true,
                ),
            ],
          ),
          if (showTrace) ...[
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.only(left: 12),
              child: Container(
                padding: const EdgeInsets.only(left: 14),
                decoration: BoxDecoration(
                  border: Border(
                    left: BorderSide(color: p.borderStrong, width: 1),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (var i = 0; i < visibleItems.length; i++) ...[
                      if (i > 0) const SizedBox(height: 8),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Icon(
                              visibleItems[i].kind == 'thought'
                                  ? Icons.circle
                                  : visibleItems[i].kind == 'approval'
                                  ? Icons.shield_outlined
                                  : visibleItems[i].failed
                                  ? Icons.error_outline_rounded
                                  : visibleItems[i].completed
                                  ? Icons.check_circle_outline_rounded
                                  : Icons.build_outlined,
                              size: visibleItems[i].kind == 'thought' ? 6 : 12,
                              color: visibleItems[i].failed
                                  ? p.signalVermilion
                                  : visibleItems[i].completed
                                  ? p.signalEmerald
                                  : p.textMuted,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  visibleItems[i].title,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: t.bodySmall.copyWith(
                                    fontSize: 12,
                                    color: p.textSecondary,
                                    fontWeight:
                                        visibleItems[i].kind == 'tool'
                                        ? FontWeight.w500
                                        : FontWeight.w400,
                                  ),
                                ),
                                if (visibleItems[i].detail != null)
                                  Text(
                                    visibleItems[i].detail!,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: t.mono.copyWith(
                                      fontSize: 10.5,
                                      color: p.textMuted,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ControlPill extends StatelessWidget {
  const _ControlPill({
    required this.icon,
    required this.label,
    required this.onTap,
    this.danger = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Pressable(
      onTap: onTap,
      scale: 0.95,
      child: GlassPill(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              icon,
              size: 13,
              color: danger ? p.signalVermilion : p.textSecondary,
            ),
            const SizedBox(width: 4),
            Text(
              label,
              style: t.chip.copyWith(
                fontSize: 11.5,
                color: danger ? p.signalVermilion : p.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
