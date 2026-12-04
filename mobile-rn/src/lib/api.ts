/**
 * Typed VIGIL API client for mobile-rn.
 *
 * Base URL comes from a persisted setting and defaults to the live
 * deployment. The bearer token is injected per request from the session
 * store (registered via `setTokenProvider` to avoid import cycles).
 * No tokens are hardcoded here.
 */

export const DEFAULT_BASE_URL =
  'https://nasirdaud2015--vigil-vigil-api.us-east.modal.run/api/v1';

const BASE_URL_KEY = 'vigil-base-url';

let baseUrlOverride: string | null = null;
let tokenProvider: (() => string | null) | null = null;
let authFailureHandler: (() => void) | null = null;
let authFailureFired = false;

function readPersistedBaseUrl(): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(BASE_URL_KEY);
    }
  } catch {
    // Storage unavailable (native without web shim): in-memory only.
  }
  return null;
}

function persistBaseUrl(value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BASE_URL_KEY, value);
    }
  } catch {
    // Best effort only.
  }
}

export function getBaseUrl(): string {
  if (baseUrlOverride) return baseUrlOverride;
  return readPersistedBaseUrl() ?? DEFAULT_BASE_URL;
}

export function setBaseUrl(url: string): void {
  baseUrlOverride = url;
  persistBaseUrl(url);
}

/** Session store registers how to read the active bearer token. */
export function setTokenProvider(provider: (() => string | null) | null): void {
  tokenProvider = provider;
}

/** Fired exactly once per token when any call answers 401. */
export function setAuthFailureHandler(handler: (() => void) | null): void {
  authFailureHandler = handler;
  authFailureFired = false;
}

/** Reset the one-shot auth failure latch after establishing a fresh session. */
export function resetAuthFailureFlag(): void {
  authFailureFired = false;
}

function notifyAuthFailure(): void {
  if (authFailureFired) return;
  authFailureFired = true;
  authFailureHandler?.();
}

/** Typed error carrying the backend `{code, message, request_id}` shape. */
export class ApiError extends Error {
  readonly code: string;
  readonly requestId: string;
  readonly status: number;

  constructor(status: number, body: { code?: unknown; message?: unknown; request_id?: unknown } | null) {
    const message =
      body && typeof body.message === 'string' && body.message
        ? body.message
        : `Request failed with status ${status}`;
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = body && typeof body.code === 'string' && body.code ? body.code : 'UNKNOWN_ERROR';
    this.requestId =
      body && typeof body.request_id === 'string' ? body.request_id : '';
  }
}

export function isAuthError(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.status === 401 || error.code === 'INVALID_TOKEN');
}

/* ---------------------------------- types --------------------------------- */

export interface PairingResponse {
  device_token: string;
  device_id: string;
  device_name: string;
  user_id: string;
}

export interface AuthMeResponse {
  device_id: string;
  device_name: string;
  user_id: string;
  user_display_name: string;
  created_at: string;
  last_seen_at: string;
}

/** Supabase email session pair (contract §1: login / refresh / signup). */
export interface SessionResponse {
  access_token: string;
  /** Coerced to "" when Supabase omits it — treat empty as re-login, not rotation. */
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user: { id: string | null; email: string | null };
}

export interface SignupResponse {
  confirmation_required: boolean;
  session: SessionResponse | null;
}

export interface CardAction {
  id: string;
  label: string;
  action_type: string;
  verb?: string | null;
}

export interface Card {
  id: string;
  type: string;
  urgency: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  summary?: string | null;
  status: 'new' | 'seen' | 'in_progress' | 'awaiting_approval' | 'done' | 'dismissed' | 'expired';
  verb?: string | null;
  actions: CardAction[];
  due_at?: string | null;
  created_at: string;
}

export interface CardListResponse {
  items: Card[];
  total: number;
  limit: number;
  offset: number;
}

export interface UserSettings {
  user_id: string;
  spending_cap_usd_monthly: number;
  preferred_model_tier: string;
  default_browser_driver: string;
  sandbox_internet_enabled: boolean;
  main_agent_max_iterations: number;
  subagent_max_iterations: number;
  background_task_ttl_seconds: number;
  subagent_ttl_seconds: number;
  preferred_model_provider: string;
  preferred_model_id: string;
}

export interface SystemLimits {
  max_steps_per_run: number;
  max_cost_usd_per_run: number;
  run_timeout_seconds: number;
  docker_memory_limit: string;
}

export interface ModelCatalogProvider {
  slug: string;
  has_key?: boolean;
  supports_public_access?: boolean;
}

export interface ModelCatalogResponse {
  active_provider: string;
  providers: ModelCatalogProvider[];
}

export interface McpServer {
  name: string;
  enabled: boolean;
}

export interface MemoryChunkListResponse {
  items: unknown[];
  total: number;
  limit: number;
  offset: number;
}

export interface TodayBucketItem {
  id: string;
  status: string;
}

export interface TodayBucket {
  items: TodayBucketItem[];
  meta?: { calendar_status?: string } | null;
}

export interface TodayResponse {
  generated_at: string;
  for_you: TodayBucket;
  for_vigil: TodayBucket;
  blockers: TodayBucket;
  recommended_move?: Record<string, unknown> | null;
  recommended_move_status?: string | null;
}

export interface MonthlySpendResponse {
  spent_usd_monthly: number;
  monthly_cap_usd: number;
  per_run_cap_usd: number;
  month_start: string;
}

export interface ContextUsageResponse {
  session_id: string;
  model: string;
  context_limit_tokens: number;
  compaction_threshold_tokens: number;
  estimated_tokens: number;
  system_prompt_tokens: number;
  tool_schemas_tokens: number;
  tool_count: number;
  history_tokens: number;
  rolling_summary_tokens: number;
  uncompacted_turns: number;
  last_provider_prompt_tokens: number | null;
}

