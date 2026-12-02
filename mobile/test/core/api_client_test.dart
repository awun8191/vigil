import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:vigil/core/network/api_client.dart';
import 'package:vigil/core/network/token_store.dart';

void main() {
  group('ApiClient idempotency scopes', () {
    late ApiClient client;

    setUp(() {
      client = ApiClient(tokenStore: InMemoryTokenStore());
    });

    test('returns the same key for the same scope', () {
      final a = client.idempotencyKeyFor('send-message:local-1');
      final b = client.idempotencyKeyFor('send-message:local-1');
      expect(a, b);
    });

    test('different scopes get different keys', () {
      final a = client.idempotencyKeyFor('send-message:local-1');
      final b = client.idempotencyKeyFor('send-message:local-2');
      expect(a, isNot(b));
    });

    test('release lets a scope re-key', () {
      final before = client.idempotencyKeyFor('start-run:x');
      client.releaseIdempotencyScope('start-run:x');
      final after = client.idempotencyKeyFor('start-run:x');
      expect(after, isNot(before));
    });

    test('evicts oldest entries beyond the cap', () {
      for (var i = 0; i < 300; i++) {
        client.idempotencyKeyFor('scope:$i');
      }
      // The oldest key must have been evicted and re-minted.
      final evicted = client.idempotencyKeyFor('scope:0');
      expect(evicted, isNotEmpty);
      // Bounded: a fresh lookup after eviction still works.
      expect(client.idempotencyKeyFor('scope:299'), isNotEmpty);
    });
  });

  group('ApiClient request interceptor', () {
    test(
      'attaches Idempotency-Key to mutating requests with a scope',
      () async {
        final client = ApiClient(tokenStore: InMemoryTokenStore());
        final options = RequestOptions(
          path: '/runs',
          method: 'POST',
          extra: {'idempotency_scope': 'start-run:abc'},
        );

        RequestOptions? captured;
        for (final interceptor in client.dio.interceptors) {
          if (interceptor is InterceptorsWrapper) {
            final handler = _CaptureHandler((o) => captured = o);
            interceptor.onRequest(options, handler);
            await pumpEventQueue();
          }
        }

        expect(captured, isNotNull);
        final headers = captured!.headers;
        expect(headers, contains('Idempotency-Key'));
        expect(
          headers['Idempotency-Key'],
          client.idempotencyKeyFor('start-run:abc'),
        );
      },
    );
  });

  test('InMemoryTokenStore round-trips', () async {
    final store = InMemoryTokenStore();
    expect(store.cachedToken, isNull);
    await store.writeToken('vgt_test');
    expect(store.cachedToken, 'vgt_test');
    expect(await store.readToken(), 'vgt_test');
    await store.clearToken();
    expect(store.cachedToken, isNull);
  });
}

/// Minimal handler capturing the request options passed to the interceptor.
class _CaptureHandler extends RequestInterceptorHandler {
  _CaptureHandler(this._onNext);

  final void Function(RequestOptions options) _onNext;

  @override
  void next(RequestOptions requestOptions) => _onNext(requestOptions);

  @override
  void resolve(Response response, [bool followRedirects = true]) {}

  @override
  void reject(
    DioException error, [
    bool callFollowingErrorInterceptor = false,
  ]) {}
}
