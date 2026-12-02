import 'package:flutter/foundation.dart';

/// Mirrors Vigil's backend error envelope `{code, message, request_id, details}`
/// returned for every non-2xx response (see `backend/src/config/exceptions.py`).
@immutable
class AppException implements Exception {
  const AppException({
    required this.code,
    required this.message,
    this.requestId = '',
    this.details,
    this.statusCode,
  });

  /// Machine-readable code, e.g. `NOT_FOUND`, `UNAUTHORIZED`, `LLM_RATE_LIMITED`.
  final String code;

  /// Human-readable message from the server (never shown raw to users; map
  /// through `Failure` first).
  final String message;

  /// Echo of the `X-Request-ID` header for support correlation.
  final String requestId;

  final Object? details;
  final int? statusCode;

  /// Parses the standard error envelope. Returns null when [json] does not
  /// look like an envelope (caller should fall back to a generic error).
  static AppException? tryParse(Object? json, {int? statusCode}) {
    if (json is! Map<String, dynamic>) return null;
    final code = json['code'];
    final message = json['message'];
    if (code is! String || message is! String) return null;
    return AppException(
      code: code,
      message: message,
      requestId: json['request_id'] as String? ?? '',
      details: json['details'],
      statusCode: statusCode,
    );
  }

  @override
  String toString() =>
      'AppException($code, status: $statusCode, request: $requestId): $message';
}

/// Raised when the request never reached the server (DNS, refused, reset).
class NetworkAppException extends AppException {
  const NetworkAppException({super.message = 'Vigil could not be reached.'})
    : super(code: 'NETWORK_ERROR');
}

/// Raised when the request exceeded the configured timeout.
class TimeoutAppException extends AppException {
  const TimeoutAppException({super.message = 'The request timed out.'})
    : super(code: 'TIMEOUT');
}
