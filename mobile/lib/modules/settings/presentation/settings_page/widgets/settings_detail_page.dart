import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../../../core/theme/kite_theme.dart';
import '../../../../../shared/widgets/atmosphere_background.dart';
import '../../../../../shared/widgets/kite_card.dart';
import '../../../../../shared/widgets/pressable.dart';

/// Shared `MobileShell` header + scrollable body (`web/src/components/settings/SettingsPage.tsx`).
///
/// Renders sticky floating 44px circular glass pills (`Back` on sub-pages,
/// `Close` on all settings pages) over `TopFadeScrim` with a centered title.
class SettingsMobileShell extends StatelessWidget {
  const SettingsMobileShell({
    super.key,
    this.title,
    this.onBack,
    required this.onClose,
    required this.child,
  });

  final String? title;
  final VoidCallback? onBack;
  final VoidCallback onClose;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final topInset = MediaQuery.paddingOf(context).top + 68;

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: Stack(
        fit: StackFit.expand,
        children: [
          child is ScrollView
              ? child
              : SingleChildScrollView(
                  padding: EdgeInsets.fromLTRB(16, topInset, 16, 36),
                  child: child,
                ),
          const Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: TopFadeScrim(height: 100),
          ),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: SafeArea(
              bottom: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
                child: Row(
                  children: [
                    if (onBack != null)
                      _CircleChromeButton(
                        icon: Icons.chevron_left_rounded,
                        iconSize: 22,
                        semanticsLabel: 'Back',
                        onTap: onBack!,
                      )
                    else
                      const SizedBox(width: 44, height: 44),
                    const SizedBox(width: 10),
                    Expanded(
                      child: title != null
                          ? Text(
                              title!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              textAlign: TextAlign.center,
                              style: t.cardTitle.copyWith(
                                fontSize: 17,
                                color: p.text,
                              ),
                            )
                          : const SizedBox.shrink(),
                    ),
                    const SizedBox(width: 10),
                    _CircleChromeButton(
                      icon: Icons.close_rounded,
                      iconSize: 19,
                      semanticsLabel: 'Close settings',
                      onTap: onClose,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CircleChromeButton extends StatelessWidget {
  const _CircleChromeButton({
    required this.icon,
    required this.iconSize,
    required this.semanticsLabel,
    required this.onTap,
  });

  final IconData icon;
  final double iconSize;
  final String semanticsLabel;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    return Semantics(
      button: true,
      label: semanticsLabel,
      child: Pressable(
        onTap: onTap,
        scale: 0.94,
        child: GlassPill(
          padding: EdgeInsets.zero,
          child: SizedBox(
            width: 44,
            height: 44,
            child: Icon(icon, size: iconSize, color: p.text),
          ),
        ),
      ),
    );
  }
}

/// Pushed section page over Settings root (`SettingsDetailPage`).
class SettingsDetailPage extends StatelessWidget {
  const SettingsDetailPage({
    super.key,
    required this.title,
    required this.child,
    this.onClose,
  });

  final String title;
  final Widget child;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    return SettingsMobileShell(
      title: title,
      onBack: () => Navigator.of(context).maybePop(),
      onClose: onClose ??
          () {
            final router = GoRouter.maybeOf(context);
            if (router != null) {
              router.go('/');
            } else {
              Navigator.of(context).popUntil((r) => r.isFirst);
            }
          },
      child: child,
    );
  }
}
