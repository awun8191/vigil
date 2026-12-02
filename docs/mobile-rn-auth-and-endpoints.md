# Mobile RN — Auth & Endpoints Contract

Source of truth: `backend/src/modules/auth/` (`router.py`, `data.py`, `service.py`,
`supabase.py`, `state.py`, `dependencies.py`), `web/src/lib/api.ts`,
`web/src/lib/sse.ts`, `web/src/store/useSession.ts`. Base path is
`API_V1_PREFIX = "/api/v1"`. Deployment runs `AUTH_MODE=supabase` against
Supabase (pooler URL). All paths below are under `/api/v1`.
Every authenticated route requires `Authorization: Bearer <token>`.
Failure envelope everywhere: `{code, message, request_id, details}` plus
`X-Request-ID` header (`backend/src/config/exceptions.py`, `web/src/lib/errors.ts`).

## 1. Auth routes

`build_auth_router` exposes 6 routes (prefix `/auth`).

| Method | Path | Request JSON (types, required) | Response JSON | Errors |
|---|---|---|---|---|
| POST | `/auth/pair` | `pairing_code: string` req (min 6, max 32; issued as `VIG-<16 HEX UPPERCASE>`, e.g. `VIG-789234`), `device_name: string` req (1–100), `push_token: string\|null` opt | 200 `PairingResponse`: `device_token` (`vgt_` + urlsafe, emitted once), `device_id: UUID`, `device_name`, `user_id: UUID` | 401 `INVALID_PAIRING_CODE` (bad/expired/consumed); 422 validation; 429 `RATE_LIMITED` (5 tries / 60 s per client IP) |
| POST | `/auth/login` | `email: string` req (3–320, stripped), `password: string` req (1–200) | 200 `SessionResponse`: `access_token`, `refresh_token`, `expires_in: int`, `token_type` (default `"bearer"`), `user: {id: string\|null, email: string\|null}` | 401 `INVALID_CREDENTIALS` (`"Invalid email or password"`; also `"Could not reach the sign-in service"` when Supabase unreachable); 429 (key `login:<ip>`) |
| POST | `/auth/refresh` | `refresh_token: string` req (min 10) | 200 `SessionResponse` (same shape; new pair) | 401 `INVALID_TOKEN` (`"Session expired, sign in again"`); 429? No limiter on this route |
| POST | `/auth/signup` | same as login (`email`, `password`) | 201 `SignupResponse`: `confirmation_required: bool`, `session: SessionResponse\|null` (null when email confirmation required) | 401 `SIGNUP_FAILED` (message forwarded from Supabase `msg`/`message`, else `"Could not create the account"`; `"Could not reach the sign-up service"` when unreachable); 429 (key `signup:<ip>`) |
| GET | `/auth/me` | none (auth header only) | 200 `AuthMeResponse`: `device_id: UUID`, `device_name: str`, `user_id: UUID`, `user_display_name: str`, `created_at: datetime`, `last_seen_at: datetime` | 401 `MISSING_TOKEN` / `INVALID_TOKEN` |
| POST | `/auth/revoke` | `device_id: UUID` req (auth header required) | 200 `RevokeDeviceResponse`: `device_id: UUID`, `revoked: bool` (default true), `revoked_at: datetime` | 401 when unauthenticated; 422 bad UUID. NOTE: returns `revoked: true` even if the id is unknown (rowcount ignored) |

There is **no server logout / Supabase sign-out endpoint**. Logout = discard
tokens client-side (optionally `POST /auth/revoke` first).

### Refresh mechanics

- `POST /auth/refresh` proxies Supabase `POST <SUPABASE_URL>/auth/v1/token?grant_type=refresh_token`
  with `{refresh_token}` (`SupabaseAuthClient.refresh`). Same for login
  (`grant_type=password`, `{email, password}`) and signup (`POST /auth/v1/signup`).
