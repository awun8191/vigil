import 'package:flutter/foundation.dart';

/// Compile-time environment configuration.
///
/// Values are injected with `--dart-define` at build time:
/// ```sh
/// flutter run --dart-define=VIGIL_API_BASE=http://192.168.1.10:8000/api/v1
/// flutter build apk --release --dart-define=VIGIL_API_BASE=https://vigil.example.com/api/v1
/// ```
@immutable
class Env {
  const Env._();

  /// Backend API base URL including the version prefix (`/api/v1`).
  ///
  /// Supports both HTTPS (`https://vigil.example.com/api/v1`) and plain HTTP
  /// for LAN/self-hosted backends. The default targets the Android emulator
  /// loopback alias for a host-local backend; physical devices and production
  /// builds override it:
  /// ```sh
  /// flutter run --dart-define=VIGIL_API_BASE=http://192.168.1.10:8000/api/v1
  /// flutter build apk --release --dart-define=VIGIL_API_BASE=https://vigil.example.com/api/v1
  /// ```
  static const String apiBaseUrl = String.fromEnvironment(
    'VIGIL_API_BASE',
    defaultValue: 'https://nasirdaud2015--vigil-vigil-api.us-east.modal.run/api/v1',
  );

  /// Lets debug builds open the app UI without pairing a device.
  /// Set `VIGIL_UI_PREVIEW=false` to exercise the pairing flow in debug.
  /// This is always disabled in profile and release builds.
  static const bool uiPreviewMode =
      kDebugMode &&
      bool.fromEnvironment('VIGIL_UI_PREVIEW', defaultValue: false);

  /// When true, remote sources may serve canned fixtures instead of the network.
  static const bool mockMode = bool.fromEnvironment(
    'VIGIL_MOCK_MODE',
    defaultValue: true,
  );

  /// Feature flags toggled per build.
  static const bool voiceEnabled = bool.fromEnvironment(
    'VIGIL_FEATURE_VOICE',
    defaultValue: true,
  );

  static const bool widgetsRailEnabled = bool.fromEnvironment(
    'VIGIL_FEATURE_WIDGETS',
    defaultValue: true,
  );

  /// Human-readable build flavor for diagnostics.
  static const String flavor = String.fromEnvironment(
    'VIGIL_FLAVOR',
    defaultValue: 'dev',
  );

  @visibleForTesting
  static bool get isMock => mockMode;
}
