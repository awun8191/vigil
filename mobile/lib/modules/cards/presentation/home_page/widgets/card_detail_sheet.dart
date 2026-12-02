import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../core/utils/format.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../data/models/card_models.dart';

/// Glass bottom sheet with the full card, its proactivity tag, and the
/// server-driven action verbs (design.md §10.6 / §14).
class CardDetailSheet extends StatelessWidget {
  const CardDetailSheet({
    super.key,
    required this.card,
    required this.onDismiss,
  });

  final CardDto card;
  final VoidCallback onDismiss;

  static Future<void> show(
    BuildContext context, {
    required CardDto card,
    required VoidCallback onDismiss,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      barrierColor: Colors.black.withValues(alpha: 0.42),
      builder: (_) => CardDetailSheet(card: card, onDismiss: onDismiss),
    );
  }

  void _handleAction(BuildContext context, CardActionDto action) {
    final router = GoRouter.of(context);
    Navigator.of(context).pop();
    if (action.actionType == 'dismiss') {
      onDismiss();
    } else {
      router.go('/chat');
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    final actions = card.actions;
    final fallbackVerbs = card.verbChips;

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        child: KiteCard(
          radius: KiteTokens.radiusXl,
          blur: 24,
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: p.borderStrong,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                  ),
                ),
              ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SourceAvatar(type: card.type, size: 32),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          [
                            cardSourceLabel(card.type),
                            if (relativeTime(card.dueAt).isNotEmpty)
                              relativeTime(card.dueAt),
                          ].join(' · ').toUpperCase(),
                          style: t.meta.copyWith(letterSpacing: 0.8),
                        ),
                        const SizedBox(height: 4),
                        Text(card.title, style: t.cardTitle),
                      ],
                    ),
                  ),
                  KiteIconButton(
                    icon: Icons.close_rounded,
                    semanticsLabel: 'Close',
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              if (card.proactivityTag != null) ...[
                const SizedBox(height: 10),
                KiteTag(label: card.proactivityTag!, tone: KiteTagTone.proactive),
              ],
              if (card.summary != null && card.summary!.isNotEmpty) ...[
                const SizedBox(height: 14),
                Text(
                  card.summary!,
                  style: t.body.copyWith(color: p.textSecondary),
                ),
              ],
              if (actions.isNotEmpty || fallbackVerbs.isNotEmpty) ...[
                const SizedBox(height: 18),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    if (actions.isNotEmpty)
                      for (var i = 0; i < actions.length; i++)
                        KiteVerbPill(
                          label: actions[i].label,
                          secondary: i > 0,
                          onPressed: () => _handleAction(context, actions[i]),
                        )
                    else
                      for (final verb in fallbackVerbs)
                        KiteVerbPill(
                          label: verb,
                          onPressed: () {
                            final router = GoRouter.of(context);
                            Navigator.of(context).pop();
                            router.go('/chat');
                          },
                        ),
                    KiteVerbPill(
                      label: 'Dismiss',
                      secondary: true,
                      onPressed: () {
                        Navigator.of(context).pop();
                        onDismiss();
                      },
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
