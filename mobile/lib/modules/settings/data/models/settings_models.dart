/// Wire DTOs for `/api/v1/settings`, `/connectors`, `/skills`, `/jobs`, `/health`, and `/memory`.
library;

class UserSettingsDto {
  const UserSettingsDto({
    this.spendingCapUsdMonthly = 15.0,
    this.pollingIntervalSeconds = 60,
    this.preferredModelTier = 'balanced',
    this.defaultBrowserDriver = 'auto',
    this.disabledBrowserDrivers = const [],
    this.sandboxInternetEnabled = false,
    this.mainAgentMaxIterations = 40,
    this.subagentMaxIterations = 15,
    this.mainAgentReasoningEffort = 'medium',
    this.subagentReasoningEffort = 'medium',
    this.backgroundTaskTtlSeconds = 1800,
    this.subagentTtlSeconds = 900,
    this.preferredModelProvider = '',
    this.preferredModelId = '',
    this.recommenderEnabled = true,
    this.recommenderEffort = 'low',
    this.blockerEscalationMode = 'dry-run',
    this.approvalDefaults = const {},
  });

  final double spendingCapUsdMonthly;
  final int pollingIntervalSeconds;
  final String preferredModelTier;
  final String defaultBrowserDriver;
  final List<String> disabledBrowserDrivers;
  final bool sandboxInternetEnabled;
  final int mainAgentMaxIterations;
  final int subagentMaxIterations;
  final String mainAgentReasoningEffort;
  final String subagentReasoningEffort;
  final int backgroundTaskTtlSeconds;
  final int subagentTtlSeconds;
  final String preferredModelProvider;
  final String preferredModelId;
  final bool recommenderEnabled;
  final String recommenderEffort;
  final String blockerEscalationMode;
  final Map<String, String> approvalDefaults;

  factory UserSettingsDto.fromJson(Map<String, dynamic> json) =>
      UserSettingsDto(
        spendingCapUsdMonthly:
            (json['spending_cap_usd_monthly'] as num?)?.toDouble() ?? 15.0,
        pollingIntervalSeconds: json['polling_interval_seconds'] as int? ?? 60,
        preferredModelTier:
            json['preferred_model_tier'] as String? ?? 'balanced',
        defaultBrowserDriver:
            json['default_browser_driver'] as String? ?? 'auto',
        disabledBrowserDrivers:
            (json['disabled_browser_drivers'] as List<dynamic>? ?? const [])
                .whereType<String>()
                .toList(growable: false),
        sandboxInternetEnabled:
            json['sandbox_internet_enabled'] as bool? ?? false,
        mainAgentMaxIterations:
            json['main_agent_max_iterations'] as int? ?? 40,
        subagentMaxIterations: json['subagent_max_iterations'] as int? ?? 15,
        mainAgentReasoningEffort:
            json['main_agent_reasoning_effort'] as String? ?? 'medium',
        subagentReasoningEffort:
            json['subagent_reasoning_effort'] as String? ?? 'medium',
        backgroundTaskTtlSeconds:
            json['background_task_ttl_seconds'] as int? ?? 1800,
        subagentTtlSeconds: json['subagent_ttl_seconds'] as int? ?? 900,
        preferredModelProvider:
            json['preferred_model_provider'] as String? ?? '',
        preferredModelId: json['preferred_model_id'] as String? ?? '',
        recommenderEnabled: json['recommender_enabled'] as bool? ?? true,
        recommenderEffort: json['recommender_effort'] as String? ?? 'low',
        blockerEscalationMode:
            json['blocker_escalation_mode'] as String? ?? 'dry-run',
        approvalDefaults: Map<String, String>.fromEntries(
          (json['approval_defaults'] as Map<String, dynamic>? ?? const {})
              .entries
              .map((e) => MapEntry(e.key, '${e.value}')),
        ),
      );
}

class SystemLimitsDto {
  const SystemLimitsDto({
    this.maxCostUsdPerRun = 0.5,
    this.maxStepsPerRun = 40,
    this.runTimeoutSeconds = 300,
    this.dockerMemoryLimit = '512m',
  });

  final double maxCostUsdPerRun;
  final int maxStepsPerRun;
  final int runTimeoutSeconds;
  final String dockerMemoryLimit;

  factory SystemLimitsDto.fromJson(Map<String, dynamic> json) =>
      SystemLimitsDto(
        maxCostUsdPerRun:
            (json['max_cost_usd_per_run'] as num?)?.toDouble() ?? 0.5,
        maxStepsPerRun: json['max_steps_per_run'] as int? ?? 40,
        runTimeoutSeconds: json['run_timeout_seconds'] as int? ?? 300,
        dockerMemoryLimit: json['docker_memory_limit'] as String? ?? '512m',
      );
}

