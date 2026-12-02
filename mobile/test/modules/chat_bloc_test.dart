import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:vigil/core/errors/failure.dart';
import 'package:vigil/modules/chat/bloc/chat_bloc.dart';
import 'package:vigil/modules/chat/data/models/chat_models.dart';
import 'package:vigil/modules/chat/repository/chat_repository.dart';

class MockChatRepository extends Mock implements ChatRepository {}

ChatSessionDto _session() => ChatSessionDto(
  sessionId: 's1',
  userId: 'u1',
  createdAt: DateTime(2026, 1, 1),
  updatedAt: DateTime(2026, 1, 1),
);

AgentConfigDto _config() => const AgentConfigDto(id: 'cfg1', name: 'default');

ContextUsageDto _usage() => const ContextUsageDto(
  sessionId: 's1',
  model: 'test',
  contextLimitTokens: 128000,
  estimatedTokens: 1000,
);

RunEvent _delta(String text, {int step = 1}) => RunEvent(
  runId: 'r1',
  stepNumber: step,
  type: RunEventType.messageDelta,
  payload: {'delta': text},
  createdAt: DateTime(2026, 1, 1),
  sseId: '$step',
);

RunEvent _completed({int step = 2}) => RunEvent(
  runId: 'r1',
  stepNumber: step,
  type: RunEventType.runCompleted,
  payload: const {},
  createdAt: DateTime(2026, 1, 1),
  sseId: '$step',
);

void main() {
  late MockChatRepository repo;

  setUp(() {
    repo = MockChatRepository();
    when(() => repo.getPrimarySession()).thenAnswer((_) async => _session());
    when(
      () => repo.getMessages(
        sessionId: any(named: 'sessionId'),
        beforeId: any(named: 'beforeId'),
      ),
    ).thenAnswer((_) async => []);
    when(() => repo.getDefaultConfig()).thenAnswer((_) async => _config());
    when(() => repo.getPendingApprovals()).thenAnswer((_) async => const []);
    when(() => repo.getContextUsage(any())).thenAnswer((_) async => _usage());
  });

  ChatBloc build() => ChatBloc(repository: repo);

  group('ChatStarted', () {
    blocTest<ChatBloc, ChatState>(
      'loads session, history, config, approvals, and usage',
      build: build,
      act: (bloc) => bloc.add(const ChatStarted()),
      expect: () => [
        isA<ChatLoading>(),
        isA<ChatIdle>()
            .having((s) => s.session?.sessionId, 'session', 's1')
            .having((s) => s.contextUsage?.estimatedTokens, 'usage', 1000),
      ],
    );

    blocTest<ChatBloc, ChatState>(
      'emits ChatError when session load fails',
      build: () {
        when(() => repo.getPrimarySession()).thenThrow(const NetworkFailure());
        return ChatBloc(repository: repo);
      },
      act: (bloc) => bloc.add(const ChatStarted()),
      expect: () => [isA<ChatLoading>(), isA<ChatError>()],
    );
  });

  group('prompt → run → stream → complete', () {
    late StreamController<RunEvent> events;

    setUp(() {
      events = StreamController<RunEvent>();
      when(
        () => repo.startRun(
          configId: any(named: 'configId'),
          sessionId: any(named: 'sessionId'),
          initialPrompt: any(named: 'initialPrompt'),
          scope: any(named: 'scope'),
        ),
      ).thenAnswer(
        (_) async => RunDto(
          id: 'r1',
          configId: 'cfg1',
          status: RunStatus.queued,
          startedAt: DateTime(2026, 1, 1),
        ),
      );
      when(
        () => repo.streamRunEvents(
          runId: any(named: 'runId'),
          sinceStep: any(named: 'sinceStep'),
        ),
      ).thenAnswer((_) => events.stream);
    });

    tearDown(() => events.close());

    blocTest<ChatBloc, ChatState>(
      'optimistic message → runStarting → streaming → idle',
      build: build,
      act: (bloc) async {
        bloc.add(const ChatStarted());
        await Future<void>.delayed(Duration.zero);
        bloc.add(const PromptSubmitted(text: 'hello'));
        await Future<void>.delayed(Duration.zero);
        events.add(_delta('Hel'));
        events.add(_delta('lo', step: 2));
        events.add(_completed(step: 3));
        await Future<void>.delayed(Duration.zero);
      },
      skip: 2,
      expect: () => [
        isA<ChatRunStarting>()
            .having((s) => s.pendingPrompt, 'prompt', 'hello')
            .having((s) => s.messages.last.content, 'optimistic', 'hello'),
        // One streaming state for the run. Token deltas update liveText and
        // do not emit again.
        isA<ChatStreaming>().having((s) => s.streamedText, 'delta', ''),
        isA<ChatIdle>()
            .having((s) => s.messages.last.role, 'role', 'assistant')
            .having((s) => s.messages.last.content, 'draft', 'Hello'),
        // History reload replaces the optimistic view with persisted messages
        // (empty in this fixture).
        isA<ChatIdle>().having((s) => s.messages, 'reloaded', isEmpty),
      ],
      verify: (bloc) {
        expect(bloc.liveText.value, 'Hello');
      },
    );

    blocTest<ChatBloc, ChatState>(
      'approval_required pauses into ChatAwaitingApproval',
      build: build,
      act: (bloc) async {
        bloc.add(const ChatStarted());
        await Future<void>.delayed(Duration.zero);
        bloc.add(const PromptSubmitted(text: 'send it'));
        await Future<void>.delayed(Duration.zero);
        events.add(
          RunEvent(
            runId: 'r1',
            stepNumber: 1,
            type: RunEventType.approvalRequired,
            payload: {
              'approval_id': 'a1',
              'run_id': 'r1',
              'tool_name': 'gmail_send',
              'arguments': {'to': 'x@y.z'},
            },
            createdAt: DateTime(2026, 1, 1),
            sseId: '1',
          ),
        );
        await Future<void>.delayed(Duration.zero);
      },
      skip: 2,
      expect: () => [
        isA<ChatRunStarting>(),
        isA<ChatStreaming>(),
        isA<ChatAwaitingApproval>()
            .having((s) => s.approval.id, 'approval', 'a1')
            .having((s) => s.approval.toolName, 'tool', 'gmail_send'),
      ],
    );
  });

  group('PromptSubmitted guards', () {
    blocTest<ChatBloc, ChatState>(
      'ignores empty prompts',
      build: build,
      act: (bloc) async {
        bloc.add(const ChatStarted());
        await Future<void>.delayed(Duration.zero);
        bloc.add(const PromptSubmitted(text: '   '));
      },
      skip: 2,
      expect: () => <ChatState>[],
    );

    blocTest<ChatBloc, ChatState>(
      'run start failure lands in ChatError with the optimistic message kept',
      build: () {
        when(
          () => repo.startRun(
            configId: any(named: 'configId'),
            sessionId: any(named: 'sessionId'),
            initialPrompt: any(named: 'initialPrompt'),
            scope: any(named: 'scope'),
          ),
        ).thenThrow(const ServerFailure());
        return ChatBloc(repository: repo);
      },
      act: (bloc) async {
        bloc.add(const ChatStarted());
        await Future<void>.delayed(Duration.zero);
        bloc.add(const PromptSubmitted(text: 'hi'));
        await Future<void>.delayed(Duration.zero);
      },
      skip: 2,
      expect: () => [
        isA<ChatRunStarting>(),
        isA<ChatError>().having(
          (s) => s.messages.last.content,
          'kept message',
          'hi',
        ),
      ],
    );
  });
}
