import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';

import '../constants/app_constants.dart';
import '../logging/app_logger.dart';

/// One parsed SSE frame. [type] is the `event:` value (defaults to
/// `message`), [data] is the joined `data:` payload, [id] the `id:` cursor.
@immutable
class SseEvent {
  const SseEvent({required this.type, required this.data, this.id});

  final String type;
  final String data;
  final String? id;

  Map<String, dynamic> get json {
    try {
      final decoded = jsonDecode(data);
      if (decoded is Map<String, dynamic>) return decoded;
    } catch (_) {}
    return {'raw': data};
  }

  @override
  String toString() => 'SseEvent($type, id: $id)';
}

/// Incremental SSE frame parser. Feed it decoded text chunks; it emits an
/// event whenever a blank-line frame terminator arrives. Comment/keepalive
/// lines (starting with `:`) are ignored, CRLF is normalised so a proxy that
/// rewrites line endings cannot break parsing.
class SseParser {
  final StringBuffer _buffer = StringBuffer();

  /// Feeds [chunk] and returns every complete frame it finished.
  List<SseEvent> feed(String chunk) {
    _buffer.write(chunk.replaceAll('\r\n', '\n').replaceAll('\r', '\n'));
    final events = <SseEvent>[];
    var source = _buffer.toString();
    while (true) {
      final end = source.indexOf('\n\n');
      if (end < 0) break;
      final frame = source.substring(0, end);
      source = source.substring(end + 2);
      final event = _parseFrame(frame);
      if (event != null) events.add(event);
    }
    _buffer
      ..clear()
      ..write(source);
    return events;
  }

  SseEvent? _parseFrame(String frame) {
    var type = 'message';
    String? id;
    final dataLines = <String>[];
    for (final line in frame.split('\n')) {
      if (line.startsWith(':')) continue; // comment / keep-alive
      if (line.startsWith('event:')) {
        type = line.substring(6).trim();
      } else if (line.startsWith('data:')) {
        // Per spec, one optional leading space after the colon.
        final value = line.substring(5);
        dataLines.add(value.startsWith(' ') ? value.substring(1) : value);
      } else if (line.startsWith('id:')) {
        id = line.substring(3).trim();
      }
    }
    if (dataLines.isEmpty) return null;
    return SseEvent(type: type, data: dataLines.join('\n'), id: id);
  }
}

/// Connection lifecycle surfaced to repositories so BLoCs can render
/// reconnecting affordances.
enum SseStatus { connecting, open, reconnecting, closed }

/// Reusable SSE client for `/runs/{id}/events`, subagent streams, and chat.
///
/// Uses Dio with `ResponseType.stream` instead of `EventSource` because the
/// backend only accepts `Authorization: Bearer vgt_...` and EventSource cannot
/// set headers — putting the token in the query string would leak it into
/// access logs and `Referer`.
///
/// Reconnection is internal with exponential backoff and `Last-Event-ID`
/// replay (the header wins over any `since_step` query parameter, matching
/// the backend contract).
class SseClient {
  SseClient(this._dio, {AppLogger? logger}) : _log = logger ?? AppLogger('sse');

  final Dio _dio;
  final AppLogger _log;

  /// Opens [path] (relative to the API base) and yields events until the
  /// server closes the stream, [cancel] is called, or reconnects are
  /// exhausted — in which case the stream emits an error and closes.
  Stream<SseEvent> stream({
    required String path,
    Map<String, dynamic>? query,
    String? token,
    int maxAttempts = AppConstants.sseReconnectMaxAttempts,
    void Function(SseStatus status)? onStatus,
  }) {
    final controller = StreamController<SseEvent>();
    var cancelled = false;
    var attempt = 0;
    String? lastEventId;

    Future<void> connect() async {
      if (cancelled) return;
      onStatus?.call(
        attempt == 0 ? SseStatus.connecting : SseStatus.reconnecting,
      );
      try {
        final response = await _dio.get<ResponseBody>(
          path,
          queryParameters: query,
          options: Options(
            responseType: ResponseType.stream,
            headers: {
              'Accept': AppConstants.headerAcceptSse,
              if (token != null && token.isNotEmpty)
                'Authorization': 'Bearer $token',
              if (lastEventId != null)
                AppConstants.headerLastEventId: lastEventId!,
            },
          ),
        );
        onStatus?.call(SseStatus.open);
        attempt = 0;

        final byteStream = response.data?.stream;
        if (byteStream == null) {
          throw StateError('SSE response body missing');
        }

        final parser = SseParser();
        final decoder = const Utf8Decoder(allowMalformed: true);
        await for (final bytes in byteStream) {
          if (cancelled) break;
          final text = decoder.convert(Uint8List.fromList(bytes));
          for (final event in parser.feed(text)) {
            if (event.id != null && event.id!.isNotEmpty) {
              lastEventId = event.id;
            }
            if (!controller.isClosed) controller.add(event);
          }
        }
        if (!cancelled) {
          // Server closed the stream normally (run completed / failed).
          onStatus?.call(SseStatus.closed);
          await controller.close();
        }
      } catch (error) {
        if (cancelled || controller.isClosed) return;
        attempt += 1;
        if (attempt > maxAttempts) {
          _log.error('SSE gave up after $maxAttempts attempts', error);
          onStatus?.call(SseStatus.closed);
          controller.addError(error);
          await controller.close();
          return;
        }
        final delayMs =
            (AppConstants.sseReconnectBaseDelay.inMilliseconds *
                    (1 << (attempt - 1)))
                .clamp(
                  AppConstants.sseReconnectBaseDelay.inMilliseconds,
                  AppConstants.sseReconnectMaxDelay.inMilliseconds,
                );
        _log.warn('SSE reconnect #$attempt in ${delayMs}ms', error);
        onStatus?.call(SseStatus.reconnecting);
        await Future<void>.delayed(Duration(milliseconds: delayMs));
        await connect();
      }
    }

    unawaited(connect());

    controller.onCancel = () {
      cancelled = true;
      onStatus?.call(SseStatus.closed);
    };
    return controller.stream;
  }
}
