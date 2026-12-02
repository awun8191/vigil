part of 'chat_bloc.dart';

/// Events driving the chat run state machine.
sealed class ChatEvent extends Equatable {
  const ChatEvent();

  @override
  List<Object?> get props => [];
}

/// Bootstrap: load primary session, history, default config, pending
/// approvals, and context usage.
class ChatStarted extends ChatEvent {
  const ChatStarted();
}

class PendingChatFile extends Equatable {
  const PendingChatFile({
    required this.name,
    required this.bytes,
    required this.mimeType,
  });

  final String name;
  final List<int> bytes;
  final String mimeType;

  @override
  List<Object?> get props => [name, bytes.length, mimeType];
}

/// User submitted a prompt from the composer.
class PromptSubmitted extends ChatEvent {
  const PromptSubmitted({
    required this.text,
    this.attachments = const [],
  });

  final String text;
  final List<PendingChatFile> attachments;

  @override
  List<Object?> get props => [text, attachments];
}

/// An SSE frame arrived from the active run.
class StreamEventReceived extends ChatEvent {
  const StreamEventReceived(this.event);

  final RunEvent event;

  @override
  List<Object?> get props => [event.runId, event.stepNumber, event.type];
}

/// The SSE stream terminated (server closed or reconnects exhausted).
class StreamEnded extends ChatEvent {
  const StreamEnded({this.error});

  final Failure? error;

  @override
  List<Object?> get props => [error];
}

/// User decided an approval (approve / reject / ask_user answers).
class ApprovalDecided extends ChatEvent {
  const ApprovalDecided({
    required this.approvalId,
    required this.decision,
    this.answers,
    this.note,
  });

  final String approvalId;
  final String decision; // 'approved' | 'rejected'
  final Map<String, dynamic>? answers;
  final String? note;

  @override
  List<Object?> get props => [approvalId, decision, answers, note];
}

/// User queued a steering instruction while the run streams.
class SteerSubmitted extends ChatEvent {
  const SteerSubmitted({required this.instruction});

  final String instruction;

  @override
  List<Object?> get props => [instruction];
}

/// User cancelled the active run.
class RunCancelled extends ChatEvent {
  const RunCancelled();
}

/// User paused the active run.
class RunPauseRequested extends ChatEvent {
  const RunPauseRequested();
}

/// User resumed a paused run.
class RunResumeRequested extends ChatEvent {
  const RunResumeRequested();
}

/// Load older messages before the earliest currently loaded message.
class EarlierMessagesRequested extends ChatEvent {
  const EarlierMessagesRequested();
}

/// Refresh context usage meter (timer-driven while streaming).
class ContextUsageRefreshed extends ChatEvent {
  const ContextUsageRefreshed();
}

/// Retry after a load or stream failure.
class ChatRetryRequested extends ChatEvent {
  const ChatRetryRequested();
}
