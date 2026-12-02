import 'dart:async';

import 'package:equatable/equatable.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/constants/app_constants.dart';
import '../../../core/di/injection.dart';
import '../../../core/errors/failure.dart';
import '../../../core/logging/app_logger.dart';
import '../data/models/chat_models.dart';
import '../data/sources/chat_remote_source.dart';
import '../repository/chat_repository.dart';

part 'chat_event.dart';
part 'chat_state.dart';

/// Consumes [ChatRepository] streams and manages the run state machine:
/// idle → streaming → awaitingApproval → idle, with errors as [ChatError].
class ChatBloc extends Bloc<ChatEvent, ChatState> {
  ChatBloc({required this._repository, AppLogger? logger})
    : _log = logger ?? AppLogger('chat'),
      super(const ChatInitial()) {
    on<ChatStarted>(_onStarted);
    on<PromptSubmitted>(_onPromptSubmitted);
    on<StreamEventReceived>(_onStreamEvent);
    on<StreamEnded>(_onStreamEnded);
    on<ApprovalDecided>(_onApprovalDecided);
    on<SteerSubmitted>(_onSteerSubmitted);
    on<RunCancelled>(_onRunCancelled);
    on<RunPauseRequested>(_onRunPaused);
    on<RunResumeRequested>(_onRunResumed);
    on<EarlierMessagesRequested>(_onEarlierRequested);
    on<ContextUsageRefreshed>(_onContextRefreshed);
    on<_HistoryReloaded>(_onHistoryReloaded);
    on<ChatRetryRequested>(_onStarted);
  }

  final ChatRepository _repository;
  final AppLogger _log;

  /// In-flight assistant text. Deltas write here and do not emit [ChatState],
  /// so the transcript is not rebuilt on every token.
  final ValueNotifier<String> liveText = ValueNotifier<String>('');

  StreamSubscription<RunEvent>? _runSubscription;
  String? _activeRunId;
  int _lastStep = 0;
  final StringBuffer _streamedText = StringBuffer();
  final List<RunStepDto> _liveSteps = [];

  @override
  Future<void> close() {
    _runSubscription?.cancel();
    liveText.dispose();
    return super.close();
  }

  // --- Bootstrap -----------------------------------------------------------

  Future<void> _onStarted(ChatEvent event, Emitter<ChatState> emit) async {
    final previous = state;
    emit(
      ChatLoading(
        session: previous.session,
        messages: previous.messages,
        contextUsage: previous.contextUsage,
        pendingApprovals: previous.pendingApprovals,
      ),
    );
    try {
      final session = await _repository.getPrimarySession();
      final results = await Future.wait([
        _repository.getMessages(sessionId: session.sessionId),
        _repository.getDefaultConfig().catchError(
          // Config failure is non-fatal: history still renders.
          (Object e) => const AgentConfigDto(id: '', name: ''),
        ),
        _repository.getPendingApprovals(),
        _repository
            .getContextUsage(session.sessionId)
            .catchError(
              (Object e) => ContextUsageDto(
                sessionId: session.sessionId,
                model: '',
                contextLimitTokens: 0,
                estimatedTokens: 0,
              ),
            ),
      ]);

      final messages = results[0] as List<MessageDto>;
      _defaultConfig = results[1] as AgentConfigDto;
      final approvals = results[2] as List<ApprovalRequestDto>;
      final usage = results[3] as ContextUsageDto;

      emit(
        ChatIdle(
          session: session,
          messages: messages,
          contextUsage: usage,
          pendingApprovals: approvals,
          hasMore: messages.length >= AppConstants.messagePageSize,
        ),
      );
    } on Failure catch (f) {
      emit(
        ChatError(
          failure: f,
          session: previous.session,
          messages: previous.messages,
        ),
      );
    }
  }

  AgentConfigDto? _defaultConfig;

  // --- Prompt → run → stream ----------------------------------------------

