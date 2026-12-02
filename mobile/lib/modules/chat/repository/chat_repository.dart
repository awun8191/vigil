import '../../../core/errors/failure.dart';
import '../data/models/chat_models.dart';

/// Chat contract consumed by [ChatBloc] and test doubles.
abstract class ChatRepository {
  /// Gets or creates the ambient primary session.
  Future<ChatSessionDto> getPrimarySession();

  /// Loads history for the session.
  Future<List<MessageDto>> getMessages({
    required String sessionId,
    String? beforeId,
  });

  /// Default agent config (required to start runs).
  Future<AgentConfigDto> getDefaultConfig();

  /// Queues a run. [scope] is the idempotency scope of the logical send.
  Future<RunDto> startRun({
    required String configId,
    required String sessionId,
    required String initialPrompt,
    required String scope,
  });

  /// Streams run step events until the server closes the stream.
  /// Emits [Failure] on terminal stream errors.
  Stream<RunEvent> streamRunEvents({required String runId, int sinceStep});

  /// Live context window usage for the session.
  Future<ContextUsageDto> getContextUsage(String sessionId);

  /// Pending HITL approvals.
  Future<List<ApprovalRequestDto>> getPendingApprovals();

  /// Approves or rejects an approval request.
  Future<void> decideApproval({
    required String approvalId,
    required ApprovalDecisionDto decision,
  });

  /// Queues a mid-run steering instruction.
  Future<void> steerRun({required String runId, required String instruction});

  /// Hard-cancels a run.
  Future<void> cancelRun({required String runId});
}
