import 'package:flutter_test/flutter_test.dart';
import 'package:vigil/shared/a2ui/json_pointer.dart';

void main() {
  group('JsonPointer.resolve', () {
    const model = {
      'summary': {'value': '12.4k', 'label': 'Tokens'},
      'rows': [1, 2, 3],
      'weird/key': 'escaped',
      'tilde~key': 't',
      'scalar': 42,
    };

    test('resolves a nested object pointer', () {
      expect(JsonPointer.resolve(model, '/summary/value'), '12.4k');
    });

    test('resolves array indices', () {
      expect(JsonPointer.resolve(model, '/rows/1'), 2);
    });

    test('returns null for a missing key', () {
      expect(JsonPointer.resolve(model, '/nope/deep'), isNull);
    });

    test('returns null for an out-of-range index', () {
      expect(JsonPointer.resolve(model, '/rows/99'), isNull);
    });

    test('returns null for a non-pointer string', () {
      expect(JsonPointer.resolve(model, 'summary'), isNull);
    });

    test('unescapes ~1 as slash and ~0 as tilde', () {
      expect(JsonPointer.resolve(model, '/weird~1key'), 'escaped');
      expect(JsonPointer.resolve(model, '/tilde~0key'), 't');
    });

    test('empty pointer returns the root', () {
      expect(JsonPointer.resolve(model, ''), same(model));
    });

    test('traverses through scalar as null', () {
      expect(JsonPointer.resolve(model, '/scalar/child'), isNull);
    });
  });

  group('JsonPointer.resolveAs', () {
    test('coerces num to double when requested', () {
      expect(JsonPointer.resolveAs<double>({'n': 3}, '/n'), 3.0);
    });

    test('returns null on type mismatch', () {
      expect(JsonPointer.resolveAs<int>({'s': 'x'}, '/s'), isNull);
    });
  });

  group('tryDecodeJson', () {
    test('decodes valid JSON', () {
      expect(tryDecodeJson('{"a":1}'), {'a': 1});
    });

    test('returns null on malformed input', () {
      expect(tryDecodeJson('{nope'), isNull);
    });
  });
}
