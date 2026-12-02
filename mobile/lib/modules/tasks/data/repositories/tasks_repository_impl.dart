import '../../../../core/errors/app_exception.dart';
import '../../../../core/errors/failure.dart';

import '../sources/tasks_remote_source.dart';
import '../../repository/tasks_repository.dart';

/// Maps task remote errors to typed [Failure]s.
class TasksRepositoryImpl implements TasksRepository {
  TasksRepositoryImpl(this._remote);

  final TasksRemoteSource _remote;

  Future<T> _guard<T>(Future<T> run) async {
    try {
      return await run;
    } on AppException catch (e) {
      throw failureFromObject(e);
    }
  }

  @override
  Future<List<TaskDto>> fetchTasks({int limit = 200}) =>
      _guard(_remote.fetchTasks(limit: limit));

  @override
  Future<TaskDto> createTask({
    required String title,
    required String assignee,
    String? notes,
  }) => _guard(
    _remote.createTask(title: title, assignee: assignee, notes: notes),
  );

  @override
  Future<TaskDto> updateTask({
    required String taskId,
    required String status,
  }) => _guard(_remote.updateTask(taskId: taskId, status: status));

  @override
  Future<void> deleteTask({required String taskId}) =>
      _guard(_remote.deleteTask(taskId: taskId));

  @override
  Future<TaskDto> runNow({required String taskId}) =>
      _guard(_remote.runNow(taskId: taskId));

  @override
  Future<List<TaskRecommendationDto>> fetchRecommendations({
    String status = 'pending',
  }) => _guard(_remote.fetchRecommendations(status: status));

  @override
  Future<TaskDto> acceptRecommendation({
    required String recId,
    required String assignee,
  }) => _guard(
    _remote.acceptRecommendation(recId: recId, assignee: assignee),
  );

  @override
  Future<void> dismissRecommendation({required String recId}) =>
      _guard(_remote.dismissRecommendation(recId: recId));
}
