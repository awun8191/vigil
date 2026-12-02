import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../../core/di/injection.dart';
import '../../../../core/errors/failure.dart';
import '../../../../core/router/chat_intent.dart';
import '../../../../core/theme/kite_theme.dart';
import '../../../../core/theme/kite_tokens.dart';
import '../../../../shared/widgets/kite_controls.dart';
import '../../../../shared/widgets/pressable.dart';
import '../../bloc/chat_bloc.dart';
import '../../data/models/chat_models.dart';
import 'widgets/approval_card.dart';
import 'widgets/ask_user_card.dart';
import 'widgets/chat_empty_state.dart';
import 'widgets/chat_message_list.dart';
import 'widgets/input_pill.dart';
import 'widgets/subagent_tray.dart';

/// Chat screen (`web/src/components/hark/HarkUnifiedApp.tsx` chat branch):
/// clears `HarkTopChrome`, smooth non-jittery scroll-follow + jump-to-bottom
/// pill, live `ThinkingCapsule` + `LiveBrowserCard` + `ArtifactCard`, and
/// floating `InputPill` with attachments & mid-run steering.
class ChatPage extends StatefulWidget {
  const ChatPage({super.key});

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  final _scrollController = ScrollController();
  final _inputController = TextEditingController();
  bool _stickToBottom = true;
  bool _showJump = false;
  bool _scrollQueued = false;
  late final ChatBloc _chatBloc;

  AppChromeCoordinator? get _coordinator =>
      sl.isRegistered<AppChromeCoordinator>()
      ? sl<AppChromeCoordinator>()
      : null;

  @override
  void initState() {
    super.initState();
    _chatBloc = context.read<ChatBloc>();
    _scrollController.addListener(_onScroll);
    _chatBloc.liveText.addListener(_onLiveText);
    _coordinator?.addListener(_onCoordinatorChanged);
    _chatBloc.add(const ChatStarted());
  }

  @override
  void dispose() {
    _chatBloc.liveText.removeListener(_onLiveText);
    _coordinator?.removeListener(_onCoordinatorChanged);
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    _inputController.dispose();
    super.dispose();
  }

  void _onCoordinatorChanged() {
    _consumePendingIntent();
  }

  void _consumePendingIntent() {
    final intent = _coordinator?.consumeChatIntent();
    if (intent == null || !mounted) return;
    if (intent.submitImmediately) {
      _submit(intent.text);
    } else {
      _inputController.text = intent.text;
      _inputController.selection = TextSelection.collapsed(
        offset: intent.text.length,
      );
    }
  }

  void _onScroll() {
    if (!_scrollController.hasClients) return;
    final pos = _scrollController.position;
    // Reverse list: 0 is the latest message.
    final gap = pos.pixels - pos.minScrollExtent;
    _stickToBottom = gap < 120;
    final shouldShow = gap > 240;
    if (shouldShow != _showJump) {
      setState(() => _showJump = shouldShow);
    }
  }

  void _onLiveText() {
    if (!_stickToBottom) return;
    _scrollToBottom();
  }

