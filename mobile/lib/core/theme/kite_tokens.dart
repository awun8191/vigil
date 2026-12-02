import 'package:flutter/material.dart';

/// Kite design tokens ported from `web/src/styles/tokens.css`.
///
/// Single source of truth for color/geometry values used by both themes.
/// Names mirror the CSS custom properties so the two surfaces stay traceable.
@immutable
class KiteTokens {
  const KiteTokens._();

  // --- Geometry (Hark Pro squircle radii) ---
  static const double radiusSm = 18;
  static const double radiusMd = 20;
  static const double radiusLg = 24;
  static const double radiusXl = 28;
  static const double radiusInner = 12;
  static const double radiusControl = 14;
  static const double radiusCard = 28;
  static const double radiusFull = 9999;

  // --- Shared signal colors (functional, never decorative) ---
  static const Color signalVermilion = Color(0xFFE5532D);
  static const Color signalEmerald = Color(0xFF16A34A);
  static const Color signalAmber = Color(0xFFD97706);
  static const Color urgencyCritical = Color(0xFFE5532D);
  static const Color urgencyHigh = Color(0xFFE5532D);

  /// Ink for solid vermilion fills: obsidian reads >=4.9:1 on #E5532D in
  /// both themes (mirrors `--on-vermilion` in tokens.css).
  static const Color onVermilion = Color(0xFF141517);

  /// Brand avatar: obsidian disc with paper initials, identical in both
  /// themes (mirrors `--avatar-bg` / `--avatar-fg`).
  static const Color avatarBg = Color(0xFF141517);
  static const Color avatarFg = Color(0xFFFFFFFF);

  /// Photographic grain overlay opacity (mirrors `--grain-opacity`).
  static const double grainOpacityDark = 0.04;
  static const double grainOpacityLight = 0.025;

  /// Medium/low rails invert between palettes (see tokens.css
  /// `--urgency-medium` / `--urgency-low`).
  static Color urgencyMedium(Brightness brightness) =>
      brightness == Brightness.dark
      ? const Color(0xFF9CA6BA)
      : const Color(0xFF646E7D);

  static Color urgencyLow(Brightness brightness) =>
      brightness == Brightness.dark
      ? const Color(0xFF646E7D)
      : const Color(0xFF9CA6BA);
}

/// Dark theme: monochrome dusk slate lifted with white light.
@immutable
class KiteDark {
  const KiteDark._();

  static const Color bgFrom = Color(0xFF212A40);
  static const Color bgMid = Color(0xFF455477);
  static const Color bgTo = Color(0xFF455477);

  static const Color surfaceSolid = Color(0xFF15171C);
  static const Color bg = Color(0xFF15171C);
  static const Color card = Color(0xEB15171C); // rgba(21,23,28,0.92)
  static const Color cardHover = Color(0xF51F232A);
  static const Color border = Color(0x1AFFFFFF); // rgba(255,255,255,0.10)
  static const Color borderStrong = Color(0x33FFFFFF); // 0.20

  static const Color accent = Color(0xFFFFFFFF);
  static const Color accentInk = Color(0xFF141517);
  static const Color accentSoft = Color(0x1FFFFFFF); // 0.12

  static const Color text = Color(0xFFF5F7FA);
  static const Color textSecondary = Color(0xFFC6CDD8);
  static const Color textMuted = Color(0xFF9CA6BA);

  static const Color glass = Color(0x8F181E2C); // rgba(24,30,44,0.56)

  static const Color bubbleAssistant = Color(0xFF15171C);
  static const Color bubbleAssistantBorder = Color(0x1AFFFFFF);
  static const Color bubbleUser = Color(0x21FFFFFF); // 0.13
  static const Color bubbleUserBorder = Color(0x24FFFFFF); // 0.14

  static const Color panelBg = Color(0x8F181E2C);
  static const Color panelBorder = Color(0x1AFFFFFF);
  static const Color panelInset = Color(0x0DEEEEEE); // 0.055 white-ish
  static const Color panelInsetStrong = Color(0x17FFFFFF); // 0.09

  // Signal feedback: tinted error/success surfaces (tokens.css
  // `--signal-error-*` / `--signal-success-*`, dark values).
  static const Color signalErrorBg = Color(0x1FE5532D); // 0.12
  static const Color signalErrorBorder = Color(0x4DE5532D); // 0.30
  static const Color signalErrorText = Color(0xFFFF8B73);
  static const Color signalSuccessBg = Color(0x1F16A34A); // 0.12
  static const Color signalSuccessBorder = Color(0x4D16A34A); // 0.30
  static const Color signalSuccessText = Color(0xFF4ADE80);

