import 'package:flutter_test/flutter_test.dart';
import 'package:vigil/core/errors/app_exception.dart';
import 'package:vigil/core/errors/failure.dart';

void main() {
  group('AppException.tryParse', () {
    test('parses the standard backend envelope', () {
      final e = AppException.tryParse({
        'code': 'NOT_FOUND',
        'message': 'Chat session abc not found',
        'request_id': 'req-1',
        'details': null,
      }, statusCode: 404);

      expect(e, isNotNull);
      expect(e!.code, 'NOT_FOUND');
      expect(e.requestId, 'req-1');
      expect(e.statusCode, 404);
    });

    test('returns null for non-envelope payloads', () {
      expect(AppException.tryParse({'foo': 'bar'}, statusCode: 500), isNull);
      expect(AppException.tryParse('plain text', statusCode: 500), isNull);
      expect(AppException.tryParse(null), isNull);
    });
  });

  group('failureFromObject', () {
    test('maps 401 to AuthFailure', () {
      final f = failureFromObject(
        const AppException(
          code: 'UNAUTHORIZED',
          message: 'no',
          statusCode: 401,
        ),
      );
      expect(f, isA<AuthFailure>());
      expect(f.code, 'UNAUTHORIZED');
    });

    test('maps 403 to AuthFailure', () {
      final f = failureFromObject(
        const AppException(code: 'FORBIDDEN', message: 'no', statusCode: 403),
      );
      expect(f, isA<AuthFailure>());
    });

    test('maps 404 to NotFoundFailure', () {
      final f = failureFromObject(
        const AppException(code: 'NOT_FOUND', message: 'gone', statusCode: 404),
      );
      expect(f, isA<NotFoundFailure>());
    });

    test('maps 409 to ConflictFailure', () {
      final f = failureFromObject(
        const AppException(code: 'CONFLICT', message: 'dup', statusCode: 409),
      );
      expect(f, isA<ConflictFailure>());
    });

    test('maps 422 detail string into ValidationFailure message', () {
      final f = failureFromObject(
        const AppException(
          code: 'VALIDATION_ERROR',
          message: 'invalid',
          statusCode: 422,
          details: 'Pairing code is expired',
        ),
      );
      expect(f, isA<ValidationFailure>());
      expect(f.message, 'Pairing code is expired');
    });

    test('maps 500 to ServerFailure', () {
      final f = failureFromObject(
        const AppException(
          code: 'INTERNAL_ERROR',
          message: 'boom',
          statusCode: 500,
        ),
      );
      expect(f, isA<ServerFailure>());
      expect(f.requestId, '');
    });

    test('maps transport codes without status', () {
      expect(
        failureFromObject(const NetworkAppException()),
        isA<NetworkFailure>(),
      );
      expect(
        failureFromObject(const TimeoutAppException()),
        isA<TimeoutFailure>(),
      );
    });

    test('passes through an existing Failure unchanged', () {
      const original = NotFoundFailure(message: 'already mapped');
      expect(failureFromObject(original), same(original));
    });

    test('unknown objects become UnknownFailure with a safe message', () {
      final f = failureFromObject(StateError('internal detail'));
      expect(f, isA<UnknownFailure>());
      expect(f.message, 'Something went wrong.');
    });

    test('failures are value-equal for state comparisons', () {
      expect(const NetworkFailure(), const NetworkFailure());
      expect(const NetworkFailure() == const ServerFailure(), isFalse);
    });
  });
}
