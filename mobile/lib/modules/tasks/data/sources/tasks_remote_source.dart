import '../../../../core/network/api_client.dart';
import '../../../chat/data/models/chat_models.dart';
import '../models/task_models.dart';

/// HTTP calls for `/api/v1/tasks` (mirrors `web/src/queries/tasks.ts`).
class TasksRemoteSource {
  TasksRemoteSource(this._api);

  final ApiClient _api;

  Future<List<TaskDto>> fetchTasks({int limit = 200}) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/tasks',
        queryParameters: {'limit': limit},
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(TaskDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<TaskDto> createTask({
    required String title,
    required String assignee,
    String? notes,
  }) {
    final scope = 'task-create:${title.hashCode}';
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/tasks',
        data: {
          'title': title,
          'assignee': assignee,
          if (notes != null && notes.isNotEmpty) 'notes': notes,
        },
        options: OptionsExtra.idempotent(scope, releaseOnSuccess: true),
      ),
    ).then((r) => TaskDto.fromJson(r.data!));
  }

  Future<TaskDto> updateTask({required String taskId, required String status}) {
    return ApiClient.guard(
      _api.dio.patch<Map<String, dynamic>>(
        '/tasks/$taskId',
        data: {'status': status},
        options: OptionsExtra.idempotent(
          'task-update:$taskId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => TaskDto.fromJson(r.data!));
  }

  Future<void> deleteTask({required String taskId}) {
    return ApiClient.guard(
      _api.dio.delete<void>(
        '/tasks/$taskId',
        options: OptionsExtra.idempotent(
          'task-delete:$taskId',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<TaskDto> runNow({required String taskId}) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/tasks/$taskId/run-now',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'task-run:$taskId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => TaskDto.fromJson(r.data!));
  }

  Future<List<TaskRecommendationDto>> fetchRecommendations({
    String status = 'pending',
  }) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/tasks/recommendations',
        queryParameters: {'status': status},
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(TaskRecommendationDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<TaskDto> acceptRecommendation({
    required String recId,
    required String assignee,
  }) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/tasks/recommendations/$recId/accept',
        data: {'assignee': assignee},
        options: OptionsExtra.idempotent(
          'task-rec-accept:$recId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => TaskDto.fromJson(r.data!));
  }

  Future<void> dismissRecommendation({required String recId}) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/tasks/recommendations/$recId/dismiss',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'task-rec-dismiss:$recId',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<void> runRecommender() {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/tasks/recommendations/run',
        queryParameters: {'force': true},
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'task-rec-run:${DateTime.now().millisecondsSinceEpoch ~/ 1000}',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<void> sendToChat(String taskId) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/tasks/$taskId/send-to-chat',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'task-chat:$taskId:${DateTime.now().millisecondsSinceEpoch ~/ 1000}',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<void> pauseRun(String runId) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/runs/$runId/pause',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent('pause:$runId', releaseOnSuccess: true),
      ),
    );
  }

  Future<void> resumeRun(String runId) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/runs/$runId/resume',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'resume:$runId',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<void> cancelRun(String runId) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/runs/$runId/cancel',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'cancel:$runId',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<void> steerRun(String runId, String instruction) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/runs/$runId/steer',
        data: {'instruction': instruction, 'priority': 'urgent'},
        options: OptionsExtra.idempotent(
          'task-steer:$runId:${instruction.hashCode}',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<List<RunStepDto>> getRunSteps(String runId) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>('/runs/$runId/steps'),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(RunStepDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<String?> getLatestRunOutput(String runId) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>('/runs/$runId/messages'),
    ).then((r) {
      final msgs = (r.data ?? const []).whereType<Map<String, dynamic>>();
      String? last;
      for (final m in msgs) {
        if (m['role'] == 'assistant') {
          final c = m['content'] as String? ?? '';
          if (c.trim().isNotEmpty) last = c;
        }
      }
      return last;
    });
  }
}
