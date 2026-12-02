/// Wire DTOs for `/api/v1/widgets` dashboard panels.
library;

class WidgetDto {
  const WidgetDto({
    required this.id,
    required this.title,
    required this.widgetType,
    required this.dataPayload,
    this.refreshIntervalMinutes,
    this.updatedAt,
  });

  final String id;
  final String title;
  final String widgetType;
  final Map<String, dynamic> dataPayload;
  final int? refreshIntervalMinutes;
  final DateTime? updatedAt;

  Map<String, dynamic> get components =>
      dataPayload['components'] is Map<String, dynamic>
      ? dataPayload['components'] as Map<String, dynamic>
      : const {};

  Map<String, dynamic> get dataModel =>
      dataPayload['data_model'] is Map<String, dynamic>
      ? dataPayload['data_model'] as Map<String, dynamic>
      : const {};

  String get rootId => dataPayload['root_id'] as String? ?? 'root';

  factory WidgetDto.fromJson(Map<String, dynamic> json) => WidgetDto(
    id: json['id'] as String,
    title: json['title'] as String? ?? 'Panel',
    widgetType: json['widget_type'] as String? ?? 'a2ui_surface',
    dataPayload: json['data_payload'] is Map<String, dynamic>
        ? json['data_payload'] as Map<String, dynamic>
        : const {},
    refreshIntervalMinutes: json['refresh_interval_minutes'] as int?,
    updatedAt: json['updated_at'] is String
        ? DateTime.tryParse(json['updated_at'] as String)
        : null,
  );
}
