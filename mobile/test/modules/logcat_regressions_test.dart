import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:vigil/core/di/injection.dart';
import 'package:vigil/core/errors/app_exception.dart';
import 'package:vigil/core/theme/app_theme.dart';
import 'package:vigil/modules/auth/bloc/auth_bloc.dart';
import 'package:vigil/modules/auth/data/models/auth_models.dart';
import 'package:vigil/modules/auth/repository/auth_repository.dart';
import 'package:vigil/modules/chat/data/artifact_cache.dart';
import 'package:vigil/modules/chat/data/models/chat_models.dart';
import 'package:vigil/modules/chat/data/sources/chat_remote_source.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/artifact_card.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/live_browser_card.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/subagent_tray.dart';
import 'package:vigil/modules/settings/data/models/settings_models.dart';
import 'package:vigil/modules/settings/data/settings_repository.dart';
import 'package:vigil/modules/settings/presentation/settings_page/widgets/settings_sections.dart';

class _MockChatRemoteSource extends Mock implements ChatRemoteSource {}

class _MockSettingsRepository extends Mock implements SettingsRepository {}

class _MockAuthRepository extends Mock implements AuthRepository {}

Widget _harness(Widget child, {double width = 384}) {
  return MaterialApp(
    theme: AppTheme.dark,
    home: MediaQuery(
      data: MediaQueryData(size: Size(width, 800), disableAnimations: true),
      child: Scaffold(
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: SizedBox(width: width - 32, child: child),
        ),
      ),
    ),
  );
}

