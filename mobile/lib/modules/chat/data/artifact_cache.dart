import 'dart:collection';
import 'dart:typed_data';

import '../../../core/errors/app_exception.dart';

/// Terminal or ready state of a cached artifact fetch.
enum ArtifactLoadStatus { ready, unavailable, failed }

/// Cached outcome for a single artifact load.
class ArtifactCacheEntry<T> {
  const ArtifactCacheEntry._(this.status, [this.value]);

  const ArtifactCacheEntry.ready(T data) : this._(ArtifactLoadStatus.ready, data);

  const ArtifactCacheEntry.unavailable()
    : this._(ArtifactLoadStatus.unavailable);

  const ArtifactCacheEntry.failed() : this._(ArtifactLoadStatus.failed);

  final ArtifactLoadStatus status;
  final T? value;

  bool get isReady => status == ArtifactLoadStatus.ready && value != null;
  bool get isUnavailable => status == ArtifactLoadStatus.unavailable;
}

/// Decoded screenshot bytes and aspect ratio for [LiveBrowserCard].
class BrowserShot {
  const BrowserShot(this.bytes, this.aspect);

  final Uint8List bytes;
  final double aspect;
}

/// Bounded in-memory LRU cache with in-flight deduplication for artifact
/// payloads so scrolling, streaming updates, and keyboard resizes do not
/// re-fetch already resolved or missing artifacts.
class _BoundedArtifactStore<T> {
  _BoundedArtifactStore(this.maxEntries);

  final int maxEntries;
  final LinkedHashMap<String, ArtifactCacheEntry<T>> _entries =
      LinkedHashMap<String, ArtifactCacheEntry<T>>();
  final Map<String, Future<ArtifactCacheEntry<T>>> _inflight = {};

  ArtifactCacheEntry<T>? peek(String key) {
    final existing = _entries.remove(key);
    if (existing != null) _entries[key] = existing;
    return existing;
  }

  void put(String key, ArtifactCacheEntry<T> entry) {
    _entries.remove(key);
    _entries[key] = entry;
    while (_entries.length > maxEntries) {
      _entries.remove(_entries.keys.first);
    }
  }

  Future<ArtifactCacheEntry<T>> load(
    String key,
    Future<T?> Function() fetcher, {
    bool forceRefresh = false,
  }) {
    if (!forceRefresh) {
      final cached = peek(key);
      if (cached != null && cached.status != ArtifactLoadStatus.failed) {
        return Future.value(cached);
      }
    }
    final active = _inflight[key];
    if (active != null) return active;

    final future = () async {
      try {
        final data = await fetcher();
        final entry = data != null
            ? ArtifactCacheEntry<T>.ready(data)
            : ArtifactCacheEntry<T>.unavailable();
        put(key, entry);
        return entry;
      } on AppException catch (e) {
        final entry = (e.statusCode == 404 || e.statusCode == 410)
            ? ArtifactCacheEntry<T>.unavailable()
            : ArtifactCacheEntry<T>.failed();
        put(key, entry);
        return entry;
      } catch (_) {
        final entry = ArtifactCacheEntry<T>.failed();
        put(key, entry);
        return entry;
      } finally {
        _inflight.remove(key);
      }
    }();

    _inflight[key] = future;
    return future;
  }

  void clear() {
    _entries.clear();
    _inflight.clear();
  }
}

/// Shared session-wide cache for artifact images, screenshots, and text.
class ArtifactCache {
  ArtifactCache._();

  static final _shots = _BoundedArtifactStore<BrowserShot>(48);
  static final _bytes = _BoundedArtifactStore<Uint8List>(32);
  static final _texts = _BoundedArtifactStore<String>(64);

  static ArtifactCacheEntry<BrowserShot>? peekShot(String id) =>
      _shots.peek(id);

  static Future<ArtifactCacheEntry<BrowserShot>> loadShot(
    String id,
    Future<BrowserShot?> Function() fetcher, {
    bool forceRefresh = false,
  }) => _shots.load(id, fetcher, forceRefresh: forceRefresh);

  static ArtifactCacheEntry<Uint8List>? peekBytes(String id) =>
      _bytes.peek(id);

  static Future<ArtifactCacheEntry<Uint8List>> loadBytes(
    String id,
    Future<Uint8List?> Function() fetcher, {
    bool forceRefresh = false,
  }) => _bytes.load(id, fetcher, forceRefresh: forceRefresh);

  static ArtifactCacheEntry<String>? peekText(String id) => _texts.peek(id);

  static Future<ArtifactCacheEntry<String>> loadText(
    String id,
    Future<String?> Function() fetcher, {
    bool forceRefresh = false,
  }) => _texts.load(id, fetcher, forceRefresh: forceRefresh);

  static void clearAll() {
    _shots.clear();
    _bytes.clear();
    _texts.clear();
  }
}
