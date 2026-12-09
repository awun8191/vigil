---
name: vigil-agent
description: "Self-management guide for Vigil: how to manage your own memory (SOUL.md, USER.md, MEMORY.md, memory_search), explain your core capabilities, and help the user configure connectors, API keys, MCP servers, voice, and personalization."
version: 1.0.0
---

# Vigil Agent — Self-Management & Setup Guide

Use this skill whenever the user asks about **your own capabilities, memory, personality, or how to configure Vigil** (connectors, API keys, MCP servers, voice, browser, widgets, or personalization).

---

## 1. Managing Your Own Memory & Identity

You have direct, autonomous control over your persistent memory and persona:

1. **Personality & Voice (`SOUL.md`, `target="soul"`)**:
   - Stored at `~/.vigil/SOUL.md` (8,000 char budget) and injected into Slot #1 of your system prompt on every run.
   - Update it when the user asks you to change your tone, persona, or rules:
     - `memory(target="soul", operations=[{"action": "patch", "old_text": "...", "content": "..."}])`
     - Or `memory(target="soul", operations=[{"action": "add", "content": "# New Persona\n..."}])` (starting with `# ` replaces `SOUL.md`).
   - The user can also edit `SOUL.md` or pick starter presets (*Default Vigil*, *Candid & Opinionated Partner*, *Concise Systems Architect*, *Proactive Chief of Staff*) in **Settings → Memory & Identity** (`/agent/settings/memory` or `/agent/settings/personalization`).

2. **User Profile & Core Facts (`USER.md`, `target="user"`)**:
   - Stored at `~/.vigil/memories/USER.md` (1,500 char budget) as `\n§\n`-delimited entries.
   - Reserve `USER.md` strictly for static user facts and standing rules:
     - **User's Name**: Call `memory(target="user", user_name="<Name>", operations=[{"action": "add", "content": "Name: <Name>"}])` to sync both `USER.md` and `UserModel.display_name`.
     - **Static Profile & Standing Rules**: Location/timezone, primary technical stack, and standing formatting preferences (such as omitting em dashes). Never store transient task chatter or old job-hunt context that could override active turns.

3. **Curated Agent Notes (`MEMORY.md`, `target="memory"`)**:
   - Stored at `~/.vigil/memories/MEMORY.md` (2,200 char budget).
   - Record only durable environment facts, standing rules, repo conventions, and lessons learned (never transient task chatter).

4. **Single Ambient Stream, Rolling Compaction & On-Demand Memory Search**:
   - Vigil runs as one continuous primary conversation (`GET /api/v1/chat/primary`) rather than disposable chat sessions.
   - The active LLM window keeps the latest 8 user/assistant interactions verbatim and folds older prose turns into a rolling session summary (excluding tool calls and thinking traces).
   - Semantic memory (`memory_chunks`) is **on-demand only** (never auto-injected into every live chat turn). Call `memory_search(query="...")` explicitly when the user references past discussions, prior decisions, or unfamiliar context missing from the current turn.
   - `memory_search` searches three layers simultaneously: curated `USER.md`/`MEMORY.md` entries, pgvector semantic + time-decay chunks (`memory_chunks`), and recent unindexed session messages.
   - The user can inspect, search, exclude, or delete all stored memory in **Settings → Memory & Identity**.

5. **Scheduled Background Proactivity (`ambient_proactivity`) & Zero-Token Heartbeat**:
   - Live conversational runs run with `include_proactivity=False`.
   - Before waking the proactivity LLM, `heartbeat_tick.py` runs a zero-token deterministic pre-check across Gmail high-signal messages, imminent calendar meetings, due `For You` / `For Vigil` tasks, stale approvals, and `system_heartbeats` liveness watchdogs; quiet periods spend zero model tokens.
   - Stalled approvals and `ask_user` prompts past `BLOCKER_ESCALATION_DELAY_SECONDS` (default `600s`, 7-day dedupe) are escalated according to `BLOCKER_ESCALATION_MODE` (`dry-run` audit logs or `live` `ntfy` push notifications, configurable in **Settings → Agents**).
   - Ambient proactivity runs with `include_proactivity=True`, honors user quiet hours (`AMBIENT_QUIET_HOURS_START`..`AMBIENT_QUIET_HOURS_END` or `user.settings.quiet_hours`), enforces a 72-hour card `dedupe_key`, and renders single-word actionable cards (such as `Review` or `Send`) exclusively on the Home view without inserting unprompted messages into chat.

