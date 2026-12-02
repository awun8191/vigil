import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../../tasks/bloc/today_bloc.dart';
import '../../../../tasks/data/models/task_models.dart';

/// "Today" panel: For You / For Vigil / Blockers buckets derived from the
/// user's tasks (web `DesktopHomeView` Today panel).
class TodayPanel extends StatefulWidget {
  const TodayPanel({super.key, this.onOpenTasks});

  final VoidCallback? onOpenTasks;

  @override
  State<TodayPanel> createState() => _TodayPanelState();
}

class _TodayPanelState extends State<TodayPanel> {
  int? _expanded;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    return BlocBuilder<TodayBloc, TodayState>(
      builder: (context, state) {
        final runningCount = state.forVigil
            .where(
              (it) =>
                  it.status == 'in_progress' ||
                  it.status == 'awaiting_approval',
            )
            .length;
        final buckets = <(String, List<TaskDto>, String)>[
          (
            'For You',
            state.forYou,
            state.forYou.isNotEmpty ? 'Open items' : 'All clear',
          ),
          (
            'For Vigil',
            state.forVigil,
            runningCount > 0
                ? '$runningCount running'
                : (state.forVigil.isNotEmpty ? 'Autonomous' : 'No jobs'),
          ),
          (
            'Blockers',
            state.blockers,
            state.blockers.isNotEmpty ? 'Attention' : 'All clear',
          ),
        ];
        final expandedItems = _expanded == null
            ? const <TaskDto>[]
            : buckets[_expanded!].$2;

        return KiteCard(
          radius: 26,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(child: Text('Today', style: t.cardTitle)),
                  if (widget.onOpenTasks != null)
                    KiteTextButton(
                      label: 'Open Tasks',
                      onPressed: widget.onOpenTasks!,
                    )
                  else
                    Text(
                      state.loading && state.tasks.isEmpty
                          ? 'Loading…'
                          : '${state.tasks.length} open',
                      style: t.meta,
                    ),
                ],
              ),
              if (state.failure != null) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Icon(
                      Icons.error_outline,
                      size: 15,
                      color: p.signalVermilion,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        "Couldn't load today.",
                        style: t.bodySmall.copyWith(
                          color: p.signalVermilion,
                        ),
                      ),
                    ),
                    KiteTextButton(
                      label: 'Retry',
                      onPressed: () => context.read<TodayBloc>().add(
                        const TodayRefreshRequested(),
                      ),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              Row(
                children: [
                  for (var i = 0; i < buckets.length; i++) ...[
                    if (i > 0) const SizedBox(width: 8),
                    Expanded(
                      child: _BucketTile(
                        label: buckets[i].$1,
                        count: buckets[i].$2.length,
                        sublabel: buckets[i].$3,
                        selected: _expanded == i,
                        countIsUrgent: i == 2 && buckets[i].$2.isNotEmpty,
                        runningDot: i == 1 && runningCount > 0,
                        onTap: () => setState(
                          () => _expanded = _expanded == i ? null : i,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
              if (_expanded != null) ...[
                const SizedBox(height: 12),
                _BucketDrawer(
                  label: buckets[_expanded!].$1,
                  items: expandedItems,
                  onOpenTasks: widget.onOpenTasks,
                ),
              ],
            ],
          ),
        );
      },
    );
  }
}

class _BucketTile extends StatelessWidget {
  const _BucketTile({
    required this.label,
    required this.count,
    required this.sublabel,
    required this.selected,
    required this.countIsUrgent,
    required this.runningDot,
    required this.onTap,
  });

  final String label;
  final int count;
  final String sublabel;
  final bool selected;
  final bool countIsUrgent;
  final bool runningDot;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOutCubic,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        decoration: BoxDecoration(
          color: selected ? p.panelInset : p.panelInsetStrong,
          borderRadius: BorderRadius.circular(KiteTokens.radiusSm),
          border: Border.all(
            color: selected ? p.borderStrong : Colors.transparent,
          ),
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
                    style: t.bodySmall.copyWith(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: p.textMuted,
                    ),
                  ),
                ),
                AnimatedRotation(
                  turns: selected ? 0.5 : 0,
                  duration: const Duration(milliseconds: 180),
                  child: Icon(
                    Icons.keyboard_arrow_down_rounded,
                    size: 14,
                    color: p.textMuted,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              '$count',
              style: t.cardTitle.copyWith(
                fontSize: 24,
                height: 1.0,
                letterSpacing: -0.48,
                fontFeatures: const [FontFeature.tabularFigures()],
                color: countIsUrgent ? p.signalVermilion : p.text,
              ),
            ),
            const SizedBox(height: 6),
            Row(
              children: [
                if (runningDot) ...[
                  const StatusDot(status: 'in_progress', size: 6),
                  const SizedBox(width: 5),
                ],
                Expanded(
                  child: Text(
                    sublabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: t.bodySmall.copyWith(fontSize: 11),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _BucketDrawer extends StatelessWidget {
  const _BucketDrawer({
    required this.label,
    required this.items,
    this.onOpenTasks,
  });

  final String label;
  final List<TaskDto> items;
  final VoidCallback? onOpenTasks;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;
    final shown = items.take(5).toList();

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
      decoration: BoxDecoration(
        color: p.panelInsetStrong,
        borderRadius: BorderRadius.circular(KiteTokens.radiusSm),
        border: Border.all(color: p.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${label.toUpperCase()} · ${items.length}',
                  style: t.meta.copyWith(letterSpacing: 0.7),
                ),
              ),
              if (onOpenTasks != null)
                GestureDetector(
                  onTap: onOpenTasks,
                  child: Text(
                    'Open in Tasks →',
                    style: t.bodyCompact.copyWith(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: p.text,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          if (shown.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Text('Nothing here right now.', style: t.bodySmall),
            )
          else
            for (var i = 0; i < shown.length; i++) ...[
              if (i > 0) Divider(color: p.border, height: 1),
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: onOpenTasks,
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  child: Row(
                    children: [
                      StatusDot(status: shown[i].status),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          shown[i].title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.bodyCompact.copyWith(
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        shown[i].status.replaceAll('_', ' '),
                        style: t.meta,
                      ),
                    ],
                  ),
                ),
              ),
            ],
          if (items.length > shown.length)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '+${items.length - shown.length} more',
                style: t.bodySmall,
              ),
            ),
        ],
      ),
    );
  }
}
