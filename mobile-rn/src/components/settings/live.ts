/**
 * Live Settings data layer — typed wrappers over `apiRequest` backed by
 * TanStack React Query so navigating between Settings pages renders
 * immediately from cache instead of re-fetching on every mount.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { ApiError, apiRequest } from '@/lib/api';
import type { AuthMeResponse } from '@/lib/api';
import { useSessionStore } from '@/store/session';

export type ReasoningEffort = 'low' | 'medium' | 'high';
export type EscalationMode = 'dry-run' | 'live';

export interface LiveUserSettings {
  user_id: string;
  spending_cap_usd_monthly: number;
  polling_interval_seconds: number;
  approval_defaults: Record<string, string>;
  preferred_model_tier: string;
  default_browser_driver: string;
  disabled_browser_drivers: string[];
  sandbox_internet_enabled: boolean;
  main_agent_max_iterations: number;
  subagent_max_iterations: number;
  main_agent_reasoning_effort: ReasoningEffort;
  subagent_reasoning_effort: ReasoningEffort;
  background_task_ttl_seconds: number;
  subagent_ttl_seconds: number;
  preferred_model_provider: string;
  preferred_model_id: string;
  recommender_enabled: boolean;
  recommender_model: string;
  recommender_effort: ReasoningEffort;
  blocker_escalation_mode: EscalationMode;
}

export type SettingsPatch = Partial<
  Pick<
    LiveUserSettings,
    | 'spending_cap_usd_monthly'
    | 'polling_interval_seconds'
    | 'approval_defaults'
    | 'preferred_model_tier'
    | 'default_browser_driver'
    | 'disabled_browser_drivers'
    | 'sandbox_internet_enabled'
    | 'main_agent_max_iterations'
    | 'subagent_max_iterations'
    | 'main_agent_reasoning_effort'
    | 'subagent_reasoning_effort'
    | 'background_task_ttl_seconds'
    | 'subagent_ttl_seconds'
    | 'preferred_model_provider'
    | 'preferred_model_id'
    | 'recommender_enabled'
    | 'recommender_model'
    | 'recommender_effort'
    | 'blocker_escalation_mode'
  >
>;

export interface LiveSystemLimits {
  max_steps_per_run: number;
  max_cost_usd_per_run: number;
  run_timeout_seconds: number;
  docker_memory_limit: string;
}

export interface LiveCatalogModel {
  id: string;
  display_name: string;
  tier?: string;
  vision?: boolean;
  free?: boolean;
}

export interface LiveCatalogProvider {
  slug: string;
  display_name?: string;
  has_key?: boolean;
  key_source?: string;
  supports_public_access?: boolean;
  default_model_id?: string;
  models?: LiveCatalogModel[];
}

export interface LiveModelCatalog {
  active_provider: string;
  active_model_id: string;
  providers: LiveCatalogProvider[];
}

export interface PersonalizationUsage {
  current: number;
  limit: number;
}

export interface LivePersonalization {
  display_name: string;
  soul_md: string;
  soul_usage: PersonalizationUsage;
  user_md: string;
  user_entries: string[];
  user_usage: PersonalizationUsage;
  memory_md: string;
  memory_entries: string[];
  memory_usage: PersonalizationUsage;
}

export interface PersonalizationPatch {
  display_name?: string;
  soul_md?: string;
  reset_soul?: boolean;
  user_md?: string;
  user_entries?: string[];
  memory_md?: string;
  memory_entries?: string[];
}

export interface MemorySearchResultItem {
  id: string;
  content: string;
  score?: number;
  scope?: string;
  source?: string | null;
  created_at?: string;
}

export interface MemorySearchResponse {
  results: MemorySearchResultItem[];
  query: string;
  path?: string | null;
}

export interface LiveSkill {
  id: string;
  name: string;
  description: string;
  version: string;
  source: string;
  enabled: boolean;
}

export interface LiveConnectorAccount {
  id: string;
  connector_id: string;
  account_label: string;
  status: string;
  scopes: string[];
}

export interface LiveMcpServer {
  id?: string;
  name: string;
  transport?: string;
  enabled?: boolean;
}

export interface LiveVaultSecret {
  key_name: string;
  masked_value: string;
}

/* --------------------------------- calls ---------------------------------- */

export function fetchSettings(): Promise<LiveUserSettings> {
  return apiRequest<LiveUserSettings>('/settings');
}