  Future<void> _onPromptSubmitted(
    PromptSubmitted event,
    Emitter<ChatState> emit,
  ) async {
    final text = event.text.trim();
    if (text.isEmpty && event.attachments.isEmpty) return;
    if (text.length > AppConstants.promptMaxLength) {
      emit(
        _asError(
          state,
          const ValidationFailure(message: 'That message is too long.'),
        ),
      );
      return;
    }

    final current = state;
    final session = current.session;
    if (session == null || current is ChatLoading) return;
    if (_activeRunId != null) return; // one run at a time

    final promptText = text.isNotEmpty
        ? text
        : 'Please review the attached file(s).';

    _streamedText.clear();
    if (liveText.value.isNotEmpty) liveText.value = '';

    // Optimistic user bubble.
    final optimistic = MessageDto(
      id: 'local-${DateTime.now().microsecondsSinceEpoch}',
      sessionId: session.sessionId,
      role: 'user',
      content: promptText,
      createdAt: DateTime.now(),
    );
    final baseMessages = [...current.messages, optimistic];

    emit(
      ChatRunStarting(
        session: session,
        messages: baseMessages,
        contextUsage: current.contextUsage,
        pendingApprovals: current.pendingApprovals,
        pendingPrompt: promptText,
      ),
    );

    try {
      final config = _defaultConfig ?? await _repository.getDefaultConfig();
      _defaultConfig = config;
      final scope = '${AppConstants.scopeSendMessage}:${optimistic.id}';

      late final RunDto run;
      if (event.attachments.isNotEmpty && sl.isRegistered<ChatRemoteSource>()) {
        final remote = sl<ChatRemoteSource>();
        final uploaded = await remote.uploadRunFiles(
          sessionId: session.sessionId,
          files: [
            for (final f in event.attachments)
              (filename: f.name, bytes: f.bytes),
          ],
        );
        run = await remote.startRun(
          configId: config.id,
          sessionId: session.sessionId,
          initialPrompt: promptText,
          scope: scope,
          attachments: [for (final u in uploaded) u.toRunAttachmentJson()],
        );
      } else {
        run = await _repository.startRun(
          configId: config.id,
          sessionId: session.sessionId,
          initialPrompt: promptText,
          // Scope keys on the local message id so a retry of this send
          // replays the same Idempotency-Key (server collapses duplicates).
          scope: scope,
        );
      }
      _activeRunId = run.id;
      _lastStep = 0;
      _streamedText.clear();
      _liveSteps.clear();
      if (liveText.value.isNotEmpty) liveText.value = '';
      emit(
        ChatStreaming(
          session: session,
          messages: baseMessages,
          runId: run.id,
          streamedText: '',
          contextUsage: current.contextUsage,
          pendingApprovals: current.pendingApprovals,
          hasMore: current.hasMore,
        ),
      );
      _listenToRun(run.id, emit);
    } on Failure catch (f) {
      _activeRunId = null;
      emit(
        ChatError(
          failure: f,
          session: session,
          messages: baseMessages,
          contextUsage: current.contextUsage,
          pendingApprovals: current.pendingApprovals,
        ),
      );
    }
  }

  void _listenToRun(String runId, Emitter<ChatState> emit) {
    _runSubscription?.cancel();
    _runSubscription = _repository
        .streamRunEvents(runId: runId, sinceStep: _lastStep)
        .listen(
          (event) => add(StreamEventReceived(event)),
          onDone: () => add(const StreamEnded()),
          onError: (Object error) {
            final failure = failureFromObject(error);
            add(StreamEnded(error: failure));
          },
          cancelOnError: false,
        );
  }

  // --- SSE frame handling ---------------------------------------------------

