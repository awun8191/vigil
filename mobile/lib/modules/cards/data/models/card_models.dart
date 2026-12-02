/// Card feed DTOs mirroring `backend/src/modules/cards/data.py`.
library;

class CardActionDto {
  const CardActionDto({
    required this.id,
    required this.label,
    required this.actionType,
    this.verb,
    this.payload = const {},
  });

  final String id;
  final String label;

  /// 'run' | 'dismiss' | 'reply'
  final String actionType;
  final String? verb;
  final Map<String, dynamic> payload;

  factory CardActionDto.fromJson(Map<String, dynamic> json) => CardActionDto(
    id: json['id'] as String? ?? '',
    label: json['label'] as String? ?? '',
    actionType: json['action_type'] as String? ?? 'run',
    verb: json['verb'] as String?,
    payload: json['payload'] is Map<String, dynamic>
        ? json['payload'] as Map<String, dynamic>
        : const {},
  );
}

class CardDto {
  const CardDto({
    required this.id,
    required this.type,
    required this.urgency,
    required this.title,
    required this.status,
    required this.createdAt,
    this.summary,
    this.verb,
    this.proactivityTag,
    this.dueAt,
    this.actions = const [],
    this.feedback,
  });

  final String id;
  final String type; // 'email' | 'calendar' | 'alert'

  /// critical | high | medium | low — maps to the 3px urgency rail color.
  final String urgency;
  final String title;
  final String? summary;
  final String? verb;
  final String? proactivityTag;
  final DateTime? dueAt;

  /// new | seen | in_progress | awaiting_approval | done | dismissed | expired
  final String status;
  final List<CardActionDto> actions;
  final String? feedback;
  final DateTime createdAt;

  bool get isUrgent => urgency == 'critical' || urgency == 'high';
  bool get isOpen =>
      status != 'dismissed' && status != 'done' && status != 'expired';

  /// Verb chips for the card footer (fallback to the primary verb).
  List<String> get verbChips {
    final verbs = <String>[
      for (final a in actions)
        if (a.verb != null && a.verb!.isNotEmpty) a.verb!,
    ];
    if (verbs.isNotEmpty) return verbs;
    return verb != null && verb!.isNotEmpty ? [verb!] : const [];
  }

  factory CardDto.fromJson(Map<String, dynamic> json) => CardDto(
    id: json['id'] as String,
    type: json['type'] as String? ?? 'alert',
    urgency: json['urgency'] as String? ?? 'low',
    title: json['title'] as String? ?? '',
    summary: json['summary'] as String?,
    verb: json['verb'] as String?,
    proactivityTag: json['proactivity_tag'] as String?,
    dueAt: json['due_at'] != null
        ? DateTime.tryParse(json['due_at'] as String)
        : null,
    status: json['status'] as String? ?? 'new',
    actions:
        (json['actions'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(CardActionDto.fromJson)
            .toList(growable: false) ??
        const [],
    feedback: json['feedback'] as String?,
    createdAt:
        DateTime.tryParse((json['created_at'] as String?) ?? '') ??
        DateTime.now(),
  );
}

/// `GET /cards` returns a page envelope, not a bare list.
class CardPageDto {
  const CardPageDto({required this.items, required this.total});

  final List<CardDto> items;
  final int total;

  factory CardPageDto.fromJson(Map<String, dynamic> json) => CardPageDto(
    items:
        (json['items'] as List?)
            ?.whereType<Map<String, dynamic>>()
            .map(CardDto.fromJson)
            .toList(growable: false) ??
        const [],
    total: json['total'] as int? ?? 0,
  );
}
