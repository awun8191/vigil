/// Wire DTOs for `POST /auth/pair` and `GET /auth/me`
/// (see `backend/src/modules/auth/data.py`).
library;

class PairingRequestDto {
  const PairingRequestDto({
    required this.pairingCode,
    required this.deviceName,
    this.pushToken,
  });

  final String pairingCode;
  final String deviceName;
  final String? pushToken;

  Map<String, dynamic> toJson() => {
    'pairing_code': pairingCode,
    'device_name': deviceName,
    if (pushToken != null) 'push_token': pushToken,
  };
}

class PairingResponseDto {
  const PairingResponseDto({
    required this.deviceToken,
    required this.deviceId,
    required this.deviceName,
    required this.userId,
  });

  final String deviceToken;
  final String deviceId;
  final String deviceName;
  final String userId;

  factory PairingResponseDto.fromJson(Map<String, dynamic> json) =>
      PairingResponseDto(
        deviceToken: json['device_token'] as String,
        deviceId: json['device_id'] as String,
        deviceName: json['device_name'] as String? ?? '',
        userId: json['user_id'] as String,
      );
}

class AuthMeDto {
  const AuthMeDto({
    required this.deviceId,
    required this.deviceName,
    required this.userId,
    required this.userDisplayName,
    this.createdAt,
    this.lastSeenAt,
  });

  final String deviceId;
  final String deviceName;
  final String userId;
  final String userDisplayName;
  final DateTime? createdAt;
  final DateTime? lastSeenAt;

  factory AuthMeDto.fromJson(Map<String, dynamic> json) => AuthMeDto(
    deviceId: json['device_id'] as String,
    deviceName: json['device_name'] as String? ?? '',
    userId: json['user_id'] as String,
    userDisplayName: json['user_display_name'] as String? ?? '',
    createdAt: DateTime.tryParse(json['created_at'] as String? ?? ''),
    lastSeenAt: DateTime.tryParse(json['last_seen_at'] as String? ?? ''),
  );
}
