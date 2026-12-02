part of 'tasks_bloc.dart';

class TasksState extends Equatable {
  const TasksState({
    this.tasks = const [],
    this.recommendations = const [],
    this.loading = false,
    this.busy = false,
    this.failure,
  });

  final List<TaskDto> tasks;
  final List<TaskRecommendationDto> recommendations;
  final bool loading;
  final bool busy;
  final Failure? failure;

  List<TaskDto> get forYou =>
      tasks.where((t) => t.isUser && t.isOpen).toList(growable: false);

  List<TaskDto> get forVigil =>
      tasks.where((t) => !t.isUser && t.isOpen).toList(growable: false);

  TasksState copyWith({
    List<TaskDto>? tasks,
    List<TaskRecommendationDto>? recommendations,
    bool? loading,
    bool? busy,
    Failure? failure,
    bool clearFailure = false,
  }) => TasksState(
    tasks: tasks ?? this.tasks,
    recommendations: recommendations ?? this.recommendations,
    loading: loading ?? this.loading,
    busy: busy ?? this.busy,
    failure: clearFailure ? null : (failure ?? this.failure),
  );

  @override
  List<Object?> get props => [tasks, recommendations, loading, busy, failure];
}