  void _scrollToBottom({bool force = false, bool animate = false}) {
    if (!force && !_stickToBottom) return;
    if (_scrollQueued) return;
    _scrollQueued = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _scrollQueued = false;
      if (!mounted || !_scrollController.hasClients) return;
      final pos = _scrollController.position;
      final target = pos.minScrollExtent;
      if (!animate && (pos.pixels - target).abs() < 1) return;
      if (animate) {
        _scrollController.animateTo(
          target,
          duration: const Duration(milliseconds: 220),
          curve: kiteSpringCurve,
        );
      } else {
        _scrollController.jumpTo(target);
      }
    });
  }

  void _submit(String text, [List<PendingChatFile> files = const []]) {
    _stickToBottom = true;
    context.read<ChatBloc>().add(
      PromptSubmitted(text: text, attachments: files),
    );
    _inputController.clear();
    _scrollToBottom(force: true);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final topInset = MediaQuery.paddingOf(context).top + 74;

    return BlocConsumer<ChatBloc, ChatState>(
      listenWhen: (previous, current) =>
          previous.runtimeType != current.runtimeType,
      buildWhen: (previous, current) {
        if (previous is ChatStreaming && current is ChatStreaming) {
          return previous.toolActivity != current.toolActivity ||
              previous.paused != current.paused ||
              previous.liveSteps.length != current.liveSteps.length ||
              !identical(previous.messages, current.messages) ||
              previous.runId != current.runId ||
              previous.pendingApprovals.length !=
                  current.pendingApprovals.length;
        }
        return previous != current;
      },
      listener: (context, state) {
        if (state is ChatIdle && _coordinator?.pendingChatIntent != null) {
          _consumePendingIntent();
        }
        if (state is ChatRunStarting) {
          _stickToBottom = true;
          _scrollToBottom(force: true);
        }
      },
      builder: (context, state) {
        if (state is ChatInitial ||
            (state is ChatLoading && state.session == null)) {
          return const Center(child: CircularProgressIndicator());
        }

        if (state is ChatError && state.session == null) {
          return _LoadError(failure: state.failure);
        }

        final streaming = state is ChatStreaming;
        final starting = state is ChatRunStarting;
        final awaiting = state is ChatAwaitingApproval;
        final streamed = switch (state) {
          ChatStreaming s => s.streamedText,
          ChatAwaitingApproval s => s.streamedText,
          _ => '',
        };
        final liveSteps = switch (state) {
          ChatStreaming s => s.liveSteps,
          ChatAwaitingApproval s => s.liveSteps,
          _ => const <RunStepDto>[],
        };
        final isEmpty =
            state.messages.isEmpty &&
            !starting &&
            !streaming &&
            !awaiting &&
            streamed.isEmpty;

        return Stack(
          fit: StackFit.expand,
          children: [
            Column(
              children: [
                Expanded(
                  child: isEmpty
                      ? ChatEmptyState(
                          onPrompt: _submit,
                          topPadding: topInset + 8,
                        )
                      : ChatMessageList(
                          controller: _scrollController,
                          messages: state.messages,
                          liveText: _chatBloc.liveText,
                          showLive: starting || streaming || awaiting,
                          toolActivity: state is ChatStreaming
                              ? state.toolActivity
                              : null,
                          liveSteps: liveSteps,
                          paused: state is ChatStreaming && state.paused,
                          hasMore: state.hasMore,
                          loadingMore: state.loadingMore,
                          onLoadEarlier: () => context.read<ChatBloc>().add(
                            const EarlierMessagesRequested(),
                          ),
                          onPause: streaming && !(state.paused)
                              ? () => context.read<ChatBloc>().add(
                                  const RunPauseRequested(),
                                )
                              : null,
                          onResume: streaming && state.paused
                              ? () => context.read<ChatBloc>().add(
                                  const RunResumeRequested(),
                                )
                              : null,
                          onStop: streaming
                              ? () => context.read<ChatBloc>().add(
                                  const RunCancelled(),
                                )
                              : null,
                          showThinking: starting,
                          topPadding: topInset,
                          bottomPadding: 20,
                        ),
                ),
                if (state is ChatAwaitingApproval) ...[
                  const SizedBox(height: 8),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: switch (state.approval.isAskUser) {
                      true => AskUserCard(
                        approval: state.approval,
                        onDecided: (answers) {
                          context.read<ChatBloc>().add(
                            ApprovalDecided(
                              approvalId: state.approval.id,
                              decision: 'approved',
                              answers: answers,
                            ),
                          );
                        },
                        onReject: () {
                          context.read<ChatBloc>().add(
                            ApprovalDecided(
                              approvalId: state.approval.id,
                              decision: 'rejected',
                            ),
                          );
                        },
                      ),
                      false => ApprovalCard(
                        approval: state.approval,
                        onApprove: () {
                          context.read<ChatBloc>().add(
                            ApprovalDecided(
                              approvalId: state.approval.id,
                              decision: 'approved',
                            ),
                          );
                        },
                        onReject: () {
                          context.read<ChatBloc>().add(
                            ApprovalDecided(
                              approvalId: state.approval.id,
                              decision: 'rejected',
                            ),
                          );
                        },
                      ),
                    },
                  ),
                  const SizedBox(height: 8),
                ],
                if (state is ChatError && state.session != null)
                  _InlineError(
                    failure: state.failure,
                    onRetry: () =>
                        context.read<ChatBloc>().add(ChatRetryRequested()),
                  ),
                if (state.session != null)
                  SubagentTray(
                    sessionId: state.session!.sessionId,
                    runActive: starting || streaming || awaiting,
                  ),
                InputPill(
                  controller: _inputController,
                  enabled: !starting && !streaming && !awaiting,
                  busy: starting || streaming,
                  hasReplyTokens: streamed.isNotEmpty,
                  onSubmit: _submit,
                  onSubmitWithAttachments: _submit,
                  onSteer: streaming
                      ? (instruction) => context.read<ChatBloc>().add(
                          SteerSubmitted(instruction: instruction),
                        )
                      : null,
                  onCancel: () =>
                      context.read<ChatBloc>().add(const RunCancelled()),
                ),
              ],
            ),
            if (_showJump && !isEmpty)
              Positioned(
                bottom: 92 + MediaQuery.paddingOf(context).bottom,
                left: 0,
                right: 0,
                child: Center(
                  child: Semantics(
                    button: true,
                    label: 'Scroll to latest message',
                    child: Pressable(
                      onTap: () {
                        _stickToBottom = true;
                        _scrollToBottom(force: true, animate: true);
                      },
                      scale: 0.94,
                      child: Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(
                          color: p.surfaceSolid,
                          shape: BoxShape.circle,
                          border: Border.all(color: p.border),
                          boxShadow: p.shadow,
                        ),
                        child: Icon(
                          Icons.arrow_downward_rounded,
                          size: 16,
                          color: p.text,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _LoadError extends StatelessWidget {
  const _LoadError({required this.failure});

  final Failure failure;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.cloud_off_outlined, size: 36, color: p.textMuted),
            const SizedBox(height: 12),
            Text("Couldn't reach Vigil", style: t.cardTitle),
            const SizedBox(height: 6),
            Text(
              failure.message,
              textAlign: TextAlign.center,
              style: t.bodySmall,
            ),
            const SizedBox(height: 18),
            KitePrimaryPill(
              label: 'Retry',
              onPressed: () =>
                  context.read<ChatBloc>().add(ChatRetryRequested()),
            ),
          ],
        ),
      ),
    );
  }
}

class _InlineError extends StatelessWidget {
  const _InlineError({required this.failure, required this.onRetry});

  final Failure failure;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final p = context.kite;
    final t = context.kiteType;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
        decoration: BoxDecoration(
          color: p.tagUrgentBg,
          borderRadius: BorderRadius.circular(KiteTokens.radiusSm),
          border: Border.all(color: p.tagUrgentBorder),
        ),
        child: Row(
          children: [
            Icon(Icons.error_outline, size: 16, color: p.signalVermilion),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                failure.message,
                style: t.bodySmall.copyWith(color: p.signalVermilion),
              ),
            ),
            KiteTextButton(label: 'Retry', onPressed: onRetry),
          ],
        ),
      ),
    );
  }
}
