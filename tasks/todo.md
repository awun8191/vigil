# Vigil Backend & Agent Upgrade — Task Checklist

## Phase 1: Live Streaming, Browser Refresh Fix & Idle-SSE Elimination

### Task 1: Stream Visual UI Tool Frames Over Active Run SSE
**Description:** Fix the bug where opening/operating the browser (`LiveBrowserCard`) or delivering files requires a manual page refresh. Update `should_stream` and SSE serialization in `stream.py` to stream `tool_call` and compact `tool_result` frames strictly for UI-rendered tools (`browser_*`, `deliver_file`, `generate_document`, `create_widget`, `update_widget`, `update_plan`) while keeping internal tools (`memory_search`, `read`, `bash`) suppressed.

**Acceptance criteria:**
- [x] `should_stream` returns `True` for `tool_call` and `tool_result` when `payload.tool_name` is a registered UI-visual tool, and `False` for internal non-visual tools.
- [x] Streamed `browser_*` `tool_result` payloads preserve `url`, `title`, `status`, `driver`, `element_count`, `screenshot_path`, `artifact_id`, `live_view_url`, and `interactive_live_view_url` while truncating/omitting bulky page text dumps.
- [x] `LiveBrowserCard` and artifact queries receive live frames without refreshing the page.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_stream_filter.py tests/unit/test_cua_browser_and_mcp_wiring.py -q`

**Dependencies:** None
**Files likely touched:**
- `backend/src/modules/runs/stream.py`
- `backend/tests/unit/test_stream_filter.py`
**Estimated scope:** Small (2 files)

---

### Task 2: In-Memory Run Event Bus (Remove 0.2s Postgres SSE Polling)
**Description:** Replace the `0.2s` Postgres polling loop during active runs with an in-memory `RunEventBus` (`asyncio.Queue` pub/sub keyed by `run_id`). Replay any missed historical steps once from Postgres via `Last-Event-ID` on connect, then stream live stage transitions, visual tool updates, and `message_delta` tokens directly from memory, closing immediately on `completed`, `failed`, `awaiting_approval`, `awaiting_background_job`, or `paused_by_user`.

**Acceptance criteria:**
- [x] Active runs push step events in memory with zero recurring `0.2s` DB queries while a local publisher is active.
- [x] Reconnecting clients supplying `Last-Event-ID` seamlessly catch up from Postgres without duplicate or dropped step numbers.
- [x] Streams terminate immediately on all pause and terminal run statuses.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_stream_delta_steps.py tests/unit/test_stream_close_states.py -q`

**Dependencies:** Task 1
**Files likely touched:**
- `backend/src/modules/runs/stream.py`
- `backend/src/modules/runs/loop.py`
- `backend/src/modules/runs/repository.py`
- `backend/tests/unit/test_stream_delta_steps.py`
- `backend/tests/unit/test_stream_close_states.py`
**Estimated scope:** Medium (5 files)

---

### Task 3: Retire Idle Always-Open SSE Endpoints & Background Widget Polling
**Description:** Eliminate the `$17/month` idle Cloud Run billing leak by disabling scheduled background A2UI widget polling (`F1`) and retiring always-open idle SSE connections (`/api/v1/widgets/stream` and continuous idle `/subagents/stream`). Keep manual/on-demand widget refresh intact and switch frontend widget/subagent hooks to active-run or on-demand queries.

