import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vigil/core/theme/app_theme.dart';
import 'package:vigil/modules/chat/data/models/chat_models.dart';
import 'package:vigil/modules/chat/presentation/chat_page/widgets/chat_message_list.dart';
import 'package:vigil/shared/widgets/markdown_content.dart';

void main() {
  test('splitStreamingMarkdown keeps open fences in the plain tail', () {
    expect(splitStreamingMarkdown('Hello'), ('', 'Hello'));

    final open = splitStreamingMarkdown('Para\n\n```\ncode');
    expect(open.$1, 'Para');
    expect(open.$2, '```\ncode');

    final closed = splitStreamingMarkdown('Para\n\n```\ncode\n```\n\nNext');
    expect(closed.$1, 'Para\n\n```\ncode\n```');
    expect(closed.$2, 'Next');
  });

  testWidgets('live reply text updates without rebuilding settled messages', (
    tester,
  ) async {
    final controller = ScrollController();
    addTearDown(controller.dispose);
    final live = ValueNotifier<String>('');
    addTearDown(live.dispose);

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.dark,
        home: Scaffold(
          body: ChatMessageList(
            controller: controller,
            messages: [
              MessageDto(
                id: 'm1',
                sessionId: 's',
                role: 'user',
                content: 'Earlier note',
                createdAt: DateTime(2026, 12, 1, 9),
              ),
            ],
            liveText: live,
            showLive: true,
            showThinking: false,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('Earlier note'), findsOneWidget);

    live.value = 'Hel';
    live.value = 'Hello';
    await tester.pump();

    expect(find.textContaining('Hello'), findsWidgets);

    live.value = 'Hello\n\nworld stays plain';
    await tester.pump();
    expect(find.textContaining('world stays plain'), findsOneWidget);
    expect(find.text('Earlier note'), findsOneWidget);
  });
}
