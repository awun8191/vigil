import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../core/theme/kite_theme.dart';
import '../../core/theme/kite_tokens.dart';
import 'pressable.dart';

/// The canonical content surface (`.hark-card`): card fill, hairline border,
/// specular top rim, elevation, and an optional backdrop blur.
///
/// Blur defaults to 0 for list items (perf budget); pass `blur > 0` only for
/// transient sheets/overlays so scrolling never stalls on GPU BackdropFilters.
class KiteCard extends StatelessWidget {
  const KiteCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = KiteTokens.radiusLg,
    this.blur = 0,
    this.clip = false,
    this.color,
    this.borderColor,
    this.showShadow = true,
    this.showRim = true,
    this.onTap,
    this.onLongPress,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final double blur;
  final bool clip;
  final Color? color;
  final Color? borderColor;
  final bool showShadow;
  final bool showRim;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final r = BorderRadius.circular(radius);

    Widget surface = DecoratedBox(
      decoration: BoxDecoration(
        color: color ?? p.card,
        borderRadius: r,
        border: Border.all(color: borderColor ?? p.border),
        boxShadow: showShadow ? (blur > 0 ? p.shadow : p.cardShadow) : null,
      ),
      child: Stack(
        children: [
          Padding(padding: padding, child: child),
          if (showRim)
            Positioned(
              top: 0,
              left: radius * 0.45,
              right: radius * 0.45,
              child: IgnorePointer(
                child: Container(height: 1, color: p.rim),
              ),
            ),
        ],
      ),
    );

    if (blur > 0) {
      surface = ClipRRect(
        borderRadius: r,
        child: BackdropFilter(
          filter: ui.ImageFilter.blur(sigmaX: blur, sigmaY: blur),
          child: surface,
        ),
      );
    } else if (clip) {
      surface = ClipRRect(borderRadius: r, child: surface);
    }

    if (onTap != null || onLongPress != null) {
      surface = Pressable(
        onTap: onTap,
        onLongPress: onLongPress,
        child: surface,
      );
    }
    return surface;
  }
}

/// Full-round frosted chrome (`.chrome-pill`): floating tabs, search, meters.
///
/// Defaults to `blur: 0` (high-craft translucent surface) to prevent per-frame
/// GPU backdrop stalls during scroll and tab animations.
class GlassPill extends StatelessWidget {
  const GlassPill({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
    this.blur = 0,
    this.color,
    this.borderColor,
    this.showShadow = true,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double blur;
  final Color? color;
  final Color? borderColor;
  final bool showShadow;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final r = BorderRadius.circular(KiteTokens.radiusFull);

    Widget surface = DecoratedBox(
      decoration: BoxDecoration(
        color: color ?? p.chromePillBg,
        borderRadius: r,
        border: Border.all(color: borderColor ?? p.chromePillBorder),
        boxShadow: showShadow ? p.shadow : null,
      ),
      child: Stack(
        children: [
          Padding(padding: padding, child: child),
          Positioned(
            top: 0,
            left: 16,
            right: 16,
            child: IgnorePointer(
              child: Container(height: 1, color: p.rim),
            ),
          ),
        ],
      ),
    );

    if (blur > 0) {
      surface = ClipRRect(
        borderRadius: r,
        child: BackdropFilter(
          filter: ui.ImageFilter.blur(sigmaX: blur, sigmaY: blur),
          child: surface,
        ),
      );
    }

    return surface;
  }
}
