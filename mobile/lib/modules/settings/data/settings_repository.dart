import '../../../core/network/api_client.dart';
import '../../auth/data/models/auth_models.dart';
import 'models/settings_models.dart';

class SettingsRepository {
  SettingsRepository(this._api);

  final ApiClient _api;

  Future<HealthStatusDto> getHealth() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/health'),
    ).then((r) => HealthStatusDto.fromJson(r.data ?? const {}));
  }

  Future<AuthMeDto> getAuthMe() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/auth/me'),
    ).then((r) => AuthMeDto.fromJson(r.data ?? const {}));
  }

  Future<UserSettingsDto> getUserSettings() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/settings'),
    ).then((r) => UserSettingsDto.fromJson(r.data ?? const {}));
  }

  Future<UserSettingsDto> updateUserSettings(Map<String, dynamic> updates) {
    return ApiClient.guard(
      _api.dio.patch<Map<String, dynamic>>(
        '/settings',
        data: updates,
        options: OptionsExtra.idempotent(
          'settings:patch:${updates.keys.join(',')}',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => UserSettingsDto.fromJson(r.data ?? const {}));
  }

  Future<SystemLimitsDto> getLimits() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/settings/limits'),
    ).then((r) => SystemLimitsDto.fromJson(r.data ?? const {}));
  }

  Future<ModelCatalogDto> getModelCatalog({bool refresh = false}) {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>(
        '/settings/models',
        queryParameters: refresh ? {'refresh': true} : null,
      ),
    ).then((r) => ModelCatalogDto.fromJson(r.data ?? const {}));
  }

  Future<List<AuditLogDto>> getAuditLogs({int limit = 25}) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/settings/audit-logs',
        queryParameters: {'limit': limit},
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AuditLogDto.fromJson)
          .toList(growable: false),
    );
  }

  // --- Key Vault ---

  Future<List<VaultSecretDto>> listVaultSecrets() {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>('/settings/vault'),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(VaultSecretDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<void> setVaultSecret(String key, String value) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/settings/vault',
        data: {'key': key, 'value': value},
        options: OptionsExtra.idempotent(
          'vault:set:$key',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<void> deleteVaultSecret(String key) {
    return ApiClient.guard(
      _api.dio.delete<void>(
        '/settings/vault/${Uri.encodeComponent(key)}',
        options: OptionsExtra.idempotent(
          'vault:delete:$key',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<VaultValidationResultDto> testVaultSecret(String key, String value) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/settings/vault/test',
        data: {'key': key, 'value': value},
        options: OptionsExtra.idempotent(
          'vault:test:$key',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => VaultValidationResultDto.fromJson(r.data ?? const {}));
  }

  // --- Connectors & MCP ---

  Future<List<ConnectorAccountDto>> getConnectors() {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>('/connectors/accounts'),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ConnectorAccountDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<String> authorizeGoogleConnector({String connectorId = 'gmail'}) {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>(
        '/connectors/google/authorize',
        queryParameters: {'connector_id': connectorId},
      ),
    ).then((r) => r.data?['authorization_url'] as String? ?? '');
  }

  Future<void> syncConnector(String accountId) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/connectors/accounts/$accountId/sync',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'connector:sync:$accountId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<void> deleteConnectorAccount(String accountId) {
    return ApiClient.guard(
      _api.dio.delete<void>(
        '/connectors/accounts/$accountId',
        options: OptionsExtra.idempotent(
          'connector:delete:$accountId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<List<McpServerDto>> getMcpServers() {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>('/connectors/mcp-servers'),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(McpServerDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<void> registerMcpServer({
    required String name,
    required String transport,
    String? command,
    String? url,
  }) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/connectors/mcp-servers',
        data: {
          'name': name,
          'transport': transport,
          'command': ?command,
          'url': ?url,
        },
        options: OptionsExtra.idempotent(
          'mcp:register:$name',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<void> unregisterMcpServer(String name) {
    return ApiClient.guard(
      _api.dio.delete<void>(
        '/connectors/mcp-servers/${Uri.encodeComponent(name)}',
        options: OptionsExtra.idempotent(
          'mcp:unregister:$name',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<List<McpToolDto>> listMcpServerTools(String name) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/connectors/mcp-servers/${Uri.encodeComponent(name)}/tools',
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(McpToolDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<McpToolDto> updateMcpToolLevel({
    required String serverName,
    required String toolName,
    required String level,
  }) {
    return ApiClient.guard(
      _api.dio.patch<Map<String, dynamic>>(
        '/connectors/mcp-servers/${Uri.encodeComponent(serverName)}/tools/${Uri.encodeComponent(toolName)}',
        data: {'level': level},
        options: OptionsExtra.idempotent(
          'mcp:level:$serverName:$toolName',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => McpToolDto.fromJson(r.data ?? const {}));
  }

  Future<void> refreshMcpServer(String name) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/connectors/mcp-servers/${Uri.encodeComponent(name)}/refresh',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'mcp:refresh:$name',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  // --- Skills ---

  Future<List<SkillDto>> getSkills() {
    return ApiClient.guard(_api.dio.get<List<dynamic>>('/skills')).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(SkillDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<SkillDto> installSkill({
    required String repoUrl,
    required String commit,
  }) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/skills/install',
        data: {'repo_url': repoUrl, 'commit': commit},
        options: OptionsExtra.idempotent(
          'skill:install:$repoUrl',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => SkillDto.fromJson(r.data ?? const {}));
  }

  Future<SkillDto> setSkillEnabled(String skillId, bool enabled) {
    final action = enabled ? 'enable' : 'disable';
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/skills/$skillId/$action',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'skill:$skillId:$action',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => SkillDto.fromJson(r.data ?? const {}));
  }

  // --- Jobs Monitor ---

  Future<QueueStatsDto> getQueueStats() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/jobs'),
    ).then((r) => QueueStatsDto.fromJson(r.data ?? const {}));
  }

  Future<List<JobItemDto>> listJobs({String? status, int limit = 30}) {
    return ApiClient.guard(
      _api.dio.get<List<dynamic>>(
        '/jobs/items',
        queryParameters: {
          if (status != null && status.isNotEmpty) 'status': status,
          'limit': limit,
        },
      ),
    ).then(
      (r) => (r.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(JobItemDto.fromJson)
          .toList(growable: false),
    );
  }

  Future<void> cancelJob(String jobId) {
    return ApiClient.guard(
      _api.dio.post<Map<String, dynamic>>(
        '/jobs/$jobId/cancel',
        data: const <String, dynamic>{},
        options: OptionsExtra.idempotent(
          'cancel-job:$jobId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  // --- Memory & Personalization ---

  Future<int> getMemoryChunksCount() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>(
        '/memory/chunks',
        queryParameters: {'limit': 1, 'offset': 0},
      ),
    ).then((r) => r.data?['total'] as int? ?? 0);
  }

  Future<MemorySearchResponseDto> searchMemory(
    String query, {
    int topN = 10,
  }) {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>(
        '/memory/search',
        queryParameters: {'q': query, 'top_n': topN},
      ),
    ).then((r) => MemorySearchResponseDto.fromJson(r.data ?? const {}));
  }

  Future<void> excludeMemoryChunk(String chunkId, bool excluded) {
    return ApiClient.guard(
      _api.dio.patch<Map<String, dynamic>>(
        '/memory/chunks/$chunkId/exclude',
        data: {'excluded': excluded},
        options: OptionsExtra.idempotent(
          'memory:exclude:$chunkId:$excluded',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<void> deleteMemoryChunk(String chunkId) {
    return ApiClient.guard(
      _api.dio.delete<void>(
        '/memory/chunks/$chunkId',
        options: OptionsExtra.idempotent(
          'memory:delete:$chunkId',
          releaseOnSuccess: true,
        ),
      ),
    ).then((_) {});
  }

  Future<PersonalizationDto> getPersonalization() {
    return ApiClient.guard(
      _api.dio.get<Map<String, dynamic>>('/memory/personalization'),
    ).then((r) => PersonalizationDto.fromJson(r.data ?? const {}));
  }

  Future<PersonalizationDto> updatePersonalization(Map<String, dynamic> body) {
    return ApiClient.guard(
      _api.dio.put<Map<String, dynamic>>(
        '/memory/personalization',
        data: body,
        options: OptionsExtra.idempotent(
          'memory:personalization:${body.keys.join(',')}',
          releaseOnSuccess: true,
        ),
      ),
    ).then((r) => PersonalizationDto.fromJson(r.data ?? const {}));
  }
}
