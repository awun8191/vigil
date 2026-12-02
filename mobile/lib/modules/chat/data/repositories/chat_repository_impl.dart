import '../../../../core/errors/app_exception.dart';
import '../../../../core/errors/failure.dart';
import '../../../../core/logging/app_logger.dart';
import '../models/chat_models.dart';
import '../sources/chat_remote_source.dart';
import '../../repository/chat_repository.dart';

/// Implements [ChatRepository] over [ChatRemoteSource], mapping every
/// transport/HTTP error to a typed [Failure] so the bloc never sees Dio.
class ChatRepositoryImpl implements ChatRepository {
  ChatRepositoryImpl({required this._remote, AppLogger? logger})
    : _log = logger ?? AppLogger('chat.repo');

  final ChatRemoteSource _remote;
  final AppLogger _log;

  Future<T> _guard<T>(Future<T> run) async {
    try {
      return await run;
    } on AppException catch (e) {
      _log.warn('chat call failed', e);
      throw failureFromObject(e);
    }
  }

  @override
  Future<ChatSessionDto> getPrimarySession() =>
      _guard(_remote.getPrimarySession());

  @override
  Future<List<MessageDto>> getMessages({
    required String sessionId,
    String? beforeId,
  }) => _guard(_remote.getMessages(sessionId: sessionId, beforeId: beforeId));

  @override
  Future<AgentConfigDto> getDefaultConfig() =>
      _guard(_remote.getDefaultConfig());

  @override
  Future<RunDto> startRun({
    required String configId,
    required String sessionId,
    required String initialPrompt,
    required String scope,
  }) => _guard(
    _remote.startRun(
      configId: configId,
      sessionId: sessionId,
      initialPrompt: initialPrompt,
      scope: scope,
    ),
  );

  @override
  Stream<RunEvent> streamRunEvents({required String runId, int sinceStep = 0}) {
    // Transform stream errors into Failures; AppExceptions from the SSE
    // client's reconnect-exhausted path must not leak past this boundary.
    return _remote
        .streamRunEvents(runId: runId, sinceStep: sinceStep)
        .handleError((Object error, StackTrace stack) {
          _log.warn('run stream failed', error);
          throw failureFromObject(error);
        });
  }

  @override
  Future<ContextUsageDto> getContextUsage(String sessionId) =>
      _guard(_remote.getContextUsage(sessionId));

  @override
  Future<List<ApprovalRequestDto>> getPendingApprovals() =>
      _guard(_remote.getPendingApprovals());

  @override
  Future<void> decideApproval({
    required String approvalId,
    required ApprovalDecisionDto decision,
  }) => _guard(
    _remote.decideApproval(approvalId: approvalId, decision: decision),
  );

  @override
  Future<void> steerRun({required String runId, required String instruction}) =>
      _guard(_remote.steerRun(runId: runId, instruction: instruction));

  @override
  Future<void> cancelRun({required String runId}) =>
      _guard(_remote.cancelRun(runId: runId));
}