  void _onStreamEvent(StreamEventReceived event, Emitter<ChatState> emit) {
    final e = event.event;
    if (e.sseId != null) {
      final step = int.tryParse(e.sseId!);
      if (step != null && step > _lastStep) _lastStep = step;
    } else if (e.stepNumber > _lastStep) {
      _lastStep = e.stepNumber;
    }

    final current = state;
    if (current is! ChatStreaming &&
        current is! ChatRunStarting &&
        current is! ChatAwaitingApproval) {
      return; // stale frame from a cancelled run
    }

    final session = current.session!;
    final messages = current.messages;
    final streamed = current is ChatStreaming
        ? current.streamedText
        : (current is ChatAwaitingApproval ? current.streamedText : '');

    switch (e.type) {
      case RunEventType.messageDelta:
        final delta = e.deltaText;
        if (delta.isEmpty) break;
        _streamedText.write(delta);
        final text = _streamedText.toString();
        // Notify the live bubble only. Emitting here rebuilt every visible
        // message and reparsed its markdown on each token.
        if (liveText.value != text) liveText.value = text;
        break;

      case RunEventType.thought:
        _liveSteps.add(RunStepDto.fromEvent(e));
        emit(
          _streaming(
            current,
            e.runId,
            streamed,
            toolActivity: _thoughtLabel(e.payload),
          ),
        );

      case RunEventType.toolCall:
        _liveSteps.add(RunStepDto.fromEvent(e));
        emit(
          _streaming(
            current,
            e.runId,
            streamed,
            toolActivity: _toolLabel(e.payload),
          ),
        );

      case RunEventType.toolResult:
        _liveSteps.add(RunStepDto.fromEvent(e));
        emit(_streaming(current, e.runId, streamed, clearToolActivity: true));

      case RunEventType.approvalRequired:
        _liveSteps.add(RunStepDto.fromEvent(e));
        final approval = _approvalFromPayload(e.payload);
        if (approval == null) {
          emit(_streaming(current, e.runId, streamed));
        } else {
          _runSubscription?.pause();
          emit(
            ChatAwaitingApproval(
              session: session,
              messages: messages,
              runId: e.runId,
              streamedText: _streamedText.toString(),
              approval: approval,
              liveSteps: List.unmodifiable(_liveSteps),
              contextUsage: current.contextUsage,
              pendingApprovals: [
                approval,
                ...current.pendingApprovals.where((a) => a.id != approval.id),
              ],
            ),
          );
        }

      case RunEventType.runPaused:
        // User-initiated pause: hold in streaming without new activity.
        emit(_streaming(current, e.runId, streamed, paused: true));

      case RunEventType.runResumed:
        emit(
          _streaming(
            current,
            e.runId,
            streamed,
            paused: false,
            clearToolActivity: true,
          ),
        );

      case RunEventType.runCompleted:
        _finalizeRun(current, emit, failed: false);

      case RunEventType.runFailed:
        _finalizeRun(current, emit, failed: true);

      case RunEventType.steeringApplied:
      case RunEventType.turnInterrupted:
      case RunEventType.subagentCompleted:
      case RunEventType.compaction:
      case RunEventType.unknown:
        break; // no state transition; surfaced via tool activity if needed
    }
  }

  ChatStreaming _streaming(
    ChatState current,
    String runId,
    String streamed, {
    String? toolActivity,
    bool clearToolActivity = false,
    bool? paused,
  }) => ChatStreaming(
    session: current.session!,
    messages: current.messages,
    runId: runId,
    streamedText: _streamedText.isEmpty ? streamed : _streamedText.toString(),
    toolActivity: clearToolActivity
        ? null
        : toolActivity ??
              (current is ChatStreaming ? current.toolActivity : null),
    liveSteps: List.unmodifiable(_liveSteps),
    paused: paused ?? (current is ChatStreaming ? current.paused : false),
    contextUsage: current.contextUsage,
    pendingApprovals: current.pendingApprovals,
    hasMore: current.hasMore,
  );

  void _finalizeRun(
    ChatState current,
    Emitter<ChatState> emit, {
    required bool failed,
  }) {
    final runId = _activeRunId;
    final draft = _streamedText.toString();
    _activeRunId = null;
    _runSubscription?.cancel();
    _runSubscription = null;
    _streamedText.clear();
    _liveSteps.clear();

    final session = current.session;
    if (session == null) return;

    // Keep the reply on screen while history reloads. Clearing the live bubble
    // first left a blank gap at the end of every run.
    final messages = _withDraftReply(
      current.messages,
      sessionId: session.sessionId,
      runId: runId,
      text: draft,
    );

    // Reload persisted history so the assistant message (stored server-side)
    // replaces the local optimistic/streamed view with canonical content.
    _repository
        .getMessages(sessionId: session.sessionId)
        .then((history) {
          if (!isClosed) {
            add(
              _HistoryReloaded(
                session: session,
                messages: history,
                contextUsage: current.contextUsage,
                pendingApprovals: current.pendingApprovals,
                failure: failed
                    ? const ServerFailure(
                        message: 'The run failed. Check the details and retry.',
                      )
                    : null,
              ),
            );
          }
        })
        .catchError((Object e) {
          if (!isClosed) {
            add(
              _HistoryReloaded(
                session: session,
                messages: current.messages,
                contextUsage: current.contextUsage,
                pendingApprovals: current.pendingApprovals,
                failure: failed ? failureFromObject(e) : null,
              ),
            );
          }
        });

    if (failed) {
      emit(
        ChatError(
          failure: const ServerFailure(
            message: 'The run failed. Check the details and retry.',
          ),
          session: session,
          messages: messages,
          contextUsage: current.contextUsage,
          pendingApprovals: current.pendingApprovals,
        ),
      );
    } else {
      emit(
        ChatIdle(
          session: session,
          messages: messages,
          contextUsage: current.contextUsage,
          pendingApprovals: current.pendingApprovals,
          hasMore: current.hasMore,
        ),
      );
    }
  }

