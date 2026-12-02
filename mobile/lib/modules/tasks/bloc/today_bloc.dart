import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/errors/failure.dart';
import '../../../core/logging/app_logger.dart';

import '../repository/tasks_repository.dart';

part 'today_event.dart';
part 'today_state.dart';

/// Feeds the Home "Today" panel by grouping the user's tasks into the web's
/// For You / For Vigil / Blockers buckets.
class TodayBloc extends Bloc<TodayEvent, TodayState> {
  TodayBloc({required this._repository, AppLogger? logger})
    : _log = logger ?? AppLogger('today'),
      super(const TodayState()) {
    on<TodayStarted>(_onStarted);
    on<TodayRefreshRequested>(_onRefresh);
  }

  final TasksRepository _repository;
  final AppLogger _log;

  Future<void> _onStarted(TodayStarted event, Emitter<TodayState> emit) async {
    emit(state.copyWith(loading: true, clearFailure: true));
    await _load(emit);
  }

  Future<void> _onRefresh(
    TodayRefreshRequested event,
    Emitter<TodayState> emit,
  ) async {
    await _load(emit);
  }

  Future<void> _load(Emitter<TodayState> emit) async {
    try {
      final tasks = await _repository.fetchTasks();
      emit(
        state.copyWith(
          tasks: tasks,
          loading: false,
          clearFailure: true,
        ),
      );
    } on Failure catch (f) {
      _log.warn('today load failed', f);
      emit(state.copyWith(loading: false, failure: f));
    }
  }
}
