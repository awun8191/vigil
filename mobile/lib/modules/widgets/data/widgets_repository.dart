import '../../../core/network/api_client.dart';
import 'widget_models.dart';

class WidgetsRepository {
  WidgetsRepository(this._api);

  final ApiClient _api;

  Future<List<WidgetDto>> listWidgets() {
    return ApiClient.guard(_api.dio.get<List<dynamic>>('/widgets')).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(WidgetDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<void> deleteWidget(String widgetId) {
    return ApiClient.guard(
      _api.dio.delete<void>(
        '/widgets/$widgetId',
        options: OptionsExtra.idempotent('widget-delete:$widgetId'),
      ),
    );
  }
}
