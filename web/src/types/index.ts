/**
 * Wire types for the Vigil API.
 *
 * These mirror `backend/src/modules/<module>/data.py` exactly. Do not add fields the backend
 * does not emit, and do not rename fields to something tidier. `session_id` stays `session_id`.
 */

export type Urgency = 'critical' | 'high' | 'medium' | 'low';

export type CardStatus =
  | 'new'
  | 'seen'
  | 'in_progress'
  | 'awaiting_approval'
  | 'done'
  | 'dismissed'
  | 'expired';

export interface CardAction {
  id: string;
  label: string;
  action_type: string;
  payload: Record<string, unknown>;
  verb?: string | null;
}

export interface Card {
  id: string;
  user_id: string;
  item_id: string | null;
  thread_id: string | null;
  type: string;
  urgency: Urgency;
  title: string;
  summary: string | null;
  due_at: string | null;
  status: CardStatus;
  actions: CardAction[];
  feedback: string | null;
  created_at: string;
  updated_at: string;
  proactivity_tag?: string | null;
  verb?: string | null;
}

export interface CardListResponse {
  items: Card[];
  total: number;
  limit: number;
  offset: number;
}

/** Request body of POST /cards/{id}/feedback. The backend schema accepts `note`, but
 *  cards/router.py currently records only the feedback string, so the UI does not send
 *  `note` until the router consumes it. */
export interface CardFeedbackRequest {
  feedback: 'useful' | 'not_useful' | 'dismissed' | 'spam';
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'stale';

export interface Approval {
  id: string;
  run_id: string;
  tool_call_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  status: ApprovalStatus;
  decided_at: string | null;
  decision_note: string | null;
}

export interface ApprovalDecisionRequest {
  decision: 'approved' | 'rejected';
  decision_note?: string | null;
  answers?: Record<string, unknown> | null;
  updated_arguments?: Record<string, unknown> | null;
}

export interface ApprovalDecisionResponse {
  approval_id: string;
  status: string;
  run_id: string;
  resumed: boolean;
}

export interface ChatSession {
  session_id: string;
  user_id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  message_count: number;
  kind?: string;
  rolling_summary?: string | null;
  compacted_through_message_id?: string | null;
  compacted_through_at?: string | null;
}

export interface ChatMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant' | 'system' | string;
  content: string;
  created_at: string;
  run_id?: string | null;
  run_steps?: RunStep[] | null;
  run_artifacts?: Artifact[] | null;
}

export interface RunAttachmentItem {
  name: string;
  workspace_path: string;
  host_path?: string | null;
  content_type: string;
  size_bytes: number;
  sha256?: string | null;
  preview?: string | null;
  /** Client-only blob URL retained for instant preview/viewing right after send. */
  local_preview_url?: string | null;
}

export interface RunUploadResponse {
  files: RunAttachmentItem[];
}

/** A message rendered in the stream, including optimistic and streaming-local entries.
 *  The local states are produced by `queries/chat.ts` and rendered by `MessageItem`. */
export interface StreamMessage extends ChatMessage {
  local_state?: 'sending' | 'failed' | 'streaming';
  failure_reason?: string;
  failure_class?: FailureClass;
  idempotency_scope?: string;
  attachments?: RunAttachmentItem[];
}

export type FailureClass = 'network' | 'rejected' | 'replayed';

export type RunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'awaiting_background_job'
  | 'paused_by_user'
  | 'completed'
  | 'failed';

/** Body of POST /runs. `config_id` is required by the backend, there is no server default. */
export interface RunCreateRequest {
  config_id: string;
  card_id?: string | null;
  initial_prompt?: string | null;
  /** Chat session that owns the run; the session receives a memory index job on completion. */
  session_id?: string | null;
  /** Optional scoped project workspace attached to this run. */
  project_id?: string | null;
  /** Optional uploaded file attachments staged in /workspace for this run. */
  attachments?: RunAttachmentItem[];
}

