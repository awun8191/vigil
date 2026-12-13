import type {
  Approval,
  ApprovalDecisionRequest,
  ApprovalDecisionResponse,
  Artifact,
  AuthMe,
  Card,
  CardFeedbackRequest,
  CardListResponse,
  ChatMessage,
  ChatSession,
  ConnectorAccount,
  ContextUsageResponse,
  HealthStatus,
  MCPDiscoveryResponse,
  MCPServerResponse,
  MCPToolResponse,
  PairingResponse,
  Project,
  ProjectCreateRequest,
  ProjectDetail,
  ProjectFile,
  ProjectUpdateRequest,
  RegisterMCPServerRequest,
  UpdateMCPToolLevelRequest,
  Run,
  RunCancelResponse,
  RunCreateRequest,
  RunMessageResponse,
  RunSteerRequest,
  RunSteerResponse,
  RunStep,
  RunUploadResponse,
  SessionResponse,
  SignupResponse,
  SubagentRun,
  AgentConfigResponse,
  SkillInstallRequest,
  SkillResponse,
  SyncTrigger,
  SystemLimits,
  QueueStats,
  JobItem,
  UserSettings,
  UserSettingsUpdateRequest,
  VaultSecretDTO,
  SetVaultSecretRequest,
  VaultValidationResult,
  PersonalizationResponse,
  PersonalizationUpdateRequest,
  MemoryChunkListResponse,
  MemorySearchResponse,
  TaskCreateRequest,
  TaskItem,
  TaskRecommendation,
  RecommenderRunResponse,
  AcceptRecommendationRequest,
  TaskSendToChatResponse,
  TaskUpdateRequest,
  TodayResponse,
  ErrataEntry,
  ErrataCreateRequest,
  Widget,
} from '@/types';

import type { VigilApi } from './contract';
import { ApiError, AuthError, NetworkError } from './errors';
import { idempotencyKey } from './idempotency';
import { createEventStream } from './sse';
import { mockApi } from '@/lib/mock';

/** Hosted Vigil API. Self-host and Docker override this with `VITE_API_BASE=/api/v1`. */
export const LIVE_API_BASE =
  'https://vigil-api-320283489516.us-east1.run.app/api/v1';

const configuredBase = (import.meta.env['VITE_API_BASE'] as string | undefined)?.trim();
const BASE = (configuredBase || LIVE_API_BASE).replace(/\/$/, '');

/** Base path for the few callers that need raw fetch (voice upload). */
export const API_BASE = BASE;

export const IS_MOCK = import.meta.env.VITE_VIGIL_MOCK === '1';

/* ------------------------------------------------------------------------------------------- *
 * Auth wiring. The token lives in memory for the session and in IndexedDB across reloads.
 * ------------------------------------------------------------------------------------------- */

let bearerToken: string | null = null;
let authFailureHandler: (() => void) | null = null;
let authFailureFired = false;

export function setBearerToken(token: string | null): void {
  bearerToken = token;
  if (token) authFailureFired = false;
}

export function getBearerToken(): string | null {
  return bearerToken;
}

/**
 * The active bearer token for requests (in-memory session token, persisted in IndexedDB).
 */
export function getEffectiveBearerToken(): string | null {
  return bearerToken;
}

export function setAuthFailureHandler(handler: (() => void) | null): void {
  authFailureHandler = handler;
}

function notifyAuthFailure(): void {
  // Exactly once per token. Prevents a redirect loop when several queries fail together.
  if (authFailureFired) return;
  authFailureFired = true;
  authFailureHandler?.();
}

/* ------------------------------------------------------------------------------------------- *
 * Request plumbing
 * ------------------------------------------------------------------------------------------- */

