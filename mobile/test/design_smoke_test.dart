import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:vigil/core/di/injection.dart';
import 'package:vigil/core/theme/app_theme.dart';
import 'package:vigil/core/theme/theme_cubit.dart';
import 'package:vigil/modules/auth/bloc/auth_bloc.dart';
import 'package:vigil/modules/cards/bloc/cards_bloc.dart';
import 'package:vigil/modules/cards/presentation/home_page/home_page.dart';
import 'package:vigil/modules/cards/repository/cards_repository.dart';
import 'package:vigil/core/network/api_client.dart';
import 'package:vigil/core/network/sse_client.dart';
import 'package:vigil/modules/chat/data/models/chat_models.dart';
import 'package:vigil/modules/chat/data/sources/chat_remote_source.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/approval_card.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/artifact_card.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/chat_message_list.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/live_browser_card.dart';
import 'package:vigil/modules/settings/presentation/settings_page/settings_page.dart';
import 'package:vigil/modules/tasks/bloc/tasks_bloc.dart';
import 'package:vigil/modules/tasks/bloc/today_bloc.dart';
import 'package:vigil/modules/tasks/presentation/tasks_page/tasks_page.dart';
import 'package:vigil/modules/tasks/repository/tasks_repository.dart';
import 'package:vigil/shared/widgets/atmosphere_background.dart';
import 'package:vigil/shared/widgets/floating_nav.dart';

CardDto _card() => CardDto(
  id: 'c1',
  type: 'email',
  urgency: 'high',
  title: 'Reply to Ada',
  status: 'new',
  createdAt: DateTime(2026, 12, 1, 8),
  summary: 'Ada asked about the launch plan and needs an answer.',
  proactivityTag: 'Proactive',
  dueAt: DateTime.now().add(const Duration(hours: 2)),
  actions: const [
    CardActionDto(id: 'a1', label: 'Reply', actionType: 'reply', verb: 'Reply'),
    CardActionDto(
      id: 'a2',
      label: 'Dismiss',
      actionType: 'dismiss',
      verb: 'Dismiss',
    ),
  ],
);

TaskDto _task(String id, String assignee, String status, String title) =>
    TaskDto(
      id: id,
      assignee: assignee,
      title: title,
      status: status,
      approvalPolicy: 'require_approval',
      createdAt: DateTime(2026, 12, 1, 8),
      updatedAt: DateTime(2026, 12, 1, 8),
      dueAt: DateTime.now().add(const Duration(hours: 3)),
      notes: 'Detail for $title.',
    );

class _FakeCardsRepository implements CardsRepository {
  @override
  Future<CardPageDto> fetchCards({int limit = 50, int offset = 0}) async =>
      CardPageDto(items: [_card()], total: 1);

  @override
  Future<void> submitFeedback({
    required String cardId,
    required String feedback,
  }) async {}

  @override
  Future<void> dismissCard({required String cardId}) async {}
}

class _FakeTasksRepository implements TasksRepository {
  final List<TaskDto> tasks = [
    _task('t1', 'user', 'pending', 'Buy milk'),
    _task('t2', 'vigil', 'pending', 'Draft report'),
  ];

  @override
  Future<List<TaskDto>> fetchTasks({int limit = 200}) async => tasks;

  @override
  Future<List<TaskRecommendationDto>> fetchRecommendations({
    String status = 'pending',
  }) async => const [];

  @override
  Future<TaskDto> createTask({
    required String title,
    required String assignee,
    String? notes,
  }) async => tasks.first;

  @override
  Future<TaskDto> updateTask({
    required String taskId,
    required String status,
  }) async => tasks.firstWhere((t) => t.id == taskId).copyWith(status: status);

  @override
  Future<void> deleteTask({required String taskId}) async {}

  @override
  Future<TaskDto> runNow({required String taskId}) async =>
      tasks.firstWhere((t) => t.id == taskId);

  @override
  Future<TaskDto> acceptRecommendation({
    required String recId,
    required String assignee,
  }) async => tasks.first;

  @override
  Future<void> dismissRecommendation({required String recId}) async {}
}

