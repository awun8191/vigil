part of 'auth_bloc.dart';

/// Events consumed by [AuthBloc].
sealed class AuthEvent extends Equatable {
  const AuthEvent();

  @override
  List<Object?> get props => [];
}

/// Bootstrap: hydrate the stored token and verify it against `/auth/me`.
class AuthSessionRestored extends AuthEvent {
  const AuthSessionRestored();
}

/// User submitted a pairing code from the Pair screen.
class AuthPairSubmitted extends AuthEvent {
  const AuthPairSubmitted({
    required this.pairingCode,
    required this.deviceName,
  });

  final String pairingCode;
  final String deviceName;

  @override
  List<Object?> get props => [pairingCode, deviceName];
}

/// User signed out (device revoked).
class AuthSignOutRequested extends AuthEvent {
  const AuthSignOutRequested();
}

/// Router redirect signals an unauthorized response (token revoked remotely).
class AuthUnauthorized extends AuthEvent {
  const AuthUnauthorized();
}