**Acceptance criteria:**
- [x] Background widget sweeper no longer schedules or claims periodic refresh jobs; manual widget refresh still works.
- [x] Opening the web app while idle opens **zero** persistent SSE connections (`EventSource` / streaming `fetch` runs only during an active run).
- [x] Frontend builds cleanly without broken stream hooks.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/ -k "widget or stream" -q`
- [x] Build succeeds: `cd web && npm run build`

**Dependencies:** Task 2
**Files likely touched:**
- `backend/src/modules/widgets/service.py`
- `backend/src/modules/widgets/router.py`
- `backend/src/worker.py`
- `web/src/queries/widgets.ts`
- `web/src/queries/runs.ts`
**Estimated scope:** Medium (5 files)

### Checkpoint 1: After Tasks 1–3
- [x] Browser actions & deliverables render live in chat without page refresh
- [x] Zero idle SSE streams when sitting on Home or Chat
- [x] Focused backend unit tests and `cd web && npm run build` pass

---

## Phase 2: Cloudflare Workers AI Integration & Cloud Run Deployment

### Task 4: Harden Cloudflare Workers AI Integration & Lazy Local ONNX Fallback
**Description:** Organize Cloudflare API configuration and harden `WorkersAIEmbeddingModel` in `backend/src/integrations/embedding/` (async-safe transport/retries, pooling mode support, strict 384-dimension assertions, clear credential diagnostics). Audit all `memory/` callers so `get_embedder(settings)` is used everywhere instead of importing `onnxruntime` eagerly at startup.

**Acceptance criteria:**
- [x] Setting `EMBEDDING_PROVIDER=workers_ai` routes both document indexing and query recall through Cloudflare Workers AI (`@cf/baai/bge-small-en-v1.5`) and enforces `384` dimensions.
- [x] Starting the FastAPI app with `EMBEDDING_PROVIDER=workers_ai` succeeds even when `onnxruntime` is not installed in the Python environment.
- [x] Comprehensive unit tests cover batching, prefixes, retry/error handling, dimension mismatch rejection, and missing-credential errors.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_workers_ai_embedding.py tests/unit/test_embedder.py tests/unit/test_memory_index.py -q`

**Dependencies:** None
**Files likely touched:**
- `backend/src/integrations/embedding/workers_ai.py`
- `backend/src/integrations/embedding/local.py`
- `backend/src/modules/memory/service.py`
- `backend/src/modules/memory/retrieval.py`
- `backend/tests/unit/test_workers_ai_embedding.py`
**Estimated scope:** Medium (5 files)

---

### Task 5: Inline Control-Plane Dispatch, `vigil-browser` Modal Image & Steerable Browser Sub-Agent
**Description:** Add `RUN_DISPATCH_MODE=inline|worker` so Cloud Run executes user chat turns directly inside the control-plane request lifecycle (eliminating Modal `wake_worker` double cold-starts). Define a dedicated named Modal browser image (`vigil-browser` in `deploy/`) separate from the slim `/workspace` code sandbox, driven by a steerable Browser Sub-Agent that executes short `sb.exec` Playwright/CDP commands (no open idle tunnels), writes PNG snapshots to Modal Volume v2, and bubbles compact progress frames to the parent SSE stream while keeping static URL reads on fast `web_fetch`.

**Acceptance criteria:**
- [x] With `RUN_DISPATCH_MODE=inline`, posting a chat message starts execution immediately without calling `modal.Function.from_name("vigil", "wake_worker")`.
- [x] Dedicated `vigil-browser` Modal build keeps Chromium out of both Cloud Run and the base code sandbox, with `idle_timeout=60s` and zero open idle tunnels.
- [x] Multi-step browser tasks isolate DOM snapshots inside the steerable Browser Sub-Agent while streaming compact URL + screenshot progress to `LiveBrowserCard`.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_cua_browser_and_mcp_wiring.py tests/unit/test_subagent_and_background_tasks.py -q`

**Dependencies:** Task 2
**Files likely touched:**
- `backend/src/config/settings.py`
- `backend/src/modules/runs/service.py`
- `backend/src/integrations/worker_wake.py`
- `backend/src/modules/runs/tools/browser.py`
**Estimated scope:** Medium (4 files)

---

### Task 6: Slim Cloud Run Dockerfile, GitHub Actions CI/CD & `.env` Manual Deploy Script
**Description:** Slim `backend/Dockerfile` for Cloud Run (`$PORT`, `alembic` included, optional local ML extras excluded so compressed image stays `< 200 MB`). Create `deploy/cloud_run.sh` (supporting local `.env.cloudrun` / `.env` manual deployments) and `.github/workflows/deploy-cloud-run.yml` (injecting credentials directly from GitHub Secrets with zero GCP Secret Manager usage), Artifact Registry `keepCount=2` cleanup policy (< 0.5 GB free tier), and `--cpu-throttling --min-instances=0 --max-instances=2 --memory=512Mi --cpu=1`.

**Acceptance criteria:**
- [x] Docker image builds cleanly and boots `uvicorn src.main:app` listening on `$PORT`.
- [x] `deploy/cloud_run.sh` configures Artifact Registry cleanup policy (`keepCount=2`) and deploys cleanly from an env file without touching GCP Secret Manager, alongside a GitHub Secrets workflow template.
- [x] `GET /api/v1/health` responds `200 OK` from the live Cloud Run service (`https://vigil-api-320283489516.us-east1.run.app/api/v1/health`).