class HealthStatusDto {
  const HealthStatusDto({this.status = 'unknown', this.database = 'unknown'});

  final String status;
  final String database;

  factory HealthStatusDto.fromJson(Map<String, dynamic> json) =>
      HealthStatusDto(
        status: json['status'] as String? ?? 'unknown',
        database: json['database'] as String? ?? 'unknown',
      );
}

class CatalogModelDto {
  const CatalogModelDto({
    required this.id,
    required this.displayName,
    this.free = false,
    this.vision = false,
    this.contextWindow,
    this.source = 'default',
  });

  final String id;
  final String displayName;
  final bool free;
  final bool vision;
  final int? contextWindow;
  final String source;

  factory CatalogModelDto.fromJson(Map<String, dynamic> json) =>
      CatalogModelDto(
        id: json['id'] as String? ?? '',
        displayName:
            json['display_name'] as String? ?? json['id'] as String? ?? '',
        free: json['free'] as bool? ?? false,
        vision: json['vision'] as bool? ?? false,
        contextWindow: json['context_window'] as int?,
        source: json['source'] as String? ?? 'default',
      );
}

class ProviderCatalogDto {
  const ProviderCatalogDto({
    required this.slug,
    required this.displayName,
    this.vaultKey = '',
    this.hint = '',
    this.hasKey = false,
    this.keySource = '',
    this.supportsPublicAccess = false,
    this.defaultModelId = '',
    this.defaultBaseUrl = '',
    this.models = const [],
  });

  final String slug;
  final String displayName;
  final String vaultKey;
  final String hint;
  final bool hasKey;
  final String keySource;
  final bool supportsPublicAccess;
  final String defaultModelId;
  final String defaultBaseUrl;
  final List<CatalogModelDto> models;

  bool get isReady => hasKey || supportsPublicAccess;

