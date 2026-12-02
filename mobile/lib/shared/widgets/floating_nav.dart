import 'package:flutter/material.dart';

import '../../core/theme/kite_theme.dart';
import '../../core/theme/kite_tokens.dart';
import '../../core/utils/format.dart';
import 'kite_card.dart';
import 'pressable.dart';

/// Top floating navigation chrome:
/// - Left: standalone `Home` pill button (`44px` tall)
/// - Center: mathematically centered `Chat | Tasks` frosted glass pill with a
///   sliding active capsule and pulsing amber badge for background jobs
/// - Right: `44px` obsidian Profile/Settings avatar
class HarkTopChrome extends StatelessWidget {
  const HarkTopChrome({
    super.key,
    required this.currentIndex,
    required this.onSelect,
    required this.onProfileTap,
    this.displayName,
    this.activeBackgroundCount = 0,
  });

  final int currentIndex;
  final ValueChanged<int> onSelect;
  final VoidCallback onProfileTap;
  final String? displayName;
  final int activeBackgroundCount;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    final initials = initialsFor(displayName ?? '');

    return SafeArea(
      bottom: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final compact = constraints.maxWidth < 380;

            return Row(
              children: [
                Expanded(
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: _HomeChromeButton(
                      selected: currentIndex == 0,
                      compact: compact,
                      onTap: () => onSelect(0),
                    ),
                  ),
                ),
                _CenteredModePill(
                  currentIndex: currentIndex,
                  activeBackgroundCount: activeBackgroundCount,
                  compact: compact,
                  onSelect: onSelect,
                ),
                Expanded(
                  child: Align(
                    alignment: Alignment.centerRight,
                    child: Semantics(
                      button: true,
                      label: 'Profile and settings',
                      child: Pressable(
                        onTap: onProfileTap,
                        scale: 0.94,
                        child: Container(
                          width: 44,
                          height: 44,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: KiteTokens.avatarBg,
                            border: Border.all(color: p.chromeControlBorder),
                            boxShadow: p.shadow,
                          ),
                          child: initials.isNotEmpty
                              ? Text(
                                  initials,
                                  style: t.chip.copyWith(
                                    fontSize: 13,
                                    letterSpacing: 0.25,
                                    color: KiteTokens.avatarFg,
                                  ),
                                )
                              : const Icon(
                                  Icons.person_outline_rounded,
                                  size: 19,
                                  color: KiteTokens.avatarFg,
                                ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _HomeChromeButton extends StatelessWidget {
  const _HomeChromeButton({
    required this.selected,
    required this.compact,
    required this.onTap,
  });

  final bool selected;
  final bool compact;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final reduce = MediaQuery.of(context).disableAnimations;
    final duration = reduce ? Duration.zero : const Duration(milliseconds: 180);
    final fg = selected ? p.chromeActiveInk : p.text;

    return Semantics(
      selected: selected,
      button: true,
      label: 'Home',
      child: Pressable(
        onTap: onTap,
        scale: 0.95,
        child: AnimatedContainer(
          duration: duration,
          curve: kiteSpringCurve,
          height: 44,
          padding: EdgeInsets.symmetric(horizontal: compact ? 11 : 14),
          decoration: BoxDecoration(
            color: selected ? p.chromeActiveBg : p.chromePillBg,
            borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
            border: Border.all(
              color: selected ? Colors.transparent : p.chromePillBorder,
            ),
            boxShadow: p.shadow,
          ),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  selected ? Icons.home_rounded : Icons.home_outlined,
                  size: 16,
                  color: fg,
                ),
                const SizedBox(width: 5),
                Text(
                  'Home',
                  maxLines: 1,
                  style: TextStyle(
                    fontFamily: KiteType.sansFamily,
                    fontSize: 12.5,
                    height: 1.1,
                    fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                    color: fg,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CenteredModePill extends StatelessWidget {
  const _CenteredModePill({
    required this.currentIndex,
    required this.activeBackgroundCount,
    required this.compact,
    required this.onSelect,
  });

  final int currentIndex;
  final int activeBackgroundCount;
  final bool compact;
  final ValueChanged<int> onSelect;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final reduce = MediaQuery.of(context).disableAnimations;
    final duration = reduce ? Duration.zero : const Duration(milliseconds: 220);

    final chatW = compact ? 62.0 : 68.0;
    final tasksW = activeBackgroundCount > 0
        ? (compact ? 88.0 : 94.0)
        : (compact ? 66.0 : 72.0);
    final totalW = chatW + tasksW;

    final hasSelection = currentIndex == 1 || currentIndex == 2;
    final activeLeft = currentIndex == 2 ? chatW : 0.0;
    final activeWidth = currentIndex == 2 ? tasksW : chatW;

    return GlassPill(
      padding: const EdgeInsets.all(4),
      child: SizedBox(
        width: totalW,
        height: 36,
        child: Stack(
          children: [
            AnimatedPositioned(
              duration: duration,
              curve: kiteSpringCurve,
              left: activeLeft,
              top: 0,
              bottom: 0,
              width: activeWidth,
              child: AnimatedOpacity(
                duration: duration,
                opacity: hasSelection ? 1 : 0,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.chromeActiveBg,
                    borderRadius: BorderRadius.circular(KiteTokens.radiusFull),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x14000000),
                        blurRadius: 4,
                        offset: Offset(0, 1),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            Row(
              children: [
                SizedBox(
                  width: chatW,
                  height: 36,
                  child: _ModeTabButton(
                    label: 'Chat',
                    selected: currentIndex == 1,
                    badgeCount: 0,
                    onTap: () => onSelect(1),
                  ),
                ),
                SizedBox(
                  width: tasksW,
                  height: 36,
                  child: _ModeTabButton(
                    label: 'Tasks',
                    selected: currentIndex == 2,
                    badgeCount: activeBackgroundCount,
                    onTap: () => onSelect(2),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _ModeTabButton extends StatelessWidget {
  const _ModeTabButton({
    required this.label,
    required this.selected,
    required this.badgeCount,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final int badgeCount;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final color = selected ? p.chromeActiveInk : p.chromeInactive;

    return Semantics(
      selected: selected,
      button: true,
      label: label,
      child: Pressable(
        onTap: onTap,
        scale: 0.96,
        child: Center(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    label,
                    maxLines: 1,
                    style: TextStyle(
                      fontFamily: KiteType.sansFamily,
                      fontSize: 12.5,
                      height: 1.1,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                      color: color,
                    ),
                  ),
                  if (badgeCount > 0) ...[
                    const SizedBox(width: 4),
                    Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: p.signalAmber,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 2),
                    Text(
                      '$badgeCount',
                      style: TextStyle(
                        fontFamily: KiteType.sansFamily,
                        fontSize: 10.5,
                        fontWeight: FontWeight.w600,
                        fontFeatures: const [FontFeature.tabularFigures()],
                        color: color.withValues(alpha: 0.85),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
