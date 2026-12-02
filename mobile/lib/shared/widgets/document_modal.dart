import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../core/theme/kite_theme.dart';
import '../../core/theme/kite_tokens.dart';
import 'pressable.dart';

/// Shared full-screen blurred modal (`web/src/components/ui/DocumentModal.tsx`).
///
/// Features a floating 44px circular close button on the left, a centered
/// filename/title, an optional right-aligned pill action, and keyboard-safe
/// centered content constrained by [maxWidth].
class DocumentModal extends StatelessWidget {
  const DocumentModal({
    super.key,
    required this.title,
    required this.child,
    this.action,
    this.maxWidth = 760,
  });

  final String title;
  final Widget child;
  final Widget? action;
  final double maxWidth;

  static Future<T?> show<T>(
    BuildContext context, {
    required String title,
    required Widget child,
    Widget? action,
    double maxWidth = 760,
  }) {
    return showGeneralDialog<T>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close $title',
      barrierColor: Colors.transparent,
      transitionDuration: const Duration(milliseconds: 220),
      pageBuilder: (ctx, animation, secondaryAnimation) => DocumentModal(
        title: title,
        action: action,
        maxWidth: maxWidth,
        child: child,
      ),
      transitionBuilder: (ctx, animation, secondaryAnimation, modalChild) =>
          FadeTransition(opacity: animation, child: modalChild),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return Material(
      type: MaterialType.transparency,
      child: Stack(
        fit: StackFit.expand,
        children: [
          GestureDetector(
            onTap: () => Navigator.of(context).pop(),
            child: BackdropFilter(
              filter: ui.ImageFilter.blur(sigmaX: 22, sigmaY: 22),
              child: ColoredBox(color: Colors.black.withValues(alpha: 0.76)),
            ),
          ),
          SafeArea(
            child: AnimatedPadding(
              duration: const Duration(milliseconds: 160),
              curve: Curves.easeOut,
              padding: EdgeInsets.only(bottom: bottomInset),
              child: Center(
                child: ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: maxWidth),
                  child: Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                        child: Row(
                          children: [
                            Semantics(
                              button: true,
                              label: 'Close $title',
                              child: Pressable(
                                onTap: () => Navigator.of(context).pop(),
                                scale: 0.94,
                                child: Container(
                                  width: 44,
                                  height: 44,
                                  decoration: BoxDecoration(
                                    color: p.btnPrimaryBg,
                                    shape: BoxShape.circle,
                                    boxShadow: p.shadow,
                                  ),
                                  child: Icon(
                                    Icons.close_rounded,
                                    size: 19,
                                    color: p.btnPrimaryInk,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                textAlign: TextAlign.center,
                                style: t.cardTitle.copyWith(
                                  fontSize: 14,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            action ?? const SizedBox(width: 44, height: 44),
                          ],
                        ),
                      ),
                      Expanded(
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
                          child: child,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Pill action button styled for the top-right slot of [DocumentModal].
class DocumentModalActionPill extends StatelessWidget {
  const DocumentModalActionPill({
    super.key,
    required this.label,
    required this.icon,
    required this.onTap,
    this.disabled = false,
    this.spinIcon = false,
  });

  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool disabled;
  final bool spinIcon;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;

    return AnimatedOpacity(
      duration: const Duration(milliseconds: 140),
      opacity: disabled ? 0.5 : 1,
      child: Pressable(
        onTap: disabled ? null : onTap,
        scale: 0.95,
        semanticsLabel: label,
        child: Container(
          height: 40,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          decoration: BoxDecoration(
            color: p.btnPrimaryBg,
            borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
            boxShadow: p.shadow,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (spinIcon)
                SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(
                    strokeWidth: 1.8,
                    color: p.btnPrimaryInk,
                  ),
                )
              else
                Icon(icon, size: 15, color: p.btnPrimaryInk),
              const SizedBox(width: 6),
              Text(
                label,
                style: t.chip.copyWith(fontSize: 12.5, color: p.btnPrimaryInk),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