**Verification:**
- [x] Full backend unit suite passes (`1,188+` existing + `16` new upgrade tests)
- [x] Manual/Cloud Run check: Deployed to `vigil-cloud-api` (`us-east1`) and verified `/api/v1/health` (`200 OK`, `"database": "connected"`).

**Dependencies:** Tasks 3, 4, 5
**Files likely touched:**
- `backend/Dockerfile`
- `backend/pyproject.toml`
- `deploy/cloud_run.sh`
**Estimated scope:** Small (3 files)

### Checkpoint 2: After Tasks 4–6
- [x] Slim Cloud Run container verified on `vigil-cloud-api` (`https://vigil-api-320283489516.us-east1.run.app`)
- [x] Artifact Registry cleanup policy (`keepCount=2`) and zero Secret Manager usage verified within `$0` free tier
- [x] Live API latency verified (`0.49s` warm, `2.98s` cold start)

---

## Phase 3: Agent Inquisitiveness, Questioning Craft & Dual-Layer Task System

### Task 7: First-Contact Curiosity, Calibrated Questioning & Clean Device Labels
**Description:** Upgrade `DEFAULT_SOUL_MD`, `build_snapshot`, `core_context.py`, and `ask_user` so Vigil behaves like an inquisitive, perceptive collaborator on first contact (proactively asking for the user's name and what they're working on when `USER.md` is uninitialized, and saving learned facts immediately) and follows a sharp questioning protocol (natural prose for 1 question; structured `ask_user` options for 2–3 concrete decision forks; proactive probing on ambiguous goals). Also replace raw `supabase:<uuid>` device names in `auth/service.py` with a clean human-readable label.

**Acceptance criteria:**
- [x] When `USER.md` has no recorded user name, the system prompt snapshot surfaces an explicit first-contact onboarding cue instructing Vigil to answer the immediate message and warmly ask who it is speaking with and their focus.
- [x] `core_context.py` and `ask_user` define crisp, non-contradictory rules for conversational probing vs. structured multiple-choice `ask_user` prompts.
- [x] Supabase-authenticated sessions retain compatibility with `test_supabase_auth.py` while keeping UI copy clean.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_hermes_memory.py tests/unit/test_tools.py -q`

**Dependencies:** None
**Files likely touched:**
- `backend/src/modules/memory/curated.py`
- `backend/src/modules/runs/core_context.py`
- `backend/src/modules/runs/tools/human.py`
- `backend/src/modules/auth/service.py`
- `backend/tests/unit/test_hermes_memory.py`
**Estimated scope:** Medium (5 files)

---

### Task 8: Dual-Layer Task System (`update_plan` Working Checklist + Active Tasks Context)
**Description:** Give Vigil a lightweight `update_plan` (`level="read"`) tool to break multi-step turns into a live checklist (`pending` / `in_progress` / `completed`) streamed over SSE, AND inject a compact (`< 400 char`) snapshot of open `For You` / `For Vigil` / `Blockers` tasks into `compose_run_system_prompt` so Vigil actively references, creates, and completes persistent tasks during conversation. Update `TOOL_COUNT` and `vigil-agent/SKILL.md` per `AGENTS.md`.

**Acceptance criteria:**
- [x] `update_plan` validates 1–12 ordered steps with `pending | in_progress | completed` statuses, emits a live UI tool frame over SSE, and requires no approval pause.
- [x] `compose_run_system_prompt` includes a compact Active Tasks summary when the user has open tasks, without extra LLM calls.
- [x] `TOOL_COUNT` and `backend/src/modules/skills/bundled/vigil-agent/SKILL.md` match the updated tool registry with valid quoted YAML frontmatter.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_skill_manifest.py tests/unit/test_tools.py tests/unit/test_tasks_and_heartbeats.py -q`

