library;

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Abstraction over the device token store so `core` never depends on a
/// concrete storage plugin. The auth module registers the secure-storage
/// implementation; tests register an in-memory one.
abstract class TokenStore {
  /// Returns the stored `vgt_...` device token, or null when unpaired.
  Future<String?> readToken();

  /// Persists the token emitted by `POST /auth/pair` (emitted exactly once).
  Future<void> writeToken(String token);

  /// Clears the token (device revoked / sign-out).
  Future<void> clearToken();

  /// Cached synchronous snapshot after [hydrate]; null when unpaired.
  String? get cachedToken;
}

/// In-memory store used in tests and mock mode.
class InMemoryTokenStore implements TokenStore {
  String? _token;

  @override
  String? get cachedToken => _token;

  @override
  Future<String?> readToken() async => _token;

  @override
  Future<void> writeToken(String token) async => _token = token;

  @override
  Future<void> clearToken() async => _token = null;
}

/// Production store backed by the platform keystore (Android Keystore /
/// iOS Keychain). The `vgt_` device token never touches plain prefs.
class SecureTokenStore implements TokenStore {
  SecureTokenStore({FlutterSecureStorage? storage})
    : _storage =
          storage ??
          const FlutterSecureStorage(
            aOptions: AndroidOptions(encryptedSharedPreferences: true),
          );

  static const _key = 'vigil.device_token';

  final FlutterSecureStorage _storage;
  String? _cached;

  @override
  String? get cachedToken => _cached;

  @override
  Future<String?> readToken() async {
    if (_cached != null) return _cached;
    try {
      _cached = await _storage.read(key: _key);
    } catch (e) {
      // Keystore can be unavailable (tests, locked device): treat as
      // unpaired rather than crashing bootstrap.
      debugPrint('[SecureTokenStore] read failed: $e');
    }
    return _cached;
  }

  @override
  Future<void> writeToken(String token) async {
    _cached = token;
    await _storage.write(key: _key, value: token);
  }

  @override
  Future<void> clearToken() async {
    _cached = null;
    try {
      await _storage.delete(key: _key);
    } catch (_) {
      // Best-effort clear; local cache is already empty.
    }
  }
}
