part of 'today_bloc.dart';

class TodayState extends Equatable {
  const TodayState({this.tasks = const [], this.loading = false, this.failure});

  final List<TaskDto> tasks;
  final bool loading;
  final Failure? failure;

  List<TaskDto> get forYou =>
      tasks.where((t) => t.isUser && t.isOpen).toList(growable: false);

  List<TaskDto> get forVigil =>
      tasks.where((t) => !t.isUser && t.isOpen).toList(growable: false);

  List<TaskDto> get blockers => tasks
      .where(
        (t) =>
            t.status == 'failed' ||
            t.status == 'paused' ||
            t.status == 'awaiting_approval',
      )
      .toList(growable: false);

  TodayState copyWith({
    List<TaskDto>? tasks,
    bool? loading,
    Failure? failure,
    bool clearFailure = false,
  }) => TodayState(
    tasks: tasks ?? this.tasks,
    loading: loading ?? this.loading,
    failure: clearFailure ? null : (failure ?? this.failure),
  );

  @override
  List<Object?> get props => [tasks, loading, failure];
}
