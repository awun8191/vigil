import '../../../../core/constants/app_constants.dart';
import '../../../../core/network/api_client.dart';
import '../models/auth_models.dart';

/// HTTP calls for device pairing and identity.
class AuthRemoteSource {
  AuthRemoteSource(this._api);

  final ApiClient _api;

  /// Exchanges a one-time startup pairing code for a permanent device token.
  /// The token is emitted exactly once — persist it before returning.
  Future<PairingResponseDto> pair({
    required String pairingCode,
    required String deviceName,
    String? pushToken,
  }) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/auth/pair',
        data: PairingRequestDto(
          pairingCode: pairingCode.trim(),
          deviceName: deviceName.trim(),
          pushToken: pushToken,
        ).toJson(),
        options: OptionsExtra.idempotent(AppConstants.scopePairDevice),
      ),
    ).then((response) => PairingResponseDto.fromJson(response.data!));
  }

  /// Verifies the stored bearer token and returns device/user metadata.
  Future<AuthMeDto> me() {
    return ApiClient.guard(_api.dio.get<Map<String, dynamic>>('/auth/me'))
        .then((response) => AuthMeDto.fromJson(response.data!));
  }

  /// Revokes the current device's token (sign-out on this device).
  Future<void> revoke() {
    return ApiClient.guard(
      _api.dio.post<void>('/auth/revoke', data: const <String, dynamic>{}),
    );
  }
}