- Lifetime: `expires_in` seconds comes from Supabase (code defaults missing to
  `3600`). The access token is a Supabase JWT; the refresh token is opaque and
  long-lived. Supabase rotates the refresh token: **every refresh response
  carries a new `refresh_token` — the app must replace the stored pair, never
  reuse the old one.**
- Storage: server keeps nothing per session (stateless JWT verify per request);
  all persistence is client-side (see §3).
- Failed refresh (any non-200) → 401 `INVALID_TOKEN` → return to sign-in.

### `GET /auth/me`: Supabase JWT vs `vgt_` device token

Shape is identical; contents differ:

- `vgt_` token: the paired device row. `device_name` is the `device_name` chosen
  at pair time; `user_id` is the local user the pairing code was minted for
  (startup code → default user `00000000-0000-0000-0000-000000000001`).
- Supabase JWT: the device row is the synthesized `supabase:<sub>` device
  (`device_name = "supabase:<sub>"`, one row per Supabase user, created on first
  sight). `user_id` is the local user row keyed by verified email
  (`display_name` = email local-part). Identities with no email are rejected
  (401 `INVALID_TOKEN`, `"This sign-in method does not provide an email address"`).
- `created_at` = device row creation; `last_seen_at` is bumped on every
  authenticated call.

### Authorization validation (`dependencies.get_current_device`)

- Missing/empty header → 401 `MISSING_TOKEN`.
- `AUTH_MODE=supabase` (production): strip `Bearer `; if token starts with
  `vgt_` (`DEVICE_TOKEN_PREFIX`) → local device-token path (`authenticate_token`:
  SHA-256 `hash_token`, row must exist and `revoked_at is None`) — works in
  either mode. Else → `SupabaseAuthVerifier.verify`: `GET <SUPABASE_URL>/auth/v1/user`
  with `apikey` + `Authorization: Bearer <token>`; non-200/network/bad body →
  401 `INVALID_TOKEN`. Then `resolve_supabase_user` maps to local user/device.
- `AUTH_MODE=device`: `authenticate_token` only, except `Bearer dev`/`dev`
  accepted when `APP_ENV` is `development`/`test`.
- Pairing codes: single-use, TTL `PAIRING_CODE_TTL_SECONDS = 300` s, stored in
  Postgres `pairing_codes` table and consumed under a row lock (`FOR UPDATE`;
  expired rows are deleted and rejected). Survives restarts / multi-container.

## 2. Session model

- The app sends **one** bearer token: the Supabase `access_token` from
  login/refresh (email flow) **or** the `vgt_` device token (pair flow).
  **Both work on every route** in `supabase` mode (prefix routing); in `device`
  mode only `vgt_` (plus `dev` bypass in dev/test).
- Never send both; never put the token in a query string (leaks into logs/`Referer`
  — `sse.ts` uses fetch + `Authorization` header, not `EventSource`).
- Rotation: on each refresh, atomically replace `{access_token, refresh_token}`;
  schedule the next refresh at ~`expires_in - skew` (website has no email flow
  yet, so pick a skew, e.g. 60 s, and document it).
- `401` body: `{code, message, request_id, details}` with `code` in
  `MISSING_TOKEN | INVALID_TOKEN | INVALID_CREDENTIALS | INVALID_PAIRING_CODE` (and
  `SIGNUP_FAILED` on signup). Web maps any 401 to `AuthError` →
  `notifyAuthFailure()` (exactly-once per token) → `expire()`.
- `403` body: same envelope, `code: FORBIDDEN`. The web client does **not** treat
  403 as an auth failure (only 401 fires `notifyAuthFailure`). 403 = keep session,
  show the error.
- Return to sign-in on: any 401 from `request()`/SSE (`AuthError`, `onUnauthorized`);
  stored-token rejection at hydrate; failed `refresh`. Revoking your own current
  device also logs you out. Transient network/5xx (non-`AuthError`) must NOT log out.