export interface Project {
  id: string;
  user_id: string;
  name: string;
  slug: string;
  description: string | null;
  workspace_path: string;
  instructions: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectCreateRequest {
  name: string;
  description?: string | null;
  instructions?: string | null;
}

export interface ProjectUpdateRequest {
  name?: string | null;
  description?: string | null;
  instructions?: string | null;
}

export interface ProjectFile {
  path: string;
  size_bytes: number;
  updated_at: string;
}

export interface ProjectDetail extends Project {
  files: ProjectFile[];
}

/** Response of GET /runs/configs/default, the server-side default agent configuration,
 *  without the system prompt text. */
export interface AgentConfigResponse {
  id: string;
  name: string;
  model: string;
  tools: string[];
  skills: string[];
  memory_scopes: string[];
  limits: Record<string, unknown>;
}

/** Wire shape of one transcript row of GET /runs/{id}/messages. */
export interface RunMessageResponse {
  id: string;
  run_id: string | null;
  role: 'user' | 'assistant' | 'system' | 'tool' | string;
  content: string | null;
  created_at: string;
}

export interface Run {
  id: string;
  config_id: string;
  card_id: string | null;
  project_id?: string | null;
  parent_run_id: string | null;
  depth: number;
  status: RunStatus;
  started_at: string;
  ended_at: string | null;
  cancel_requested_at?: string | null;
  token_usage: Record<string, number>;
  /** Total run cost in integer micros, the backend's source of truth. */
  cost_micros: number;
  /** The same cost in major units, for display only. */
  cost_usd: number;
}

export interface RunCancelResponse {
  run_id: string;
  status: string;
  cancelled_at: string;
}

export type SteeringPriority = 'next_step' | 'urgent';

export interface RunSteerRequest {
  instruction: string;
  priority?: SteeringPriority;
}

export interface RunSteerResponse {
  id: string;
  run_id: string;
  source: 'user' | 'parent_agent';
  priority: SteeringPriority;
  instruction: string;
  created_at: string;
}

export type SubagentRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface SubagentDocumentRef {
  name: string;
  path?: string | null;
  artifact_id?: string | null;
  kind?: string | null;
  relation: 'generated' | 'referenced';
}

export interface SubagentRun {
  id: string;
  run_id: string;
  parent_run_id: string;
  session_id: string | null;
  role: string;
  task_prompt: string | null;
  reasoning_effort: ReasoningEffortChoice | null;
  status: SubagentRunStatus;
  full_output: string | null;
  compressed_summary: string | null;
  error: string | null;
  step_count: number;
  token_usage: Record<string, number>;
  cost_micros: number;
  cost_usd: number;
  documents?: SubagentDocumentRef[];
  viewed_at: string | null;
  injected_at: string | null;
  created_at: string;
  completed_at: string | null;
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
  last_run_id: string | null;
  last_run_status: string | null;
  last_run_at: string | null;
}

export type RunStepType =
  | 'thought'
  | 'tool_call'
  | 'tool_result'
  | 'message_delta'
  | 'approval_required'
  | 'steering_applied'
  | 'turn_interrupted'
  | 'run_paused'
  | 'run_resumed'
  | 'subagent.completed'
  | 'run_completed'
  | 'run_failed'
  | 'compaction';

export interface RunStep {
  id: string;
  run_id: string;
  step_number: number;
  event_type: RunStepType;
  payload: Record<string, unknown>;
  created_at: string;
}

/** Response shape of GET /artifacts/run/{run_id} and GET /artifacts/{id}. */
export interface Artifact {
  id: string;
  run_id: string;
  kind: string;
  path: string;
  size_bytes: number;
  preview: string | null;
  created_at: string;
}

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'unhealthy';
  version: string;
  database: 'connected' | 'disabled' | 'error';
  timestamp: string;
  details: Record<string, unknown> | null;
}

export interface AuthMe {
  device_id: string;
  device_name: string;
  user_id: string;
  user_display_name: string;
  created_at: string;
  last_seen_at: string;
}

export interface PairingResponse {
  device_token: string;
  device_id: string;
  device_name: string;
  user_id: string;
}

export interface SessionUser {
  id: string | null;
  email: string | null;
}

export interface SessionResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user: SessionUser;
}

export interface SignupResponse {
  confirmation_required: boolean;
  session: SessionResponse | null;
}

export type BrowserDriverChoice = 'auto' | 'cdp' | 'firecrawl' | 'mcp' | 'disabled';