  List<MessageDto> _withDraftReply(
    List<MessageDto> messages, {
    required String sessionId,
    required String? runId,
    required String text,
  }) {
    if (text.isEmpty) return messages;
    if (messages.isNotEmpty &&
        !messages.last.isUser &&
        messages.last.content == text) {
      return messages;
    }
    return [
      ...messages,
      MessageDto(
        id: 'local-assistant-${runId ?? 'run'}',
        sessionId: sessionId,
        role: 'assistant',
        content: text,
        createdAt: DateTime.now(),
        runId: runId,
      ),
    ];
  }

  void _onStreamEnded(StreamEnded event, Emitter<ChatState> emit) {
    if (_activeRunId == null) return; // already finalized by a terminal event
    _activeRunId = null;
    _runSubscription = null;

    final current = state;
    final session = current.session;
    if (session == null) return;

    if (event.error != null) {
      emit(
        ChatError(
          failure: event.error!,
          session: session,
          messages: current.messages,
          contextUsage: current.contextUsage,
          pendingApprovals: current.pendingApprovals,
        ),
      );
    } else if (current is ChatStreaming || current is ChatRunStarting) {
      // Server closed without a terminal frame: treat as completed.
      _finalizeRun(current, emit, failed: false);
    }
  }

  // --- Approvals -----------------------------------------------------------

  Future<void> _onApprovalDecided(
    ApprovalDecided event,
    Emitter<ChatState> emit,
  ) async {
    final current = state;
    if (current is! ChatAwaitingApproval) return;

    try {
      await _repository.decideApproval(
        approvalId: event.approvalId,
        decision: ApprovalDecisionDto(
          decision: event.decision,
          decisionNote: event.note,
          answers: event.answers,
        ),
      );
    } on Failure catch (f) {
      emit(
        ChatError(
          failure: f,
          session: current.session,
          messages: current.messages,
          contextUsage: current.contextUsage,
          pendingApprovals: current.pendingApprovals,
        ),
      );
      // Restore the approval card so the user can retry the decision.
      emit(current);
      return;
    }

    final remaining = current.pendingApprovals
        .where((a) => a.id != event.approvalId)
        .toList(growable: false);

    // Resume the stream and continue.
    emit(
      ChatStreaming(
        session: current.session,
        messages: current.messages,
        runId: current.runId,
        streamedText: current.streamedText,
        contextUsage: current.contextUsage,
        pendingApprovals: remaining,
      ),
    );
    _streamedText
      ..clear()
      ..write(current.streamedText);
    _runSubscription?.resume();
  }

  // --- Steering / cancel -----------------------------------------------------

  Future<void> _onSteerSubmitted(
    SteerSubmitted event,
    Emitter<ChatState> emit,
  ) async {
    final runId = _activeRunId;
    if (runId == null) return;
    try {
      await _repository.steerRun(
        runId: runId,
        instruction: event.instruction.trim(),
      );
    } on Failure catch (f) {
      _log.warn('steer failed', f);
    }
  }

  Future<void> _onRunCancelled(
    RunCancelled event,
    Emitter<ChatState> emit,
  ) async {
    final runId = _activeRunId;
    if (runId == null) return;
    try {
      await _repository.cancelRun(runId: runId);
    } on Failure catch (f) {
      _log.warn('cancel failed', f);
    }
    _finalizeRun(state, emit, failed: false);
  }

  Future<void> _onRunPaused(
    RunPauseRequested event,
    Emitter<ChatState> emit,
  ) async {
    final runId = _activeRunId;
    if (runId == null || !sl.isRegistered<ChatRemoteSource>()) return;
    try {
      await sl<ChatRemoteSource>().pauseRun(runId: runId);
      final current = state;
      if (current is ChatStreaming) {
        emit(current.copyWith(paused: true));
      }
    } on Failure catch (f) {
      _log.warn('pause failed', f);
    }
  }

  Future<void> _onRunResumed(
    RunResumeRequested event,
    Emitter<ChatState> emit,
  ) async {
    final runId = _activeRunId;
    if (runId == null || !sl.isRegistered<ChatRemoteSource>()) return;
    try {
      await sl<ChatRemoteSource>().resumeRun(runId: runId);
      final current = state;
      if (current is ChatStreaming) {
        emit(current.copyWith(paused: false));
      }
    } on Failure catch (f) {
      _log.warn('resume failed', f);
    }
  }

