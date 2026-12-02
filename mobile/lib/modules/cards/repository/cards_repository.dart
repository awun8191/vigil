import '../data/models/card_models.dart';

export '../data/models/card_models.dart'
    show CardDto, CardActionDto, CardPageDto;

/// Card feed contract for the Home surface.
abstract class CardsRepository {
  /// Fetches the newest page of cards (`GET /cards`).
  Future<CardPageDto> fetchCards({int limit = 50, int offset = 0});

  /// Records feedback: useful | not_useful | dismissed | spam.
  Future<void> submitFeedback({
    required String cardId,
    required String feedback,
  });

  /// Dismisses a card (`POST /cards/{id}/dismiss`).
  Future<void> dismissCard({required String cardId});
}