## 3. Website parity (`api.ts`, `useSession.ts`, `sse.ts`, `errors.ts`)

The website currently implements **pairing only** — no email/refresh UI — so the
app mirrors its mechanics and adds the Supabase session fields beside them:

- Sign-in: `PairRoute` collects `pairing_code` + `deviceName` → `api.pair()` =
  `POST /auth/pair {pairing_code, device_name}` with idempotency scope `auth:pair`.
  Email flow is new: `POST /auth/login {email, password}` → `SessionResponse`.
- Stores: `setBearerToken(token)` in memory + `writeStoredSession({token, deviceId,
  deviceName})` in IndexedDB (`DB 'vigil'`, store `'auth'`, key `'device'`). Never
  localStorage/query/cookie. App equivalent: in-memory token + platform-secure
  store holding exactly these fields, **plus `refresh_token` and `expires_in`/
  obtained-at for the email flow** (`{access_token, refresh_token, device_id?,
  device_name, user_id?, email?}`).
- Proactive refresh: website has **none** (long-lived `vgt_` needs none). The app
  must add it for the email flow: refresh before `expires_in` elapses; on 401
  from refresh → clear stored session + token → sign-in.
- Failed-request handling (`api.ts request()`): mutating requests carry an
  `Idempotency-Key` (scope string) — backend only *manages* (replay/409/422)
  requests that carry it. 204 → `undefined`. Non-OK non-401 → `ApiError(status,
  envelope)`. 401 → `notifyAuthFailure()` + `AuthError`.
- Hydrate: `IS_MOCK` → fake authed. Else read stored session; none → unauthed.
  `me()` OK → authed. `AuthError` → clear storage, unauthed (Pair gate).
  Other errors → stay authed with stored `{deviceId, deviceName}` and blank user
  fields (fail-soft for restarts/offline).
- `signIn(pairing, me)`: set token, persist, `me()`; on race, re-set token and
  persist, stay authed with pairing ids. `signOut()`: clear storage + token →
  unauthed (mock build stays authed). `expire()`: same as sign-out, fired once
  per token by any 401. SSE 401 → `onUnauthorized: notifyAuthFailure`.
- Streams (`sse.ts`): fetch with `Accept: text/event-stream`, `Authorization:
  Bearer <token>`, `Last-Event-ID` resume header; reconnect with backoff
  (500 ms ×2, max 15 s, 6 attempts); 401 → close + `onUnauthorized`; `: keepalive`
  comments ignored.

## 4. Screen endpoint map

### Chat — consumes `components/chat/*` (`MessageRow`, `Composer`, `ThinkingCapsule`, `InlineApprovalCard`, `EmptyState`)

