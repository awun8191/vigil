import 'package:flutter/foundation.dart';

import 'app_exception.dart';

/// Typed, user-safe failures for BLoC states.
///
/// Every failure carries a [message] that is safe to render directly.
/// Raw server text and stack traces never cross this boundary.
@immutable
sealed class Failure {
  const Failure({required this.message, this.requestId = '', this.code = ''});

  final String message;
  final String? requestId;
  final String code;

  @override
  bool operator ==(Object other) =>
      other is Failure &&
      other.runtimeType == runtimeType &&
      other.message == message &&
      other.code == code;

  @override
  int get hashCode => Object.hash(runtimeType, message, code);

  @override
  String toString() => '$runtimeType($code): $message';
}

/// No connection, DNS failure, or connection reset.
final class NetworkFailure extends Failure {
  const NetworkFailure({
    super.message = "Vigil couldn't be reached. Check the connection.",
    super.requestId,
    super.code,
  });
}

/// Request exceeded the client timeout.
final class TimeoutFailure extends Failure {
  const TimeoutFailure({
    super.message = 'The request took too long. Try again.',
    super.requestId,
    super.code,
  });
}

/// 401/403 - device token missing, revoked, or forbidden.
final class AuthFailure extends Failure {
  const AuthFailure({
    super.message = 'This device is no longer paired with Vigil.',
    super.requestId,
    super.code = 'UNAUTHORIZED',
  });
}

/// 404 - resource does not exist or belongs to another user.
final class NotFoundFailure extends Failure {
  const NotFoundFailure({
    super.message = 'That item no longer exists.',
    super.requestId,
    super.code = 'NOT_FOUND',
  });
}

/// 409 - the logical action already happened (idempotent replay).
final class ConflictFailure extends Failure {
  const ConflictFailure({
    super.message = 'That action was already completed.',
    super.requestId,
    super.code = 'CONFLICT',
  });
}

/// 422 - payload rejected by validation.
final class ValidationFailure extends Failure {
  const ValidationFailure({
    required super.message,
    super.requestId,
    super.code = 'VALIDATION_ERROR',
  });
}

/// 5xx or an unexpected server-side problem.
final class ServerFailure extends Failure {
  const ServerFailure({
    super.message = 'Vigil hit a problem on the server. Try again shortly.',
    super.requestId,
    super.code = 'INTERNAL_ERROR',
  });
}

/// Anything that did not map to a known class.
final class UnknownFailure extends Failure {
  const UnknownFailure({
    super.message = 'Something went wrong.',
    super.requestId,
    super.code = 'UNKNOWN_ERROR',
  });
}

/// Translates an [AppException] (or any thrown object) into a [Failure].
Failure failureFromObject(Object error) {
  if (error is Failure) return error;
  if (error is NetworkAppException) {
    return NetworkFailure(requestId: error.requestId, code: error.code);
  }
  if (error is TimeoutAppException) {
    return TimeoutFailure(requestId: error.requestId, code: error.code);
  }
  if (error is AppException) return _fromAppException(error);
  return UnknownFailure(
    message: error is Error ? 'Something went wrong.' : '$error',
  );
}

Failure _fromAppException(AppException e) {
  final status = e.statusCode;
  if (status == 401 || status == 403) {
    return AuthFailure(requestId: e.requestId, code: e.code);
  }
  if (status == 404) {
    return NotFoundFailure(requestId: e.requestId, code: e.code);
  }
  if (status == 409) {
    return ConflictFailure(requestId: e.requestId, code: e.code);
  }
  if (status == 422) {
    return ValidationFailure(
      message: _firstDetailString(e) ?? 'The request was rejected.',
      requestId: e.requestId,
      code: e.code,
    );
  }
  if (status != null && status >= 500) {
    return ServerFailure(requestId: e.requestId, code: e.code);
  }
  if (status == null) {
    // Transport-level error surfaced as AppException without a status.
    if (e.code == 'NETWORK_ERROR') {
      return NetworkFailure(requestId: e.requestId);
    }
    if (e.code == 'TIMEOUT') return TimeoutFailure(requestId: e.requestId);
  }
  return UnknownFailure(
    message: e.message,
    requestId: e.requestId,
    code: e.code,
  );
}

String? _firstDetailString(AppException e) {
  final details = e.details;
  if (details is String && details.isNotEmpty) return details;
  if (details is List && details.isNotEmpty) {
    final first = details.first;
    if (first is String && first.isNotEmpty) return first;
    if (first is Map && first['msg'] is String) return first['msg'] as String;
  }
  return null;
}
