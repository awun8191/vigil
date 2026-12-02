import 'package:dio/dio.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/network/sse_client.dart';
import '../models/chat_models.dart';

/// HTTP + SSE calls for `/api/v1/chat`, `/api/v1/runs`, `/api/v1/approvals`.
class ChatRemoteSource {
  ChatRemoteSource(this._api, this._sse);

  final ApiClient _api;
  final SseClient _sse;

  // --- Sessions & history -------------------------------------------------

  /// Gets or creates the single ambient primary session.
  Future<ChatSessionDto> getPrimarySession() {
    return ApiClient.guard(_api.dio.get<Map<String, dynamic>>('/chat/primary'))
        .then((r) => ChatSessionDto.fromJson(r.data!));
  }

  /// Paginated history: newest [limit] messages before [beforeId].
  Future<List<MessageDto>> getMessages({
    required String sessionId,
    int limit = AppConstants.messagePageSize,
    String? beforeId,
  }) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/chat/sessions/$sessionId/messages',
        queryParameters: {'limit': limit, 'before_id': ?beforeId},
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MessageDto.fromJson)
          .toList(growable: false),
    );
  }

  // --- Runs ----------------------------------------------------------------

  /// Fetches the default agent config required by `POST /runs`.
  Future<AgentConfigDto> getDefaultConfig() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/runs/configs/default'),
    ).then((r) => AgentConfigDto.fromJson(r.data!));
  }

  /// Queues a run for [sessionId] carrying [initialPrompt].
  ///
  /// [scope] is the idempotency scope for this logical send; a retry of the
  /// same send must reuse it so the backend collapses duplicates.
  Future<RunDto> startRun({
    required String configId,
    required String sessionId,
    required String initialPrompt,
    required String scope,
    String? projectId,
    List<Map<String, dynamic>> attachments = const [],
  }) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/runs',
        data: {
          'config_id': configId,
          // A new chat has no session yet; send nothing rather than an empty
          // string, which the API rejects as a malformed UUID.
          'session_id': ?(sessionId.isEmpty ? null : sessionId),
          'initial_prompt': initialPrompt,
          'project_id': ?projectId,
          'attachments': attachments,
        },
        options: OptionsExtra.idempotent(scope, releaseOnSuccess: true),
      ),
    ).then((r) => RunDto.fromJson(r.data!));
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

  Future<List<ArtifactDto>> getRunArtifacts(String runId) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>('/artifacts/run/$runId'),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ArtifactDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<List<int>> downloadArtifactBytes(String artifactId) {
    return ApiClient.guard(
      _api.dio.get<List<int>>(
        '/artifacts/$artifactId/download',
        options: Options(responseType: ResponseType.bytes),
      ),
    ).then((r) => r.data ?? const <int>[]);
  }

  Future<String> readArtifactText(String artifactId) {
    return ApiClient.guard(
      _api.dio.get<String>(
        '/artifacts/$artifactId/text',
        options: Options(responseType: ResponseType.plain),
      ),
    ).then((r) => r.data ?? '');
  }

  Future<List<UploadedAttachmentDto>> uploadRunFiles({
    required List<({String filename, List<int> bytes})> files,
    String? sessionId,
  }) async {
    final formData = FormData();
    if (sessionId != null) {
      formData.fields.add(MapEntry('session_id', sessionId));
    }
    for (final file in files) {
      formData.files.add(
        MapEntry(
          'files',
          MultipartFile.fromBytes(file.bytes, filename: file.filename),
        ),
      );
    }
    final res = await ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>('/runs/uploads', data: formData),
    );
    final raw = res.data?['files'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(UploadedAttachmentDto.fromJson)
        .toList(growable: false);
  }

  /// Live context window for the session (`GET /runs/context`).
  Future<ContextUsageDto> getContextUsage(String sessionId) {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>(
        '/runs/context',
        queryParameters: {'session_id': sessionId},
      ),
    ).then((r) => ContextUsageDto.fromJson(r.data!));
  }

  // --- SSE -----------------------------------------------------------------

  /// Streams run step events. The server closes the stream when the run
  /// completes or fails; reconnects replay from `Last-Event-ID` automatically.
  Stream<RunEvent> streamRunEvents({
    required String runId,
    int sinceStep = 0,
    void Function(SseStatus status)? onStatus,
  }) {
    // Token must be resolved per-subscription: SSE sets headers manually
    // (EventSource cannot carry Authorization, and query-string tokens leak).
    return Stream.fromFuture(_api.currentToken()).asyncExpand(
      (token) => _sse
          .stream(
            path: '/runs/$runId/events',
            query: {'since_step': sinceStep},
            token: token,
            onStatus: onStatus,
          )
          .map((e) => RunEvent.fromSse(e.type, e.json, id: e.id)),
    );
  }

  // --- Approvals -----------------------------------------------------------

  /// Pending HITL approvals (newest first).
  Future<List<ApprovalRequestDto>> getPendingApprovals() {
    return ApiClient.guard(_api.dio.get<List<dynamic>>('/approvals')).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ApprovalRequestDto.fromJson)
          .where((a) => a.isPending)
          .toList(growable: false),
    );
  }

  /// Submits an approve/reject decision; the server enqueues run resumption.
  Future<void> decideApproval({
    required String approvalId,
    required ApprovalDecisionDto decision,
  }) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/approvals/$approvalId/decision',
        data: decision.toJson(),
        options: OptionsExtra.idempotent(
          '${AppConstants.scopeApprovalDecision}:$approvalId',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  // --- Run control & subagents -------------------------------------------

  Future<void> steerRun({
    required String runId,
    required String instruction,
    String priority = 'user',
  }) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/runs/$runId/steer',
        data: {'instruction': instruction, 'priority': priority},
        options: OptionsExtra.idempotent(
          'steer:$runId:${instruction.hashCode}',
          releaseOnSuccess: true,
        ),
      ),
    );
  }

  Future<void> pauseRun({required String runId}) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/runs/$runId/pause',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'pause:$runId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<void> resumeRun({required String runId}) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/runs/$runId/resume',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'resume:$runId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<void> cancelRun({required String runId}) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/runs/$runId/cancel',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent('cancel:$runId'),
      ),
    );
  }

  Future<List<SubagentRunDto>> listSubagents({required String sessionId}) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/runs/subagents',
        queryParameters: {'session_id': sessionId},
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(SubagentRunDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<SubagentRunDto> viewSubagent(String runId) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/runs/subagents/$runId/view',
        data: const <String, dynamic>{},
      ),
    ).then((r) => SubagentRunDto.fromJson(r.data ?? const {}));
  }

  Future<void> createErrata({
    required String verbatimText,
    String? runId,
    String subsystem = 'chat',
    String severity = 'medium',
  }) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/errata',
        data: {
          'verbatim_text': verbatimText,
          'subsystem': subsystem,
          'severity': severity,
          'run_id': ?runId,
        },
        options: OptionsExtra.idempotent(
          'errata:${runId ?? 'msg'}:${verbatimText.hashCode}',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }
}
