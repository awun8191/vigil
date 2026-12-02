import 'package:equatable/equatable.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../../../core/errors/failure.dart';
import '../../../core/logging/app_logger.dart';

import '../repository/cards_repository.dart';

part 'cards_event.dart';
part 'cards_state.dart';

/// Loads and mutates the proactive Home card feed.
class CardsBloc extends Bloc<CardsEvent, CardsState> {
  CardsBloc({required this._repository, AppLogger? logger})
    : _log = logger ?? AppLogger('cards'),
      super(const CardsInitial()) {
    on<CardsStarted>(_onStarted);
    on<CardsRefreshRequested>(_onRefresh);
    on<CardFeedbackSubmitted>(_onFeedback);
    on<CardDismissed>(_onDismissed);
  }

  final CardsRepository _repository;
  final AppLogger _log;

  Future<void> _onStarted(CardsStarted event, Emitter<CardsState> emit) async {
    emit(CardsLoading(cards: state.cards));
    await _load(emit);
  }

  Future<void> _onRefresh(
    CardsRefreshRequested event,
    Emitter<CardsState> emit,
  ) async {
    // Silent refresh: keep the current cards visible while revalidating.
    // Emitting Loading (carrying the cards) guarantees a state transition so
    // pull-to-refresh can await completion even when the payload is unchanged.
    emit(CardsLoading(cards: state.cards));
    await _load(emit);
  }

  Future<void> _load(Emitter<CardsState> emit) async {
    try {
      final page = await _repository.fetchCards();
      emit(CardsLoaded(cards: page.items));
    } on Failure catch (f) {
      if (state.cards.isEmpty) {
        emit(CardsError(failure: f));
      } else {
        // Keep stale cards on a failed refresh; surface the error inline.
        emit(CardsLoaded(cards: state.cards, failure: f));
      }
    }
  }

  Future<void> _onFeedback(
    CardFeedbackSubmitted event,
    Emitter<CardsState> emit,
  ) async {
    try {
      await _repository.submitFeedback(
        cardId: event.cardId,
        feedback: event.feedback,
      );
      emit(CardsLoaded(cards: state.cards));
    } on Failure catch (f) {
      _log.warn('card feedback failed', f);
      emit(CardsLoaded(cards: state.cards, failure: f));
    }
  }

  Future<void> _onDismissed(
    CardDismissed event,
    Emitter<CardsState> emit,
  ) async {
    // Optimistic removal; restore on failure.
    final previous = state.cards;
    emit(
      CardsLoaded(
        cards: previous
            .where((c) => c.id != event.cardId)
            .toList(growable: false),
      ),
    );
    try {
      await _repository.dismissCard(cardId: event.cardId);
    } on Failure catch (f) {
      _log.warn('card dismiss failed', f);
      emit(CardsLoaded(cards: previous, failure: f));
    }
  }
}