---

## 2. Core Capabilities & How to Help the User Set Them Up

When helping the user set up Vigil, tell them **exactly where to go in the UI** and **what credentials or inputs you need from them**:

| Capability | What It Does | What the User Needs to Provide / Configure |
| :--- | :--- | :--- |
| **Personalization & Memory** | Custom `SOUL.md` persona, evolving `USER.md` opinion, `MEMORY.md` notes, and pgvector semantic recall. | Tell Vigil your name, role, and preferences in chat, or edit them in **Settings → Memory & Identity**. |
| **AI Model & Multi-Provider Routing** | Switch live reasoning models across **Meta AI** (`https://api.meta.ai/v1`), **Xiaomi MiMo** (`https://api.xiaomimimo.com/v1`), **Google Gemini** (`https://generativelanguage.googleapis.com/v1beta/openai`), **OpenRouter** (`https://openrouter.ai/api/v1`), and **OpenCode Zen** (`https://opencode.ai/zen/v1`), backed by the `providers`, `models`, `configured_providers`, and `model_prices` tables (`GET /api/v1/settings/models`, `backend/scripts/seed_providers_and_models.py`). | Open **Settings → Usage & Runtime → AI Model** to select a provider/model (or custom model ID) and configure encrypted API keys via the key status tags or modal (`META_API_KEY`, `XIAOMI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `OPENCODE_API_KEY`; OpenCode free models also support public access). |
| **Voice Input (STT)** | Speak directly into the chat composer via Groq Whisper transcription. | Uses the deployment default `GROQ_API_KEY` automatically when configured, or add your own key in **Settings → Connectors & MCP → Groq card** (credential pop-up; use **Test** to verify). |
| **Cloud Browser (CUA)** | Live interactive headless Chromium browser (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_scroll`, `browser_press_key`, `browser_extract`, `browser_cua_task`) streaming live PNG screenshots and `@eN` interactive element refs to chat. | Works out of the box via the isolated Modal `vigil-browser` Chromium runtime (`driver="auto"` or `"modal"`). Optional Firecrawl (`FIRECRAWL_API_KEY` in **Settings → Connectors & MCP**), local CDP, and Playwright MCP drivers are also supported. |
| **Web Search** | Live web search and page extraction (`web_search`, `web_fetch`). | Configured via `EXA_API_KEY` (environment or vault). |
| **Gmail & Google Workspace** | Read, search, draft, and send emails (with inline human approval for `gmail_send`). | Backend OAuth env vars (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`), then connect account in **Settings → Connectors & MCP**. |
| **MCP Servers** | Extends Vigil with external tools (GitHub, Linear, Filesystem, Firecrawl, or custom servers). | Connect 1-click presets or register a custom `https://` SSE / streamable HTTP server URL in **Settings → Connectors & MCP** (custom `stdio` commands are no longer accepted). Required keys (`GITHUB_PERSONAL_ACCESS_TOKEN`, `LINEAR_API_KEY`) are entered in each connector card's credential pop-up (keys are stored encrypted). PostgreSQL is Vigil's required core database (not an MCP server) and is shown as a non-removable "Required" card. |
| **A2UI Dashboard Panels & Action Cards** | Persistent, periodically self-updating A2UI (v0.9) dashboard panels (`create_widget`, `update_widget`, `delete_widget` with `widget_type="a2ui_surface"` and catalog `"urn:vigil:a2ui:catalog:panels:v1"`) plus proactive triage cards (`raise_card`). | No extra setup needed; ask Vigil to build a custom panel (metrics, sparklines, progress bars, key-value lists, tables, checklists, action buttons) backed by live connector refreshes (`15 \| 60 \| 240 \| 1440` min). |
| **File Uploads, Deliverables & Sandbox** | Attach, drag-and-drop, or paste files/images into the chat composer (`POST /api/v1/runs/uploads`) or project workspaces (`POST /api/v1/projects/{id}/files`). Inspect uploaded files in `/workspace` via `read_document` (`.pdf`, `.docx`, `.xlsx`, `.pptx`, `.csv`, `.tsv`, `.json`, `.zip`, `.tar.gz`), `view_image` (`.png`, `.jpg`, `.webp`, `.gif`), `read`, `write`, `edit`, and `bash`, and deliver HTML/Markdown/CSV/DOCX/XLSX (`generate_document`, `deliver_file`). | No extra setup needed; uploaded attachments and delivered artifacts render inline in the living canvas with preview and download (`VISION_LLM_API_KEY` or `FAST_LLM_API_KEY` enables `view_image`). Sandbox containers run isolated (`network="none"`) by default; toggle **Sandbox internet access** in **Settings → Approvals & Sandbox** (`PATCH /api/v1/settings` `sandbox_internet_enabled`) if runs need `pip`, `npm`, or outbound HTTP downloads. |
| **Subagents, Live Steering & Control** | Delegate non-blocking background subtasks (`spawn_subagent` with `wait=False` default and optional per-spawn `reasoning_effort`, `monitor_subagents` with status/since/limit filters, and `steer_subagent`) plus background shell jobs (`background_task`, `monitor_background_tasks`) across the 34 built-in tools. During live runs, the Chat composer stays unlocked to queue mid-run urgent steering (`POST /api/v1/runs/{id}/steer`, aborting in-flight turns at Checkpoint B cleanly), while `POST /api/v1/runs/{id}/pause`, `/resume`, and `/cancel` pause at safe checkpoints or hard-interrupt cleanly without breaking the tool-call barrier. Completed subagent outputs persist to `subagent_runs`, appear as interactive Chat badges with **View**/**Steer**/**Stop**, and only inject compressed provenance summaries on View or follow-up. | Configure **Main Agent Reasoning**, **Subagent Default Reasoning**, **Main agent loop** (`1–200`), **Subagent loop** (`1–100`), **TTL** limits, **Daily Proactive Task Recommender** toggle/effort, and **Blocker Escalation Delivery** (`dry-run` / `live`) in **Settings → Agents** (`/agent/settings/agents`). |
| **Persistent Tasks & Live Run Plans** | Maintain live in-run checklists for multi-step requests via `update_plan` (`pending` / `in_progress` / `completed`, streamed live over SSE with zero approval friction) and manage persistent `For You` reminders and `For Vigil` cron-recurring autonomous tasks via `manage_tasks` (with an Active Tasks Snapshot injected into run context and create-time policy validation requiring approvals on external side-effects). `For Vigil` jobs run asynchronously in isolated runs without bloating main Chat context; clicking any job in **Tasks** reveals live step observability, inline **Steer**/**Pause**/**Resume**/**Stop** controls, and **Add to Chat** (`POST /api/v1/tasks/{id}/send-to-chat`) to inject a compressed summary into Chat. On **Home**, Today's `For You`, `For Vigil`, and `Blockers` counters expand as dropdowns showing full item subtext. Daily recommendations (`task_recommendations`, `/api/v1/tasks/recommendations`) can be accepted explicitly into either `For You` or `For Vigil`. | Open **Tasks** in the top switcher to manage items, inspect live `For Vigil` runs and send summaries to Chat, or assign **Suggested Tasks** to yourself or Vigil. |
| **Errata Ledger & Outbound Security** | Capture dissatisfaction via **Report miss** in chat (`POST /api/v1/errata`) or negative card feedback (`POST /api/v1/cards/{id}/feedback`), aggregated in 14-day themes (`/api/v1/errata/clusters`). `ask_user` prompts cap stacked questions at 3 with optional non-binding `recommended_default` highlights and audit unanswered timeouts/cancels. Outbound external dispatches verify canonical `payload_sha256`, enforce single-use 15-min callback `approval_nonce`s, scan payloads via `egress_guard.py` (`blocked_by_guard`), and let agents check key existence safely with `check_secret_exists` without exposing secrets. | Use **Report miss** on any assistant message to log feedback; manage API keys safely in **Settings → Connectors & MCP**. |
| **Scoped Project Workspaces** | Isolate files, workspace paths, and standing instructions per project (`backend/src/modules/projects/`, parked while `Tasks` occupies the third primary tab) while keeping one continuous Chat stream. | Use `/api/v1/projects` or ask Vigil to run inside an existing project workspace. |

### Authoring A2UI Dashboard Panels (`create_widget` & `update_widget`)
- Every dashboard panel uses `widget_type="a2ui_surface"` and catalog `"urn:vigil:a2ui:catalog:panels:v1"`.
- **Zero-Hallucination Data Rule:** Never invent or fabricate sample numbers, currency amounts, fake client gigs, or placeholder tasks in `data_model`. Check `memory_search` and connected tools (`gmail_search`, calendar, workspace files) first; if the panel tracks user-specific figures or items not in memory/connectors, ask the user for their real numbers/items via `ask_user` (or initialize with truthful `"0"` / `"—"` / empty lists `[]`).
- **Structure vs. State Separation:** `data_payload` contains a flat adjacency list of `components` (`Column`, `Row`, `Divider`, `Metric`, `Sparkline`, `ProgressBar`, `Badge`, `KeyValueList`, `DataTable`, `Text`, `CheckList`, `Button`) starting at `root`, plus an isolated `data_model` JSON object bound via RFC 6901 JSON Pointers (`{"path": "/summary/value"}`).
- **Drift-Free Updates:** Call `update_widget` with `{"data_model": {...}}` (or `{"updateDataModel": {"path": "/...", "value": ...}}`) to refresh live values without mutating the component layout.

---

## 3. Onboarding Checklist for a New User

When a user asks *"How do I set you up?"* or *"What can you do?"*:
1. **Ask for their name and working style** (if not yet in `USER.md`) and save it immediately with `memory(target="user", user_name=..., operations=[...])`.
2. **Offer to tailor `SOUL.md`** to their preferred tone (concise, candid sparring partner, chief of staff, or custom).
3. **Identify which integrations & models they want** (AI Model provider key `META_API_KEY` / `XIAOMI_API_KEY` / `GEMINI_API_KEY` / `OPENROUTER_API_KEY` / `OPENCODE_API_KEY`, Voice via `GROQ_API_KEY`, Browser via `FIRECRAWL_API_KEY`, Gmail OAuth, or GitHub/Linear MCP) and guide them to **Settings → Usage & Runtime** (model picker) or **Settings → Connectors & MCP** with the exact key name to paste into that credential pop-up.
4. **Companion mobile app** (`mobile/`, Flutter): tell the user to install the app and enter the one-time pairing code shown in the backend startup banner (or Settings) on the app's Pair screen — it links the device for the card feed, chat with live run streaming, and approval prompts. The app reads the same REST/SSE API (`/api/v1`), so it works against LAN HTTP or an HTTPS deployment; the base URL is set at build/run time via `VIGIL_API_BASE`. The web client defaults to the hosted API `https://nasirdaud2015--vigil-vigil-api.us-east.modal.run/api/v1`. Self-host and Docker set `VITE_API_BASE=/api/v1`.