  static const Color composerBg = Color(0xFF15171C);
  static const Color composerBorder = Color(0x1FFFFFFF); // 0.12

  static const Color chromeHomeBg = Color(0xFFFFFFFF);
  static const Color chromeHomeInk = Color(0xFF141517);
  static const Color chromePillBg = Color(0x8F181E2C);
  static const Color chromeInactive = Color(0x8CFFFFFF); // 0.55

  static const Color btnPrimaryBg = Color(0xFFFFFFFF);
  static const Color btnPrimaryInk = Color(0xFF141517);

  static const Color approvalBg = Color(0xEB15171C);
  static const Color approvalBorder = Color(0x1FFFFFFF); // 0.12
  static const Color approvalText = Color(0xFFF5F7FA);
  static const Color approvalTextMuted = Color(0xFF9CA6BA);

  static const Color tagUrgentBg = Color(0x24E5532D); // 0.14
  static const Color tagUrgentText = Color(0xFFE5532D);
  static const Color tagUrgentBorder = Color(0x47E5532D); // 0.28

  static const Color tagNeutralBg = Color(0x14FFFFFF); // 0.08
  static const Color tagNeutralBorder = Color(0x2EFFFFFF); // 0.18

  // Background atmosphere: twilight dusk slate lit by a low horizon.
  static const Color cloud1 = Color(0x1AFFFFFF); // 0.10
  static const Color cloud2 = Color(0x0DFFFFFF); // 0.05
  static const Color cloud3 = Color(0x12FFFFFF); // 0.07
  static const Color horizon = Color(0xB8090C14); // rgba(9,12,20,0.72)

  // --- Additional tokens ported from tokens.css §5 ---
  static const Color surface = Color(0xE015171C); // #15171CE0
  static const Color cardStrong = Color(0xF5292E37); // rgba(41,46,55,0.96)
  static const Color cardHighlight = Color(0x17FFFFFF); // 0.09
  static const Color accentGlow = Color(0x33FFFFFF); // 0.20

  static const Color chromeActiveBg = Color(0xFFFFFFFF);
  static const Color chromeActiveInk = Color(0xFF141517);
  static const Color chromeControlBorder = Color(0x2EFFFFFF); // 0.18
  static const Color chromePillBorder = Color(0x1FFFFFFF); // 0.12

  static const Color focusRing = Color(0xFFFFFFFF);
  static const Color skyAccent = Color(0xFFFFFFFF);
  static const Color sunAccent = Color(0xFFE8EEF5);

  static const Color tagDecisionBg = Color(0x14FFFFFF); // 0.08
  static const Color tagDecisionText = Color(0xFFF5F7FA);
  static const Color tagDecisionBorder = Color(0x2EFFFFFF); // 0.18
  static const Color tagProactiveBg = Color(0x14FFFFFF); // 0.08
  static const Color tagProactiveText = Color(0xFFE5E5E5);
  static const Color tagProactiveBorder = Color(0x2EFFFFFF); // 0.18

  static const Color shadowRim = Color(0x17FFFFFF); // 0.09
  static const Color specularRim = Color(0x17FFFFFF); // 0.09
  static const Color specularRimStrong = Color(0x29FFFFFF); // 0.16

  /// Ambient card elevation (tokens.css `--shadow` dark pair).
  static const Color shadowDeep = Color(0x8C090C14); // rgba(9,12,20,0.55)
  static const Color shadowNear = Color(0x66090C14); // rgba(9,12,20,0.40)
}

/// Light theme: tactile alabaster & warm sand, misty day sky.
@immutable
class KiteLight {
  const KiteLight._();

  static const Color bgFrom = Color(0xFF6991BB);
  static const Color bgMid = Color(0xFF9BB8D8);
  static const Color bgTo = Color(0xFFCFDCEB);

  static const Color surfaceSolid = Color(0xFFFFFFFF);
  static const Color bg = Color(0xFFE8EEF5);
  static const Color card = Color(0xBFFFFFFF); // rgba(255,255,255,0.74)
  static const Color cardHover = Color(0xE0FFFFFF); // 0.88
  static const Color border = Color(0xD7FFFFFF); // 0.84
  static const Color borderStrong = Color(0x2E141517); // rgba(20,21,23,0.18)

  static const Color accent = Color(0xFF141517);
  static const Color accentInk = Color(0xFFFFFFFF);
  static const Color accentSoft = Color(0x0F141517); // 0.06

