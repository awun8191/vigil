import 'package:flutter/material.dart';

import 'kite_tokens.dart';

/// Inter + Newsreader text themes and light/dark [ThemeData] built from the
/// Kite tokens. Material 3, with squircle geometry applied through
/// [shape] overrides rather than a full component theme.
class AppTheme {
  AppTheme._();

  static const String _sans = 'Inter';
  static const String _serif = 'Newsreader';

  static const TextTheme _textTheme = TextTheme(
    displayLarge: TextStyle(
      fontFamily: _serif,
      fontSize: 57,
      height: 1.1,
      letterSpacing: -0.15,
    ),
    displayMedium: TextStyle(
      fontFamily: _serif,
      fontSize: 45,
      height: 1.1,
      letterSpacing: -0.15,
    ),
    displaySmall: TextStyle(
      fontFamily: _serif,
      fontSize: 36,
      height: 1.15,
      letterSpacing: -0.15,
    ),
    headlineLarge: TextStyle(
      fontFamily: _serif,
      fontSize: 32,
      height: 1.2,
      letterSpacing: -0.15,
    ),
    headlineMedium: TextStyle(
      fontFamily: _serif,
      fontSize: 28,
      height: 1.25,
      letterSpacing: -0.15,
    ),
    headlineSmall: TextStyle(
      fontFamily: _serif,
      fontSize: 24,
      height: 1.3,
      letterSpacing: -0.15,
    ),
    titleLarge: TextStyle(
      fontFamily: _sans,
      fontSize: 20,
      fontWeight: FontWeight.w600,
      letterSpacing: -0.15,
    ),
    titleMedium: TextStyle(
      fontFamily: _sans,
      fontSize: 16,
      fontWeight: FontWeight.w600,
      letterSpacing: -0.1,
    ),
    titleSmall: TextStyle(
      fontFamily: _sans,
      fontSize: 14,
      fontWeight: FontWeight.w600,
    ),
    bodyLarge: TextStyle(fontFamily: _sans, fontSize: 16, height: 1.5),
    bodyMedium: TextStyle(fontFamily: _sans, fontSize: 14, height: 1.5),
    bodySmall: TextStyle(fontFamily: _sans, fontSize: 12, height: 1.4),
    labelLarge: TextStyle(
      fontFamily: _sans,
      fontSize: 14,
      fontWeight: FontWeight.w600,
    ),
    labelMedium: TextStyle(
      fontFamily: _sans,
      fontSize: 12,
      fontWeight: FontWeight.w600,
    ),
    labelSmall: TextStyle(
      fontFamily: _sans,
      fontSize: 11,
      fontWeight: FontWeight.w500,
    ),
  );

  static ThemeData get light => _build(
    brightness: Brightness.light,
    bg: KiteLight.bg,
    surface: KiteLight.surfaceSolid,
    onSurface: KiteLight.text,
    primary: KiteLight.accent,
    onPrimary: KiteLight.accentInk,
    secondary: KiteLight.textSecondary,
    outline: KiteLight.border,
    error: KiteSignal.error,
  );

  static ThemeData get dark => _build(
    brightness: Brightness.dark,
    bg: KiteDark.bg,
    surface: KiteDark.surfaceSolid,
    onSurface: KiteDark.text,
    primary: KiteDark.accent,
    onPrimary: KiteDark.accentInk,
    secondary: KiteDark.textSecondary,
    outline: KiteDark.border,
    error: KiteSignal.error,
  );

  static ThemeData _build({
    required Brightness brightness,
    required Color bg,
    required Color surface,
    required Color onSurface,
    required Color primary,
    required Color onPrimary,
    required Color secondary,
    required Color outline,
    required Color error,
  }) {
    // Track = `color-mix(--text 10%)` per theme (tokens.css progress bars).
    final progressTrack = brightness == Brightness.dark
        ? const Color(0x1AFFFFFF)
        : const Color(0x1A141517);
    final scheme = ColorScheme(
      brightness: brightness,
      primary: primary,
      onPrimary: onPrimary,
      primaryContainer: primary,
      onPrimaryContainer: onPrimary,
      secondary: secondary,
      onSecondary: surface,
      secondaryContainer: outline,
      onSecondaryContainer: onSurface,
      tertiary: primary,
      onTertiary: onPrimary,
      tertiaryContainer: primary,
      onTertiaryContainer: onPrimary,
      error: error,
      onError: const Color(0xFFFFFFFF),
      errorContainer: error,
      onErrorContainer: const Color(0xFFFFFFFF),
      surface: surface,
      onSurface: onSurface,
      onSurfaceVariant: secondary,
      surfaceContainerHighest: surface,
      surfaceContainerHigh: surface,
      surfaceContainer: surface,
      surfaceContainerLow: surface,
      surfaceContainerLowest: surface,
      outline: outline,
      outlineVariant: outline,
      shadow: const Color(0xFF000000),
      scrim: const Color(0x80000000),
      inverseSurface: onSurface,
      onInverseSurface: surface,
      inversePrimary: primary,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      // The atmosphere canvas is painted once at the app root; every route
      // must let it show through (design.md §5.1 / §7.3).
      scaffoldBackgroundColor: Colors.transparent,
      textTheme: _textTheme.apply(
        bodyColor: onSurface,
        displayColor: onSurface,
      ),
      fontFamily: _sans,
      splashFactory: InkSparkle.splashFactory,
      appBarTheme: AppBarTheme(
        backgroundColor: bg,
        surfaceTintColor: Colors.transparent,
        foregroundColor: onSurface,
        elevation: 0,
        centerTitle: false,
        titleTextStyle: _textTheme.titleLarge?.copyWith(color: onSurface),
      ),
      cardTheme: CardThemeData(
        color: surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusLg),
          side: BorderSide(color: outline),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: primary,
          foregroundColor: onPrimary,
          elevation: 0,
          minimumSize: const Size(48, 48),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(KiteTokens.radiusControl),
          ),
          textStyle: _textTheme.labelLarge,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: onSurface,
          side: BorderSide(color: outline),
          minimumSize: const Size(48, 48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(KiteTokens.radiusControl),
          ),
          textStyle: _textTheme.labelLarge,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: onSurface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(KiteTokens.radiusControl),
          ),
          textStyle: _textTheme.labelLarge,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: surface,
        hintStyle: _textTheme.bodyMedium?.copyWith(color: secondary),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusControl),
          borderSide: BorderSide(color: outline),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusControl),
          borderSide: BorderSide(color: outline),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusControl),
          borderSide: BorderSide(color: primary, width: 1.5),
        ),
      ),
      dividerTheme: DividerThemeData(color: outline, thickness: 1, space: 1),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: surface,
        contentTextStyle: _textTheme.bodyMedium?.copyWith(color: onSurface),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusInner),
          side: BorderSide(color: outline),
        ),
      ),
      // The custom FloatingNav owns the chrome; keep the Material bar
      // transparent in case any legacy surface still instantiates one.
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        indicatorColor: primary,
        elevation: 0,
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
      ),
      // Sheets and dialogs draw their own glass surface.
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: Colors.transparent,
        modalBackgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(KiteTokens.radiusLg),
        ),
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(
        linearTrackColor: progressTrack,
      ),
    );
  }
}

/// Error color shared by both palettes (Vigil signal vermilion family).
class KiteSignal {
  static const Color error = Color(0xFFE5532D);
}
