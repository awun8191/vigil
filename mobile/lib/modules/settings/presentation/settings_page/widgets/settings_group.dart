import 'package:flutter/material.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../core/theme/kite_tokens.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';

/// A grouped settings card with hairline-separated rows.
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i++) {
      if (i > 0) {
        rows.add(
          Padding(
            padding: const EdgeInsets.only(left: 40),
            child: Container(height: 1, color: p.border),
          ),
        );
      }
      rows.add(children[i]);
    }

    return KiteCard(
      radius: 26,
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      child: Column(children: rows),
    );
  }
}

/// A tappable navigation row: icon, label, and a chevron (or custom trailing).
class SettingsRow extends StatelessWidget {
  const SettingsRow({
    super.key,
    required this.icon,
    required this.label,
    this.onTap,
    this.trailing,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return Pressable(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      semanticsLabel: label,
      child: SizedBox(
        height: 48,
        child: Row(
          children: [
            const SizedBox(width: 8),
            Icon(icon, size: 17, color: p.textSecondary),
            const SizedBox(width: 14),
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: t.bodyCompact.copyWith(
                  fontSize: 14.5,
                  fontWeight: FontWeight.w500,
                  color: p.text,
                ),
              ),
            ),
            trailing ??
                Icon(
                  Icons.chevron_right_rounded,
                  size: 18,
                  color: p.textMuted,
                ),
            const SizedBox(width: 6),
          ],
        ),
      ),
    );
  }
}

/// Row hosting an inline switch (Dark Appearance).
class SettingsToggleRow extends StatelessWidget {
  const SettingsToggleRow({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
    required this.onChanged,
  });

  final IconData icon;
  final String label;
  final bool value;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return SizedBox(
      height: 48,
      child: Row(
        children: [
          const SizedBox(width: 8),
          Icon(icon, size: 17, color: p.textSecondary),
          const SizedBox(width: 14),
          Expanded(
            child: Text(
              label,
              style: t.bodyCompact.copyWith(
                fontSize: 14.5,
                fontWeight: FontWeight.w500,
                color: p.text,
              ),
            ),
          ),
          GestureDetector(
            onTap: () => onChanged(!value),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              curve: Curves.easeOutCubic,
              width: 44,
              height: 26,
              padding: const EdgeInsets.all(3),
              decoration: BoxDecoration(
                color: value
                    ? p.btnPrimaryBg
                    : p.text.withValues(alpha: 0.18),
                borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
              ),
              child: AnimatedAlign(
                duration: const Duration(milliseconds: 180),
                curve: Curves.easeOutCubic,
                alignment: value ? Alignment.centerRight : Alignment.centerLeft,
                child: Container(
                  width: 20,
                  height: 20,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: value ? p.btnPrimaryInk : Colors.white,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 8),
        ],
      ),
    );
  }
}
