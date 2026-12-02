import 'dart:convert';

import 'package:dio/dio.dart';

import 'package:uuid/uuid.dart';

import '../config/env.dart';
import '../constants/app_constants.dart';
import '../errors/app_exception.dart';
import '../logging/app_logger.dart';
import 'token_store.dart';

/// Wire-level concerns shared by every module's remote source:
/// base URL, `Authorization: Bearer vgt_...`, `Idempotency-Key` for mutating
/// requests, and translation of error envelopes into [AppException].
///
/// Modules never construct their own Dio instance.
class ApiClient {
  ApiClient({required this._tokenStore, Dio? dio, AppLogger? logger})
    : _log = logger ?? AppLogger('api') {
    _dio =
        dio ??
        Dio(
          BaseOptions(
            baseUrl: Env.apiBaseUrl,
            connectTimeout: const Duration(
              seconds: AppConstants.connectTimeoutSeconds,
            ),
            receiveTimeout: const Duration(
              seconds: AppConstants.receiveTimeoutSeconds,
            ),
            headers: {'Accept': 'application/json'},
            // Default validateStatus (2xx only): 4xx/5xx throw DioException so
            // the error interceptor can parse the error envelope.
          ),
        );
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: _onRequest,
        onResponse: _onResponse,
        onError: _onError,
      ),
    );
  }

  final TokenStore _tokenStore;
  final AppLogger _log;
  late final Dio _dio;

  /// Exposed for SSE streams and file uploads that need raw response access.
  Dio get dio => _dio;

  /// Resolves the bearer token the auth interceptor would attach
  /// (needed for SSE, which sets headers manually).
  Future<String?> currentToken() async =>
      _tokenStore.cachedToken ?? await _tokenStore.readToken();

  // --- Idempotency-Key scope cache ---------------------------------------
  // The key identifies a logical user action, not an HTTP attempt: retrying a
  // failed send replays the same key so the server collapses duplicates.
  // Mirrors web/src/lib/idempotency.ts (bounded, oldest-first eviction).
  static const int _maxIdempotencyEntries = 256;
  final Map<String, String> _idempotencyKeys = {};

  /// Returns the stable key for [scope], minting one on first use.
  String idempotencyKeyFor(String scope) {
    final existing = _idempotencyKeys[scope];
    if (existing != null) return existing;
    final key = const Uuid().v4();
    if (_idempotencyKeys.length >= _maxIdempotencyEntries) {
      _idempotencyKeys.remove(_idempotencyKeys.keys.first);
    }
    _idempotencyKeys[scope] = key;
    return key;
  }

  /// Call once an action succeeded or was abandoned so the scope can re-key.
  void releaseIdempotencyScope(String scope) => _idempotencyKeys.remove(scope);

  // --- Interceptors -------------------------------------------------------

  Future<void> _onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final token = _tokenStore.cachedToken ?? await _tokenStore.readToken();
    if (token != null && token.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $token';
    }

    final method = options.method.toUpperCase();
    final isMutating =
        method == 'POST' ||
        method == 'PUT' ||
        method == 'PATCH' ||
        method == 'DELETE';
    if (isMutating) {
      // A mutating request without a scope gets an ephemeral key: it still
      // satisfies the backend middleware but cannot be replayed safely.
      final scope = options.extra['idempotency_scope'] as String?;
      final key = scope != null ? idempotencyKeyFor(scope) : const Uuid().v4();
      options.headers[AppConstants.headerIdempotencyKey] = key;
    }

    _log.debug('$method ${options.uri}');
    handler.next(options);
  }

  void _onResponse(
    Response<dynamic> response,
    ResponseInterceptorHandler handler,
  ) {
    // Release the scope only when the caller marked the logical action done.
    final scope =
        response.requestOptions.extra['idempotency_scope_release'] as String?;
    if (scope != null &&
        response.statusCode != null &&
        response.statusCode! < 400) {
      releaseIdempotencyScope(scope);
    }
    handler.next(response);
  }

  Future<void> _onError(
    DioException error,
    ErrorInterceptorHandler handler,
  ) async {
    final appException = _mapDioError(error);
    _log.warn(
      '${error.requestOptions.method} ${error.requestOptions.uri} failed',
      appException,
    );
    handler.reject(
      DioException(
        requestOptions: error.requestOptions,
        type: error.type,
        response: error.response,
        error: appException,
        stackTrace: error.stackTrace,
      ),
    );
  }

  // --- Error mapping ------------------------------------------------------

  AppException _mapDioError(DioException error) {
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return const TimeoutAppException();
      case DioExceptionType.connectionError:
      case DioExceptionType.badCertificate:
        return const NetworkAppException();
      default:
        break;
    }

    final status = error.response?.statusCode;
    final raw = error.response?.data;
    Object? json = raw;
    if (raw is String && raw.isNotEmpty) {
      try {
        json = jsonDecode(raw);
      } catch (_) {
        json = null;
      }
    }
    final envelope = AppException.tryParse(json, statusCode: status);
    if (envelope != null) return envelope;

    if (status == null) return const NetworkAppException();
    return AppException(
      code: 'HTTP_$status',
      message: 'Request failed with status $status.',
      statusCode: status,
    );
  }

  /// Awaits [future] and rethrows transport/HTTP failures as [AppException].
  /// Remote sources use this so repositories only ever see AppException.
  static Future<T> guard<T>(Future<T> future) async {
    try {
      return await future;
    } on DioException catch (e) {
      final mapped = e.error;
      if (mapped is AppException) throw mapped;
      rethrow;
    }
  }
}

/// [Options] helpers carrying idempotency scope through Dio extras.
class OptionsExtra {
  const OptionsExtra._();

  /// Marks the logical action [scope] so the interceptor mints a stable
  /// `Idempotency-Key` that retries can replay.
  static Options idempotent(String scope, {bool releaseOnSuccess = false}) =>
      Options(
        extra: {
          'idempotency_scope': scope,
          if (releaseOnSuccess) 'idempotency_scope_release': scope,
        },
      );
}
