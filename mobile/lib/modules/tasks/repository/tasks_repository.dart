import '../data/models/task_models.dart';

export '../data/models/task_models.dart'
    show TaskDto, TaskRecommendationDto;

/// Tasks contract for the Tasks workspace and Home Today panel.
abstract class TasksRepository {
  /// Lists persistent tasks (`GET /tasks`).
  Future<List<TaskDto>> fetchTasks({int limit = 200});

  /// Creates a For You or For Vigil task (`POST /tasks`).
  Future<TaskDto> createTask({
    required String title,
    required String assignee,
    String? notes,
  });

  /// Updates a task's status (`PATCH /tasks/{id}`).
  Future<TaskDto> updateTask({required String taskId, required String status});

  /// Deletes a task (`DELETE /tasks/{id}`).
  Future<void> deleteTask({required String taskId});

  /// Triggers a For Vigil task immediately (`POST /tasks/{id}/run-now`).
  Future<TaskDto> runNow({required String taskId});

  /// Lists pending recommendations (`GET /tasks/recommendations`).
  Future<List<TaskRecommendationDto>> fetchRecommendations({
    String status = 'pending',
  });

  /// Accepts a recommendation into a task.
  Future<TaskDto> acceptRecommendation({
    required String recId,
    required String assignee,
  });

  /// Dismisses a recommendation.
  Future<void> dismissRecommendation({required String recId});
}
