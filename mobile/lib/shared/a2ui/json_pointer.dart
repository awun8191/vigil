import 'dart:convert';

/// RFC 6901 JSON Pointer resolver for A2UI `data_model` bindings.
///
/// A2UI component trees reference values as `{"path": "/summary/value"}`;
/// this resolves those pointers against the flat `data_model` object.
class JsonPointer {
  const JsonPointer._();

  /// Resolves [pointer] against [root].
  ///
  /// Returns null for an empty pointer, a missing key, or a type mismatch —
  /// callers treat null as "not yet available" rather than an error.
  static Object? resolve(Object? root, String pointer) {
    if (pointer.isEmpty) return root;
    if (!pointer.startsWith('/')) return null;

    Object? current = root;
    for (final rawToken in pointer.substring(1).split('/')) {
      final token = _unescape(rawToken);
      if (current is Map) {
        if (!current.containsKey(token)) return null;
        current = current[token];
      } else if (current is List) {
        final index = int.tryParse(token);
        if (index == null || index < 0 || index >= current.length) return null;
        current = current[index];
      } else {
        return null;
      }
    }
    return current;
  }

  /// Convenience: resolves and coerces to the requested scalar type.
  static T? resolveAs<T>(Object? root, String pointer) {
    final value = resolve(root, pointer);
    if (value is T) return value;
    // Tolerate numeric type drift (int stored where double is expected).
    if (value is num && (T == double || T == num)) {
      return value.toDouble() as T;
    }
    if (value is num && T == int) return value.toInt() as T;
    return null;
  }

  /// Unescapes one pointer token: `~1` -> `/`, `~0` -> `~` (in that order).
  static String _unescape(String token) =>
      token.replaceAll('~1', '/').replaceAll('~0', '~');
}

/// Decodes a JSON string safely; returns null on malformed input.
Object? tryDecodeJson(String source) {
  try {
    return jsonDecode(source);
  } catch (_) {
    return null;
  }
}