export function patchSettings(patch: SettingsPatch): Promise<LiveUserSettings> {
  return apiRequest<LiveUserSettings>('/settings', { method: 'PATCH', body: patch });
}

export function fetchLimits(): Promise<LiveSystemLimits> {
  return apiRequest<LiveSystemLimits>('/settings/limits');
}

export function fetchModels(refresh: boolean): Promise<LiveModelCatalog> {
  return apiRequest<LiveModelCatalog>('/settings/models', {
    query: refresh ? { refresh: true } : undefined,
  });
}

export function fetchMe(): Promise<AuthMeResponse> {
  return apiRequest<AuthMeResponse>('/auth/me');
}

export function fetchPersonalization(): Promise<LivePersonalization> {
  return apiRequest<LivePersonalization>('/memory/personalization');
}

export function updatePersonalization(patch: PersonalizationPatch): Promise<LivePersonalization> {
  return apiRequest<LivePersonalization>('/memory/personalization', {
    method: 'PUT',
    body: patch,
  });
}

export function fetchChunkTotal(): Promise<number> {
  return apiRequest<{ total: number }>('/memory/chunks', {
    query: { limit: 1, offset: 0, include_excluded: true },
  }).then((res) => res.total);
}

export function searchMemory(query: string, topN = 5): Promise<MemorySearchResponse> {
  return apiRequest<MemorySearchResponse>('/memory/search', {
    query: { q: query, top_n: topN },
  });
}

export function fetchSkills(): Promise<LiveSkill[]> {
  return apiRequest<LiveSkill[]>('/skills');
}

export function setSkillEnabled(skillId: string, enabled: boolean): Promise<LiveSkill> {
  return apiRequest<LiveSkill>(`/skills/${skillId}/${enabled ? 'enable' : 'disable'}`, {
    method: 'POST',
  });
}

export function installSkill(repoUrl: string, commit: string): Promise<LiveSkill> {
  return apiRequest<LiveSkill>('/skills/install', {
    method: 'POST',
    body: { repo_url: repoUrl, commit },
  });
}

export function fetchConnectorAccounts(): Promise<LiveConnectorAccount[]> {
  return apiRequest<LiveConnectorAccount[]>('/connectors/accounts');
}

export function syncConnectorAccount(accountId: string): Promise<unknown> {
  return apiRequest<unknown>(`/connectors/accounts/${accountId}/sync`, { method: 'POST' });
}

export function fetchMcpServers(): Promise<LiveMcpServer[]> {
  return apiRequest<LiveMcpServer[]>('/connectors/mcp-servers');
}

export function fetchVault(): Promise<LiveVaultSecret[]> {
  return apiRequest<LiveVaultSecret[]>('/settings/vault');
}

export function setVaultSecret(key: string, value: string): Promise<unknown> {
  return apiRequest<unknown>('/settings/vault', { method: 'POST', body: { key, value } });
}

export function deleteVaultSecret(key: string): Promise<void> {
  return apiRequest<void>(`/settings/vault/${encodeURIComponent(key)}`, { method: 'DELETE' });
}

export function testVaultSecret(key: string, value: string): Promise<unknown> {
  return apiRequest<unknown>('/settings/vault/test', {
    method: 'POST',
    body: { key, value },
  });
}

/* --------------------------------- hooks ---------------------------------- */

export function toMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message || `Request failed (${error.status})`;
  if (error instanceof Error && error.message) return error.message;
  return 'Request failed. Check your connection and retry.';
}

export type LiveState<T> = {
  status: 'loading' | 'ready' | 'error';
  data: T | null;
  error: string | null;
  reload: () => void;
};

/**
 * React Query-backed live fetch hook. Reuses cached data across Settings
 * navigation so revisiting a section never flashes a loading state.
 */
export function useLive<T>(load: () => Promise<T>, cacheKey: string): LiveState<T> {
  const authed = useSessionStore((s) => s.status === 'authed');
  const queryClient = useQueryClient();
  const queryKey = ['settings-live', cacheKey] as const;

  const query = useQuery<T>({
    queryKey,
    queryFn: load,
    enabled: authed,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  });

  const status: 'loading' | 'ready' | 'error' =
    query.data !== undefined
      ? 'ready'
      : query.isError
        ? 'error'
        : 'loading';

  return {
    status,
    data: query.data ?? null,
    error: query.isError ? toMessage(query.error) : null,
    reload: () => {
      void queryClient.invalidateQueries({ queryKey });
      void query.refetch();
    },
  };
}
