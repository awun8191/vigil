import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../core/utils/format.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../data/models/card_models.dart';

/// One proactive card: 3px urgency rail, source avatar, headline, briefing,
/// and verb pills. Tapping opens the detail sheet.
class CardTile extends StatelessWidget {
  const CardTile({
    super.key,
    required this.card,
    required this.onDismiss,
    required this.onFeedback,
    required this.onOpen,
  });

  final CardDto card;
  final VoidCallback onDismiss;
  final ValueChanged<String> onFeedback;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    return RepaintBoundary(
      child: KiteCard(
        radius: KiteTokens.radiusLg,
        clip: true,
        padding: EdgeInsets.zero,
        onTap: onOpen,
        child: Stack(
          children: [
            Positioned(
              left: 0,
              top: 0,
              bottom: 0,
              width: 3,
              child: ColoredBox(color: p.urgencyRail(card.urgency)),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(19, 14, 12, 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      SourceAvatar(type: card.type, size: 28),
                      const SizedBox(width: 9),
                      Expanded(
                        child: Text(
                          [
                            cardSourceLabel(card.type),
                            if (relativeTime(card.dueAt).isNotEmpty)
                              relativeTime(card.dueAt),
                          ].join(' · ').toUpperCase(),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.meta.copyWith(letterSpacing: 0.8),
                        ),
                      ),
                      _Menu(onDismiss: onDismiss, onFeedback: onFeedback),
                    ],
                  ),
                  if (card.proactivityTag != null) ...[
                    const SizedBox(height: 10),
                    KiteTag(
                      label: card.proactivityTag!,
                      tone: card.isUrgent
                          ? KiteTagTone.urgent
                          : KiteTagTone.proactive,
                    ),
                  ],
                  const SizedBox(height: 10),
                  Text(card.title, style: t.cardTitle),
                  if (card.summary != null && card.summary!.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(
                      card.summary!,
                      maxLines: 4,
                      overflow: TextOverflow.ellipsis,
                      style: t.body.copyWith(color: p.textSecondary),
                    ),
                  ],
                  if (card.verbChips.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final verb in card.verbChips)
                          KiteVerbPill(
                            label: verb,
                            height: 30,
                            onPressed: onOpen,
                          ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _Menu extends StatelessWidget {
  const _Menu({required this.onDismiss, required this.onFeedback});

  final VoidCallback onDismiss;
  final ValueChanged<String> onFeedback;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return PopupMenuButton<String>(
      onSelected: (value) {
        switch (value) {
          case 'useful':
          case 'not_useful':
            onFeedback(value);
          case 'dismiss':
            onDismiss();
        }
      },
      padding: EdgeInsets.zero,
      iconSize: 18,
      tooltip: 'Card actions',
      icon: Icon(Icons.more_horiz, size: 18, color: p.textMuted),
      itemBuilder: (context) => const [
        PopupMenuItem(value: 'useful', child: Text('Useful')),
        PopupMenuItem(value: 'not_useful', child: Text('Not useful')),
        PopupMenuItem(value: 'dismiss', child: Text('Dismiss')),
      ],
    );
  }
}
