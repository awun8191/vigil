import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../data/models/chat_models.dart';

/// Compact context-window meter folded into the chat header.
class ContextUsageBar extends StatelessWidget {
  const ContextUsageBar({super.key, required this.usage});

  final ContextUsageDto usage;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final ratio = usage.fillRatio.clamp(0.0, 1.0);

    final thresholdRatio =
        usage.contextLimitTokens > 0 && usage.compactionThresholdTokens > 0
        ? (usage.compactionThresholdTokens / usage.contextLimitTokens).clamp(
            0.0,
            1.0,
          )
        : null;
    final usedTokens = ratio * usage.contextLimitTokens;

    final Color fill;
    if (thresholdRatio != null &&
        usedTokens >= usage.compactionThresholdTokens) {
      fill = p.signalVermilion;
    } else if (ratio >= 0.55) {
      fill = p.signalAmber;
    } else {
      fill = p.text;
    }

    return GlassPill(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      showShadow: false,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          SizedBox(
            width: 52,
            child: KiteProgressBar(
              value: ratio,
              color: fill,
              threshold: thresholdRatio,
              height: 5,
            ),
          ),
          const SizedBox(width: 8),
          Text(
            '${(ratio * 100).round()}%',
            style: t.meta.copyWith(fontSize: 10.5),
          ),
        ],
      ),
    );
  }
}
