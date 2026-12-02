import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:vigil/core/di/injection.dart';
import 'package:vigil/core/theme/app_theme.dart';
import 'package:vigil/modules/chat/data/models/chat_models.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/ask_user_card.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/chat_message_list.dart';
import 'package:vigil/modules/settings/data/models/settings_models.dart';
import 'package:vigil/modules/settings/data/settings_repository.dart';
import 'package:vigil/modules/settings/presentation/settings_page/widgets/ai_model_picker_card.dart';
import 'package:vigil/modules/settings/presentation/settings_page/widgets/memory_identity_section.dart';

class _MockSettingsRepository extends Mock implements SettingsRepository {}

Widget _wrap(Widget child) => MaterialApp(
  theme: AppTheme.dark,
  home: Scaffold(body: SafeArea(child: child)),
);

void main() {
  group('Settings models wire parsing', () {
    test('MemorySearchResponseDto parses results and final_score', () {
      final res = MemorySearchResponseDto.fromJson({
        'path': '~/.vigil/chunks',
        'results': [
          {
            'id': 'c1',
            'source_type': 'session',
            'content': 'User prefers dark mode and concise summaries.',
            'summary': 'UI preference',
            'created_at': '2026-12-01T10:00:00Z',
            'similarity': 0.91,
            'final_score': 0.87,
            'age_days': 2.5,
          },
        ],
      });
      expect(res.path, '~/.vigil/chunks');
      expect(res.results, hasLength(1));
      expect(res.results.first.finalScore, closeTo(0.87, 0.001));
      expect(res.results.first.similarity, closeTo(0.91, 0.001));
    });

    test('PersonalizationDto parses usage quotas', () {
      final dto = PersonalizationDto.fromJson({
        'display_name': 'Ada',
        'soul_md': '# Vigil',
        'soul_usage': {'current': 7, 'limit': 8000},
        'user_entries': ['Prefers metric units'],
        'user_usage': {'current': 22, 'limit': 1500},
        'memory_entries': ['Project is Vigil'],
        'memory_usage': {'current': 16, 'limit': 2200},
      });
      expect(dto.displayName, 'Ada');
      expect(dto.soulUsage.limit, 8000);
      expect(dto.userUsage.current, 22);
      expect(dto.memoryEntries, ['Project is Vigil']);
    });
  });

  group('AiModelPickerCard widget parity', () {
    testWidgets('shows active model, API key pills, and Select AI Model modal', (
      tester,
    ) async {
      const catalog = ModelCatalogDto(
        activeProvider: 'google',
        activeModelId: 'gemini-2.5-pro',
        providers: [
          ProviderCatalogDto(
            slug: 'google',
            displayName: 'Google',
            vaultKey: 'GEMINI_API_KEY',
            hasKey: true,
            keySource: 'vault',
            defaultBaseUrl: 'https://generativelanguage.googleapis.com',
            models: [
              CatalogModelDto(
                id: 'gemini-2.5-pro',
                displayName: 'Gemini 2.5 Pro',
                vision: true,
                contextWindow: 1000000,
                source: 'live',
              ),
              CatalogModelDto(
                id: 'gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                free: true,
                contextWindow: 1000000,
              ),
            ],
          ),
          ProviderCatalogDto(
            slug: 'openrouter',
            displayName: 'OpenRouter',
            vaultKey: 'OPENROUTER_API_KEY',
            hasKey: false,
            supportsPublicAccess: true,
            models: [],
          ),
        ],
      );

      await tester.pumpWidget(
        _wrap(
          SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: AiModelPickerCard(
              catalog: catalog,
              vaultSecrets: const [
                VaultSecretDto(
                  keyName: 'GEMINI_API_KEY',
                  maskedValue: 'AIza...1234',
                ),
              ],
              repo: null,
              onUpdated: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('AI Model'), findsOneWidget);
      expect(find.text('Gemini 2.5 Pro'), findsOneWidget);
      expect(find.text('API Keys'), findsOneWidget);
      expect(find.text('Free tier'), findsOneWidget);

      await tester.tap(find.text('Switch model'));
      await tester.pumpAndSettle();

      expect(find.text('Select AI Model'), findsOneWidget);
      expect(find.text('Gemini 2.5 Flash'), findsOneWidget);
    });
  });

  group('MemoryIdentitySection & DocumentModal', () {
    late _MockSettingsRepository repo;

    setUp(() async {
      await resetDependencies();
      await configureDependencies(useInMemoryTokenStore: true);
      repo = _MockSettingsRepository();
      if (sl.isRegistered<SettingsRepository>()) {
        sl.unregister<SettingsRepository>();
      }
      sl.registerSingleton<SettingsRepository>(repo);

      when(() => repo.getPersonalization()).thenAnswer(
        (_) async => const PersonalizationDto(
          displayName: 'Ada',
          soulMd: '# Custom Soul',
          soulUsage: PersonalizationUsageDto(current: 13, limit: 8000),
          userEntries: ['Loves clean markdown'],
          userUsage: PersonalizationUsageDto(current: 21, limit: 1500),
          memoryEntries: ['Flutter mobile client'],
          memoryUsage: PersonalizationUsageDto(current: 21, limit: 2200),
        ),
      );
      when(() => repo.getMemoryChunksCount()).thenAnswer((_) async => 42);
    });

    tearDown(() async {
      await resetDependencies();
    });

    testWidgets('opens formatted USER.md DocumentModal editor on tap', (
      tester,
    ) async {
      await tester.pumpWidget(
        _wrap(
          const SingleChildScrollView(
            padding: EdgeInsets.all(16),
            child: MemoryIdentitySection(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('CURATED MARKDOWN'), findsOneWidget);
      expect(find.text('42'), findsOneWidget);
      expect(find.text('30d half'), findsOneWidget);
      expect(find.text('SOUL.md'), findsOneWidget);
      expect(find.text('USER.md'), findsOneWidget);
      expect(find.text('MEMORY.md'), findsOneWidget);

      await tester.tap(find.text('USER.md'));
      await tester.pumpAndSettle();

      expect(find.text('~/.vigil/memories/USER.md'), findsOneWidget);
      expect(find.text('Loves clean markdown'), findsOneWidget);
      expect(find.text('Done'), findsOneWidget);
    });
  });

  group('Chat parity: AskUserCard & TaskRunSummary/Attachments', () {
    testWidgets('AskUserCard supports options + multi_select + recommended', (
      tester,
    ) async {
      Map<String, dynamic>? submitted;
      await tester.pumpWidget(
        _wrap(
          SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: AskUserCard(
              approval: const ApprovalRequestDto(
                id: 'ap-ask',
                runId: 'r1',
                toolName: 'ask_user',
                status: 'pending',
                arguments: {
                  'questions': [
                    {
                      'id': 'fmt',
                      'header': 'Format',
                      'question': 'Which format do you want?',
                      'recommended_default': 'Markdown',
                      'options': [
                        {'label': 'Markdown', 'description': 'Readable notes'},
                        {'label': 'JSON', 'description': 'Structured output'},
                      ],
                    },
                  ],
                },
              ),
              onDecided: (answers) => submitted = answers,
              onReject: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Format: Which format do you want?'), findsOneWidget);
      expect(find.text('Markdown'), findsOneWidget);
      expect(find.text('· Recommended'), findsOneWidget);

      await tester.tap(find.text('JSON'));
      await tester.pump();
      await tester.tap(find.text('Confirm'));
      await tester.pump();

      expect(submitted, {'fmt': 'JSON'});
    });

    testWidgets('ChatMessageList formats TaskRunSummary and strips workspace appendix', (
      tester,
    ) async {
      final controller = ScrollController();
      addTearDown(controller.dispose);

      await tester.pumpWidget(
        _wrap(
          ChatMessageList(
            controller: controller,
            messages: [
              MessageDto(
                id: 'u1',
                sessionId: 's1',
                role: 'user',
                content:
                    'Review this spec\n\n[Attached Files in /workspace]\n- `spec.md` (path: `/workspace/spec.md`, type: `text/markdown`, size: 2048 B)',
                createdAt: DateTime(2026, 12, 1, 9, 0),
              ),
              MessageDto(
                id: 'a1',
                sessionId: 's1',
                role: 'assistant',
                content:
                    '[TASK RUN SUMMARY | title=Weekly Sync | status=completed | run_id=r9]\nDocuments: notes.md\nAll items checked.',
                createdAt: DateTime(2026, 12, 1, 9, 1),
              ),
            ],
            streamedText: '',
            showThinking: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Review this spec'), findsOneWidget);
      expect(find.text('spec.md · 2.0 KB'), findsOneWidget);
      expect(find.text('TASK RUN SUMMARY'), findsOneWidget);
      expect(find.text('Weekly Sync'), findsOneWidget);
      expect(find.text('notes.md'), findsOneWidget);
      expect(find.text('Report miss'), findsOneWidget);
    });
  });
}
