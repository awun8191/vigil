import '../../../core/errors/app_exception.dart';
import '../../../core/errors/failure.dart';
import '../../../core/network/token_store.dart';
import '../data/models/auth_models.dart';
import '../data/sources/auth_remote_source.dart';

/// Device pairing contract consumed by the auth bloc and router guard.
abstract class AuthRepository {
  /// Whether a device token is present locally (hydrated at bootstrap).
  bool get isPaired;

  /// Exchanges [pairingCode] (VIG-XXXXXX) for a permanent device token.
  /// Throws [Failure] on invalid codes or network problems.
  Future<AuthMeDto> pair({
    required String pairingCode,
    required String deviceName,
  });

  /// Verifies the stored token against `GET /auth/me`.
  /// Returns null when the token is missing or rejected (401).
  Future<AuthMeDto?> restoreSession();

  /// Revokes the token server-side and clears local storage.
  Future<void> signOut();
}

class AuthRepositoryImpl implements AuthRepository {
  AuthRepositoryImpl({required this._remote, required this._tokenStore});

  final AuthRemoteSource _remote;
  final TokenStore _tokenStore;

  @override
  bool get isPaired =>
      _tokenStore.cachedToken != null && _tokenStore.cachedToken!.isNotEmpty;

  @override
  Future<AuthMeDto> pair({
    required String pairingCode,
    required String deviceName,
  }) async {
    if (pairingCode.trim().length < 6) {
      throw const ValidationFailure(message: 'Enter the full pairing code.');
    }
    try {
      final result = await _remote.pair(
        pairingCode: pairingCode,
        deviceName: deviceName,
      );
      // Emitted exactly once by the server — persist before returning.
      await _tokenStore.writeToken(result.deviceToken);
      return AuthMeDto(
        deviceId: result.deviceId,
        deviceName: result.deviceName,
        userId: result.userId,
        userDisplayName: '',
      );
    } on AppException catch (e) {
      throw failureFromObject(e);
    }
  }

  @override
  Future<AuthMeDto?> restoreSession() async {
    final token = await _tokenStore.readToken();
    if (token == null || token.isEmpty) return null;
    try {
      return await _remote.me();
    } on AppException catch (e) {
      if (e.statusCode == 401 || e.statusCode == 403) {
        await _tokenStore.clearToken();
        return null;
      }
      // Transient network failure: stay paired locally, retry later.
      rethrow;
    }
  }

  @override
  Future<void> signOut() async {
    try {
      await _remote.revoke();
    } on AppException catch (e) {
      if (e.statusCode != 401 && e.statusCode != 403) rethrow;
    } finally {
      await _tokenStore.clearToken();
    }
  }
}
