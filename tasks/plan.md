# Implementation Plan: Vigil Cloud v2.2 Backend, Streaming, Agent Behavior & GCP Free-Tier Migration

## Overview

Migrate Vigil's control-plane API off Modal onto **Google Cloud Run (`vigil-cloud-api`)** strictly within `$0/month` free-tier guardrails, fix the live SSE streaming filter so interactive browser sessions and delivered artifacts render in real time without manual page refreshes, wire Cloudflare Workers AI embeddings cleanly under `backend/src/integrations/` so `onnxruntime` and Chromium can be stripped from the API image, upgrade Vigil's first-contact inquisitiveness, questioning craft, and dual-layer task system (`update_plan` live run checklist + persistent `For You` / `For Vigil` task awareness), and complete the event-driven GCP Pub/Sub triage and isolated escalation sub-agent pipeline.

---

## Root-Cause Findings from Codebase Audit

1. **Why Browser & Visual Tool Actions Require a Page Refresh (`stream.py` vs `LiveBrowserCard.tsx`)**:
   - `web/src/components/chat/LiveBrowserCard.tsx` (`buildBrowserPreviews`) builds the live browser card, URL bar, action history, `live_view_url`, and screenshot previews exclusively from `tool_call` and `tool_result` steps (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_scroll`, `browser_press_key`, `browser_cua_task`).
   - `web/src/queries/runs.ts` (`useRun`) only invalidates `runArtifactsKey` when a streamed `tool_result` arrives.
   - However, `backend/src/modules/runs/stream.py` (`STREAMED_EVENT_TYPES`) currently drops **100% of `tool_call` and `tool_result` frames** from live SSE. Nothing reaches the browser UI until the user manually refreshes and `GET /api/v1/runs/{id}/steps` loads historical rows from Postgres.
2. **Why Every Chat Turn Feels Slow (`modal_app.py` + `worker_wake.py` + `stream.py`)**:
   - `vigil_api` cold-starts on Modal (`min_containers=0`, `scaledown_window=60`), writes a `jobs` row, spawns `wake_worker` (a second cold-starting heavy container polling Postgres every `2s`), and streams results back via `0.2s` Postgres polling.
3. **Why Vigil Is Passive / Uninquisitive on First Contact (`curated.py` + `core_context.py`)**:
   - When `USER.md` is empty, `build_snapshot` gives no onboarding directive, while `DEFAULT_SOUL_MD` ("without making a ceremony of it") and `core_context.py` ("pause to ask only when a missing choice changes direction") actively discourage asking who a new user is or probing underspecified goals.
4. **Why the Existing Task System Underperforms for the Agent (`modules/tasks/` + `core_context.py`)**:
   - Vigil has persistent `For You` / `For Vigil` tasks (`manage_tasks`), yet active tasks are never summarized in the runtime system prompt, and the agent lacks a lightweight in-run working checklist (`update_plan`) to track multi-step execution inside a turn.

---

## Free-Tier Cost Guardrails & Escalations (`$0/month` Target for Single User)

| Cost Vector | Free Tier Ceiling | Hidden Trap Found in Repo | Guardrail Baked Into Plan |
|---|---|---|---|
| **Cloud Run Compute & SSE** | 180,000 vCPU-s (~50 hrs) & 360,000 GiB-s/mo | `/widgets/stream` (`useWidgetsStream`) and `/subagents/stream` keep idle SSE connections open all day (~240 hrs/mo = ~$17/mo per open tab). `--no-cpu-throttling` also bills idle warm time. | Retire idle/always-open SSE endpoints; keep SSE strictly for active chat turns (10–30s, closing immediately on `completed`/`failed`/`awaiting_approval`); deploy with `--cpu-throttling` + `--min-instances=0` + `--max-instances=2` + `512Mi` / `1 vCPU`. |
| **Artifact Registry Storage** | **0.5 GB/month** ($0.10/GB after) | Current image bundles Chromium + `onnxruntime` (~1.1+ GB); repeated deploys stack old layers fast. | Strip Chromium, `onnxruntime`, and unused `boto3` from Cloud Run image (<200 MB compressed) and attach an Artifact Registry cleanup policy (`keepCount=2`). |
| **Secrets & Credentials** | **$0 forever** (No GCP Secret Manager) | Secret Manager caps free usage at 6 active versions/month ($0.06/version after). | Skip GCP Secret Manager completely: inject credentials via **GitHub Secrets in CI/CD** and support a local `.env` / `--env-vars-file` for manual `deploy/cloud_run.sh` deployments. |
| **Browser Execution (`vigil-browser`)** | Cloud Run `512Mi` + Modal `$30/mo` credit | Running Chromium inside Cloud Run forces 2 GiB RAM containers; putting Chromium in the regular code sandbox bloats Python/bash boots; dumping DOM snapshots into main chat burns 30k+ tokens. | Dedicated named Modal image (`vigil-browser`) driven by a **steerable Browser Sub-Agent** (no open idle Modal tunnels; bubbles compact `browser_*` screenshot frames up to parent SSE; uses `web_fetch` on Cloud Run for simple static reads). |
| **GCP Pub/Sub** | 10 GiB/month free | Topic-level message retention bills storage. | Disable topic retention; cap subscription unacked retention to 24h with exponential backoff (10s–600s) and dead-letter topic. |
| **Background Widget Polling** | LLM token + DB compute | `widgets` sweeper periodically wakes LLMs on a timer. | Disable scheduled widget polling (`F1`); panels refresh strictly on manual/on-demand action. |

---

## Architecture Decisions

1. **Selective Visual Tool Frame Streaming**: Keep `STREAMED_EVENT_TYPES` lean for mobile by suppressing internal play-by-play (`memory_search`, `read`, `bash`), while allowing `tool_call` and compact/sanitized `tool_result` frames for UI-rendered tools (`browser_*`, `deliver_file`, `generate_document`, `create_widget`, `update_widget`, `update_plan`).
2. **In-Memory SSE Event Bus + Cursor Reconnect Fallback**: Active runs on Cloud Run publish steps directly to an in-process `asyncio.Queue` bus per `run_id` (`0` Postgres polling queries while streaming), using `RunsRepository.get_steps_since` only when a client connects/reconnects with `Last-Event-ID`.
3. **Inline Run Dispatch on Cloud Run**: Introduce `RUN_DISPATCH_MODE=inline|worker` (`inline` on Cloud Run executes chat turns inside the active request/SSE lifecycle without booting a second Modal worker container; Modal is called lazily only when `/workspace` sandbox tools execute).
4. **Clean Cloudflare Integration Boundary**: Keep Cloudflare Workers AI under `backend/src/integrations/embedding/workers_ai.py` (with optional `backend/src/integrations/cloudflare/` shared client config, strict 384-dim validation, and lazy local ONNX import so production containers never import `onnxruntime`).
5. **Dual-Layer Task Architecture**:
   - *Ephemeral In-Run Plan (`update_plan`, `level="read"`)*: Structured multi-step checklist (`pending` / `in_progress` / `completed`) that keeps the model on track during complex turns and renders live progress in chat.
   - *Persistent Tasks (`manage_tasks` + Prompt Snapshot)*: Compact open-tasks snapshot injected into `compose_run_system_prompt` so Vigil knows current `For You` / `For Vigil` items, suggests follow-ups naturally, and closes completed tasks.
6. **First-Contact Curiosity & Questioning Taxonomy**: Inject an explicit onboarding cue whenever `USER.md` lacks the user's name/profile, and establish crisp rules separating natural 1-question prose curiosity from structured 2–3 option `ask_user` cards.

---

## Phased Task Breakdown & Dependency Graph

```text
Phase 1 (Live SSE & Cost Leak Fixes)
  Task 1 (Visual tool SSE filter) ──┐
  Task 2 (In-memory SSE event bus) ─┼──► Checkpoint 1
  Task 3 (Kill idle SSE & widget sweeper)

Phase 2 (Cloudflare Integrations & Cloud Run Deploy)
  Task 4 (Workers AI integration & optional ONNX) ──┐
  Task 5 (Inline dispatch & off-container browser) ─┼──► Checkpoint 2
  Task 6 (Slim Dockerfile + deploy/cloud_run.sh) ───┘

Phase 3 (Agent Inquisitiveness, Questioning & Tasks)
  Task 7 (First-contact curiosity & questioning protocol) ──┐
  Task 8 (update_plan tool + persistent task awareness) ────┴──► Checkpoint 3

Phase 4 (Event-Driven Triage & GCP Pub/Sub)
  Task 9  (Advisory lock, cursor & triaged_events claim)
    └──► Task 10 (Thin decision gate & Pub/Sub publisher)
           └──► Task 11 (Gmail webhook & watch-renewal endpoints)
                  └──► Task 12 (Isolated escalation sub-agent & setup_pubsub.sh) ──► Checkpoint 4

Phase 5 (Remaining v2.2 Storage & Schema Cleanup)
  Task 13 (Workspace uploads A4 + client signed URLs A5)
  Task 14 (connector_items generic JSONB envelope F4) ──► Checkpoint 5
```

See `tasks/todo.md` for full per-task descriptions, acceptance criteria, verification commands, and file lists.

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Oversized `browser_*` DOM text bloats SSE frames once allowed | Medium | Sanitize streamed `tool_result` frames to strip raw HTML/DOM dumps while keeping `url`, `title`, `status`, `screenshot_path`, `artifact_id`, `live_view_url`, and `element_count` (full result remains in DB). |
| Switching embeddings from local ONNX to Workers AI shifts cosine distribution slightly | Medium | Both use `BAAI/bge-small-en-v1.5` (384d) with identical query prefix; lock pooling mode in config and provide a one-command backfill script if needed. |
| Cloud Run 300s request timeout cuts off very long multi-tool runs | Low | Default Cloud Run timeout to `300s` (or `600s` within free-tier request limits); SSE closes cleanly on `awaiting_approval` / `awaiting_background_job` and resumes via `Last-Event-ID`. |
| First-contact onboarding feels like an interrogation | Medium | Cap conversational onboarding to 1–2 warm, natural questions while answering the user's immediate prompt first; use `ask_user` cards only when the user asks to set up Vigil or faces concrete multi-choice forks. |