/* -------------------------------- plumbing -------------------------------- */

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

function buildUrl(path: string, query?: Record<string, string | number | boolean | undefined>): string {
  const url = `${getBaseUrl()}${path}`;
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

export async function apiRequest<T>(
  path: string,
  init: {
    method?: Method;
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined>;
    signal?: AbortSignal;
    /**
     * Abort the request after this many ms. A timeout surfaces as a plain
     * `Error` (never `ApiError`) so callers treat it as transient — it must
     * never clear a stored session or fire the auth-failure handler.
     */
    timeoutMs?: number;
    /** Skip firing the global 401/403 auth failure handler (used during boot/refresh). */
    skipAuthFailure?: boolean;
    /** Omit the Authorization bearer header (used for login/signup/refresh). */
    skipAuthHeader?: boolean;
  } = {},
): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = init.skipAuthHeader ? null : (tokenProvider?.() ?? null);
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const timeoutMs = init.timeoutMs;
  let signal: AbortSignal | undefined = init.signal;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (timeoutMs !== undefined && timeoutMs > 0) {
    const controller = new AbortController();
    const parent = init.signal;
    if (parent) {
      if (parent.aborted) controller.abort();
      else parent.addEventListener('abort', () => controller.abort());
    }
    signal = controller.signal;
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, init.query), {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (timer !== null) clearTimeout(timer);
    if (timedOut) throw new Error(`Request timed out after ${timeoutMs}ms`);
    throw new Error(error instanceof Error ? error.message : 'Network request failed');
  }
  if (timer !== null) clearTimeout(timer);

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const payload = text ? parseJson(text) : null;

  if (!response.ok) {
    const envelope =
      payload && typeof payload === 'object'
        ? (payload as { code?: unknown; message?: unknown; request_id?: unknown })
        : null;
    if ((response.status === 401 || response.status === 403) && !init.skipAuthFailure) {
      notifyAuthFailure();
    }
    throw new ApiError(response.status, envelope);
  }
  return payload as T;
}

/* --------------------------------- calls ---------------------------------- */

export function pairDevice(pairingCode: string, deviceName: string): Promise<PairingResponse> {
  return apiRequest<PairingResponse>('/auth/pair', {
    method: 'POST',
    body: { pairing_code: pairingCode, device_name: deviceName },
  });
}

export function fetchMe(
  timeoutMs?: number,
  options?: { skipAuthFailure?: boolean },
): Promise<AuthMeResponse> {
  return apiRequest<AuthMeResponse>('/auth/me', {
    timeoutMs,
    skipAuthFailure: options?.skipAuthFailure,
  });
}

export function revokeDevice(deviceId: string): Promise<{ device_id: string; revoked: boolean }> {
  return apiRequest('/auth/revoke', {
    method: 'POST',
    body: { device_id: deviceId },
  });
}

export function loginWithEmail(email: string, password: string): Promise<SessionResponse> {
  return apiRequest<SessionResponse>('/auth/login', {
    method: 'POST',
    body: { email, password },
    skipAuthHeader: true,
    skipAuthFailure: true,
  });
}

export function signupWithEmail(email: string, password: string): Promise<SignupResponse> {
  return apiRequest<SignupResponse>('/auth/signup', {
    method: 'POST',
    body: { email, password },
    skipAuthHeader: true,
    skipAuthFailure: true,
  });
}

export function refreshSession(
  refreshToken: string,
  timeoutMs = 15_000,
): Promise<SessionResponse> {
  return apiRequest<SessionResponse>('/auth/refresh', {
    method: 'POST',
    body: { refresh_token: refreshToken },
    timeoutMs,
    skipAuthHeader: true,
    skipAuthFailure: true,
  });
}

export function listCards(limit = 50, offset = 0): Promise<CardListResponse> {
  return apiRequest<CardListResponse>('/cards', { query: { limit, offset } });
}

export function getSettings(): Promise<UserSettings> {
  return apiRequest<UserSettings>('/settings');
}

export function getLimits(): Promise<SystemLimits> {
  return apiRequest<SystemLimits>('/settings/limits');
}

export function getModelCatalog(): Promise<ModelCatalogResponse> {
  return apiRequest<ModelCatalogResponse>('/settings/models');
}

export function listMcpServers(): Promise<McpServer[]> {
  return apiRequest<McpServer[]>('/connectors/mcp-servers');
}

export function listMemoryChunks(limit = 1, offset = 0): Promise<MemoryChunkListResponse> {
  return apiRequest<MemoryChunkListResponse>('/memory/chunks', {
    query: { limit, offset, include_excluded: true },
  });
}

export function getToday(): Promise<TodayResponse> {
  return apiRequest<TodayResponse>('/tasks/today');
}

export function getContextUsage(): Promise<ContextUsageResponse> {
  return apiRequest<ContextUsageResponse>('/runs/context');
}

export function getMonthlySpend(): Promise<MonthlySpendResponse> {
  return apiRequest<MonthlySpendResponse>('/settings/spend');
}

/** Public stream URL for one artifact (caller adds auth headers for expo-image). */
export function artifactStreamUrl(artifactId: string): string {
  return buildUrl(`/artifacts/${encodeURIComponent(artifactId)}/stream`);
}

/** Current bearer headers for native image loading (expo-image `headers`). */
export function getArtifactAuthHeaders(): Record<string, string> {
  const token = tokenProvider?.() ?? null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface RunArtifactRow {
  id: string;
  path: string;
}

export function listRunArtifacts(runId: string): Promise<RunArtifactRow[]> {
  return apiRequest<RunArtifactRow[]>(`/artifacts/run/${encodeURIComponent(runId)}`);
}