Widget _canvas(Widget child, {List<BlocProvider> providers = const []}) {
  final app = MaterialApp(
    theme: AppTheme.dark,
    darkTheme: AppTheme.dark,
    themeMode: ThemeMode.dark,
    home: Builder(
      builder: (context) {
        // Freeze the ambient drift so pumpAndSettle can complete.
        final media = MediaQuery.of(context).copyWith(disableAnimations: true);
        return MediaQuery(
          data: media,
          child: Scaffold(
            backgroundColor: Colors.transparent,
            body: Stack(
              fit: StackFit.expand,
              children: [const AtmosphereBackground(), child],
            ),
          ),
        );
      },
    ),
  );
  if (providers.isEmpty) return app;
  return MultiBlocProvider(providers: providers, child: app);
}

String _widgetPlainText(Widget widget) {
  if (widget is Text) {
    return widget.data ?? widget.textSpan?.toPlainText() ?? '';
  }
  if (widget is RichText) return widget.text.toPlainText();
  if (widget is SelectableText) {
    return widget.data ?? widget.textSpan?.toPlainText() ?? '';
  }
  return '';
}

class _FullTextRemote extends ChatRemoteSource {
  _FullTextRemote(super.api, super.sse);

  @override
  Future<String> readArtifactText(String artifactId) async {
    return '# Notes\n\nThe complete document ends here with END OF FILE.';
  }
}

