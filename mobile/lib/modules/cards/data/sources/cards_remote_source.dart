import '../../../../core/network/api_client.dart';
import '../models/card_models.dart';

/// HTTP calls for `/api/v1/cards`.
class CardsRemoteSource {
  CardsRemoteSource(this._api);

  final ApiClient _api;

  Future<CardPageDto> fetchCards({int limit = 50, int offset = 0}) {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>(
        '/cards',
        queryParameters: {'limit': limit, 'offset': offset},
      ),
    ).then((r) => CardPageDto.fromJson(r.data!));
  }

  Future<void> submitFeedback({
    required String cardId,
    required String feedback,
  }) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/cards/$cardId/feedback',
        data: {'feedback': feedback},
        options: OptionsExtra.idempotent('card-feedback:$cardId:$feedback'),
      ),
    );
  }

  Future<void> dismissCard({required String cardId}) {
    return ApiClient.guard(
      _api.dio.post<void>(
        '/cards/$cardId/dismiss',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent('card-dismiss:$cardId'),
      ),
    );
  }
}
