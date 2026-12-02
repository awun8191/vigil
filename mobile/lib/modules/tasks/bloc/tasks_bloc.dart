import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/errors/failure.dart';
import '../../../core/logging/app_logger.dart';

import '../repository/tasks_repository.dart';

part 'tasks_event.dart';
part 'tasks_state.dart';

/// Loads and mutates the Tasks workspace (For You / For Vigil).
class TasksBloc extends Bloc<TasksEvent, TasksState> {
  TasksBloc({required this._repository, AppLogger? logger})
    : _log = logger ?? AppLogger('tasks'),
      super(const TasksState()) {
    on<TasksStarted>(_onStarted);
    on<TasksRefreshRequested>(_onRefresh);
    on<TaskCompletedToggled>(_onToggled);
    on<TaskCreated>(_onCreated);
    on<TaskRunNow>(_onRunNow);
    on<TaskDeleted>(_onDeleted);
    on<RecommendationAccepted>(_onAccepted);
    on<RecommendationDismissed>(_onDismissed);
  }

  final TasksRepository _repository;
  final AppLogger _log;

  Future<void> _onStarted(TasksStarted event, Emitter<TasksState> emit) async {
    emit(state.copyWith(loading: true, clearFailure: true));
    await _load(emit);
  }

  Future<void> _onRefresh(
    TasksRefreshRequested event,
    Emitter<TasksState> emit,
  ) async {
    await _load(emit);
  }

  Future<void> _load(Emitter<TasksState> emit) async {
    try {
      final tasks = await _repository.fetchTasks();
      final recs = await _repository.fetchRecommendations();
      emit(
        state.copyWith(
          tasks: tasks,
          recommendations: recs,
          loading: false,
          failure: null,
          clearFailure: true,
        ),
      );
    } on Failure catch (f) {
      _log.warn('tasks load failed', f);
      emit(state.copyWith(loading: false, failure: f));
    }
  }

  Future<void> _reloadTasks(Emitter<TasksState> emit) async {
    try {
      final tasks = await _repository.fetchTasks();
      emit(state.copyWith(tasks: tasks, failure: null, clearFailure: true));
    } on Failure catch (f) {
      emit(state.copyWith(failure: f));
    }
  }

  Future<void> _onToggled(
    TaskCompletedToggled event,
    Emitter<TasksState> emit,
  ) async {
    final previous = state.tasks;
    final next = [
      for (final t in previous)
        t.id == event.taskId
            ? t.copyWith(status: event.done ? 'completed' : 'pending')
            : t,
    ];
    emit(state.copyWith(tasks: next, failure: null, clearFailure: true));
    try {
      await _repository.updateTask(
        taskId: event.taskId,
        status: event.done ? 'completed' : 'pending',
      );
      await _reloadTasks(emit);
    } on Failure catch (f) {
      _log.warn('task toggle failed', f);
      emit(state.copyWith(tasks: previous, failure: f));
    }
  }

  Future<void> _onCreated(
    TaskCreated event,
    Emitter<TasksState> emit,
  ) async {
    emit(state.copyWith(busy: true, failure: null, clearFailure: true));
    try {
      await _repository.createTask(
        title: event.title,
        assignee: event.assignee,
      );
      final tasks = await _repository.fetchTasks();
      emit(state.copyWith(tasks: tasks, busy: false));
    } on Failure catch (f) {
      _log.warn('task create failed', f);
      emit(state.copyWith(busy: false, failure: f));
    }
  }

  Future<void> _onRunNow(TaskRunNow event, Emitter<TasksState> emit) async {
    emit(state.copyWith(busy: true, failure: null, clearFailure: true));
    try {
      await _repository.runNow(taskId: event.taskId);
      final tasks = await _repository.fetchTasks();
      emit(state.copyWith(tasks: tasks, busy: false));
    } on Failure catch (f) {
      _log.warn('task run failed', f);
      emit(state.copyWith(busy: false, failure: f));
    }
  }

  Future<void> _onDeleted(
    TaskDeleted event,
    Emitter<TasksState> emit,
  ) async {
    final previous = state.tasks;
    emit(
      state.copyWith(
        tasks: previous.where((t) => t.id != event.taskId).toList(),
        failure: null,
        clearFailure: true,
      ),
    );
    try {
      await _repository.deleteTask(taskId: event.taskId);
    } on Failure catch (f) {
      _log.warn('task delete failed', f);
      emit(state.copyWith(tasks: previous, failure: f));
    }
  }

  Future<void> _onAccepted(
    RecommendationAccepted event,
    Emitter<TasksState> emit,
  ) async {
    emit(state.copyWith(busy: true, failure: null, clearFailure: true));
    try {
      await _repository.acceptRecommendation(
        recId: event.recId,
        assignee: event.assignee,
      );
      final tasks = await _repository.fetchTasks();
      final recs = await _repository.fetchRecommendations();
      emit(
        state.copyWith(tasks: tasks, recommendations: recs, busy: false),
      );
    } on Failure catch (f) {
      _log.warn('recommendation accept failed', f);
      emit(state.copyWith(busy: false, failure: f));
    }
  }

  Future<void> _onDismissed(
    RecommendationDismissed event,
    Emitter<TasksState> emit,
  ) async {
    final previous = state.recommendations;
    emit(
      state.copyWith(
        recommendations: previous.where((r) => r.id != event.recId).toList(),
        failure: null,
        clearFailure: true,
      ),
    );
    try {
      await _repository.dismissRecommendation(recId: event.recId);
    } on Failure catch (f) {
      _log.warn('recommendation dismiss failed', f);
      emit(state.copyWith(recommendations: previous, failure: f));
    }
  }
}