**Dependencies:** Tasks 1, 7
**Files likely touched:**
- `backend/src/modules/runs/tools/tasks.py`
- `backend/src/modules/runs/tools/__init__.py`
- `backend/src/modules/runs/core_context.py`
- `backend/src/modules/skills/bundled/vigil-agent/SKILL.md`
- `backend/tests/unit/test_tools.py`
**Estimated scope:** Medium (5 files)

### Checkpoint 3: After Tasks 7–8
- [x] Memory, skill manifest, and tool count tests pass (`test_skill_manifest.py`, `test_hermes_memory.py`, `test_tools.py`)
- [x] First-contact conversation asks for name/context naturally and multi-step requests maintain a live `update_plan` checklist

---

## Phase 4: Event-Driven Triage, GCP Pub/Sub & Isolated Escalation Sub-Agent

### Task 9: Advisory Lock, Monotonic Cursor & `triaged_events` Atomic Claim
**Description:** Build the concurrency-safe ingestion foundation in `backend/src/modules/ingress/`: per-`(user_id, source)` transaction-scoped advisory lock (`pg_try_advisory_xact_lock`), monotonic `GREATEST` cursor advancement on `connector_sync_state`, and pre-model deduplication via `INSERT INTO triaged_events ... ON CONFLICT DO NOTHING RETURNING id`.

**Acceptance criteria:**
- [x] Concurrent ingestion bursts for the same `(user_id, source)` never block; one acquires the lock and the duplicate exits cleanly.
- [x] Out-of-order smaller `historyId` values never move `connector_sync_state.cursor_value` backward.
- [x] Duplicate external event IDs are claimed at most once before any model invocation.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_ingress_and_escalation.py -q`

**Dependencies:** None
**Files likely touched:**
- `backend/src/modules/ingress/__init__.py`
- `backend/src/modules/ingress/repository.py`
- `backend/src/modules/ingress/service.py`
- `backend/tests/unit/test_triaged_events.py`
**Estimated scope:** Medium (4 files)

---

### Task 10: Thin Decision-Model Gate & GCP Pub/Sub Publisher Integration
**Description:** Implement the single-call relevance classifier (`{verdict: ignore|surface_card|escalate_subagent, relevance, urgency}`) gated behind `TRIAGE_ENGINE=thin|jev`, plus a `PubSubPublisher` protocol in `backend/src/integrations/pubsub.py` (GCP Pub/Sub REST publisher + fake publisher for unit tests) emitting lean JSON envelopes (no message bodies) to `vigil-escalations`.

**Acceptance criteria:**
- [x] `ignore` verdicts record in `triaged_events` and stop immediately without publishing or waking a reasoning run.
- [x] `escalate_subagent` publishes a lean envelope (`event_id`, `user_id`, `source`, `external_id`, `verdict`, `relevance_score`, `urgency`) via `PubSubPublisher`.
- [x] Fake-model and fake-publisher unit tests cover all three verdicts.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_ingress_and_escalation.py -q`

**Dependencies:** Task 9
**Files likely touched:**
- `backend/src/integrations/pubsub.py`
- `backend/src/modules/ingress/gate.py`
- `backend/src/config/settings.py`
- `backend/tests/unit/test_thin_gate.py`
**Estimated scope:** Medium (4 files)

---

### Task 11: Verified Gmail Pub/Sub Webhook & Watch-Renewal Endpoints
**Description:** Expose `POST /api/v1/webhooks/gmail` (verifying GCP Pub/Sub OIDC bearer token audience + service account email, enforcing payload size limit, and returning `200 OK` fast) and `POST /api/v1/webhooks/maintenance/renew-watches` (renewing 7-day Gmail `users.watch` leases expiring within 48 hours).

