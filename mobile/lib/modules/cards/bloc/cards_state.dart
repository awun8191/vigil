part of 'cards_bloc.dart';

sealed class CardsState extends Equatable {
  const CardsState({this.cards = const [], this.failure});

  final List<CardDto> cards;
  final Failure? failure;

  @override
  List<Object?> get props => [cards, failure];
}

final class CardsInitial extends CardsState {
  const CardsInitial();
}

final class CardsLoading extends CardsState {
  const CardsLoading({super.cards, super.failure});
}

final class CardsLoaded extends CardsState {
  const CardsLoaded({required super.cards, super.failure});
}

final class CardsError extends CardsState {
  const CardsError({required Failure failure, super.cards})
    : super(failure: failure);

  @override
  Failure get failure => super.failure!;
}
