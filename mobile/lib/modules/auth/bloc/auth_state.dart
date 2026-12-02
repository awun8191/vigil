part of 'auth_bloc.dart';

/// Authentication lifecycle. The router redirects on [paired] and [unpaired];
/// [unknown] means bootstrap verification is still in flight (splash).
sealed class AuthState extends Equatable {
  const AuthState();

  @override
  List<Object?> get props => [];
}

final class AuthUnknown extends AuthState {
  const AuthUnknown();
}

final class AuthUnpaired extends AuthState {
  const AuthUnpaired();
}

final class AuthPaired extends AuthState {
  const AuthPaired({required this.userId, this.displayName = ''});

  final String userId;
  final String displayName;

  @override
  List<Object?> get props => [userId, displayName];
}

final class AuthPairing extends AuthState {
  const AuthPairing();
}

final class AuthPairFailure extends AuthState {
  const AuthPairFailure(this.message);

  final String message;

  @override
  List<Object?> get props => [message];
}

final class AuthRestoring extends AuthState {
  const AuthRestoring();
}