| Method | Path | Request | Response | Consumed by |
|---|---|---|---|---|
| GET | `/chat/primary` | — | `ChatSessionResponse {session_id, user_id, title, created_at, updated_at, message_count, kind, rolling_summary, compacted_through_message_id, compacted_through_at}` | thread bootstrap / `EmptyState` |
| POST | `/chat/sessions` | `{title: string\|null}` (≤150) | 201 `ChatSessionResponse` | new conversation |
| GET | `/chat/sessions/{session_id}/messages` | `?limit` (1–500, dflt 100), `?before_id: UUID` | `ChatMessageResponse[] {id, session_id, role: user\|assistant\|system, content, created_at, run_id?}` | `MessageRow` list |
| POST | `/chat/sessions/{session_id}/messages` | `{content}` (1–20000) | 200 `ChatMessageResponse` (user echo; assistant reply arrives via run stream) | `Composer` send |
| POST | `/runs` | `{config_id: UUID req, card_id?, initial_prompt?, session_id?, project_id?, attachments: RunAttachmentItem[]}` (blank ids treated as absent) | 201 `RunResponse {id, config_id, card_id?, project_id?, parent_run_id?, depth, status: queued\|running\|awaiting_approval\|awaiting_background_job\|paused_by_user\|completed\|failed, started_at, ended_at?, cancel_requested_at?, token_usage, cost_micros, cost_usd}` | start agent turn for the thread |
| GET | `/runs/latest` | `?session_id: UUID` req | 200 `RunResponse`; 404 when session has no runs (means "none") | re-subscribe after reload |
| GET | `/runs/{run_id}/events` | `?since_step` (dflt 0) or `Last-Event-ID: <step>` header | SSE `text/event-stream`; frames `id: <step_number>`, `event: <event_type>`, `data: {run_id, step_number, event_type, payload, created_at}`. Streamed subset only: `run_completed, run_result, approval_required, run_failed, run_paused, thought`. `": keepalive"` every 15 s; closes on completed/failed | streaming row / `ThinkingCapsule` |
| GET | `/runs/{run_id}/steps` | `?since_step` | `RunStepResponse[] {id, run_id, step_number, event_type (thought\|tool_call\|tool_result\|message_delta\|approval_required\|steering_applied\|turn_interrupted\|run_paused\|run_resumed\|subagent.completed\|run_completed\|run_failed\|compaction), payload, created_at}` | `ThinkingCapsule` detail, catch-up |
| GET | `/runs/{run_id}/messages` | — | `RunMessageResponse[] {id, run_id?, role: user\|assistant\|system\|tool, content?, created_at}` | transcript |
| GET | `/artifacts/run/{run_id}` | — | `ArtifactResponse[] {kind, path, size_bytes, preview?}` (`kind`: document\|diff\|log\|export\|micro_app\|screenshot\|attachment) | attachments under reply; then `GET /artifacts/{id}/text` (plain text) or `/stream` (inline blob) |
| GET | `/approvals` | — | `ApprovalResponse[]` pending | `InlineApprovalCard` queue |
| POST | `/approvals/{approval_id}/decision` | `{decision: approved\|rejected req, decision_note?, answers?, updated_arguments?, nonce?}` | 202 `ApprovalDecisionResponse` (no tool output; second decision → 409) | approve/reject inline |

Assistant replies are NOT in chat SSE: sending creates a run and the RunLoop
persists the reply into the same messages table the history endpoints read.

### Tasks — consumes `components/tasks/*` (`TaskRows`, `RecommendationRow`, `TaskStates`)

| Method | Path | Request | Response | Consumed by |
|---|---|---|---|---|
| GET | `/tasks/today` | — | `TodayResponse {generated_at, for_you: ProbeState, for_vigil: ProbeState, blockers: ProbeState, recommended_move?, recommended_move_status}`; `ProbeState {status: ok\|unconfigured\|error, items[], meta, error?}` | For You / For Vigil / Blockers panes, urgency rails |
| GET | `/tasks` | `?assignee=user\|vigil`, `?status`, `?limit` (1–250, dflt 100) | `TaskResponse[] {id, user_id, assignee, title, notes?, status, due_at?, scheduled_at?, recurrence_rule?, instruction?, done_criteria?, approval_policy, last_run_id?, next_run_at?, created_at, updated_at}` | task lists |
| POST | `/tasks` | `{title req (1–500), assignee=user\|vigil, notes?, status?, due_at?, scheduled_at?, recurrence_rule?, instruction?, done_criteria?, approval_policy?}` (extra keys rejected) | 201 `TaskResponse` | create |
| PATCH | `/tasks/{task_id}` | partial `TaskUpdateRequest` (same fields, all opt) | 200 `TaskResponse`; 404 unknown | edit / status change |
| DELETE | `/tasks/{task_id}` | — | 204, no body | delete |
| POST | `/tasks/{task_id}/run-now` | — | 200 `TaskResponse` | run now |
| POST | `/tasks/{task_id}/send-to-chat` | — | 200 `{session_id, message_id, run_id?, summary}` | send to chat |
| GET | `/tasks/recommendations` | `?status` (dflt `pending`), `?limit` (1–50, dflt 20) | `TaskRecommendationResponse[] {id, user_id, assignee, title, rationale, evidence_quote, source_kind, proposed_instruction?, proposed_recurrence_rule?, proposed_due_at?, status: pending\|accepted\|dismissed, accepted_task_id?, cost_micros, created_at, decided_at?, expires_at?}` | suggestions rail |
| POST | `/tasks/recommendations/run` | `?force=false` | `RecommenderRunResponse {generated_count, skipped_unchanged, disabled, input_hash, cost_micros, model_used, recommendations[]}` | refresh suggestions |
| POST | `/tasks/recommendations/{rec_id}/accept` | `{assignee?, run_now=false}` opt | 200 `TaskResponse`; 404 unknown | accept suggestion |
| POST | `/tasks/recommendations/{rec_id}/dismiss` | — | 200 `TaskRecommendationResponse`; 404 unknown | dismiss suggestion |

