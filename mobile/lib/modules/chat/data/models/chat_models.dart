/// Chat/run wire DTOs mirroring backend Pydantic response models.
///
/// Sources of truth:
/// - `backend/src/modules/chat/data.py`
/// - `backend/src/modules/runs/data.py`
/// - `backend/src/modules/approvals/data.py`
library;

// --- Chat ------------------------------------------------------------------

class ChatSessionDto {
  const ChatSessionDto({
    required this.sessionId,
    required this.userId,
    this.title,
    required this.createdAt,
    required this.updatedAt,
    this.messageCount = 0,
    this.kind = 'ambient',
  });

  final String sessionId;
  final String userId;
  final String? title;
  final DateTime createdAt;
  final DateTime updatedAt;
  final int messageCount;
  final String kind;

  factory ChatSessionDto.fromJson(Map<String, dynamic> json) => ChatSessionDto(
    sessionId: json['session_id'] as String,
    userId: json['user_id'] as String,
    title: json['title'] as String?,
    createdAt: DateTime.parse(json['created_at'] as String),
    updatedAt: DateTime.parse(json['updated_at'] as String),
    messageCount: json['message_count'] as int? ?? 0,
    kind: json['kind'] as String? ?? 'ambient',
  );
}

class MessageDto {
  const MessageDto({
    required this.id,
    required this.sessionId,
    required this.role,
    required this.content,
    required this.createdAt,
    this.runId,
  });

  final String id;
  final String sessionId;
  final String role; // 'user' | 'assistant' | 'system'
  final String content;
  final DateTime createdAt;
  final String? runId;

  bool get isUser => role == 'user';

  factory MessageDto.fromJson(Map<String, dynamic> json) => MessageDto(
    id: json['id'] as String,
    sessionId: json['session_id'] as String,
    role: json['role'] as String,
    content: json['content'] as String? ?? '',
    createdAt: DateTime.parse(json['created_at'] as String),
    runId: json['run_id'] as String?,
  );
}

// --- Runs ------------------------------------------------------------------

/// Run lifecycle states from `RunResponse.status`.
enum RunStatus {
  queued,
  running,
  awaitingApproval,
  awaitingBackgroundJob,
  pausedByUser,
  completed,
  failed;

  static RunStatus fromWire(String? raw) => switch (raw) {
    'queued' => RunStatus.queued,
    'running' => RunStatus.running,
    'awaiting_approval' => RunStatus.awaitingApproval,
    'awaiting_background_job' => RunStatus.awaitingBackgroundJob,
    'paused_by_user' => RunStatus.pausedByUser,
    'completed' => RunStatus.completed,
    'failed' => RunStatus.failed,
    _ => RunStatus.queued,
  };

  bool get isTerminal =>
      this == RunStatus.completed || this == RunStatus.failed;
}

class RunDto {
  const RunDto({
    required this.id,
    required this.configId,
    required this.status,
    required this.startedAt,
    this.sessionId,
    this.endedAt,
  });

  final String id;
  final String configId;
  final RunStatus status;
  final DateTime startedAt;
  final String? sessionId;
  final DateTime? endedAt;

  factory RunDto.fromJson(Map<String, dynamic> json) => RunDto(
    id: json['id'] as String,
    configId: json['config_id'] as String,
    status: RunStatus.fromWire(json['status'] as String?),
    startedAt: DateTime.parse(json['started_at'] as String),
    sessionId: json['session_id'] as String?,
    endedAt: json['ended_at'] != null
        ? DateTime.parse(json['ended_at'] as String)
        : null,
  );
}

class AgentConfigDto {
  const AgentConfigDto({required this.id, required this.name, this.model = ''});

  final String id;
  final String name;
  final String model;

  factory AgentConfigDto.fromJson(Map<String, dynamic> json) => AgentConfigDto(
    id: json['id'] as String,
    name: json['name'] as String? ?? '',
    model: json['model'] as String? ?? '',
  );
}