void main() {
  setUpAll(() async {
    await configureDependencies(useInMemoryTokenStore: true);
  });

  tearDownAll(() async {
    await resetDependencies();
  });

  testWidgets(
    'home renders greeting, proactivity pill, today, panels/usage switcher',
    (tester) async {
      await tester.pumpWidget(
        _canvas(
          const HomePage(),
          providers: [
            BlocProvider<AuthBloc>.value(value: sl<AuthBloc>()),
            BlocProvider<CardsBloc>(
              create: (_) => CardsBloc(repository: _FakeCardsRepository()),
            ),
            BlocProvider<TodayBloc>(
              create: (_) => TodayBloc(repository: _FakeTasksRepository()),
            ),
          ],
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Your panels'), findsOneWidget);
      expect(find.text('Today'), findsOneWidget);
      expect(find.text('Reply to Ada'), findsWidgets);
      expect(find.text('For You'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.text('Memory & Compaction'),
        240,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Memory & Compaction'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.text('Briefing'),
        240,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Briefing'), findsOneWidget);

      await tester.drag(find.byType(ListView), const Offset(0, 600));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Panels').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Usage & Runtime').last);
      await tester.pumpAndSettle();

      expect(find.text('Usage & Model Spend'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('Active Configs'),
        240,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Active Configs'), findsOneWidget);
    },
  );

  testWidgets('tapping a card opens the detail sheet with actions', (
    tester,
  ) async {
    await tester.pumpWidget(
      _canvas(
        const HomePage(),
        providers: [
          BlocProvider<AuthBloc>.value(value: sl<AuthBloc>()),
          BlocProvider<CardsBloc>(
            create: (_) => CardsBloc(repository: _FakeCardsRepository()),
          ),
          BlocProvider<TodayBloc>(
            create: (_) => TodayBloc(repository: _FakeTasksRepository()),
          ),
        ],
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Reply to Ada').first);
    await tester.pumpAndSettle();

    expect(find.text('Reply'), findsWidgets);
    expect(find.text('Dismiss'), findsWidgets);
  });

  testWidgets('tasks page renders panes and switches to For Vigil', (
    tester,
  ) async {
    await tester.pumpWidget(
      _canvas(
        const TasksPage(),
        providers: [
          BlocProvider<AuthBloc>.value(value: sl<AuthBloc>()),
          BlocProvider<TasksBloc>(
            create: (_) => TasksBloc(repository: _FakeTasksRepository()),
          ),
        ],
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('For You'), findsOneWidget);
    expect(find.text('Buy milk'), findsOneWidget);

    await tester.tap(find.textContaining('For Vigil').first);
    await tester.pumpAndSettle();
    expect(find.text('Draft report'), findsOneWidget);
    expect(find.text('Discover'), findsOneWidget);
  });

  testWidgets(
    'top chrome places Home left, Chat/Tasks centered, Profile right without Search',
    (tester) async {
      var selected = -1;
      var profiled = false;
      await tester.pumpWidget(
        _canvas(
          Align(
            alignment: Alignment.topCenter,
            child: SizedBox(
              width: 380,
              child: HarkTopChrome(
                currentIndex: 0,
                displayName: 'Ada Lovelace',
                activeBackgroundCount: 2,
                onSelect: (i) => selected = i,
                onProfileTap: () => profiled = true,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Home'), findsOneWidget);
      expect(find.text('Chat'), findsOneWidget);
      expect(find.text('Tasks'), findsOneWidget);
      expect(find.text('AL'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);
      expect(find.byIcon(Icons.search_rounded), findsNothing);

      await tester.tap(find.text('Chat'));
      expect(selected, 1);
      await tester.tap(find.text('Tasks'));
      expect(selected, 2);
      await tester.tap(find.text('Home'));
      expect(selected, 0);
      await tester.tap(find.text('AL'));
      expect(profiled, isTrue);
    },
  );

  testWidgets('settings shows profile, groups, and pushes system preferences', (
    tester,
  ) async {
    final themeCubit = ThemeCubit();
    addTearDown(themeCubit.close);

    await tester.pumpWidget(
      _canvas(
        const SettingsPage(),
        providers: [
          BlocProvider<AuthBloc>.value(value: sl<AuthBloc>()),
          BlocProvider<ThemeCubit>.value(value: themeCubit),
        ],
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Paired user'), findsOneWidget);
    expect(find.text('Dark Appearance'), findsOneWidget);

    await tester.tap(find.text('System Preferences'));
    await tester.pumpAndSettle();
    expect(find.text('System'), findsOneWidget);
    expect(find.text('Dark'), findsOneWidget);
  });

  testWidgets('artifact card parses deliverables and opens modal preview', (
    tester,
  ) async {
    final deliverables = buildDeliverables(const [
      ArtifactDto(
        id: 'art1',
        runId: 'r1',
        kind: 'csv',
        path: '/workspace/metrics.csv',
        sizeBytes: 128,
        preview: 'Name,Score\nAda,99\nAlan,98',
      ),
    ], const []);

    expect(deliverables, hasLength(1));
    await tester.pumpWidget(
      _canvas(
        Padding(
          padding: const EdgeInsets.all(16),
          child: ArtifactCard(item: deliverables.first),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('metrics.csv'), findsOneWidget);
    expect(find.text('Ada'), findsOneWidget);

    await tester.tap(find.text('metrics.csv'));
    await tester.pumpAndSettle();
    expect(find.text('Copy'), findsOneWidget);
  });

  testWidgets('artifact card shows the full markdown file, not the snippet', (
    tester,
  ) async {
    final real = sl<ChatRemoteSource>();
    await sl.unregister<ChatRemoteSource>();
    sl.registerSingleton<ChatRemoteSource>(
      _FullTextRemote(sl<ApiClient>(), sl<SseClient>()),
    );
    addTearDown(() async {
      if (sl.isRegistered<ChatRemoteSource>()) {
        await sl.unregister<ChatRemoteSource>();
      }
      sl.registerSingleton<ChatRemoteSource>(real);
    });

    const item = DeliverableItem(
      id: 'doc1',
      artifactId: 'art-md',
      name: 'notes.md',
      path: '/workspace/notes.md',
      sizeBytes: 80,
      preview: 'Only the stored snippet',
      format: DeliverableFormat.markdown,
    );

    await tester.pumpWidget(
      _canvas(
        const Padding(
          padding: EdgeInsets.all(16),
          child: ArtifactCard(item: item),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byWidgetPredicate(
        (w) => _widgetPlainText(w).contains('END OF FILE'),
      ),
      findsWidgets,
    );
    expect(
      find.byWidgetPredicate(
        (w) => _widgetPlainText(w).contains('Only the stored snippet'),
      ),
      findsNothing,
    );

    await tester.tap(find.text('notes.md'));
    await tester.pumpAndSettle();
    expect(find.text('Copy'), findsOneWidget);
    expect(
      find.byWidgetPredicate(
        (w) => _widgetPlainText(w).contains('END OF FILE'),
      ),
      findsWidgets,
    );
  });

  testWidgets('live browser card pairs steps and renders url bar', (
    tester,
  ) async {
    final steps = [
      RunStepDto(
        runId: 'r1',
        stepNumber: 1,
        eventType: 'tool_call',
        payload: const {
          'tool_name': 'browser_navigate',
          'tool_call_id': 'c1',
          'arguments': {'url': 'https://example.com/docs'},
        },
        createdAt: DateTime(2026, 12, 1),
      ),
      RunStepDto(
        runId: 'r1',
        stepNumber: 2,
        eventType: 'tool_result',
        payload: const {
          'tool_name': 'browser_navigate',
          'tool_call_id': 'c1',
          'result': {
            'ok': true,
            'content': {
              'url': 'https://example.com/docs',
              'title': 'Example Docs',
              'driver': 'cdp',
            },
          },
        },
        createdAt: DateTime(2026, 12, 1),
      ),
    ];

    final previews = buildBrowserPreviews(steps);
    expect(previews, hasLength(1));

    await tester.pumpWidget(
      _canvas(
        Padding(
          padding: const EdgeInsets.all(16),
          child: LiveBrowserCard(preview: previews.first),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('example.com/docs'), findsOneWidget);
    expect(find.text('CUA Live'), findsOneWidget);
  });

  test('live browser card matches a screenshot by file name', () {
    final steps = [
      RunStepDto(
        runId: 'r1',
        stepNumber: 1,
        eventType: 'tool_call',
        payload: const {
          'tool_name': 'browser_navigate',
          'tool_call_id': 'c1',
          'arguments': {'url': 'https://example.com/docs'},
        },
        createdAt: DateTime(2026, 12, 1),
      ),
      RunStepDto(
        runId: 'r1',
        stepNumber: 2,
        eventType: 'tool_result',
        payload: const {
          'tool_name': 'browser_navigate',
          'tool_call_id': 'c1',
          'result': {
            'ok': true,
            'artifact_ref': '/tmp/host/shot.png',
            'content': {'url': 'https://example.com/docs', 'driver': 'cdp'},
          },
        },
        createdAt: DateTime(2026, 12, 1),
      ),
    ];
    const shot = ArtifactDto(
      id: 'art-1',
      runId: 'r1',
      kind: 'image',
      path: '/var/vigil/artifacts/shot.png',
      sizeBytes: 12,
    );
    const other = ArtifactDto(
      id: 'art-2',
      runId: 'r1',
      kind: 'image',
      path: '/var/vigil/artifacts/other.png',
      sizeBytes: 12,
    );

    const sameName = ArtifactDto(
      id: 'art-3',
      runId: 'r1',
      kind: 'image',
      path: '/other/place/shot.png',
      sizeBytes: 8,
    );

    expect(
      buildBrowserPreviews(steps, const [
        shot,
        other,
      ]).single.screenshotArtifactId,
      'art-1',
    );
    expect(
      buildBrowserPreviews(steps, const [
        shot,
        sameName,
      ]).single.screenshotArtifactId,
      isNull,
    );
  });

  testWidgets('chat message list renders bubbles and day divider', (
    tester,
  ) async {
    final controller = ScrollController();
    addTearDown(controller.dispose);

    final now = DateTime.now();
    await tester.pumpWidget(
      _canvas(
        ChatMessageList(
          controller: controller,
          messages: [
            MessageDto(
              id: 'm1',
              sessionId: 's',
              role: 'user',
              content: 'Hello Vigil',
              createdAt: DateTime(now.year, now.month, now.day, 9, 5),
            ),
            MessageDto(
              id: 'm2',
              sessionId: 's',
              role: 'assistant',
              content: 'On it.',
              createdAt: DateTime(now.year, now.month, now.day, 9, 6),
            ),
          ],
          streamedText: '',
          showThinking: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Hello Vigil'), findsOneWidget);
    expect(find.text('TODAY'), findsOneWidget);
  });

  testWidgets('approval card renders approve and deny', (tester) async {
    await tester.pumpWidget(
      _canvas(
        SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: ApprovalCard(
            approval: const ApprovalRequestDto(
              id: 'ap1',
              runId: 'r1',
              toolName: 'gmail_send',
              arguments: {'to': 'ada@example.com'},
              status: 'pending',
            ),
            onApprove: () {},
            onReject: () {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Approval required'), findsOneWidget);
    expect(find.text('Approve'), findsOneWidget);
    expect(find.text('Deny'), findsOneWidget);
  });
}