interface RequestInit_ {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  /** Required for any mutating request. Identifies the logical user action, not the attempt. */
  scope?: string;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: RequestInit_['query']): string {
  const url = `${BASE}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit_ = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const isMutating = method !== 'GET';

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const effectiveToken = getEffectiveBearerToken();
  if (effectiveToken) headers['Authorization'] = `Bearer ${effectiveToken}`;

  if (isMutating) {
    // Frontend policy, not a backend contract: the idempotency middleware only manages requests
    // that carry the header, it never rejects a request for missing one. The backend enforces
    // replay, lock conflicts (409) and key validation (422) for managed requests only.
    if (!init.scope) {
      throw new Error(
        `Mutating request ${method} ${path} requires an idempotency scope. ` +
          'The frontend refuses to send an untracked mutation.',
      );
    }
    headers['Idempotency-Key'] = idempotencyKey(init.scope);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, init.query), {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new NetworkError(error instanceof Error ? error.message : 'Network request failed');
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const payload = text ? parseJson(text) : null;

  if (!response.ok) {
    const envelope =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;

    if (response.status === 401) {
      notifyAuthFailure();
      throw new AuthError(401, envelope as never);
    }
    throw new ApiError(response.status, envelope as never);
  }

  return payload as T;
}

/* ------------------------------------------------------------------------------------------- *
 * Live implementation
 * ------------------------------------------------------------------------------------------- */

const liveApi: VigilApi = {
  mode: 'live',

  pair(pairingCode, deviceName) {
    return request<PairingResponse>('/auth/pair', {
      method: 'POST',
      body: { pairing_code: pairingCode, device_name: deviceName },
      scope: 'auth:pair',
    });
  },

  login(email, password) {
    return request<SessionResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
      scope: 'auth:login',
    });
  },

  signup(email, password) {
    return request<SignupResponse>('/auth/signup', {
      method: 'POST',
      body: { email, password },
      scope: 'auth:signup',
    });
  },

  refreshSession(refreshToken) {
    return request<SessionResponse>('/auth/refresh', {
      method: 'POST',
      body: { refresh_token: refreshToken },
      scope: 'auth:refresh',
    });
  },

  me() {
    return request<AuthMe>('/auth/me');
  },

  revokeDevice(deviceId) {
    return request<void>('/auth/revoke', {
      method: 'POST',
      body: { device_id: deviceId },
      scope: `auth:revoke:${deviceId}`,
    });
  },

  listCards(params) {
    return request<CardListResponse>('/cards', {
      query: { limit: params?.limit ?? 50, offset: params?.offset ?? 0 },
    });
  },

  dismissCard(cardId, scope) {
    return request<Card>(`/cards/${cardId}/dismiss`, { method: 'POST', scope });
  },

  cardFeedback(cardId, body: CardFeedbackRequest, scope) {
    return request<Card>(`/cards/${cardId}/feedback`, { method: 'POST', body, scope });
  },

  listWidgets() {
    return request<Widget[]>('/widgets');
  },

  deleteWidget(widgetId: string, scope: string) {
    return request<void>(`/widgets/${widgetId}`, { method: 'DELETE', scope });
  },

  openWidgetsStream({ handlers }) {
    if (!bearerToken) {
      handlers.onStateChange?.('closed');
      return () => undefined;
    }
    return createEventStream({
      url: buildUrl('/widgets/stream'),
      token: bearerToken,
      onEvent: handlers.onEvent,
      onUnauthorized: notifyAuthFailure,
      ...(handlers.onStateChange ? { onStateChange: handlers.onStateChange } : {}),
    });
  },

  createRun(body: RunCreateRequest, scope: string) {
    return request<Run>('/runs', {
      method: 'POST',
      body,
      scope,
    });
  },

  async uploadRunFiles(files, opts) {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    if (opts?.sessionId) formData.append('session_id', opts.sessionId);
    if (opts?.projectId) formData.append('project_id', opts.projectId);

    const headers: Record<string, string> = { Accept: 'application/json' };
    const effectiveToken = getEffectiveBearerToken();
    if (effectiveToken) headers['Authorization'] = `Bearer ${effectiveToken}`;

    let response: Response;
    try {
      response = await fetch(buildUrl('/runs/uploads'), {
        method: 'POST',
        headers,
        body: formData,
      });
    } catch (error) {
      throw new NetworkError(error instanceof Error ? error.message : 'Network request failed');
    }

    const text = await response.text();
    const payload = text ? parseJson(text) : null;
    if (!response.ok) {
      const envelope =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      if (response.status === 401) {
        notifyAuthFailure();
        throw new AuthError(401, envelope as never);
      }
      throw new ApiError(response.status, envelope as never);
    }
    return payload as RunUploadResponse;
  },

  getRun(runId) {
    return request<Run>(`/runs/${runId}`);
  },

  async getLatestRun(sessionId) {
    // The newest run 404s on a session with no runs; that is "none", not a failure.
    try {
      return await request<Run>('/runs/latest', { query: { session_id: sessionId } });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) return null;
      throw cause;
    }
  },

  getContextUsage(sessionId) {
    return request<ContextUsageResponse>('/runs/context', {
      query: sessionId ? { session_id: sessionId } : undefined,
    });
  },

  getRunSteps(runId, sinceStep) {
    return request<RunStep[]>(`/runs/${runId}/steps`, {
      query: sinceStep && sinceStep > 0 ? { since_step: sinceStep } : undefined,
    });
  },

  getRunMessages(runId) {
    return request<RunMessageResponse[]>(`/runs/${runId}/messages`);
  },

  listRunArtifacts(runId) {
    return request<Artifact[]>(`/artifacts/run/${runId}`);
  },

  async downloadArtifactBlob(artifactId) {
    const headers: Record<string, string> = {};
    const effectiveToken = getEffectiveBearerToken();
  if (effectiveToken) headers['Authorization'] = `Bearer ${effectiveToken}`;
    let response: Response;
    try {
      response = await fetch(buildUrl(`/artifacts/${artifactId}/stream`), {
        method: 'GET',
        headers,
      });
    } catch (error) {
      throw new NetworkError(error instanceof Error ? error.message : 'Network request failed');
    }
    if (!response.ok) {
      if (response.status === 401) {
        notifyAuthFailure();
        throw new AuthError(401, null as never);
      }
      throw new ApiError(response.status, null as never);
    }
    return response.blob();
  },

  async getArtifactText(artifactId) {
    const headers: Record<string, string> = {};
    const effectiveToken = getEffectiveBearerToken();
    if (effectiveToken) headers['Authorization'] = `Bearer ${effectiveToken}`;
    let response: Response;
    try {
      response = await fetch(buildUrl(`/artifacts/${artifactId}/text`), {
        method: 'GET',
        headers,
      });
    } catch (error) {
      throw new NetworkError(error instanceof Error ? error.message : 'Network request failed');
    }
    if (!response.ok) {
      if (response.status === 401) {
        notifyAuthFailure();
        throw new AuthError(401, null as never);
      }
      throw new ApiError(response.status, null as never);
    }
    return response.text();
  },

  getDefaultAgentConfig() {
    return request<AgentConfigResponse>('/runs/configs/default');
  },

  cancelRun(runId, scope) {
    return request<RunCancelResponse>(`/runs/${runId}/cancel`, {
      method: 'POST',
      scope,
    });
  },

  pauseRun(runId) {
    return request<Run>(`/runs/${runId}/pause`, {
      method: 'POST',
    });
  },

  resumeRun(runId) {
    return request<Run>(`/runs/${runId}/resume`, {
      method: 'POST',
    });
  },

  steerRun(runId, body: RunSteerRequest, scope: string) {
    return request<RunSteerResponse>(`/runs/${runId}/steer`, {
      method: 'POST',
      body,
      scope,
    });
  },

  listSessionSubagents(sessionId: string) {
    return request<SubagentRun[]>(`/runs/subagents?session_id=${encodeURIComponent(sessionId)}`);
  },

  viewSubagentRun(runId: string) {
    return request<SubagentRun>(`/runs/subagents/${runId}/view`, {
      method: 'POST',
    });
  },

  openSubagentStream(sessionId: string, { handlers }) {
    if (!bearerToken) {
      handlers.onStateChange?.('closed');
      return () => undefined;
    }
    return createEventStream({
      url: buildUrl('/runs/subagents/events', { session_id: sessionId }),
      token: bearerToken,
      onEvent: handlers.onEvent,
      onUnauthorized: notifyAuthFailure,
      ...(handlers.onStateChange ? { onStateChange: handlers.onStateChange } : {}),
    });
  },

  openRunStream(runId, { sinceStep, handlers }) {
    if (!bearerToken) {
      handlers.onStateChange?.('closed');
      return () => undefined;
    }
    return createEventStream({
      url: buildUrl(`/runs/${runId}/events`, sinceStep && sinceStep > 0 ? { since_step: sinceStep } : undefined),
      token: bearerToken,
      onEvent: handlers.onEvent,
      onUnauthorized: notifyAuthFailure,
      closeOnCleanEnd: true,
      ...(handlers.onStateChange ? { onStateChange: handlers.onStateChange } : {}),
    });
  },

  listApprovals() {
    return request<Approval[]>('/approvals');
  },

  getApproval(approvalId) {
    return request<Approval>(`/approvals/${approvalId}`);
  },

  decideApproval(approvalId, body: ApprovalDecisionRequest, scope) {
    return request<ApprovalDecisionResponse>(`/approvals/${approvalId}/decision`, {
      method: 'POST',
      body,
      scope,
    });
  },

  getPrimarySession() {
    return request<ChatSession>('/chat/primary');
  },

  listSessions() {
    return request<ChatSession[]>('/chat/sessions');
  },

  createSession(title, scope) {
    return request<ChatSession>('/chat/sessions', {
      method: 'POST',
      body: { title: title ?? null },
      scope,
    });
  },

  listMessages(sessionId, opts) {
    return request<ChatMessage[]>(`/chat/sessions/${sessionId}/messages`, {
      query: {
        limit: opts?.limit,
        before_id: opts?.beforeId,
        include_run_data: opts?.includeRunData ? true : undefined,
      },
    });
  },

  sendMessage(sessionId, content, scope) {
    return request<ChatMessage>(`/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: { content },
      scope,
    });
  },

  health() {
    return request<HealthStatus>('/health');
  },

  getSettings() {
    return request<UserSettings>('/settings');
  },

  updateSettings(body: UserSettingsUpdateRequest, scope: string) {
    return request<UserSettings>('/settings', {
      method: 'PATCH',
      body,
      scope,
    });
  },

  getModelCatalog(opts) {
    return request<import('@/types').ModelCatalogResponse>('/settings/models', {
      query: opts?.refresh ? { refresh: true } : undefined,
    });
  },

  getLimits() {
    return request<SystemLimits>('/settings/limits');
  },

  getQueueStats() {
    return request<QueueStats>('/jobs');
  },

  listJobs(params) {
    return request<JobItem[]>('/jobs/items', { query: params });
  },

  cancelJob(jobId, scope) {
    return request<JobItem>(`/jobs/${jobId}/cancel`, {
      method: 'POST',
      scope,
    });
  },

  listConnectors() {
    return request<ConnectorAccount[]>('/connectors/accounts');
  },

  syncConnector(accountId, scope) {
    return request<SyncTrigger>(`/connectors/accounts/${accountId}/sync`, {
      method: 'POST',
      scope,
    });
  },

  authorizeGoogleConnector(connectorId = 'gmail') {
    return request<{ authorization_url: string }>('/connectors/google/authorize', {
      query: { connector_id: connectorId },
    });
  },

  deleteConnectorAccount(accountId, scope) {
    return request<void>(`/connectors/accounts/${accountId}`, {
      method: 'DELETE',
      scope,
    });
  },

  listSkills() {
    return request<SkillResponse[]>('/skills');
  },

  installSkill(body: SkillInstallRequest, scope: string) {
    return request<SkillResponse>('/skills/install', {
      method: 'POST',
      body,
      scope,
    });
  },

  enableSkill(skillId, scope) {
    return request<SkillResponse>(`/skills/${skillId}/enable`, {
      method: 'POST',
      scope,
    });
  },

  disableSkill(skillId, scope) {
    return request<SkillResponse>(`/skills/${skillId}/disable`, {
      method: 'POST',
      scope,
    });
  },

  listMCPServers() {
    return request<MCPServerResponse[]>('/connectors/mcp-servers');
  },

  registerMCPServer(body: RegisterMCPServerRequest, scope: string) {
    return request<MCPDiscoveryResponse>('/connectors/mcp-servers', {
      method: 'POST',
      body,
      scope,
    });
  },

  unregisterMCPServer(name, scope) {
    return request<void>(`/connectors/mcp-servers/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      scope,
    });
  },

  listMCPServerTools(name) {
    return request<MCPToolResponse[]>(
      `/connectors/mcp-servers/${encodeURIComponent(name)}/tools`,
    );
  },

  updateMCPToolLevel(serverName, toolName, body: UpdateMCPToolLevelRequest, scope: string) {
    return request<MCPToolResponse>(
      `/connectors/mcp-servers/${encodeURIComponent(serverName)}/tools/${encodeURIComponent(toolName)}`,
      {
        method: 'PATCH',
        body,
        scope,
      },
    );
  },

  refreshMCPServer(name, scope) {
    return request<MCPDiscoveryResponse>(
      `/connectors/mcp-servers/${encodeURIComponent(name)}/refresh`,
      {
        method: 'POST',
        scope,
      },
    );
  },

  listVaultSecrets() {
    return request<VaultSecretDTO[]>('/settings/vault');
  },

  setVaultSecret(body: SetVaultSecretRequest, scope: string) {
    return request<{ ok: boolean; key: string }>('/settings/vault', {
      method: 'POST',
      body,
      scope,
    });
  },

  deleteVaultSecret(key: string, scope: string) {
    return request<void>(`/settings/vault/${encodeURIComponent(key)}`, {
      method: 'DELETE',
      scope,
    });
  },

  testVaultSecret(body: SetVaultSecretRequest, scope: string) {
    return request<VaultValidationResult>('/settings/vault/test', {
      method: 'POST',
      body,
      scope,
    });
  },

  validateVaultSecret(key: string, scope: string) {
    return request<VaultValidationResult>(
      `/settings/vault/${encodeURIComponent(key)}/validate`,
      { method: 'POST', scope },
    );
  },

  getPersonalization() {
    return request<PersonalizationResponse>('/memory/personalization');
  },

  updatePersonalization(body: PersonalizationUpdateRequest, scope: string) {
    return request<PersonalizationResponse>('/memory/personalization', {
      method: 'PUT',
      body,
      scope,
    });
  },

  listMemoryChunks(params) {
    return request<MemoryChunkListResponse>('/memory/chunks', {
      query: {
        limit: params?.limit ?? 50,
        offset: params?.offset ?? 0,
        include_excluded: params?.include_excluded ?? true,
      },
    });
  },

  searchMemory(query: string, topN = 10) {
    return request<MemorySearchResponse>('/memory/search', {
      query: { q: query, top_n: topN },
    });
  },

  excludeMemoryChunk(chunkId: string, excluded: boolean, scope: string) {
    return request<{ excluded: boolean }>(`/memory/chunks/${chunkId}/exclude`, {
      method: 'PATCH',
      body: { excluded },
      scope,
    });
  },

  deleteMemoryChunk(chunkId: string, scope: string) {
    return request<void>(`/memory/chunks/${chunkId}`, {
      method: 'DELETE',
      scope,
    });
  },

  listProjects() {
    return request<Project[]>('/projects');
  },

  createProject(body: ProjectCreateRequest, scope: string) {
    return request<Project>('/projects', {
      method: 'POST',
      body,
      scope,
    });
  },

  getProject(projectId: string) {
    return request<ProjectDetail>(`/projects/${projectId}`);
  },

  updateProject(projectId: string, body: ProjectUpdateRequest, scope: string) {
    return request<Project>(`/projects/${projectId}`, {
      method: 'PATCH',
      body,
      scope,
    });
  },

  async uploadProjectFiles(projectId: string, files: File[]) {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    const headers: Record<string, string> = { Accept: 'application/json' };
    const effectiveToken = getEffectiveBearerToken();
    if (effectiveToken) headers['Authorization'] = `Bearer ${effectiveToken}`;

    let response: Response;
    try {
      response = await fetch(buildUrl(`/projects/${projectId}/files`), {
        method: 'POST',
        headers,
        body: formData,
      });
    } catch (error) {
      throw new NetworkError(error instanceof Error ? error.message : 'Network request failed');
    }

    const text = await response.text();
    const payload = text ? parseJson(text) : null;
    if (!response.ok) {
      const envelope =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      if (response.status === 401) {
        notifyAuthFailure();
        throw new AuthError(401, envelope as never);
      }
      throw new ApiError(response.status, envelope as never);
    }
    return payload as ProjectFile[];
  },

  deleteProject(projectId: string, scope: string) {
    return request<void>(`/projects/${projectId}`, {
      method: 'DELETE',
      scope,
    });
  },

  listTasks(params) {
    return request<TaskItem[]>('/tasks', {
      query: {
        assignee: params?.assignee,
        status: params?.status,
      },
    });
  },

  getToday() {
    return request<TodayResponse>('/tasks/today');
  },

  createTask(body: TaskCreateRequest, scope: string) {
    return request<TaskItem>('/tasks', {
      method: 'POST',
      body,
      scope,
    });
  },

  updateTask(taskId: string, body: TaskUpdateRequest, scope: string) {
    return request<TaskItem>(`/tasks/${taskId}`, {
      method: 'PATCH',
      body,
      scope,
    });
  },

  deleteTask(taskId: string, scope: string) {
    return request<void>(`/tasks/${taskId}`, {
      method: 'DELETE',
      scope,
    });
  },

  runTaskNow(taskId: string, scope: string) {
    return request<TaskItem>(`/tasks/${taskId}/run-now`, {
      method: 'POST',
      scope,
    });
  },

  sendTaskToChat(taskId: string, scope: string) {
    return request<TaskSendToChatResponse>(`/tasks/${taskId}/send-to-chat`, {
      method: 'POST',
      scope,
    });
  },

  listTaskRecommendations(params) {
    return request<TaskRecommendation[]>('/tasks/recommendations', {
      query: { status: params?.status },
    });
  },

  runTaskRecommender(force = false) {
    return request<RecommenderRunResponse>('/tasks/recommendations/run', {
      method: 'POST',
      query: force ? { force: true } : undefined,
    });
  },

  acceptTaskRecommendation(
    recId: string,
    scope: string,
    body?: AcceptRecommendationRequest,
  ) {
    return request<TaskItem>(`/tasks/recommendations/${recId}/accept`, {
      method: 'POST',
      body: body ?? {},
      scope,
    });
  },

  dismissTaskRecommendation(recId: string, scope: string) {
    return request<TaskRecommendation>(`/tasks/recommendations/${recId}/dismiss`, {
      method: 'POST',
      scope,
    });
  },

  listErrata(params) {
    return request<ErrataEntry[]>('/errata', {
      query: {
        unresolved_only: params?.unresolved_only,
        days: params?.days,
      },
    });
  },

  createErrata(body: ErrataCreateRequest, scope: string) {
    return request<ErrataEntry>('/errata', {
      method: 'POST',
      body,
      scope,
    });
  },

  resolveErrata(errataId: string, scope: string) {
    return request<ErrataEntry>(`/errata/${errataId}/resolve`, {
      method: 'POST',
      scope,
    });
  },
};


/**
 * Selected at build time. Never at runtime: a user who loses their token must see an error,
 * not fabricated cards that make the assistant look like it is working.
 */
export const api: VigilApi = IS_MOCK ? mockApi : liveApi;
