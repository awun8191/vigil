import 'dart:convert';

import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/kite_controls.dart';
import '../../../../../shared/widgets/kite_indicators.dart';
import '../../../data/models/chat_models.dart';

/// Inline approval surface (`.approval-surface`): tool payload in an inset
/// mono block and full-round Approve / Deny pills.
class ApprovalCard extends StatelessWidget {
  const ApprovalCard({
    super.key,
    required this.approval,
    required this.onApprove,
    required this.onReject,
  });

  final ApprovalRequestDto approval;
  final VoidCallback onApprove;
  final VoidCallback onReject;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final argsText = approval.arguments.isEmpty
        ? null
        : const JsonEncoder.withIndent('  ').convert(approval.arguments);

    return KiteCard(
      radius: KiteTokens.radiusLg,
      blur: 20,
      color: p.approvalBg,
      borderColor: p.approvalBorder,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text('Approval required', style: t.title)),
              KiteTag(label: approval.toolName),
            ],
          ),
          const SizedBox(height: 12),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: p.panelInsetStrong,
              borderRadius: BorderRadius.circular(KiteTokens.radiusInner),
            ),
            child: argsText == null
                ? Text('No arguments passed', style: t.bodySmall)
                : Text(
                    argsText,
                    style: t.mono.copyWith(fontSize: 12, color: p.textSecondary),
                  ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: KitePrimaryPill(
                  label: 'Approve',
                  height: 44,
                  expand: true,
                  onPressed: onApprove,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: KiteSecondaryPill(
                  label: 'Deny',
                  expand: true,
                  onPressed: onReject,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