/// Run step event categories (`RunStepResponse.event_type`).
enum RunEventType {
  thought,
  toolCall,
  toolResult,
  messageDelta,
  approvalRequired,
  steeringApplied,
  turnInterrupted,
  runPaused,
  runResumed,
  subagentCompleted,
  runCompleted,
  runFailed,
  compaction,
  unknown;

  static RunEventType fromWire(String? raw) => switch (raw) {
    'thought' => RunEventType.thought,
    'tool_call' => RunEventType.toolCall,
    'tool_result' => RunEventType.toolResult,
    'message_delta' => RunEventType.messageDelta,
    'approval_required' => RunEventType.approvalRequired,
    'steering_applied' => RunEventType.steeringApplied,
    'turn_interrupted' => RunEventType.turnInterrupted,
    'run_paused' => RunEventType.runPaused,
    'run_resumed' => RunEventType.runResumed,
    'subagent.completed' => RunEventType.subagentCompleted,
    'run_completed' => RunEventType.runCompleted,
    'run_failed' => RunEventType.runFailed,
    'compaction' => RunEventType.compaction,
    _ => RunEventType.unknown,
  };
}

/// One SSE frame from `GET /runs/{id}/events`.
class RunEvent {
  const RunEvent({
    required this.runId,
    required this.stepNumber,
    required this.type,
    required this.payload,
    required this.createdAt,
    this.sseId,
  });

  final String runId;
  final int stepNumber;
  final RunEventType type;
  final Map<String, dynamic> payload;
  final DateTime createdAt;

  /// Raw SSE `id:` cursor for `Last-Event-ID` replay.
  final String? sseId;

  /// Streamed assistant text fragment (`message_delta` payloads).
  String get deltaText {
    final delta = payload['delta'] ?? payload['text'];
    return delta is String ? delta : '';
  }

  factory RunEvent.fromSse(
    String type,
    Map<String, dynamic> data, {
    String? id,
  }) {
    final payload = data['payload'];
    return RunEvent(
      runId: data['run_id'] as String? ?? '',
      stepNumber: data['step_number'] as int? ?? 0,
      type: RunEventType.fromWire(type),
      payload: payload is Map<String, dynamic> ? payload : const {},
      createdAt: data['created_at'] != null
          ? DateTime.tryParse(data['created_at'] as String) ?? DateTime.now()
          : DateTime.now(),
      sseId: id ?? (data['step_number']?.toString()),
    );
  }
}

// --- Context usage ---------------------------------------------------------

class ContextUsageDto {
  const ContextUsageDto({
    required this.sessionId,
    required this.model,
    required this.contextLimitTokens,
    required this.estimatedTokens,
    this.compactionThresholdTokens = 0,
    this.uncompactedTurns = 0,
    this.systemPromptTokens = 0,
    this.toolSchemasTokens = 0,
    this.toolCount = 0,
    this.historyTokens = 0,
    this.rollingSummaryTokens = 0,
    this.lastProviderPromptTokens,
  });

  final String sessionId;
  final String model;
  final int contextLimitTokens;
  final int estimatedTokens;
  final int compactionThresholdTokens;
  final int uncompactedTurns;
  final int systemPromptTokens;
  final int toolSchemasTokens;
  final int toolCount;
  final int historyTokens;
  final int rollingSummaryTokens;
  final int? lastProviderPromptTokens;

  double get fillRatio =>
      contextLimitTokens == 0 ? 0 : estimatedTokens / contextLimitTokens;

  factory ContextUsageDto.fromJson(Map<String, dynamic> json) =>
      ContextUsageDto(
        sessionId: json['session_id'] as String? ?? '',
        model: json['model'] as String? ?? '',
        contextLimitTokens: json['context_limit_tokens'] as int? ?? 0,
        estimatedTokens: json['estimated_tokens'] as int? ?? 0,
        compactionThresholdTokens:
            json['compaction_threshold_tokens'] as int? ?? 0,
        uncompactedTurns: json['uncompacted_turns'] as int? ?? 0,
        systemPromptTokens: json['system_prompt_tokens'] as int? ?? 0,
        toolSchemasTokens: json['tool_schemas_tokens'] as int? ?? 0,
        toolCount: json['tool_count'] as int? ?? 0,
        historyTokens: json['history_tokens'] as int? ?? 0,
        rollingSummaryTokens: json['rolling_summary_tokens'] as int? ?? 0,
        lastProviderPromptTokens: json['last_provider_prompt_tokens'] as int?,
      );
}

