import 'package:flutter/material.dart';

import '../../core/theme/kite_theme.dart';
import '../../core/theme/kite_tokens.dart';
import 'pressable.dart';

/// Accent full-round CTA (`--btn-primary-bg/ink`, h48–50).
class KitePrimaryPill extends StatelessWidget {
  const KitePrimaryPill({
    super.key,
    required this.label,
    this.onPressed,
    this.icon,
    this.height = 48,
    this.expand = false,
    this.foreground,
    this.background,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final double height;
  final bool expand;
  final Color? foreground;
  final Color? background;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final enabled = onPressed != null;
    final fg = foreground ?? p.btnPrimaryInk;
    final bg = background ?? p.btnPrimaryBg;
    final t = context.kiteType;

    final pill = Opacity(
      opacity: enabled ? 1 : 0.5,
      child: Container(
        height: height,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
        ),
        alignment: Alignment.center,
        child: Row(
          mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 17, color: fg),
              const SizedBox(width: 8),
            ],
            Flexible(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: t.chip.copyWith(
                  fontSize: 14,
                  color: fg,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        ),
      ),
    );

    return Pressable(
      onTap: onPressed,
      semanticsLabel: label,
      child: expand ? SizedBox(width: double.infinity, child: pill) : pill,
    );
  }
}

/// Outlined full-round secondary CTA (Deny / Skip).
class KiteSecondaryPill extends StatelessWidget {
  const KiteSecondaryPill({
    super.key,
    required this.label,
    this.onPressed,
    this.height = 44,
    this.expand = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final double height;
  final bool expand;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final pill = Opacity(
      opacity: onPressed == null ? 0.5 : 1,
      child: Container(
        height: height,
        padding: const EdgeInsets.symmetric(horizontal: 18),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
          border: Border.all(color: p.borderStrong),
        ),
        child: Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: context.kiteType.chip.copyWith(
            fontSize: 14,
            color: p.text,
            fontWeight: FontWeight.w500,
          ),
        ),
      ),
    );
    return Pressable(
      onTap: onPressed,
      semanticsLabel: label,
      child: expand ? SizedBox(width: double.infinity, child: pill) : pill,
    );
  }
}

/// Circular icon control (composer, chrome). 36–42px.
class KiteIconButton extends StatelessWidget {
  const KiteIconButton({
    super.key,
    required this.icon,
    required this.semanticsLabel,
    this.onPressed,
    this.size = 36,
    this.iconSize = 18,
    this.color,
    this.background,
    this.borderColor,
  });

  final IconData icon;
  final String semanticsLabel;
  final VoidCallback? onPressed;
  final double size;
  final double iconSize;
  final Color? color;
  final Color? background;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return Pressable(
      onTap: onPressed,
      scale: 0.94,
      semanticsLabel: semanticsLabel,
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: background ?? Colors.transparent,
          shape: BoxShape.circle,
          border: borderColor == null ? null : Border.all(color: borderColor!),
        ),
        child: Icon(icon, size: iconSize, color: color ?? p.textMuted),
      ),
    );
  }
}

/// Full-round verb capsule (`--chrome-active-*`), or a tinted secondary pill.
class KiteVerbPill extends StatelessWidget {
  const KiteVerbPill({
    super.key,
    required this.label,
    this.onPressed,
    this.height = 34,
    this.secondary = false,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final double height;
  final bool secondary;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final fg = secondary ? p.text : p.chromeActiveInk;
    final bg = secondary ? p.panelInsetStrong : p.chromeActiveBg;

    return Pressable(
      onTap: onPressed,
      scale: 0.96,
      semanticsLabel: label,
      child: Container(
        height: height,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
          border: secondary ? Border.all(color: p.border) : null,
        ),
        alignment: Alignment.center,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 13, color: fg),
              const SizedBox(width: 5),
            ],
            Text(
              label,
              maxLines: 1,
              style: context.kiteType.chip.copyWith(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: fg,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Quiet inline text action.
class KiteTextButton extends StatelessWidget {
  const KiteTextButton({
    super.key,
    required this.label,
    this.onPressed,
    this.color,
    this.icon,
  });

  final String label;
  final VoidCallback? onPressed;
  final Color? color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final fg = onPressed == null ? p.textMuted : (color ?? p.text);
    return Pressable(
      onTap: onPressed,
      scale: 0.97,
      semanticsLabel: label,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label,
            style: context.kiteType.bodyCompact.copyWith(
              color: fg,
              fontWeight: FontWeight.w600,
            ),
          ),
          if (icon != null) ...[
            const SizedBox(width: 4),
            Icon(icon, size: 14, color: fg),
          ],
        ],
      ),
    );
  }
}
