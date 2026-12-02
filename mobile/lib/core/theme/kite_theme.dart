import 'package:flutter/material.dart';

import 'kite_tokens.dart';

/// Resolves the active theme's token set once, so widgets stop branching on
/// `isDark ? KiteDark.x : KiteLight.x`.
///
/// Values are read straight from [KiteDark] / [KiteLight]; this class only
/// picks the palette that matches [Theme.of]'s brightness.
@immutable
class KitePalette {
  const KitePalette._(this.isDark);

  static const KitePalette _dark = KitePalette._(true);
  static const KitePalette _light = KitePalette._(false);

  final bool isDark;

  static KitePalette of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? _dark : _light;

  // --- Canvas & atmosphere -------------------------------------------------
  Color get bg => isDark ? KiteDark.bg : KiteLight.bg;
  Color get bgFrom => isDark ? KiteDark.bgFrom : KiteLight.bgFrom;
  Color get bgMid => isDark ? KiteDark.bgMid : KiteLight.bgMid;
  Color get bgTo => isDark ? KiteDark.bgTo : KiteLight.bgTo;
  Color get cloud1 => isDark ? KiteDark.cloud1 : KiteLight.cloud1;
  Color get cloud2 => isDark ? KiteDark.cloud2 : KiteLight.cloud2;
  Color get cloud3 => isDark ? KiteDark.cloud3 : KiteLight.cloud3;
  Color get horizon => isDark ? KiteDark.horizon : KiteLight.horizon;
  double get grainOpacity =>
      isDark ? KiteTokens.grainOpacityDark : KiteTokens.grainOpacityLight;

  // --- Surfaces ------------------------------------------------------------
  Color get card => isDark ? KiteDark.card : KiteLight.card;
  Color get cardHover => isDark ? KiteDark.cardHover : KiteLight.cardHover;
  Color get cardStrong => isDark ? KiteDark.cardStrong : KiteLight.cardStrong;
  Color get surface => isDark ? KiteDark.surface : KiteLight.surface;
  Color get surfaceSolid =>
      isDark ? KiteDark.surfaceSolid : KiteLight.surfaceSolid;
  Color get border => isDark ? KiteDark.border : KiteLight.border;
  Color get borderStrong =>
      isDark ? KiteDark.borderStrong : KiteLight.borderStrong;
  Color get glass => isDark ? KiteDark.glass : KiteLight.glass;
  Color get rim => isDark ? KiteDark.specularRim : KiteLight.specularRim;
  Color get rimStrong =>
      isDark ? KiteDark.specularRimStrong : KiteLight.specularRimStrong;

  List<BoxShadow> get shadow => isDark
      ? const [
          BoxShadow(
            color: KiteDark.shadowNear,
            blurRadius: 20,
            offset: Offset(0, 8),
          ),
        ]
      : const [
          BoxShadow(
            color: KiteLight.shadow,
            blurRadius: 20,
            offset: Offset(0, 8),
          ),
        ];