  static const Color text = Color(0xFF141517);
  static const Color textSecondary = Color(0xFF3B424E);
  static const Color textMuted = Color(0xFF515B6B);

  static const Color glass = Color(0x80FFFFFF); // 0.50

  static const Color bubbleAssistant = Color(0xFFFFFFFF);
  static const Color bubbleAssistantBorder = Color(0x0F141517); // 0.06
  static const Color bubbleUser = Color(0x5CFFFFFF); // 0.36
  static const Color bubbleUserBorder = Color(0x12141517); // 0.07

  static const Color panelBg = Color(0x80FFFFFF);
  static const Color panelBorder = Color(0xD7FFFFFF);
  static const Color panelInset = Color(0x8FFFFFFF); // 0.56
  static const Color panelInsetStrong = Color(0xC7FFFFFF); // 0.78

  // Signal feedback: tinted error/success surfaces (tokens.css
  // `--signal-error-*` / `--signal-success-*`, light values).
  static const Color signalErrorBg = Color(0x1AE5532D); // 0.10
  static const Color signalErrorBorder = Color(0x47E5532D); // 0.28
  static const Color signalErrorText = Color(0xFFB42318);
  static const Color signalSuccessBg = Color(0x1A16A34A); // 0.10
  static const Color signalSuccessBorder = Color(0x4716A34A); // 0.28
  static const Color signalSuccessText = Color(0xFF15803D);

  /// Ambient card shadow (tokens.css `--shadow` light component).
  static const Color shadow = Color(0x0F141517);

  static const Color composerBg = Color(0xEBFFFFFF); // 0.92
  static const Color composerBorder = Color(0xD7FFFFFF);

  static const Color chromeHomeBg = Color(0xA8FFFFFF); // 0.66
  static const Color chromeHomeInk = Color(0xFF141517);
  static const Color chromePillBg = Color(0x8AFFFFFF); // 0.54
  static const Color chromeInactive = Color(0xFF515B6B);

  static const Color btnPrimaryBg = Color(0xFF141517);
  static const Color btnPrimaryInk = Color(0xFFFFFFFF);

  static const Color approvalBg = Color(0xFFFFFFFF);
  static const Color approvalBorder = Color(0xE0FFFFFF); // 0.88
  static const Color approvalText = Color(0xFF141517);
  static const Color approvalTextMuted = Color(0xFF646E7D);

  static const Color tagUrgentBg = Color(0x1AE5532D); // 0.10
  static const Color tagUrgentText = Color(0xFFE5532D);
  static const Color tagUrgentBorder = Color(0x38E5532D); // 0.22

  static const Color tagNeutralBg = Color(0x0D000000); // 0.05
  static const Color tagNeutralBorder = Color(0x24000000); // 0.14

  // Background atmosphere: misty day sky, low neutral horizon.
  static const Color cloud1 = Color(0xF0FFFFFF); // 0.94
  static const Color cloud2 = Color(0x9EEEF3F9); // rgba(238,243,249,0.62)
  static const Color cloud3 = Color(0xC7FFFFFF); // 0.78
  static const Color horizon = Color(0x1A141517); // 0.10

  // --- Additional tokens ported from tokens.css §5 ---
  static const Color surface = Color(0xBFFFFFFF); // rgba(255,255,255,0.74)
  static const Color cardStrong = Color(0xEBFFFFFF); // 0.92
  static const Color cardHighlight = Color(0xD6FFFFFF); // 0.84
  static const Color accentGlow = Color(0x24141517); // 0.14

  static const Color chromeActiveBg = Color(0xFF141517);
  static const Color chromeActiveInk = Color(0xFFFFFFFF);
  static const Color chromeControlBorder = Color(0xCCFFFFFF); // 0.80
  static const Color chromePillBorder = Color(0xADFFFFFF); // 0.68

  static const Color focusRing = Color(0xFF141517);
  static const Color skyAccent = Color(0xFF141517);
  static const Color sunAccent = Color(0xFF515B6B);

  static const Color tagDecisionBg = Color(0x0F141517); // 0.06
  static const Color tagDecisionText = Color(0xFF141517);
  static const Color tagDecisionBorder = Color(0x24141517); // 0.14
  static const Color tagProactiveBg = Color(0x0D000000); // 0.05
  static const Color tagProactiveText = Color(0xFF262626);
  static const Color tagProactiveBorder = Color(0x24000000); // 0.14

  static const Color shadowRim = Color(0xE6FFFFFF); // 0.90
  static const Color specularRim = Color(0xE6FFFFFF); // 0.90
  static const Color specularRimStrong = Color(0xFFFFFFFF);
}
