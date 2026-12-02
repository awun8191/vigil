part of 'cards_bloc.dart';

/// Events for the proactive Home card feed.
sealed class CardsEvent extends Equatable {
  const CardsEvent();

  @override
  List<Object?> get props => [];
}

class CardsStarted extends CardsEvent {
  const CardsStarted();
}

class CardsRefreshRequested extends CardsEvent {
  const CardsRefreshRequested();
}

class CardFeedbackSubmitted extends CardsEvent {
  const CardFeedbackSubmitted({
    required this.cardId,
    required this.feedback, // 'thumbs_up' | 'thumbs_down'
  });

  final String cardId;
  final String feedback;

  @override
  List<Object?> get props => [cardId, feedback];
}

class CardDismissed extends CardsEvent {
  const CardDismissed({required this.cardId});

  final String cardId;

  @override
  List<Object?> get props => [cardId];
}