// --- Approvals -------------------------------------------------------------

/// HITL tool approval (`ApprovalResponse`).
class ApprovalRequestDto {
  const ApprovalRequestDto({
    required this.id,
    required this.runId,
    required this.toolName,
    required this.arguments,
    required this.status,
    this.toolCallId = '',
    this.decisionNote,
  });

  final String id;
  final String runId;
  final String toolName;
  final Map<String, dynamic> arguments;
  final String
  status; // pending | approved | rejected | stale | voided | blocked_by_guard
  final String toolCallId;
  final String? decisionNote;

  bool get isPending => status == 'pending';

  /// `ask_user` prompts carry their questions inside arguments.
  bool get isAskUser => toolName == 'ask_user';

  factory ApprovalRequestDto.fromJson(Map<String, dynamic> json) =>
      ApprovalRequestDto(
        id: json['id'] as String,
        runId: json['run_id'] as String,
        toolName: json['tool_name'] as String? ?? '',
        arguments: json['arguments'] is Map<String, dynamic>
            ? json['arguments'] as Map<String, dynamic>
            : const {},
        status: json['status'] as String? ?? 'pending',
        toolCallId: json['tool_call_id'] as String? ?? '',
        decisionNote: json['decision_note'] as String?,
      );
}

class ApprovalDecisionDto {
  const ApprovalDecisionDto({
    required this.decision,
    this.decisionNote,
    this.answers,
    this.nonce,
  });

  /// 'approved' | 'rejected'
  final String decision;
  final String? decisionNote;
  final Map<String, dynamic>? answers;
  final String? nonce;

  Map<String, dynamic> toJson() => {
    'decision': decision,
    if (decisionNote != null) 'decision_note': decisionNote,
    if (answers != null) 'answers': answers,
    if (nonce != null) 'nonce': nonce,
  };
}

// --- Run steps & artifacts -------------------------------------------------

class RunStepDto {
  const RunStepDto({
    required this.runId,
    required this.stepNumber,
    required this.eventType,
    required this.payload,
    required this.createdAt,
  });

  final String runId;
  final int stepNumber;
  final String eventType;
  final Map<String, dynamic> payload;
  final DateTime createdAt;

  factory RunStepDto.fromEvent(RunEvent e) => RunStepDto(
    runId: e.runId,
    stepNumber: e.stepNumber,
    eventType: switch (e.type) {
      RunEventType.thought => 'thought',
      RunEventType.toolCall => 'tool_call',
      RunEventType.toolResult => 'tool_result',
      RunEventType.approvalRequired => 'approval_required',
      RunEventType.steeringApplied => 'steering_applied',
      RunEventType.runCompleted => 'run_completed',
      RunEventType.runFailed => 'run_failed',
      _ => 'unknown',
    },
    payload: e.payload,
    createdAt: e.createdAt,
  );

  factory RunStepDto.fromJson(Map<String, dynamic> json) => RunStepDto(
    runId: json['run_id'] as String? ?? '',
    stepNumber: json['step_number'] as int? ?? 0,
    eventType: json['event_type'] as String? ?? 'unknown',
    payload: json['payload'] is Map<String, dynamic>
        ? json['payload'] as Map<String, dynamic>
        : const {},
    createdAt:
        DateTime.tryParse(json['created_at'] as String? ?? '') ??
        DateTime.now(),
  );
}

class ArtifactDto {
  const ArtifactDto({
    required this.id,
    required this.runId,
    required this.kind,
    required this.path,
    required this.sizeBytes,
    this.preview,
  });

  final String id;
  final String runId;
  final String kind;
  final String path;
  final int sizeBytes;
  final String? preview;

