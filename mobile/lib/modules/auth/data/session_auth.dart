library;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../core/config/env.dart';

/// A Supabase session: a short-lived access token plus the refresh token that
/// renews it. Both come from `POST /api/v1/auth/login`.
@immutable
class AuthSession {
  const AuthSession({
    required this.accessToken,
    required this.refreshToken,
    required this.expiresIn,
  });

  final String accessToken;
  final String refreshToken;
  final int expiresIn;

  factory AuthSession.fromJson(Map<String, dynamic> json) {
    final access = json['access_token'] as String? ?? '';
    if (access.isEmpty) {
      throw const FormatException('Sign-in response carried no access token');
    }
    return AuthSession(
      accessToken: access,
      refreshToken: json['refresh_token'] as String? ?? '',
      expiresIn: (json['expires_in'] as num?)?.toInt() ?? 3600,
    );
  }
}

/// Raised when the API refuses the credentials or cannot be reached.
class SessionAuthException implements Exception {
  const SessionAuthException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Keeps the session tokens in the platform keystore.
///
/// This is deliberately separate from the device-token store: a session can
/// exist without pairing, and clearing one must not clear the other.
class SessionStore {
  SessionStore({FlutterSecureStorage? storage})
    : _storage =
          storage ??
          const FlutterSecureStorage(
            aOptions: AndroidOptions(encryptedSharedPreferences: true),
          );

  static const _accessKey = 'vigil.session_access';
  static const _refreshKey = 'vigil.session_refresh';

  final FlutterSecureStorage _storage;
  AuthSession? _cached;

  AuthSession? get cached => _cached;

  Future<AuthSession?> read() async {
    if (_cached != null) return _cached;
    try {
      final access = await _storage.read(key: _accessKey);
      final refresh = await _storage.read(key: _refreshKey);
      if (access == null || access.isEmpty) return null;
      _cached = AuthSession(
        accessToken: access,
        refreshToken: refresh ?? '',
        expiresIn: 3600,
      );
    } catch (e) {
      debugPrint('[SessionStore] read failed: $e');
    }
    return _cached;
  }

  Future<void> write(AuthSession session) async {
    _cached = session;
    await _storage.write(key: _accessKey, value: session.accessToken);
    await _storage.write(key: _refreshKey, value: session.refreshToken);
  }

  Future<void> clear() async {
    _cached = null;
    try {
      await _storage.delete(key: _accessKey);
      await _storage.delete(key: _refreshKey);
    } catch (_) {
      // Best effort: the cache is already empty.
    }
  }
}

/// Email and password sign-in against the Vigil API.
class SessionApi {
  SessionApi({Dio? dio})
    : _dio =
          dio ??
          Dio(
            BaseOptions(
              baseUrl: Env.apiBaseUrl,
              connectTimeout: const Duration(seconds: 20),
              receiveTimeout: const Duration(seconds: 20),
              headers: {'Accept': 'application/json'},
              contentType: 'application/json',
            ),
          );

  final Dio _dio;

  Future<AuthSession> signIn({
    required String email,
    required String password,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/login',
        data: {'email': email.trim(), 'password': password},
      );
      return AuthSession.fromJson(response.data ?? const {});
    } on DioException catch (error) {
      final status = error.response?.statusCode;
      if (status == 401) {
        throw const SessionAuthException('That email and password do not match.');
      }
      if (status == 429) {
        throw const SessionAuthException(
          'Too many attempts. Wait a minute and try again.',
        );
      }
      throw const SessionAuthException(
        'Could not reach Vigil. Check the server address and your connection.',
      );
    }
  }

  Future<AuthSession> refresh(String refreshToken) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refresh_token': refreshToken},
      );
      return AuthSession.fromJson(response.data ?? const {});
    } on DioException {
      throw const SessionAuthException('Your session ended. Sign in again.');
    }
  }

  /// Creates an account. Returns null when the user must confirm by email.
  Future<AuthSession?> signUp({
    required String email,
    required String password,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/signup',
        data: {'email': email.trim(), 'password': password},
      );
      final data = response.data ?? const <String, dynamic>{};
      final session = data['session'];
      if (session is Map<String, dynamic>) return AuthSession.fromJson(session);
      return null;
    } on DioException catch (error) {
      final status = error.response?.statusCode;
      if (status == 401) {
        throw const SessionAuthException(
          'That account could not be created. Check the email and password rules.',
        );
      }
      throw const SessionAuthException('Could not reach Vigil.');
    }
  }
}
