part of 'tasks_bloc.dart';

sealed class TasksEvent extends Equatable {
  const TasksEvent();

  @override
  List<Object?> get props => [];
}

class TasksStarted extends TasksEvent {
  const TasksStarted();
}

class TasksRefreshRequested extends TasksEvent {
  const TasksRefreshRequested();
}

class TaskCompletedToggled extends TasksEvent {
  const TaskCompletedToggled({required this.taskId, required this.done});

  final String taskId;
  final bool done;

  @override
  List<Object?> get props => [taskId, done];
}

class TaskCreated extends TasksEvent {
  const TaskCreated({required this.title, required this.assignee});

  final String title;
  final String assignee;

  @override
  List<Object?> get props => [title, assignee];
}

class TaskRunNow extends TasksEvent {
  const TaskRunNow({required this.taskId});

  final String taskId;

  @override
  List<Object?> get props => [taskId];
}

class TaskDeleted extends TasksEvent {
  const TaskDeleted({required this.taskId});

  final String taskId;

  @override
  List<Object?> get props => [taskId];
}

class RecommendationAccepted extends TasksEvent {
  const RecommendationAccepted({required this.recId, required this.assignee});

  final String recId;
  final String assignee;

  @override
  List<Object?> get props => [recId, assignee];
}

class RecommendationDismissed extends TasksEvent {
  const RecommendationDismissed({required this.recId});

  final String recId;

  @override
  List<Object?> get props => [recId];
}