### Settings — consumes `components/settings/*` (`SectionNav`, `sections`)

| Method | Path | Request | Response | Consumed by |
|---|---|---|---|---|
| GET | `/settings` | — | `UserSettingsResponse {user_id, spending_cap_usd_monthly, polling_interval_seconds, approval_defaults, preferred_model_tier, default_browser_driver, disabled_browser_drivers, sandbox_internet_enabled, main_agent_max_iterations, subagent_max_iterations, main_agent_reasoning_effort, subagent_reasoning_effort, background_task_ttl_seconds, subagent_ttl_seconds, preferred_model_provider, preferred_model_id, recommender_enabled, recommender_model, recommender_effort, blocker_escalation_mode}` | usage/agents sections |
| PATCH | `/settings` | partial `UserSettingsUpdateRequest` (same keys, all opt) | 200 `UserSettingsResponse` | all editable sections |
| GET | `/settings/models` | `?refresh=true` to re-query providers | `{active_provider, active_model_id, providers: [{slug, display_name, default_base_url, vault_key, key_aliases, hint, supports_public_access, has_key, key_source, default_model_id, models: [{id, display_name, tier, vision, free, context_window?, prompt_micros_per_mtok?, completion_micros_per_mtok?, notes, source}]}]}` | model picker |
| GET | `/settings/limits` | — | `{max_steps_per_run, max_cost_usd_per_run, run_timeout_seconds, docker_memory_limit, ...}` | usage section |
| GET | `/memory/personalization` | — | `PersonalizationResponse` | memory section |
| PUT | `/memory/personalization` | `PersonalizationUpdateRequest` | `PersonalizationResponse` | memory section |
| GET | `/memory/chunks` | `?limit` (dflt 50), `?offset`, `?include_excluded` (dflt true) | `MemoryChunkListResponse` | memory section |
| GET | `/connectors/accounts` | — | `ConnectorAccount[]` | connectors section |
| POST | `/connectors/accounts/{account_id}/sync` | — | `SyncTrigger` | connectors section |
| GET | `/connectors/mcp-servers` | — | `MCPServerResponse[]` | connectors section |
| POST | `/connectors/mcp-servers` | `RegisterMCPServerRequest` | `MCPDiscoveryResponse` | connectors section |
| GET | `/skills` | — | `SkillResponse[]` | skills section |
| POST | `/skills/{skill_id}/enable` | — | `SkillResponse` | skills section |
| GET | `/settings/vault` | — | `VaultSecretDTO[]` (infra keys `BROWSER_DRIVER`, `DISABLED_BROWSER_DRIVERS`, `SANDBOX_*`, `*_MAX_ITERATIONS`, `*_TTL_SECONDS`, `PREFERRED_MODEL_*` filtered out) | security section; `POST /settings/vault {key, value}`, `DELETE /settings/vault/{key}` (204), `POST /settings/vault/test`, `POST /settings/vault/{key}/validate` for checks |