  Future<void> _onEarlierRequested(
    EarlierMessagesRequested event,
    Emitter<ChatState> emit,
  ) async {
    final current = state;
    final session = current.session;
    if (current is! ChatIdle ||
        session == null ||
        !current.hasMore ||
        current.loadingMore ||
        current.messages.isEmpty) {
      return;
    }
    emit(current.copyWith(loadingMore: true));
    try {
      final oldestId = current.messages.first.id;
      final older = await _repository.getMessages(
        sessionId: session.sessionId,
        beforeId: oldestId,
      );
      final seen = {for (final m in older) m.id};
      final merged = [
        ...older,
        for (final m in current.messages)
          if (!seen.contains(m.id)) m,
      ];
      emit(
        current.copyWith(
          messages: merged,
          hasMore: older.length >= AppConstants.messagePageSize,
          loadingMore: false,
        ),
      );
    } on Failure catch (f) {
      _log.warn('load earlier failed', f);
      emit(current.copyWith(loadingMore: false));
    }
  }

  Future<void> _onContextRefreshed(
    ContextUsageRefreshed event,
    Emitter<ChatState> emit,
  ) async {
    final session = state.session;
    if (session == null) return;
    try {
      final usage = await _repository.getContextUsage(session.sessionId);
      final current = state;
      // Ignore stale refreshes that would clobber a newer state.
      if (current is ChatIdle) {
        emit(
          ChatIdle(
            session: current.session,
            messages: current.messages,
            contextUsage: usage,
            pendingApprovals: current.pendingApprovals,
          ),
        );
      } else if (current is ChatStreaming) {
        emit(current.copyWith(contextUsage: usage));
      }
    } on Failure catch (f) {
      _log.debug('context refresh skipped: ${f.code}');
    }
  }

  // --- Helpers ---------------------------------------------------------------

  void _onHistoryReloaded(_HistoryReloaded event, Emitter<ChatState> emit) {
    if (event.failure != null) {
      emit(
        ChatError(
          failure: event.failure!,
          session: event.session,
          messages: event.messages,
          contextUsage: event.contextUsage,
          pendingApprovals: event.pendingApprovals,
        ),
      );
      return;
    }
    emit(
      ChatIdle(
        session: event.session,
        messages: event.messages,
        contextUsage: event.contextUsage,
        pendingApprovals: event.pendingApprovals,
        hasMore: event.messages.length >= AppConstants.messagePageSize,
      ),
    );
  }

  ChatState _asError(ChatState current, Failure failure) => ChatError(
    failure: failure,
    session: current.session,
    messages: current.messages,
    contextUsage: current.contextUsage,
    pendingApprovals: current.pendingApprovals,
  );

  String? _thoughtLabel(Map<String, dynamic> payload) {
    final text = payload['summary'] ?? payload['text'];
    if (text is String && text.isNotEmpty) {
      return text.length > 80 ? '${text.substring(0, 80)}…' : text;
    }
    return 'Thinking…';
  }

  String? _toolLabel(Map<String, dynamic> payload) {
    final name = payload['tool_name'] ?? payload['name'];
    return name is String && name.isNotEmpty ? 'Using $name' : 'Working…';
  }

  ApprovalRequestDto? _approvalFromPayload(Map<String, dynamic> payload) {
    // The step payload carries the approval id; the full record (tool name,
    // arguments) is fetched so ask_user questions render completely.
    final id = payload['approval_id'] ?? payload['id'];
    if (id is! String) return null;
    if (payload['tool_name'] != null && payload['arguments'] is Map) {
      return ApprovalRequestDto.fromJson({
        ...payload,
        'id': id,
        'run_id': payload['run_id'] ?? '',
        'status': 'pending',
      });
    }
    return ApprovalRequestDto(
      id: id,
      runId: payload['run_id'] as String? ?? _activeRunId ?? '',
      toolName: payload['tool_name'] as String? ?? '',
      arguments: payload['arguments'] is Map<String, dynamic>
          ? payload['arguments'] as Map<String, dynamic>
          : payload,
      status: 'pending',
      toolCallId: payload['tool_call_id'] as String? ?? '',
    );
  }
}

/// Internal event: history reloaded after a run finished.
class _HistoryReloaded extends ChatEvent {
  const _HistoryReloaded({
    required this.session,
    required this.messages,
    required this.contextUsage,
    required this.pendingApprovals,
    this.failure,
  });

  final ChatSessionDto session;
  final List<MessageDto> messages;
  final ContextUsageDto? contextUsage;
  final List<ApprovalRequestDto> pendingApprovals;
  final Failure? failure;

  @override
  List<Object?> get props => [
    session,
    messages,
    contextUsage,
    pendingApprovals,
    failure,
  ];
}