export type ReasoningEffortChoice = 'low' | 'medium' | 'high';

export interface UserSettings {
  user_id: string;
  spending_cap_usd_monthly: number;
  polling_interval_seconds: number;
  approval_defaults: Record<string, string>;
  preferred_model_tier: string;
  default_browser_driver?: BrowserDriverChoice;
  disabled_browser_drivers?: string[];
  sandbox_internet_enabled?: boolean;
  main_agent_max_iterations?: number;
  subagent_max_iterations?: number;
  background_task_ttl_seconds?: number;
  subagent_ttl_seconds?: number;
  main_agent_reasoning_effort?: ReasoningEffortChoice;
  subagent_reasoning_effort?: ReasoningEffortChoice;
  preferred_model_provider?: string;
  preferred_model_id?: string;
  recommender_enabled?: boolean;
  recommender_model?: string;
  recommender_effort?: ReasoningEffortChoice;
  blocker_escalation_mode?: 'dry-run' | 'live';
}

export interface CatalogModelItem {
  id: string;
  display_name: string;
  tier: string;
  vision: boolean;
  free: boolean;
  context_window: number | null;
  prompt_micros_per_mtok: number | null;
  completion_micros_per_mtok: number | null;
  notes: string;
  source: string;
}

export interface ProviderCatalogItem {
  slug: string;
  display_name: string;
  default_base_url: string;
  vault_key: string;
  key_aliases: string[];
  hint: string;
  supports_public_access: boolean;
  has_key: boolean;
  key_source: string;
  default_model_id: string;
  models: CatalogModelItem[];
}

export interface ModelCatalogResponse {
  active_provider: string;
  active_model_id: string;
  providers: ProviderCatalogItem[];
  seeded_from_db: boolean;
}

export interface ConnectorAccount {
  id: string;
  user_id: string;
  connector_id: string;
  account_label: string;
  scopes: string[];
  status: 'active' | 'needs_reauth' | 'error' | 'disabled' | string;
  enabled_tools: string[];
}

export interface SyncTrigger {
  account_id: string;
  job_id: string;
  status: string;
}

export interface SystemLimits {
  max_steps_per_run: number;
  max_cost_usd_per_run: number;
  run_timeout_seconds: number;
  docker_memory_limit: string;
}

export interface QueueStats {
  pending: number;
  locked: number;
  completed: number;
  failed: number;
  total: number;
}

export interface JobItem {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  run_at: string;
  attempts: number;
  max_attempts: number;
  status: 'pending' | 'locked' | 'completed' | 'failed';
  locked_by: string | null;
  locked_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  priority: number;
  heartbeat_at: string | null;
  ttl_seconds: number | null;
  expires_at: string | null;
}

export type Theme = 'light' | 'dark';

/* -------------------------------------------------------------------------------------------
   Skills. Mirrors backend/src/modules/skills/data.py. Toggle rides on the dedicated
   `POST /skills/{id}/enable` and `POST /skills/{id}/disable` routes, which take no body,
   so there is no SkillToggleRequest type to mirror.
   ------------------------------------------------------------------------------------------- */

export interface SkillResponse {
  id: string;
  name: string;
  description: string;
  version: string;
  /** The backend emits 'git' and 'builtin' today; kept as a widening union for future sources. */
  source: 'git' | 'builtin' | string;
  commit: string | null;
  enabled: boolean;
  storage_path: string;
  created_at: string;
  updated_at: string;
}

export interface SkillInstallRequest {
  repo_url: string;
  commit: string;
}

/* -------------------------------------------------------------------------------------------
   MCP servers. Mirrors the BaseModel declarations inside backend/src/modules/connectors/router.py.
   Registration is async: POST returns 202 with a discovery job id, never the server row.
   ------------------------------------------------------------------------------------------- */

export interface RegisterMCPServerRequest {
  name: string;
  transport: 'stdio' | 'sse';
  command?: string | null;
  url?: string | null;
}

export interface MCPServerResponse {
  id: string;
  name: string;
  transport: string;
  command: string | null;
  url: string | null;
  enabled: boolean;
  created_at: string;
}