  factory ProviderCatalogDto.fromJson(Map<String, dynamic> json) =>
      ProviderCatalogDto(
        slug: json['slug'] as String? ?? '',
        displayName: json['display_name'] as String? ?? '',
        vaultKey: json['vault_key'] as String? ?? '',
        hint: json['hint'] as String? ?? '',
        hasKey: json['has_key'] as bool? ?? false,
        keySource: json['key_source'] as String? ?? '',
        supportsPublicAccess: json['supports_public_access'] as bool? ?? false,
        defaultModelId: json['default_model_id'] as String? ?? '',
        defaultBaseUrl: json['default_base_url'] as String? ?? '',
        models: (json['models'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(CatalogModelDto.fromJson)
            .toList(growable: false),
      );
}

class ModelCatalogDto {
  const ModelCatalogDto({
    this.activeProvider = '',
    this.activeModelId = '',
    this.providers = const [],
  });

  final String activeProvider;
  final String activeModelId;
  final List<ProviderCatalogDto> providers;

  ProviderCatalogDto? get activeProviderSpec {
    for (final p in providers) {
      if (p.slug == activeProvider) return p;
    }
    return null;
  }

  factory ModelCatalogDto.fromJson(Map<String, dynamic> json) =>
      ModelCatalogDto(
        activeProvider: json['active_provider'] as String? ?? '',
        activeModelId: json['active_model_id'] as String? ?? '',
        providers: (json['providers'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(ProviderCatalogDto.fromJson)
            .toList(growable: false),
      );
}

class AuditLogDto {
  const AuditLogDto({
    required this.id,
    required this.actor,
    required this.action,
    required this.subject,
    required this.createdAt,
  });

  final String id;
  final String actor;
  final String action;
  final String subject;
  final DateTime createdAt;

  factory AuditLogDto.fromJson(Map<String, dynamic> json) => AuditLogDto(
    id: json['id'] as String? ?? '',
    actor: json['actor'] as String? ?? '',
    action: json['action'] as String? ?? '',
    subject: json['subject'] as String? ?? '',
    createdAt:
        DateTime.tryParse(json['created_at'] as String? ?? '') ??
        DateTime.now(),
  );
}

class ConnectorAccountDto {
  const ConnectorAccountDto({
    required this.id,
    required this.provider,
    this.accountEmail = '',
    this.status = 'active',
  });

  final String id;
  final String provider;
  final String accountEmail;
  final String status;

  factory ConnectorAccountDto.fromJson(Map<String, dynamic> json) =>
      ConnectorAccountDto(
        id: json['id'] as String? ?? '',
        provider:
            json['connector_id'] as String? ??
            json['provider'] as String? ??
            'connector',
        accountEmail:
            json['account_label'] as String? ??
            json['account_email'] as String? ??
            json['display_name'] as String? ??
            '',
        status: json['status'] as String? ?? 'active',
      );
}

class McpServerDto {
  const McpServerDto({
    required this.id,
    required this.name,
    this.enabled = true,
    this.transport = 'stdio',
  });

  final String id;
  final String name;
  final bool enabled;
  final String transport;

  factory McpServerDto.fromJson(Map<String, dynamic> json) => McpServerDto(
    id: json['id'] as String? ?? '',
    name: json['name'] as String? ?? '',
    enabled: json['enabled'] as bool? ?? true,
    transport: json['transport'] as String? ?? 'stdio',
  );
}

class McpToolDto {
  const McpToolDto({
    required this.name,
    this.description = '',
    this.level = 'external',
  });

  final String name;
  final String description;
  final String level;

  bool get isLocal => level == 'local' || level == 'read';

  factory McpToolDto.fromJson(Map<String, dynamic> json) => McpToolDto(
    name: json['name'] as String? ?? '',
    description: json['description'] as String? ?? '',
    level: json['level'] as String? ?? 'external',
  );
}

class VaultSecretDto {
  const VaultSecretDto({required this.keyName, this.maskedValue = ''});

  final String keyName;
  final String maskedValue;

  factory VaultSecretDto.fromJson(Map<String, dynamic> json) => VaultSecretDto(
    keyName: json['key_name'] as String? ?? '',
    maskedValue: json['masked_value'] as String? ?? '',
  );
}

class VaultValidationResultDto {
  const VaultValidationResultDto({
    required this.keyName,
    this.provider = 'unknown',
    this.valid = false,
    this.message = '',
  });

  final String keyName;
  final String provider;
  final bool valid;
  final String message;

  factory VaultValidationResultDto.fromJson(Map<String, dynamic> json) =>
      VaultValidationResultDto(
        keyName: json['key_name'] as String? ?? '',
        provider: json['provider'] as String? ?? 'unknown',
        valid: json['valid'] as bool? ?? false,
        message: json['message'] as String? ?? '',
      );
}

class SkillDto {
  const SkillDto({
    required this.id,
    required this.name,
    this.description = '',
    this.enabled = true,
    this.source = 'bundled',
  });

  final String id;
  final String name;
  final String description;
  final bool enabled;
  final String source;

  factory SkillDto.fromJson(Map<String, dynamic> json) => SkillDto(
    id: json['id'] as String? ?? '',
    name: json['name'] as String? ?? '',
    description: json['description'] as String? ?? '',
    enabled: json['enabled'] as bool? ?? true,
    source: json['source'] as String? ?? 'bundled',
  );
}

class QueueStatsDto {
  const QueueStatsDto({
    this.pending = 0,
    this.locked = 0,
    this.completed = 0,
    this.failed = 0,
  });

  final int pending;
  final int locked;
  final int completed;
  final int failed;

  factory QueueStatsDto.fromJson(Map<String, dynamic> json) => QueueStatsDto(
    pending: json['pending'] as int? ?? 0,
    locked: json['locked'] as int? ?? 0,
    completed: json['completed'] as int? ?? 0,
    failed: json['failed'] as int? ?? 0,
  );
}

class JobItemDto {
  const JobItemDto({
    required this.id,
    required this.type,
    required this.status,
    this.attempts = 0,
    this.maxAttempts = 1,
    this.expiresAt,
    this.ttlSeconds,
    this.lastError,
    this.payload = const {},
  });

  final String id;
  final String type;
  final String status;
  final int attempts;
  final int maxAttempts;
  final DateTime? expiresAt;
  final int? ttlSeconds;
  final String? lastError;
  final Map<String, dynamic> payload;

  String get displayLabel {
    final label = payload['label'];
    if (label is String && label.isNotEmpty) return label;
    final cmd = payload['command'];
    if (cmd is String && cmd.isNotEmpty) return cmd;
    final role = payload['role'];
    if (role is String && role.isNotEmpty) return '$type · $role';
    return type;
  }

  bool get isActive => status == 'pending' || status == 'locked';

  factory JobItemDto.fromJson(Map<String, dynamic> json) => JobItemDto(
    id: json['id'] as String? ?? '',
    type: json['type'] as String? ?? '',
    status: json['status'] as String? ?? 'pending',
    attempts: json['attempts'] as int? ?? 0,
    maxAttempts: json['max_attempts'] as int? ?? 1,
    expiresAt: DateTime.tryParse(json['expires_at'] as String? ?? ''),
    ttlSeconds: json['ttl_seconds'] as int?,
    lastError: json['last_error'] as String?,
    payload: json['payload'] as Map<String, dynamic>? ?? const {},
  );
}

class MemorySearchHitDto {
  const MemorySearchHitDto({
    required this.id,
    required this.sourceType,
    required this.content,
    required this.createdAt,
    this.summary,
    this.similarity = 0,
    this.finalScore = 0,
    this.ageDays = 0,
  });

  final String id;
  final String sourceType;
  final String content;
  final String? summary;
  final DateTime createdAt;
  final double similarity;
  final double finalScore;
  final double ageDays;

  factory MemorySearchHitDto.fromJson(Map<String, dynamic> json) =>
      MemorySearchHitDto(
        id: json['id'] as String? ?? json['chunk_id'] as String? ?? '',
        sourceType: json['source_type'] as String? ?? 'chunk',
        content: json['content'] as String? ?? '',
        summary: json['summary'] as String?,
        createdAt:
            DateTime.tryParse(json['created_at'] as String? ?? '') ??
            DateTime.now(),
        similarity: (json['similarity'] as num?)?.toDouble() ?? 0,
        finalScore:
            (json['final_score'] as num?)?.toDouble() ??
            (json['reranked_score'] as num?)?.toDouble() ??
            0,
        ageDays: (json['age_days'] as num?)?.toDouble() ?? 0,
      );
}

class MemorySearchResponseDto {
  const MemorySearchResponseDto({this.results = const [], this.path});

  final List<MemorySearchHitDto> results;
  final String? path;

  factory MemorySearchResponseDto.fromJson(Map<String, dynamic> json) =>
      MemorySearchResponseDto(
        results:
            ((json['results'] ?? json['hits']) as List<dynamic>? ?? const [])
                .whereType<Map<String, dynamic>>()
                .map(MemorySearchHitDto.fromJson)
                .toList(growable: false),
        path: json['path'] as String?,
      );
}

class PersonalizationUsageDto {
  const PersonalizationUsageDto({required this.current, required this.limit});

  final int current;
  final int limit;

  factory PersonalizationUsageDto.fromJson(
    Map<String, dynamic>? json, {
    required int fallbackCurrent,
    required int fallbackLimit,
  }) => PersonalizationUsageDto(
    current: json?['current'] as int? ?? fallbackCurrent,
    limit: json?['limit'] as int? ?? fallbackLimit,
  );
}

class PersonalizationDto {
  const PersonalizationDto({
    this.displayName = '',
    this.soulMd = '',
    this.soulUsage = const PersonalizationUsageDto(current: 0, limit: 8000),
    this.userMd = '',
    this.userUsage = const PersonalizationUsageDto(current: 0, limit: 1500),
    this.memoryMd = '',
    this.memoryUsage = const PersonalizationUsageDto(current: 0, limit: 2200),
    this.userEntries = const [],
    this.memoryEntries = const [],
  });

  final String displayName;
  final String soulMd;
  final PersonalizationUsageDto soulUsage;
  final String userMd;
  final PersonalizationUsageDto userUsage;
  final String memoryMd;
  final PersonalizationUsageDto memoryUsage;
  final List<String> userEntries;
  final List<String> memoryEntries;

  factory PersonalizationDto.fromJson(Map<String, dynamic> json) {
    final soulMd = json['soul_md'] as String? ?? '';
    final userMd = json['user_md'] as String? ?? '';
    final memoryMd = json['memory_md'] as String? ?? '';
    return PersonalizationDto(
      displayName: json['display_name'] as String? ?? '',
      soulMd: soulMd,
      soulUsage: PersonalizationUsageDto.fromJson(
        json['soul_usage'] as Map<String, dynamic>?,
        fallbackCurrent: soulMd.length,
        fallbackLimit: 8000,
      ),
      userMd: userMd,
      userUsage: PersonalizationUsageDto.fromJson(
        json['user_usage'] as Map<String, dynamic>?,
        fallbackCurrent: userMd.length,
        fallbackLimit: 1500,
      ),
      memoryMd: memoryMd,
      memoryUsage: PersonalizationUsageDto.fromJson(
        json['memory_usage'] as Map<String, dynamic>?,
        fallbackCurrent: memoryMd.length,
        fallbackLimit: 2200,
      ),
      userEntries: (json['user_entries'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(growable: false),
      memoryEntries: (json['memory_entries'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(growable: false),
    );
  }
}
