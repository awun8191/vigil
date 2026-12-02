import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../core/utils/format.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_indicators.dart';

/// Empty chat briefing (`web/src/components/hark/HarkUnifiedApp.tsx` `EmptyBriefing`):
/// date kicker, serif "How can I help?" headline, and starter prompt pills.
class ChatEmptyState extends StatelessWidget {
  const ChatEmptyState({super.key, required this.onPrompt, this.topPadding = 16});

  final ValueChanged<String> onPrompt;
  final double topPadding;

  static const _suggestions = [
    'What needs me today?',
    'Draft a reply to the last email',
    'Summarise the open work',
  ];

  @override
  Widget build(BuildContext context) {
    final t = context.kiteType;
    final p = context.kite;

    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(20, topPadding, 20, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Eyebrow(dateKicker()),
          const SizedBox(height: 12),
          Text(
            '${timeOfDayGreeting()}.',
            style: t.serifGreeting.copyWith(fontSize: 34),
          ),
          Text(
            'How can I help?',
            style: t.serifGreeting.copyWith(
              fontSize: 34,
              color: p.textMuted,
            ),
          ),
          const SizedBox(height: 24),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final prompt in _suggestions)
                KiteCard(
                  radius: KiteTokens.radiusFull,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 11,
                  ),
                  onTap: () => onPrompt(prompt),
                  child: Text(
                    prompt,
                    style: t.bodyCompact.copyWith(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: p.textSecondary,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 18),
          Text(
            'Ask below, or tap a prompt to start a conversation.',
            style: t.bodySmall,
          ),
        ],
      ),
    );
  }
}