**Acceptance criteria:**
- [x] Missing or invalid OIDC bearer tokens are rejected with `401 Unauthorized`.
- [x] Valid duplicate Pub/Sub pushes return `200 OK` and claim the event at most once.
- [x] Watch renewal identifies accounts expiring within 48h and updates `watch_expiration`.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_ingress_and_escalation.py -q`

**Dependencies:** Tasks 9, 10
**Files likely touched:**
- `backend/src/modules/ingress/router.py`
- `backend/src/modules/ingress/oidc.py`
- `backend/src/config/router.py`
- `backend/tests/unit/test_webhook_ingress.py`
**Estimated scope:** Medium (4 files)

---

### Task 12: Isolated Escalation Sub-Agent Consumer & Free-Tier Pub/Sub Setup Script
**Description:** Build `POST /api/v1/webhooks/escalations` consuming `vigil-escalations`: executes a detached run (`origin='escalation_subagent'`, `thread_id=NULL`) loading only `SOUL.md`/`USER.md`/`MEMORY.md`, hard-blocking external mutations, and outputting strictly Home Action Cards (respecting quiet hours & `MAX_DAILY_AMBIENT_CARDS`). Add `deploy/setup_pubsub.sh` provisioning topics, dead-letter topic, 0 topic retention, and 24h subscription retention on `vigil-cloud-api`.

**Acceptance criteria:**
- [x] Escalation runs never insert messages into the primary chat thread, never alter `rolling_summary`, and never bump primary context token usage.
- [x] Outbound mutation tools (`gmail_send`, external webhooks, unapproved bash) are hard-blocked inside `escalation_subagent` runs.
- [x] `deploy/setup_pubsub.sh` configures Pub/Sub strictly within GCP's `$0` 10 GiB free tier.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_ingress_and_escalation.py -q`

**Dependencies:** Task 11
**Files likely touched:**
- `backend/src/modules/ingress/escalation.py`
- `backend/src/modules/runs/service.py`
- `deploy/setup_pubsub.sh`
- `backend/tests/unit/test_escalation_isolation.py`
**Estimated scope:** Medium (4 files)

### Checkpoint 4: After Tasks 9–12
- [x] Full webhook -> dedupe -> thin gate -> isolated escalation -> Home Card flow verified end-to-end in tests
- [x] Primary chat isolation test passes

---

## Phase 5: Remaining v2.2 Storage & Schema Cleanup

### Task 13: Workspace Uploads (`A4`) & Client Signed Artifact URLs (`A5`)
**Description:** Add workspace file upload endpoint writing via `vol.batch_upload` (with `safe_join` path traversal protection and warm `sb.reload_volumes()`), and update web `ArtifactCard` to fetch 5-minute HMAC signed URLs (`POST /api/v1/artifacts/{id}/sign`) so previews/downloads stream with zero sandbox wake.

**Acceptance criteria:**
- [x] Uploading a file writes strictly inside the scoped workspace path; traversal paths (`../`) are rejected with `400/422`.
- [x] `ArtifactCard` signs and opens `/api/v1/artifacts/{id}/content?exp=...&sig=...` cleanly.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_phase5_artifacts_and_connectors.py -q`
- [x] Build succeeds: `cd web && npm run build`

**Dependencies:** Phase 1
**Files likely touched:**
- `backend/src/modules/artifacts/router.py`
- `backend/src/integrations/workspace_volume.py`
- `web/src/components/chat/ArtifactCard.tsx`
- `backend/tests/unit/test_artifacts_upload.py`
**Estimated scope:** Medium (4 files)

---

### Task 14: Generic `connector_items` Envelope Migration (`F4`)
**Description:** Add Alembic migration `0027_connector_items_envelope.py` introducing universal columns (`item_type`, `title`, `body_text`, `occurred_at`, `metadata JSONB`), backfilling existing email columns into `metadata`, and updating `connectors` repository readers/writers with a verified downgrade test.

**Acceptance criteria:**
- [x] Existing email rows preserve `sender`, `recipients`, `subject`, and `labels` inside `metadata JSONB` and `title`.
- [x] Upgrade and downgrade migrations execute cleanly without data loss.

**Verification:**
- [x] Tests pass: `cd backend && uv run pytest tests/unit/test_phase5_artifacts_and_connectors.py -q`

**Dependencies:** Phase 4
**Files likely touched:**
- `backend/alembic/versions/0027_connector_items_envelope.py`
- `backend/src/schemas/connectors.py`
- `backend/src/modules/connectors/repository.py`
- `backend/tests/unit/test_connector_items.py`
**Estimated scope:** Medium (4 files)

### Checkpoint 5: Complete
- [x] Phase 1–5 backend unit tests & architectural invariant tests pass
- [x] Frontend build passes: `cd web && npm run build`
- [x] `vigil-agent/SKILL.md` and `TOOL_COUNT` verified in sync