  /// Lightweight single-pass shadow for scrolling list cards (avoids expensive
  /// 50px mask blurs during ListView scroll).
  List<BoxShadow> get cardShadow => isDark
      ? const [
          BoxShadow(
            color: Color(0x40090C14),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ]
      : const [
          BoxShadow(
            color: Color(0x0A141517),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ];

  // --- Text ----------------------------------------------------------------
  Color get text => isDark ? KiteDark.text : KiteLight.text;
  Color get textSecondary =>
      isDark ? KiteDark.textSecondary : KiteLight.textSecondary;
  Color get textMuted => isDark ? KiteDark.textMuted : KiteLight.textMuted;
  Color get focusRing => isDark ? KiteDark.focusRing : KiteLight.focusRing;

  // --- Accent --------------------------------------------------------------
  Color get accent => isDark ? KiteDark.accent : KiteLight.accent;
  Color get accentInk => isDark ? KiteDark.accentInk : KiteLight.accentInk;
  Color get accentSoft => isDark ? KiteDark.accentSoft : KiteLight.accentSoft;
  Color get accentGlow => isDark ? KiteDark.accentGlow : KiteLight.accentGlow;

  // --- Conversation --------------------------------------------------------
  Color get bubbleAssistant =>
      isDark ? KiteDark.bubbleAssistant : KiteLight.bubbleAssistant;
  Color get bubbleAssistantBorder => isDark
      ? KiteDark.bubbleAssistantBorder
      : KiteLight.bubbleAssistantBorder;
  Color get bubbleUser =>
      isDark ? KiteDark.bubbleUser : KiteLight.bubbleUser;
  Color get bubbleUserBorder =>
      isDark ? KiteDark.bubbleUserBorder : KiteLight.bubbleUserBorder;

  // --- Panels --------------------------------------------------------------
  Color get panelBg => isDark ? KiteDark.panelBg : KiteLight.panelBg;
  Color get panelBorder =>
      isDark ? KiteDark.panelBorder : KiteLight.panelBorder;
  Color get panelInset =>
      isDark ? KiteDark.panelInset : KiteLight.panelInset;
  Color get panelInsetStrong =>
      isDark ? KiteDark.panelInsetStrong : KiteLight.panelInsetStrong;

  // --- Composer ------------------------------------------------------------
  Color get composerBg => isDark ? KiteDark.composerBg : KiteLight.composerBg;
  Color get composerBorder =>
      isDark ? KiteDark.composerBorder : KiteLight.composerBorder;

  // --- Floating chrome -----------------------------------------------------
  Color get chromePillBg =>
      isDark ? KiteDark.chromePillBg : KiteLight.chromePillBg;
  Color get chromePillBorder =>
      isDark ? KiteDark.chromePillBorder : KiteLight.chromePillBorder;
  Color get chromeActiveBg =>
      isDark ? KiteDark.chromeActiveBg : KiteLight.chromeActiveBg;
  Color get chromeActiveInk =>
      isDark ? KiteDark.chromeActiveInk : KiteLight.chromeActiveInk;
  Color get chromeControlBorder =>
      isDark ? KiteDark.chromeControlBorder : KiteLight.chromeControlBorder;
  Color get chromeInactive =>
      isDark ? KiteDark.chromeInactive : KiteLight.chromeInactive;

  // --- Buttons -------------------------------------------------------------
  Color get btnPrimaryBg =>
      isDark ? KiteDark.btnPrimaryBg : KiteLight.btnPrimaryBg;
  Color get btnPrimaryInk =>
      isDark ? KiteDark.btnPrimaryInk : KiteLight.btnPrimaryInk;

  // --- Approval ------------------------------------------------------------
  Color get approvalBg =>
      isDark ? KiteDark.approvalBg : KiteLight.approvalBg;
  Color get approvalBorder =>
      isDark ? KiteDark.approvalBorder : KiteLight.approvalBorder;

  // --- Signals -------------------------------------------------------------
  Color get signalErrorBg =>
      isDark ? KiteDark.signalErrorBg : KiteLight.signalErrorBg;
  Color get signalErrorBorder =>
      isDark ? KiteDark.signalErrorBorder : KiteLight.signalErrorBorder;
  Color get signalErrorText =>
      isDark ? KiteDark.signalErrorText : KiteLight.signalErrorText;
  Color get signalSuccessBg =>
      isDark ? KiteDark.signalSuccessBg : KiteLight.signalSuccessBg;
  Color get signalSuccessBorder =>
      isDark ? KiteDark.signalSuccessBorder : KiteLight.signalSuccessBorder;
  Color get signalSuccessText =>
      isDark ? KiteDark.signalSuccessText : KiteLight.signalSuccessText;

  // --- Tags ----------------------------------------------------------------
  Color get tagUrgentBg =>
      isDark ? KiteDark.tagUrgentBg : KiteLight.tagUrgentBg;
  Color get tagUrgentText =>
      isDark ? KiteDark.tagUrgentText : KiteLight.tagUrgentText;
  Color get tagUrgentBorder =>
      isDark ? KiteDark.tagUrgentBorder : KiteLight.tagUrgentBorder;
  Color get tagNeutralBg =>
      isDark ? KiteDark.tagNeutralBg : KiteLight.tagNeutralBg;
  Color get tagNeutralBorder =>
      isDark ? KiteDark.tagNeutralBorder : KiteLight.tagNeutralBorder;
  Color get tagProactiveBg =>
      isDark ? KiteDark.tagProactiveBg : KiteLight.tagProactiveBg;
  Color get tagProactiveText =>
      isDark ? KiteDark.tagProactiveText : KiteLight.tagProactiveText;
  Color get tagProactiveBorder =>
      isDark ? KiteDark.tagProactiveBorder : KiteLight.tagProactiveBorder;

  // --- Shared constants ----------------------------------------------------
  Color get signalVermilion => KiteTokens.signalVermilion;
  Color get signalEmerald => KiteTokens.signalEmerald;
  Color get signalAmber => KiteTokens.signalAmber;
  Color get avatarBg => KiteTokens.avatarBg;
  Color get avatarFg => KiteTokens.avatarFg;

  Color urgencyRail(String urgency) => switch (urgency) {
    'critical' || 'high' => KiteTokens.urgencyCritical,
    'medium' => KiteTokens.urgencyMedium(
      isDark ? Brightness.dark : Brightness.light,
    ),
    _ => KiteTokens.urgencyLow(isDark ? Brightness.dark : Brightness.light),
  };
}

/// Editorial type roles mirroring `design.md` §6.
///
/// Sizes are the web's px values used directly as logical pixels; tracking is
/// the em value converted to logical pixels for the role's size.
@immutable
class KiteType {
  const KiteType._({
    required this.ink,
    required this.soft,
    required this.muted,
    required this.accent,
  });

  final Color ink;
  final Color soft;
  final Color muted;
  final Color accent;

  static KiteType of(BuildContext context) {
    final p = KitePalette.of(context);
    return KiteType._(
      ink: p.text,
      soft: p.textSecondary,
      muted: p.textMuted,
      accent: p.accent,
    );
  }

  static const String serifFamily = 'Newsreader';
  static const String sansFamily = 'Inter';
  static const String monoFamily = 'monospace';

  TextStyle get serifGreeting => TextStyle(
    fontFamily: serifFamily,
    fontSize: 38,
    height: 1.1,
    letterSpacing: -0.76,
    fontWeight: FontWeight.w400,
    color: ink,
  );

  TextStyle get serifSection => TextStyle(
    fontFamily: serifFamily,
    fontSize: 32,
    height: 1.12,
    letterSpacing: -0.64,
    fontWeight: FontWeight.w400,
    color: ink,
  );

  TextStyle get serifMetric => TextStyle(
    fontFamily: serifFamily,
    fontSize: 38,
    height: 1.0,
    letterSpacing: -0.76,
    fontWeight: FontWeight.w400,
    color: ink,
    fontFeatures: const [FontFeature.tabularFigures()],
  );

  TextStyle get serifMetricSmall => TextStyle(
    fontFamily: serifFamily,
    fontSize: 24,
    height: 1.0,
    letterSpacing: -0.48,
    fontWeight: FontWeight.w500,
    color: ink,
    fontFeatures: const [FontFeature.tabularFigures()],
  );

  TextStyle get nameSerif => TextStyle(
    fontFamily: serifFamily,
    fontSize: 26,
    height: 1.15,
    letterSpacing: -0.52,
    fontWeight: FontWeight.w400,
    color: ink,
  );

  TextStyle get cardTitle => TextStyle(
    fontFamily: sansFamily,
    fontSize: 16,
    height: 1.3,
    letterSpacing: -0.24,
    fontWeight: FontWeight.w600,
    color: ink,
  );

  TextStyle get title => TextStyle(
    fontFamily: sansFamily,
    fontSize: 15,
    height: 1.3,
    letterSpacing: -0.15,
    fontWeight: FontWeight.w600,
    color: ink,
  );

  TextStyle get body => TextStyle(
    fontFamily: sansFamily,
    fontSize: 14,
    height: 1.6,
    color: ink,
  );

  TextStyle get bodyMuted => body.copyWith(color: muted);

  TextStyle get bodyCompact => TextStyle(
    fontFamily: sansFamily,
    fontSize: 13,
    height: 1.5,
    color: ink,
  );

  TextStyle get bodySmall => TextStyle(
    fontFamily: sansFamily,
    fontSize: 12,
    height: 1.4,
    color: muted,
  );

  TextStyle get meta => TextStyle(
    fontFamily: sansFamily,
    fontSize: 11,
    height: 1.3,
    fontWeight: FontWeight.w500,
    color: muted,
    fontFeatures: const [FontFeature.tabularFigures()],
  );

  TextStyle get eyebrow => TextStyle(
    fontFamily: sansFamily,
    fontSize: 11.5,
    height: 1.2,
    letterSpacing: 0.92,
    fontWeight: FontWeight.w500,
    color: muted,
  );

  TextStyle get kicker => TextStyle(
    fontFamily: sansFamily,
    fontSize: 12,
    height: 1.2,
    letterSpacing: 2.16,
    fontWeight: FontWeight.w600,
    color: muted,
  );

  TextStyle get chip => TextStyle(
    fontFamily: sansFamily,
    fontSize: 12,
    height: 1.2,
    fontWeight: FontWeight.w600,
    color: ink,
  );

  TextStyle get mono => TextStyle(
    fontFamily: monoFamily,
    fontSize: 12,
    height: 1.5,
    color: soft,
  );
}

extension KitePaletteContext on BuildContext {
  /// The active token palette.
  KitePalette get kite => KitePalette.of(this);

  /// The active editorial type roles.
  KiteType get kiteType => KiteType.of(this);
}
