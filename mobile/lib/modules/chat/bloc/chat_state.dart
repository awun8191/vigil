part of 'chat_bloc.dart';

/// Chat run lifecycle.
///
/// ```text
/// idle ──PromptSubmitted──▶ loadingRun ──▶ streaming ──run_completed──▶ idle
///   ▲                            │              │
///   │                            ▼              ▼
///   └──────error◀────────── awaitingApproval◀──┘ (approval_required)
/// ```
sealed class ChatState extends Equatable {
  const ChatState({
    this.session,
    this.messages = const [],
    this.contextUsage,
    this.pendingApprovals = const [],
    this.failure,
    this.hasMore = false,
    this.loadingMore = false,
  });

  final ChatSessionDto? session;
  final List<MessageDto> messages;
  final ContextUsageDto? contextUsage;
  final List<ApprovalRequestDto> pendingApprovals;
  final Failure? failure;
  final bool hasMore;
  final bool loadingMore;

  @override
  List<Object?> get props => [
    session,
    messages,
    contextUsage,
    pendingApprovals,
    failure,
    hasMore,
    loadingMore,
  ];
}

/// No session loaded yet.
final class ChatInitial extends ChatState {
  const ChatInitial();
}

/// Loading session/history (bootstrap or retry).
final class ChatLoading extends ChatState {
  const ChatLoading({
    super.session,
    super.messages,
    super.contextUsage,
    super.pendingApprovals,
    super.hasMore,
  });
}

/// Loaded and idle: composer enabled, no active run.
final class ChatIdle extends ChatState {
  const ChatIdle({
    super.session,
    super.messages,
    super.contextUsage,
    super.pendingApprovals,
    super.hasMore,
    super.loadingMore,
  });

  ChatIdle copyWith({
    List<MessageDto>? messages,
    ContextUsageDto? contextUsage,
    List<ApprovalRequestDto>? pendingApprovals,
    bool? hasMore,
    bool? loadingMore,
  }) => ChatIdle(
    session: session,
    messages: messages ?? this.messages,
    contextUsage: contextUsage ?? this.contextUsage,
    pendingApprovals: pendingApprovals ?? this.pendingApprovals,
    hasMore: hasMore ?? this.hasMore,
    loadingMore: loadingMore ?? this.loadingMore,
  );
}

/// Run queued: optimistic user message appended, waiting for first event.
final class ChatRunStarting extends ChatState {
  const ChatRunStarting({
    required super.session,
    required super.messages,
    super.contextUsage,
    super.pendingApprovals,
    required this.pendingPrompt,
  });

  final String pendingPrompt;

  @override
  List<Object?> get props => [...super.props, pendingPrompt];
}

/// SSE streaming: deltas append to the assistant bubble.
final class ChatStreaming extends ChatState {
  const ChatStreaming({
    required super.session,
    required super.messages,
    required this.runId,
    required this.streamedText,
    this.toolActivity,
    this.liveSteps = const [],
    this.paused = false,
    super.contextUsage,
    super.pendingApprovals,
    super.hasMore,
  });

  final String runId;

  /// Accumulated assistant text for the in-flight run.
  final String streamedText;

  /// Short human label for the current tool/thought, if any.
  final String? toolActivity;

  /// Live steps emitted during the run (thoughts, tool calls, tool results).
  final List<RunStepDto> liveSteps;

  /// User-initiated pause state.
  final bool paused;

  @override
  List<Object?> get props => [
    ...super.props,
    runId,
    streamedText,
    toolActivity,
    liveSteps,
    paused,
  ];

  ChatStreaming copyWith({
    List<MessageDto>? messages,
    String? streamedText,
    String? toolActivity,
    bool clearToolActivity = false,
    List<RunStepDto>? liveSteps,
    bool? paused,
    ContextUsageDto? contextUsage,
    List<ApprovalRequestDto>? pendingApprovals,
  }) => ChatStreaming(
    session: session,
    messages: messages ?? this.messages,
    runId: runId,
    streamedText: streamedText ?? this.streamedText,
    toolActivity: clearToolActivity ? null : toolActivity ?? this.toolActivity,
    liveSteps: liveSteps ?? this.liveSteps,
    paused: paused ?? this.paused,
    contextUsage: contextUsage ?? this.contextUsage,
    pendingApprovals: pendingApprovals ?? this.pendingApprovals,
    hasMore: hasMore,
  );
}

/// Run paused awaiting a human decision; [approval] is the newest request.
final class ChatAwaitingApproval extends ChatState {
  const ChatAwaitingApproval({
    required super.session,
    required super.messages,
    required this.runId,
    required this.streamedText,
    required this.approval,
    this.liveSteps = const [],
    super.contextUsage,
    super.pendingApprovals,
  });

  final String runId;
  final String streamedText;
  final ApprovalRequestDto approval;
  final List<RunStepDto> liveSteps;

  @override
  List<Object?> get props => [
    ...super.props,
    runId,
    streamedText,
    approval,
    liveSteps,
  ];
}

/// Load or stream failure; [failure] is safe to render.
final class ChatError extends ChatState {
  const ChatError({
    required Failure failure,
    super.session,
    super.messages,
    super.contextUsage,
    super.pendingApprovals,
  }) : super(failure: failure);

  @override
  Failure get failure => super.failure!;
}
