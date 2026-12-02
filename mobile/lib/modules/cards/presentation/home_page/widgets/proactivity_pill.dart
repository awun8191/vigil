import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../data/models/card_models.dart';

/// The single proactive observation on Home (web `HarkProactivityPill`):
/// a full-round glass card with a summary and a trailing accent verb.
class ProactivityPill extends StatelessWidget {
  const ProactivityPill({
    super.key,
    required this.card,
    required this.onTap,
    this.onVerbTap,
  });

  final CardDto card;
  final VoidCallback onTap;
  final VoidCallback? onVerbTap;

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final verb = card.verbChips.isNotEmpty ? card.verbChips.first : 'Review';

    return KiteCard(
      radius: KiteTokens.radiusFull,
      padding: const EdgeInsets.fromLTRB(16, 7, 7, 7),
      onTap: onTap,
      child: Row(
        children: [
          SourceAvatar(type: card.type, size: 24),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              card.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: t.bodyCompact.copyWith(fontWeight: FontWeight.w500),
            ),
          ),
          const SizedBox(width: 10),
          KiteVerbPill(
            label: verb,
            height: 34,
            onPressed: onVerbTap ?? onTap,
          ),
        ],
      ),
    );
  }
}
