import 'package:flutter_test/flutter_test.dart';
import 'package:vigil/core/network/sse_client.dart';

void main() {
  group('SseParser', () {
    test('parses a standard frame with id, event, and data', () {
      final parser = SseParser();
      final events = parser.feed(
        'id: 7\nevent: message_delta\ndata: {"delta":"hi"}\n\n',
      );
      expect(events, hasLength(1));
      expect(events.single.id, '7');
      expect(events.single.type, 'message_delta');
      expect(events.single.json['delta'], 'hi');
    });

    test('defaults type to message when event line is absent', () {
      final parser = SseParser();
      final events = parser.feed('data: hello\n\n');
      expect(events.single.type, 'message');
      expect(events.single.data, 'hello');
    });

    test('ignores comment/keep-alive frames', () {
      final parser = SseParser();
      expect(parser.feed(': keep-alive\n\n'), isEmpty);
    });

    test('joins multi-line data payloads', () {
      final parser = SseParser();
      final events = parser.feed('data: line1\ndata: line2\n\n');
      expect(events.single.data, 'line1\nline2');
    });

    test('normalises CRLF line endings', () {
      final parser = SseParser();
      final events = parser.feed(
        'id: 1\r\nevent: run_completed\r\ndata: {}\r\n\r\n',
      );
      expect(events.single.type, 'run_completed');
      expect(events.single.id, '1');
    });

    test('buffers partial frames across feeds', () {
      final parser = SseParser();
      expect(parser.feed('id: 3\ndata: {"a"'), isEmpty);
      expect(parser.feed(':1}\n\n'), hasLength(1));
    });

    test('strips the single optional space after data colon', () {
      final parser = SseParser();
      final events = parser.feed('data:  padded\n\n');
      expect(events.single.data, ' padded');
    });

    test('handles split chunks mid-frame', () {
      final parser = SseParser();
      final first = parser.feed('eve');
      expect(first, isEmpty);
      final second = parser.feed('nt: run_failed\ndata: {"e":"x"}\n\n');
      expect(second.single.type, 'run_failed');
    });

    test('parses several frames in one chunk', () {
      final parser = SseParser();
      final events = parser.feed(
        'data: a\n\ndata: b\n\nid: 9\nevent: thought\ndata: c\n\n',
      );
      expect(events, hasLength(3));
      expect(events[0].data, 'a');
      expect(events[1].data, 'b');
      expect(events[2].id, '9');
      expect(events[2].type, 'thought');
    });
  });
}