void main() {
  setUp(() async {
    ArtifactCache.clearAll();
    await sl.reset();
  });

  tearDown(() async {
    ArtifactCache.clearAll();
    await sl.reset();
  });

  testWidgets(
    'SecuritySandboxSection wraps status pill cleanly on narrow phone widths',
    (tester) async {
      final settingsRepo = _MockSettingsRepository();
      when(() => settingsRepo.getUserSettings()).thenAnswer(
        (_) async => const UserSettingsDto(sandboxInternetEnabled: true),
      );
      when(() => settingsRepo.getAuthMe()).thenAnswer(
        (_) async => AuthMeDto(
          userId: 'u1',
          deviceId: 'dev-1',
          deviceName: 'Pixel Phone',
          userDisplayName: 'Ada',
          createdAt: DateTime(2026, 12, 1),
        ),
      );
      sl.registerSingleton<SettingsRepository>(settingsRepo);

      final authBloc = AuthBloc(repository: _MockAuthRepository());
      addTearDown(authBloc.close);

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: _harness(const SecuritySandboxSection(), width: 320),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Sandbox internet access'), findsOneWidget);
      expect(find.text('Bridge online'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'LiveBrowserCard does not re-request empty screenshots across rebuilds',
    (tester) async {
      final remote = _MockChatRemoteSource();
      var calls = 0;
      when(() => remote.downloadArtifactBytes('shot-empty')).thenAnswer((_) async {
        calls++;
        return const <int>[];
      });
      sl.registerSingleton<ChatRemoteSource>(remote);

      BrowserPreviewModel preview() => BrowserPreviewModel(
        id: 'p1',
        url: 'https://buildlab.example.com',
        title: 'BuildLab Team Hub',
        status: 'success',
        statusText: 'CUA Live',
        driver: 'cdp',
        screenshotArtifactId: 'shot-empty',
        history: const [],
      );

      await tester.pumpWidget(_harness(LiveBrowserCard(preview: preview())));
      await tester.pumpAndSettle();
      expect(calls, 1);
      expect(find.text('Screenshot unavailable · Tap to retry'), findsOneWidget);

      // Simulate parent rebuilds from streaming tokens or keyboard resizes.
      for (var i = 0; i < 4; i++) {
        await tester.pumpWidget(
          _harness(LiveBrowserCard(preview: preview()), width: 384 - i.toDouble()),
        );
        await tester.pumpAndSettle();
      }
      expect(calls, 1);

      // Explicit tap retries once.
      await tester.tap(find.text('Screenshot unavailable · Tap to retry'));
      await tester.pumpAndSettle();
      expect(calls, 2);
    },
  );

  testWidgets(
    'ArtifactCard caches 404 text errors and updates open modal when text loads',
    (tester) async {
      final remote = _MockChatRemoteSource();
      var missingCalls = 0;
      when(() => remote.readArtifactText('missing-doc')).thenAnswer((_) async {
        missingCalls++;
        throw const AppException(
          code: 'NOT_FOUND',
          message: 'Artifact file for missing-doc is missing',
          statusCode: 404,
        );
      });
      when(() => remote.readArtifactText('pdf-doc')).thenAnswer((_) async {
        await Future<void>.delayed(const Duration(milliseconds: 20));
        return 'Full extracted PDF report';
      });
      sl.registerSingleton<ChatRemoteSource>(remote);

      const missingItem = DeliverableItem(
        id: 'missing-doc',
        artifactId: 'missing-doc',
        name: 'report.md',
        path: '/var/vigil/workspaces/delivery/r1/report.md',
        sizeBytes: 256,
        preview: 'Stored snippet preview',
        format: DeliverableFormat.markdown,
      );

      await tester.pumpWidget(_harness(const ArtifactCard(item: missingItem)));
      await tester.pumpAndSettle();
      expect(missingCalls, 1);

      // Opening modal repeatedly must not re-fire 404s.
      await tester.tap(find.text('report.md'));
      await tester.pumpAndSettle();
      expect(missingCalls, 1);
      expect(find.text('Stored snippet preview'), findsWidgets);

      await tester.tap(find.byIcon(Icons.close_rounded));
      await tester.pumpAndSettle();
      await tester.tap(find.text('report.md'));
      await tester.pumpAndSettle();
      expect(missingCalls, 1);

      await tester.tap(find.byIcon(Icons.close_rounded));
      await tester.pumpAndSettle();

      const pdfItem = DeliverableItem(
        id: 'pdf-doc',
        artifactId: 'pdf-doc',
        name: 'brief.pdf',
        path: '/var/vigil/workspaces/delivery/r2/brief.pdf',
        sizeBytes: 1024,
        format: DeliverableFormat.pdf,
      );

      await tester.pumpWidget(_harness(const ArtifactCard(item: pdfItem)));
      await tester.pump();
      await tester.tap(find.text('brief.pdf'));
      await tester.pump(const Duration(milliseconds: 50));
      await tester.pumpAndSettle();
      expect(find.text('Full extracted PDF report'), findsWidgets);
    },
  );

  testWidgets(
    'SubagentTray polls only while run or subagent is active',
    (tester) async {
      final remote = _MockChatRemoteSource();
      var pollCalls = 0;
      when(() => remote.listSubagents(sessionId: 'sess-1')).thenAnswer((_) async {
        pollCalls++;
        return const <SubagentRunDto>[];
      });
      sl.registerSingleton<ChatRemoteSource>(remote);

      await tester.pumpWidget(
        _harness(const SubagentTray(sessionId: 'sess-1', runActive: false)),
      );
      await tester.pump();
      expect(pollCalls, 1);

      // No polling while idle and no active subagents.
      await tester.pump(const Duration(seconds: 20));
      expect(pollCalls, 1);

      // Active run enables 6s polling.
      await tester.pumpWidget(
        _harness(const SubagentTray(sessionId: 'sess-1', runActive: true)),
      );
      await tester.pump();
      expect(pollCalls, 2);

      await tester.pump(const Duration(seconds: 13));
      expect(pollCalls, 4);

      // Returning to idle stops the timer cleanly.
      await tester.pumpWidget(
        _harness(const SubagentTray(sessionId: 'sess-1', runActive: false)),
      );
      await tester.pump();
      final countAtStop = pollCalls;
      await tester.pump(const Duration(seconds: 20));
      expect(pollCalls, countAtStop);
    },
  );
}