export interface MCPDiscoveryResponse {
  server_name: string;
  job_id: string;
  status: string;
}

export interface MCPToolResponse {
  server_name: string;
  name: string;
  description: string;
  level: 'read' | 'local' | 'external' | string;
  input_schema: Record<string, unknown>;
}

export interface UpdateMCPToolLevelRequest {
  level: 'read' | 'local' | 'external';
}

/* -------------------------------------------------------------------------------------------
   Settings mutations and the settings-page audit view.
   ------------------------------------------------------------------------------------------- */

export interface UserSettingsUpdateRequest {
  spending_cap_usd_monthly?: number;
  polling_interval_seconds?: number;
  approval_defaults?: Record<string, string>;
  preferred_model_tier?: string;
  default_browser_driver?: BrowserDriverChoice;
  disabled_browser_drivers?: string[];
  sandbox_internet_enabled?: boolean;
  main_agent_max_iterations?: number;
  subagent_max_iterations?: number;
  background_task_ttl_seconds?: number;
  subagent_ttl_seconds?: number;
  main_agent_reasoning_effort?: ReasoningEffortChoice;
  subagent_reasoning_effort?: ReasoningEffortChoice;
  preferred_model_provider?: string;
  preferred_model_id?: string;
  recommender_enabled?: boolean;
  recommender_model?: string;
  recommender_effort?: ReasoningEffortChoice;
  blocker_escalation_mode?: 'dry-run' | 'live';
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  subject: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface VaultSecretDTO {
  key_name: string;
  masked_value: string;
  created_at: string;
  updated_at: string;
}

export interface SetVaultSecretRequest {
  key: string;
  value: string;
}

/** Result of a provider check. A rejected key is a 200 report, not an error response. */
export interface VaultValidationResult {
  key_name: string;
  provider: string;
  valid: boolean;
  status_code: number | null;
  message: string;
}

export interface PersonalizationUsage {
  current: number;
  limit: number;
}

export interface PersonalizationPresetItem {
  id: string;
  name: string;
  description: string;
  content: string;
}

export interface PersonalizationResponse {
  display_name: string;
  soul_md: string;
  soul_usage: PersonalizationUsage;
  user_md: string;
  user_entries: string[];
  user_usage: PersonalizationUsage;
  memory_md: string;
  memory_entries: string[];
  memory_usage: PersonalizationUsage;
  presets: PersonalizationPresetItem[];
}

export interface PersonalizationUpdateRequest {
  display_name?: string | null;
  soul_md?: string | null;
  reset_soul?: boolean;
  user_md?: string | null;
  user_entries?: string[] | null;
  memory_md?: string | null;
  memory_entries?: string[] | null;
}

export interface MemoryChunk {
  id: string;
  user_id: string;
  scope: string;
  content: string;
  summary: string | null;
  source_message_ids: string[];
  embedding_model: string;
  excluded: boolean;
  created_at: string;
}

export interface MemoryChunkListResponse {
  items: MemoryChunk[];
  total: number;
  limit: number;
  offset: number;
}

export interface MemorySearchResultItem {
  id: string;
  content: string;
  summary: string | null;
  similarity: number;
  age_days: number;
  final_score: number;
}

export interface MemorySearchResponse {
  results: MemorySearchResultItem[];
  query: string;
  path: string | null;
}


/* -------------------------------------------------------------------------------------------
   Server-sent events. The transport is fetch plus a body reader, never EventSource, because
   EventSource cannot send the Authorization header the backend requires.
   ------------------------------------------------------------------------------------------- */

export interface SseEvent {
  type: string;
  data: string;
  id?: string;
}

/**
 * The `data` JSON payload of one run-event frame, from runs/stream.py: the SSE `id` is the
 * step number, `event` is the event_type, and `data` carries this shape.
 */
export interface RunStepEvent {
  run_id: string;
  step_number: number;
  event_type: RunStepType;
  payload: Record<string, unknown>;
  created_at: string;
}

export type StreamState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/* -------------------------------------------------------------------------------------------
   Dashboard widgets. Shapes mirror backend/src/modules/widgets/data.py caps.
   ------------------------------------------------------------------------------------------- */

export type WidgetType = 'a2ui_surface';

export interface Widget {
  id: string;
  user_id: string;
  title: string;
  widget_type: string;
  data_payload: Record<string, unknown>;
  refresh_config: Record<string, unknown> | null;
  refresh_interval_minutes: number | null;
  next_refresh_at: string | null;
  version: number;
  updated_at: string;
}

/** The `data` JSON payload of one widget_updated frame from widgets/stream.py. */
export interface WidgetUpdatedEvent {
  id: string;
  version: number;
  data_payload: Record<string, unknown>;
  updated_at: string;
}

export interface ApiErrorEnvelope {
  code: string;
  message: string;
  request_id: string;
  details: unknown;
}

/* -------------------------------------------------------------------------------------------
   Persistent Tasks & Honest Today View (LifeOS PR 1)
   ------------------------------------------------------------------------------------------- */

export type TaskAssignee = 'user' | 'vigil';
export type TaskStatus =
  | 'pending'
  | 'in_progress'
  | 'awaiting_approval'
  | 'completed'
  | 'paused'
  | 'failed';
export type TaskApprovalPolicy = 'require_approval' | 'pre_approved' | 'none';
export type ProbeStatus = 'ok' | 'unconfigured' | 'error';

export interface TaskItem {
  id: string;
  user_id: string;
  assignee: TaskAssignee;
  title: string;
  notes: string | null;
  status: TaskStatus;
  due_at: string | null;
  scheduled_at: string | null;
  recurrence_rule: string | null;
  instruction: string | null;
  done_criteria: string | null;
  approval_policy: TaskApprovalPolicy;
  last_run_id: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskCreateRequest {
  title: string;
  assignee?: TaskAssignee;
  notes?: string | null;
  status?: TaskStatus;
  due_at?: string | null;
  scheduled_at?: string | null;
  recurrence_rule?: string | null;
  instruction?: string | null;
  done_criteria?: string | null;
  approval_policy?: TaskApprovalPolicy;
}

export interface TaskUpdateRequest {
  title?: string | null;
  notes?: string | null;
  assignee?: TaskAssignee | null;
  status?: TaskStatus | null;
  due_at?: string | null;
  scheduled_at?: string | null;
  recurrence_rule?: string | null;
  instruction?: string | null;
  done_criteria?: string | null;
  approval_policy?: TaskApprovalPolicy | null;
}

export interface ProbeState {
  status: ProbeStatus;
  items: Record<string, unknown>[];
  meta: Record<string, unknown>;
  error: string | null;
}

export interface TodayResponse {
  generated_at: string;
  for_you: ProbeState;
  for_vigil: ProbeState;
  blockers: ProbeState;
  recommended_move: Record<string, unknown> | null;
  recommended_move_status: ProbeStatus;
}

export interface TaskRecommendation {
  id: string;
  user_id: string;
  assignee: TaskAssignee;
  title: string;
  rationale: string;
  evidence_quote: string;
  source_kind: string;
  proposed_instruction: string | null;
  proposed_recurrence_rule: string | null;
  proposed_due_at: string | null;
  status: 'pending' | 'accepted' | 'dismissed';
  accepted_task_id: string | null;
  cost_micros: number;
  created_at: string;
  decided_at: string | null;
  expires_at: string | null;
}

export interface RecommenderRunResponse {
  generated_count: number;
  skipped_unchanged: boolean;
  disabled: boolean;
  input_hash: string;
  cost_micros: number;
  model_used: string;
  recommendations: TaskRecommendation[];
}

export interface AcceptRecommendationRequest {
  assignee?: TaskAssignee | null;
  run_now?: boolean;
}

export interface TaskSendToChatResponse {
  session_id: string;
  message_id: string;
  run_id: string | null;
  summary: string;
}

export type ErrataSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface ErrataEntry {
  id: string;
  user_id: string;
  run_id: string | null;
  card_id: string | null;
  subsystem: string;
  verbatim_text: string;
  severity: ErrataSeverity;
  resolved_at: string | null;
  created_at: string;
}

export interface ErrataCreateRequest {
  verbatim_text: string;
  subsystem?: string;
  severity?: ErrataSeverity;
  run_id?: string | null;
  card_id?: string | null;
}
