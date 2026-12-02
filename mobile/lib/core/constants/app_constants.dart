import 'package:flutter/foundation.dart';

/// App-wide constants: timings, storage keys, header names.
@immutable
class AppConstants {
  const AppConstants._();

  // --- Timeouts (seconds) ---
  static const int connectTimeoutSeconds = 10;
  static const int receiveTimeoutSeconds = 30;
  static const int pairingTimeoutSeconds = 15;

  // --- Polling / streaming ---
  /// Client-side floor for re-reading an SSE stream when the server stalls.
  static const Duration sseKeepaliveFloor = Duration(seconds: 20);

  /// Base delay for SSE reconnect backoff (doubles up to [sseReconnectMaxDelay]).
  static const Duration sseReconnectBaseDelay = Duration(milliseconds: 500);
  static const Duration sseReconnectMaxDelay = Duration(seconds: 15);
  static const int sseReconnectMaxAttempts = 6;

  /// Home cards refresh cadence.
  static const Duration cardsRefreshInterval = Duration(minutes: 1);

  /// Context usage refresh while a run streams.
  static const Duration contextUsageRefreshInterval = Duration(seconds: 10);

  // --- Storage keys ---
  static const String storageKeyThemeMode = 'vigil.theme_mode';
  static const String storageKeyShowReasoning = 'vigil.show_reasoning_details';
  static const String storageKeyPairedDevice = 'vigil.device.name';

  // --- HTTP headers ---
  static const String headerIdempotencyKey = 'Idempotency-Key';
  static const String headerRequestId = 'X-Request-ID';
  static const String headerLastEventId = 'Last-Event-ID';
  static const String headerAcceptSse = 'text/event-stream';

  // --- Idempotency scope convention: "<verb>:<resource>:<local-id>" ---
  static const String scopeSendMessage = 'send-message';
  static const String scopeStartRun = 'start-run';
  static const String scopeApprovalDecision = 'approval-decision';
  static const String scopePairDevice = 'pair-device';

  // --- Pagination ---
  static const int messagePageSize = 100;
  static const int cardsPageSize = 50;

  // --- Validation ---
  static const int pairingCodeMinLength = 6;
  static const int pairingCodeMaxLength = 32;
  static const int pairingCodeLength = 20;
  static const int pairingCodeSuffixLength = 16;
  static const int promptMaxLength = 20000;

  // --- A2UI ---
  static const String a2uiCatalogUrn = 'urn:vigil:a2ui:catalog:panels:v1';
}
