/// Task wire DTOs mirroring `backend/src/modules/tasks/data.py`.
library;

class TaskDto {
  const TaskDto({
    required this.id,
    required this.assignee,
    required this.title,
    required this.status,
    required this.approvalPolicy,
    required this.createdAt,
    required this.updatedAt,
    this.notes,
    this.dueAt,
    this.scheduledAt,
    this.recurrenceRule,
    this.instruction,
    this.doneCriteria,
    this.lastRunId,
    this.nextRunAt,
  });

  final String id;

  /// `user` | `vigil`
  final String assignee;
  final String title;
  final String? notes;

  /// pending | in_progress | awaiting_approval | completed | paused | failed
  final String status;
  final DateTime? dueAt;
  final DateTime? scheduledAt;
  final String? recurrenceRule;
  final String? instruction;
  final String? doneCriteria;
  final String approvalPolicy;
  final String? lastRunId;
  final DateTime? nextRunAt;
  final DateTime createdAt;
  final DateTime updatedAt;

  bool get isUser => assignee == 'user';
  bool get isDone => status == 'completed';
  bool get isOpen => status != 'completed';

  TaskDto copyWith({String? status}) => TaskDto(
    id: id,
    assignee: assignee,
    title: title,
    status: status ?? this.status,
    approvalPolicy: approvalPolicy,
    createdAt: createdAt,
    updatedAt: updatedAt,
    notes: notes,
    dueAt: dueAt,
    scheduledAt: scheduledAt,
    recurrenceRule: recurrenceRule,
    instruction: instruction,
    doneCriteria: doneCriteria,
    lastRunId: lastRunId,
    nextRunAt: nextRunAt,
  );

  factory TaskDto.fromJson(Map<String, dynamic> json) => TaskDto(
    id: json['id'] as String,
    assignee: json['assignee'] as String? ?? 'user',
    title: json['title'] as String? ?? '',
    notes: json['notes'] as String?,
    status: json['status'] as String? ?? 'pending',
    dueAt: _date(json['due_at']),
    scheduledAt: _date(json['scheduled_at']),
    recurrenceRule: json['recurrence_rule'] as String?,
    instruction: json['instruction'] as String?,
    doneCriteria: json['done_criteria'] as String?,
    approvalPolicy: json['approval_policy'] as String? ?? 'require_approval',
    lastRunId: json['last_run_id'] as String?,
    nextRunAt: _date(json['next_run_at']),
    createdAt: _date(json['created_at']) ?? DateTime.now(),
    updatedAt: _date(json['updated_at']) ?? DateTime.now(),
  );
}

class TaskRecommendationDto {
  const TaskRecommendationDto({
    required this.id,
    required this.assignee,
    required this.title,
    required this.rationale,
    required this.evidenceQuote,
    required this.sourceKind,
    required this.status,
    required this.createdAt,
    this.proposedInstruction,
    this.proposedRecurrenceRule,
    this.proposedDueAt,
    this.acceptedTaskId,
    this.costMicros = 0,
  });

  final String id;
  final String assignee;
  final String title;
  final String rationale;
  final String evidenceQuote;
  final String sourceKind;
  final String? proposedInstruction;
  final String? proposedRecurrenceRule;
  final DateTime? proposedDueAt;
  final String status;
  final String? acceptedTaskId;
  final int costMicros;
  final DateTime createdAt;

  factory TaskRecommendationDto.fromJson(Map<String, dynamic> json) =>
      TaskRecommendationDto(
        id: json['id'] as String,
        assignee: json['assignee'] as String? ?? 'user',
        title: json['title'] as String? ?? '',
        rationale: json['rationale'] as String? ?? '',
        evidenceQuote: json['evidence_quote'] as String? ?? '',
        sourceKind: json['source_kind'] as String? ?? '',
        proposedInstruction: json['proposed_instruction'] as String?,
        proposedRecurrenceRule: json['proposed_recurrence_rule'] as String?,
        proposedDueAt: _date(json['proposed_due_at']),
        status: json['status'] as String? ?? 'pending',
        acceptedTaskId: json['accepted_task_id'] as String?,
        costMicros: json['cost_micros'] as int? ?? 0,
        createdAt: _date(json['created_at']) ?? DateTime.now(),
      );
}

DateTime? _date(Object? raw) =>
    raw is String && raw.isNotEmpty ? DateTime.tryParse(raw) : null;
