import '../../../../core/errors/app_exception.dart';
import '../../../../core/errors/failure.dart';

import '../sources/cards_remote_source.dart';
import '../../repository/cards_repository.dart';

/// Maps card remote errors to typed [Failure]s.
class CardsRepositoryImpl implements CardsRepository {
  CardsRepositoryImpl(this._remote);

  final CardsRemoteSource _remote;

  Future<T> _guard<T>(Future<T> run) async {
    try {
      return await run;
    } on AppException catch (e) {
      throw failureFromObject(e);
    }
  }

  @override
  Future<CardPageDto> fetchCards({int limit = 50, int offset = 0}) =>
      _guard(_remote.fetchCards(limit: limit, offset: offset));

  @override
  Future<void> submitFeedback({
    required String cardId,
    required String feedback,
  }) => _guard(_remote.submitFeedback(cardId: cardId, feedback: feedback));

  @override
  Future<void> dismissCard({required String cardId}) =>
      _guard(_remote.dismissCard(cardId: cardId));
}