### Home — consumes `components/home/*` (`GreetingRow`, `PanelsGroup`, `UsageGroup`, `ViewSwitcher`)

| Method | Path | Request | Response | Consumed by |
|---|---|---|---|---|
| GET | `/widgets` | — | `WidgetResponse[] {id, title, widget_type, data_payload (free-form per type), refresh_config?, refresh_interval_minutes?, next_refresh_at?}` | `PanelsGroup` |
| GET | `/widgets/stream` | `?since=<ISO>` or `Last-Event-ID: <ISO updated_at>` | SSE; frames `id: <updated_at>`, `event: widget_updated`, `data: {id, version, data_payload, updated_at}`; keepalive comments | live panel updates |
| DELETE | `/widgets/{widget_id}` | — | 204 | remove panel |
| GET | `/cards` | `?status`, `?urgency`, `?limit` (dflt 50), `?offset` | `{items: CardResponse[], total, limit, offset}`; top non-done/dismissed/expired by urgency → `GreetingRow` proactivity | proactivity card |
| GET | `/tasks/today` | — | `TodayResponse` (see Tasks) | For You / For Vigil / Blockers stats |
| GET | `/runs/context` | `?session_id` (else primary session) | `ContextUsageResponse {session_id, model, context_limit_tokens, compaction_threshold_tokens, estimated_tokens, system_prompt_tokens, tool_schemas_tokens, ...}` | `UsageGroup` provider tiles |

Home identity (`userDisplayName`, `deviceName`) reads `GET /auth/me`
(`user_display_name`, `device_name`); spending cap reads `GET /settings`;
model/limits read `GET /settings/models`, `GET /settings/limits`; MCP count reads
`GET /connectors/mcp-servers`; indexed-chunks count reads `GET /memory/chunks`.

## 5. Risks / ambiguities

- Website has no email/refresh UI (`useSession`/`PairRoute` only pair; no
  `login`/`signup`/`refresh` calls anywhere in `web/src`). Refresh skew,
  background-refresh-while-suspended, and concurrent-refresh locking have no
  parity reference — app defines them.
- `service.py` class docstring still says "Pairing codes stay process-local in
  either case" — stale after `a79c82b` (SQL store is durable; only the
  in-memory/test store is process-local). `state.py` keeps the module-level
  `PAIRING_CODES` dict for the in-memory store, which is correct but confusing.
- `POST /auth/revoke` ignores the store's boolean and always returns
  `revoked: true`, even for unknown/already-revoked ids. No "logout others" or
  Supabase-side revoke; a leaked Supabase refresh token stays valid until expiry.
- Web `api.ts` sends `POST` without an idempotency `scope` from `pauseRun`,
  `resumeRun`, `viewSubagentRun`, and `runTaskRecommender`, but `request()`
  throws for any mutating call without `scope` — those four calls always throw
  client-side. App must always attach a scope/key to mutating calls.
- `SessionResponse.refresh_token` is coerced to `""` when Supabase omits it
  (`str(data.get("refresh_token") or "")`); treat empty as "no rotation possible,
  re-login".
- Email-less Supabase identities (phone/anonymous) are refused with 401, so the
  deployment requires an email-supplying provider. `GET /auth/me` for a JWT user
  shows `device_name = "supabase:<sub>"`, not a human device name.
- `GET /runs/{run_id}/events` requires the run to exist (404 otherwise) and the
  cursor is a step number (`Last-Event-ID`); `GET /widgets/stream` cursor is an
  ISO timestamp — do not mix them.
- `POST /runs` requires `config_id` (resolve via `GET /runs/configs/default`);
  card `run` actions may lack one — guard before dispatch (per `contract.ts`).
- Website never calls `GET /artifacts/{id}/download` or `GET /artifacts/{id}`
  (uses `/stream` + `/text` only), and `DELETE /cards`-style dismissal goes
  through `/cards/{id}/dismiss` + `/feedback`, not PATCH — mirror that.
