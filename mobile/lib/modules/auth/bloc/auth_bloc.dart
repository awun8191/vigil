import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/errors/failure.dart';
import '../../../core/logging/app_logger.dart';
import '../repository/auth_repository.dart';

part 'auth_event.dart';
part 'auth_state.dart';

/// Owns the paired/unpaired lifecycle. Mounted once above the router so
/// `redirect` can read `state` synchronously.
class AuthBloc extends Bloc<AuthEvent, AuthState> {
  AuthBloc({required this._repository, AppLogger? logger})
    : _log = logger ?? AppLogger('auth'),
      super(const AuthUnknown()) {
    on<AuthSessionRestored>(_onRestored);
    on<AuthPairSubmitted>(_onPairSubmitted);
    on<AuthSignOutRequested>(_onSignOut);
    on<AuthUnauthorized>(_onUnauthorized);
  }

  final AuthRepository _repository;
  final AppLogger _log;

  bool get isPaired => state is AuthPaired;

  Future<void> _onRestored(
    AuthSessionRestored event,
    Emitter<AuthState> emit,
  ) async {
    if (!_repository.isPaired) {
      emit(const AuthUnpaired());
      return;
    }
    emit(const AuthRestoring());
    try {
      final me = await _repository.restoreSession();
      if (me == null) {
        emit(const AuthUnpaired());
        return;
      }
      emit(AuthPaired(userId: me.userId, displayName: me.userDisplayName));
    } on Failure catch (f) {
      // Network failure while verifying: keep the local pairing and proceed;
      // API calls will surface their own failures.
      _log.warn('session verify failed, staying paired locally', f);
      emit(const AuthPaired(userId: '', displayName: ''));
    }
  }

  Future<void> _onPairSubmitted(
    AuthPairSubmitted event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthPairing());
    try {
      final me = await _repository.pair(
        pairingCode: event.pairingCode,
        deviceName: event.deviceName,
      );
      emit(AuthPaired(userId: me.userId, displayName: me.userDisplayName));
    } on Failure catch (f) {
      emit(AuthPairFailure(f.message));
    }
  }

  Future<void> _onSignOut(
    AuthSignOutRequested event,
    Emitter<AuthState> emit,
  ) async {
    try {
      await _repository.signOut();
    } on Failure catch (f) {
      _log.warn('sign-out revoke failed', f);
    }
    emit(const AuthUnpaired());
  }

  void _onUnauthorized(AuthUnauthorized event, Emitter<AuthState> emit) {
    if (state is! AuthPaired) return;
    _log.warn('device token rejected by server');
    emit(const AuthUnpaired());
  }
}