  factory ArtifactDto.fromJson(Map<String, dynamic> json) => ArtifactDto(
    id: json['id'] as String? ?? '',
    runId: json['run_id'] as String? ?? '',
    kind: json['kind'] as String? ?? 'file',
    path: json['path'] as String? ?? '',
    sizeBytes: json['size_bytes'] as int? ?? 0,
    preview: json['preview'] as String?,
  );
}

class UploadedAttachmentDto {
  const UploadedAttachmentDto({
    required this.name,
    required this.workspacePath,
    required this.contentType,
    required this.sizeBytes,
    this.sha256,
    this.preview,
  });

  final String name;
  final String workspacePath;
  final String contentType;
  final int sizeBytes;
  final String? sha256;
  final String? preview;

  Map<String, dynamic> toRunAttachmentJson() => {
    'name': name,
    'workspace_path': workspacePath,
    'content_type': contentType,
    'size_bytes': sizeBytes,
    if (sha256 != null) 'sha256': sha256,
    if (preview != null) 'preview': preview,
  };

  factory UploadedAttachmentDto.fromJson(Map<String, dynamic> json) =>
      UploadedAttachmentDto(
        name: json['name'] as String? ?? 'file',
        workspacePath: json['workspace_path'] as String? ?? '',
        contentType:
            json['content_type'] as String? ?? 'application/octet-stream',
        sizeBytes: json['size_bytes'] as int? ?? 0,
        sha256: json['sha256'] as String?,
        preview: json['preview'] as String?,
      );
}

// --- Subagents -------------------------------------------------------------

class SubagentDocumentRefDto {
  const SubagentDocumentRefDto({
    required this.name,
    this.path,
    this.artifactId,
    this.kind = 'file',
    this.relation = 'generated',
  });

  final String name;
  final String? path;
  final String? artifactId;
  final String kind;
  final String relation;

  factory SubagentDocumentRefDto.fromJson(Map<String, dynamic> json) =>
      SubagentDocumentRefDto(
        name: json['name'] as String? ?? 'document',
        path: json['path'] as String?,
        artifactId: json['artifact_id'] as String?,
        kind: json['kind'] as String? ?? 'file',
        relation: json['relation'] as String? ?? 'generated',
      );
}

class SubagentRunDto {
  const SubagentRunDto({
    required this.runId,
    required this.role,
    required this.status,
    this.reasoningEffort,
    this.stepCount = 0,
    this.costUsd = 0,
    this.compressedSummary,
    this.fullOutput,
    this.error,
    this.documents = const [],
    this.createdAt,
    this.completedAt,
    this.viewedAt,
    this.injectedAt,
  });

  final String runId;
  final String role;
  final String status; // queued | running | completed | failed | cancelled
  final String? reasoningEffort;
  final int stepCount;
  final double costUsd;
  final String? compressedSummary;
  final String? fullOutput;
  final String? error;
  final List<SubagentDocumentRefDto> documents;
  final DateTime? createdAt;
  final DateTime? completedAt;
  final DateTime? viewedAt;
  final DateTime? injectedAt;

  bool get isActive => status == 'queued' || status == 'running';

  factory SubagentRunDto.fromJson(Map<String, dynamic> json) => SubagentRunDto(
    runId: json['run_id'] as String? ?? json['id'] as String? ?? '',
    role: json['role'] as String? ?? 'Subagent',
    status: json['status'] as String? ?? 'queued',
    reasoningEffort: json['reasoning_effort'] as String?,
    stepCount: json['step_count'] as int? ?? 0,
    costUsd: (json['cost_usd'] as num?)?.toDouble() ?? 0,
    compressedSummary: json['compressed_summary'] as String?,
    fullOutput: json['full_output'] as String?,
    error: json['error'] as String?,
    documents: (json['documents'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(SubagentDocumentRefDto.fromJson)
        .toList(growable: false),
    createdAt: DateTime.tryParse(json['created_at'] as String? ?? ''),
    completedAt: DateTime.tryParse(json['completed_at'] as String? ?? ''),
    viewedAt: DateTime.tryParse(json['viewed_at'] as String? ?? ''),
    injectedAt: DateTime.tryParse(json['injected_at'] as String? ?? ''),
  );
}
