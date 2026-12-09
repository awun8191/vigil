# VIGIL Cloud v2.2 Implementation Plan

**Status:** Implemented & Deployed (Phases 1–5 complete as of 2026-12-09; Cloud Run `vigil-api`, Supabase `vigil-prod` at `0027`, Modal `vigil-browser`, Cloudflare Workers AI, GCP Pub/Sub)
**Repo:** `awun8191/vigil` (`main`)
**Architecture source:** "Vigil Cloud Architecture & ERD Plan", master plan v2.2
**Schema head:** `0027_connector_items_envelope`
**Execution plan & checklist:** See [`tasks/plan.md`](../tasks/plan.md) and [`tasks/todo.md`](../tasks/todo.md).

---

## 0. How to read this plan

Each item has a state and an acceptance test.

| Mark | Meaning |
|---|---|
| DONE | The repo has the behavior. |
| PARTIAL | Some code exists. A part of the target behavior is absent. |
| MISSING | No code exists for the item. |
| DECIDE | The owner must choose before work starts. |

I checked the state against the code on `41d24a0`. The evidence is a file search in `backend/src`, `backend/alembic` and `web/src`. I did not run the full test suite for this plan.

---

## 1. Executive summary

The schema layer is mostly in place. The runtime and ingress layers are not.

- Migration `0016` added `providers`, `configured_providers`, `models`, `user_skills` and `context_documents`.
- The artifacts module streams files from a Modal Volume. It has no signed URL and no isolated deliverables path.
- Triage is still the two-stage Jev pipeline. It has no webhook ingress and no dedupe ledger.
- Runs have `parent_run_id` and `depth`. They have no `origin`, no `current_stage` and no `thread_id`.
- The SSE stream still polls Postgres every 0.2 s.
- Embeddings are still local ONNX.
- Widgets still have scheduled polling.

Two workstreams matter most: **file delivery** and **triage events**. The plan puts them in that order, because file delivery is smaller and it touches live user data.

---

## 2. Current state against the v2.2 document

| # | v2.2 item | State | Evidence |
|---|---|---|---|
| 1 | Modal Volumes v2 as the file backend | PARTIAL | `integrations/workspace_volume.py` has commit, reload, stream and read. |
| 2 | `/deliverables` never mounted in a sandbox | MISSING | No deliverables path in the volume helper or config. |
| 3 | 5-minute HMAC signed URLs | MISSING | No `hmac` or `sign` match in the artifacts module. |
| 4 | Zero-sandbox-wake downloads | PARTIAL | `stream_artifact` reads the volume from the API. There is no signed route. |
| 5 | User uploads into `/workspace` | MISSING | No `batch_upload` match. |
| 6 | External API outside Modal | MISSING | The API runs as a Modal app today. |
| 7 | Sandbox only for shell and file tools | PARTIAL | The split exists in code. It needs a measurement. |
| 8 | Close SSE on pause states | PARTIAL | Pause states exist (`0020`). The stream close needs a test. |
| 9 | No Postgres polling in RunLoop | PARTIAL | The loop persists and returns. `stream.py` still polls at 0.2 s. |
| 10 | `idle_timeout` 60 to 90 s | VERIFY | Read the sandbox create call. |
| 11 | Gmail `users.watch` and Pub/Sub | MISSING | No `users.watch` and no Pub/Sub match. |
| 12 | Webhook ingress endpoint | MISSING | No webhook route. Only the task validator matches "webhook". |
| 13 | Advisory lock per user and source | MISSING | No `pg_try_advisory_xact_lock` match. |
| 14 | High-water cursor | PARTIAL | `connector_sync_state` exists with a `cursor` field. No push path uses it. |
| 15 | `triaged_events` ledger | MISSING | The repo has `triage_decisions` instead. |
| 16 | Thin decision gate | MISSING | `modules/triage/service.py` is a two-stage Jev pipeline. |
| 17 | Escalation topic | MISSING | No Pub/Sub. |
| 18 | Escalation sub-agent | MISSING | No `escalation_subagent`. `subagent_runs` exists from `0019`. |
| 19 | `runs.origin` | MISSING | The run model has no `origin`. |
| 20 | `runs.thread_id` nullable | MISSING | The run model has no `thread_id`. |
| 21 | `runs.current_stage` | MISSING | No match. |
| 22 | Stage-only SSE, no reasoning deltas | MISSING | The stream allowlist exists. Reasoning removal is not done. |
| 23 | `ThinkingCapsule` single-line stage | PARTIAL | `web/src/components/chat/ThinkingCapsule.tsx` exists. |
| 24 | Workers AI embeddings | MISSING | `integrations/embedding` has only `contract.py` and `local.py` (ONNX). |
| 25 | A2UI polling discontinued | MISSING | Widgets keep `refresh_interval_minutes` and `next_refresh_at`. A sweeper claims rows. |
| 26 | MCP: no stdio | PARTIAL | `mcp_servers` still has a `command` column. `tool_loading_mode` exists. |
| 27 | MCP: URL validation | MISSING | No private-range or `https://` check in `modules/connectors`. |
| 28 | New tables `providers`, `models`, `user_skills`, `context_documents` | DONE | The models exist. |
| 29 | `runs.user_id` | DONE | The model has `user_id`. |
| 30 | `connector_items` generic envelope | VERIFY | Read the model before you plan the change. |

**Count:** 4 done, 10 partial or to verify, 14 missing, 2 decisions.

---

## 3. Decisions needed before work starts

| # | Question | Why it blocks work | Suggested default |
|---|---|---|---|
| D1 | Is `/workspace` scoped by agent, by user, or by project? | The v2.2 doc says `users/{user_id}/projects/{project_id}`. Commit `8fbe9e0` scopes it by agent. | Keep the agent segment, then add project under it. Confirm with the owner. |
| D2 | Which host runs the external API? | The doc says "non-Modal external API" and names no host. | Choose after the owner names the budget and the region. |
| D3 | Which GCP project holds Pub/Sub? | The webhook cannot exist without a topic and a service account. | Use the existing verified GCP OAuth project. |
| D4 | Which model runs the thin gate? | It sets cost and latency. | Gemini Decision 1 per the doc, with Workers AI as the fallback. |
| D5 | Do widgets stay? | The doc allows on-demand only or full archive. | Keep them on demand. Do not delete the table yet. |
| D6 | Which migration number starts the work? | The doc says "0016 rollout". The repo is at `0023`. | Start at `0024`. Treat the doc's `0016` text as historical. |
| D7 | Do we keep Jev triage behind a flag? | It is the only triage path today. | Keep it for one release behind `TRIAGE_ENGINE` (`jev` or `thin`). |

---

## 4. Workstream A: File delivery

**Goal:** A delivered file is immutable, and a client reads it without a sandbox wake.

### A1. Isolate the deliverables path

**State:** MISSING.

**Steps:**

1. Add `DELIVERABLES_ROOT` to settings. Default it to `/deliverables` on the same Volume.
2. In the sandbox mount code, mount only the project workspace sub-path. Add an assertion that the deliverables path is not in the mount list.
3. In `deliver_file`, do this sequence:
   - Write the file under `/workspace`.
   - Run `sync /workspace`.
   - Call `vol.copy_files([src], dst)` with `dst = /deliverables/users/{user_id}/{artifact_id}/<name>`.
   - Compute `size_bytes` and `sha256`.
   - Insert the artifact row with `volume_path`, `run_id`, `message_id`, `user_id` and `project_id`.
4. Add a unit test with a fake volume. Assert the copy happens after the sync call. Assert the sandbox mount list excludes the deliverables root.

**Acceptance test:** A delivered file survives a workspace edit. Edit the source file after delivery. Download the artifact. The bytes match the original.

### A2. Signed URL route

**State:** MISSING.

**Steps:**

1. Add `POST /api/v1/artifacts/{artifact_id}/sign`.
2. Check ownership first. Answer 404 for another user's artifact.
3. Build the payload: `artifact_id`, `user_id`, `exp` (now + 300 s), `disposition`.
4. Sign with HMAC-SHA256 and `SECRET_KEY`. Return the path and the expiry.
5. Put the signing helper in `modules/artifacts/service.py`. Keep it a pure function.

**Acceptance test:** A signature for artifact A fails on artifact B. An expired signature answers 403. A signature from user 1 fails on user 2's artifact.

### A3. Content route

**State:** PARTIAL.

**Steps:**

1. Add `GET /api/v1/artifacts/{artifact_id}/content?exp=&sig=&disposition=`.
2. Verify the signature with `hmac.compare_digest`.
3. Read the bytes with `vol.read_file(artifact.volume_path)`.
4. Return `StreamingResponse`. Set `ETag` to the sha256 and `Cache-Control: private, max-age=3600`.
5. Stream in chunks. Do not buffer a whole file in memory.

**Acceptance test:** No sandbox starts during the download. The ETag matches the stored sha256. A 10 MB file streams without a memory spike.

### A4. Uploads into the workspace

**State:** MISSING.

**Steps:**

1. Add an upload route that writes to the project sub-path with `vol.batch_upload`.
2. If a sandbox is warm for the project, call `sb.reload_volumes()`.
3. Reject a path outside the project root with the `safe_join` helper.

### A5. Client surfaces

**State:** PARTIAL.

**Steps:**

1. Keep the inline `ArtifactCard` in `web/src/components/chat/ArtifactCard.tsx`.
2. Add a Files view. It reads `GET /api/v1/artifacts`.
3. Make the card call `sign` and then open the content URL.
4. Do the same for `mobile-rn` in a later card. Do not queue it now.

### A6. Retention

Keep deliverables immutable. If a user deletes an artifact, delete the row and the file together. Record the delete in `audit_log`.

**Workstream A size:** Medium. Migration not needed, except a column check on `artifacts`.

---

## 5. Workstream B: Triage events

**Goal:** An inbound event is scored at most once, and a relevant event becomes a card without model cost on noise.

### B1. Webhook endpoint

**State:** MISSING.

**Steps:**

1. Add `POST /api/v1/webhooks/gmail` in a new `modules/ingress` module.
2. Verify the Pub/Sub OIDC token. Check the audience and the service account email. Reject an unsigned request with 401.
3. Decode the base64 message. Read `emailAddress` and `historyId`.
4. Answer 200 in under one second. Put the work in a job.
5. Add a body-size limit.

**Acceptance test:** A request without a valid token answers 401. A duplicate push answers 200 and creates one job.

### B2. Pub/Sub setup

**State:** MISSING.

**Steps:**

1. Create topic `vigil-ingress` and topic `vigil-escalations`.
2. Create one push subscription per topic. Point it at the API.
3. Set the ack deadline under 10 s. Keep the handler fast.
4. Set subscription retention to 24 h. Disable topic retention.
5. Add exponential backoff from 10 s to 600 s.
6. Add a dead letter topic.
7. Record the setup as a script in `deploy/`, not as manual console steps.

### B3. Advisory lock

**State:** MISSING.

**Steps:**

1. In one transaction, run `SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0))` with key `user_id:source`.
2. If the lock is not held, return and let the next push retry. Do not block.
3. Keep the lock for the whole cursor and claim section.

**Acceptance test:** Two concurrent transactions for one account. One proceeds. The other returns without an error.

### B4. Cursor and watch lease

**State:** PARTIAL.

**Steps:**

1. Read the cursor from `connector_sync_state`.
2. Call `users.history.list` with `startHistoryId`.
3. Update with `GREATEST(cursor_value, new_history_id)`.
4. Store `watch_expiration`. Renew the 7-day lease from a scheduled endpoint.
5. Add a test that a late, smaller `historyId` does not move the cursor back.

### B5. `triaged_events` ledger

**State:** MISSING.

**Steps:**

1. Migration: `triaged_events(id, user_id, source, external_id, received_at, verdict, relevance_score, processed_at)`.
2. Add `UNIQUE (user_id, source, external_id)`.
3. Claim with `INSERT ... ON CONFLICT DO NOTHING RETURNING id` **before** the model call.
4. Add a test with two concurrent claims. Exactly one row wins.

Keep `triage_decisions` until the new path is stable. Drop it in a later migration.

### B6. Thin decision gate

**State:** MISSING.

**Steps:**

1. Add one call with a fixed JSON schema: `{verdict, relevance, urgency}`.
2. Input: sender, subject, snippet and a short user context.
3. Map the verdict: `ignore`, `surface_card`, `escalate_subagent`.
4. Store the result in `triaged_events`.
5. Keep the Jev path behind `TRIAGE_ENGINE` (D7).
6. Add a fake-model test for each verdict.

### B7. Escalation publish

**State:** MISSING.

**Steps:**

1. Publish the envelope `{event_id, user_id, source, external_id, verdict, relevance_score, urgency}`.
2. Keep the envelope small. Do not put message bodies in it.
3. Add a publisher behind a Protocol, with a fake for tests.

### B8. Escalation consumer

**State:** MISSING.

**Steps:**

1. Consume `vigil-escalations`.
2. Create a run with `origin='escalation_subagent'`, `thread_id=NULL`.
3. Load `SOUL.md`, `USER.md` and `MEMORY.md` from `context_documents`.
4. Allow: memory search, document read, task read, calendar read, `raise_card`.
5. Block: email send, external webhook, unapproved bash.
6. Close the sandbox after the run.

### B9. Watch renewal

**State:** MISSING.

**Steps:**

1. Add a scheduled endpoint on the external API.
2. Renew every lease that expires in 48 h.
3. Log one line per account.

**Workstream B size:** Large. It needs 2 migrations and a GCP setup.

---

## 6. Workstream C: Escalation runtime

### C1. Run columns

**State:** MISSING.

**Migration `0024`:**

| Column | Type | Rule |
|---|---|---|
| `origin` | `run_origin` enum | NOT NULL, default `user_chat` |
| `thread_id` | UUID, FK threads | NULL for escalation runs |
| `current_stage` | VARCHAR(120) | NULL |

Enum values: `user_chat`, `escalation_subagent`, `background_task`, `subagent`.

**Risk:** The existing rows need the default. Check the table size first.

### C2. Isolation

The escalation run must not write to the primary thread. It must not change the compaction barrier. It must not change the context usage of the chat. Add a test that asserts the primary thread's message count and summary do not change.

### C3. Card handoff

Findings become Home Action Cards only. Respect quiet hours and `MAX_DAILY_AMBIENT_CARDS`. A Send tap runs the staged action. A Review tap copies a summary with `run_id` into chat.

---

## 7. Workstream D: Streaming and stages

### D1. `runs.current_stage`

Update the column only on a transition. Expect 3 to 6 writes per run.

### D2. Stage labels

Map state and tool changes in Python to fixed labels:
"Thinking...", "Checking memory...", "Searching the web...", "Connecting to Gmail...", "Reading invoice.pdf...", "Starting workspace...", "Working in workspace...", "Waiting for approval", "Writing response...".

### D3. Remove reasoning deltas

1. Stop the `stage="reasoning"` writes.
2. Remove the reasoning rows from the stream allowlist.
3. Keep old rows readable. A client must tolerate a missing reasoning stage.

### D4. Client

`ThinkingCapsule.tsx` becomes one line. Remove the expand control and the `showReasoningDetails` setting.

### D5. Stream close on pause

1. In `stream.py`, end the generator on `awaiting_approval`, `awaiting_background_job`, `completed` and `failed`.
2. Add one test per terminal state. Read the stream and assert it ends.
3. Advance the cursor before a skip. Keep the existing rule.

### D6. Sandbox idle timeout

Set `idle_timeout=60` or `90` on `modal.Sandbox.create`. Keep region pinning off. Read the current call before you change it.

**Workstream D size:** Small to medium.

---

## 8. Workstream E: Embeddings

**State:** MISSING.

**Steps:**

1. Add `integrations/embedding/workers_ai.py`. Implement the same Protocol as `local.py`.
2. Add `EMBEDDING_PROVIDER=local|workers_ai`.
3. Keep `Vector(384)`.
4. Keep the 30-day half-life scoring. Do not change it.
5. Add a fake HTTP test. Add one live check with a single short text.
6. Keep the local encoder as the offline fallback.

**Risk:** A dimension change breaks pgvector. Assert 384 in the provider.

---

## 9. Workstream F: Widgets, MCP and cleanup

### F1. A2UI polling

Stop the sweeper. Keep the manual refresh route. Keep `widgets` for one release. Archive the table later with owner approval.

### F2. MCP stdio removal

1. Migration: stop writes to `command`. Keep the column while old rows exist. Drop it later.
2. Enforce `transport IN ('sse','streamable_http')` for user servers.
3. Keep `stdio` only for the additive window, if a platform server needs it.

### F3. URL validation

1. Require `https://`.
2. Resolve the host at connect time.
3. Reject loopback, private, link-local and metadata ranges. Check `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254` and `::1`.
4. Repeat the check after DNS resolution. This blocks DNS rebinding.

### F4. `connector_items` envelope

Read the model first. If the email columns are still hardcoded, move them into `metadata JSONB`. Add `item_type`, `title`, `body_text` and `occurred_at`.

---

## 10. Migration plan

| Revision | Content | Depends on |
|---|---|---|
| `0024` | `runs.origin`, `runs.thread_id`, `runs.current_stage`, `run_origin` enum | none |
| `0025` | `triaged_events` table and unique index | `0024` |
| `0026` | `artifacts.sha256`, `size_bytes` check, optional `deliverables_root` config row | none |
| `0027` | `mcp_servers` transport constraint, drop `command` after backfill | `0026` |
| `0028` | `connector_items` metadata backfill | `0025` |

Rules:

- One migration per card.
- Give parallel cards different numbers.
- Check `ls backend/alembic/versions/` before you name a number.
- A downgrade must assert the final state, not only exit 0.

---

## 11. Sequence

| Phase | Work | Why now | Exit gate |
|---|---|---|---|
| 0 | D1 to D7 decisions, `0024` | Every later card depends on the columns | Plan approved |
| 1 | A1 to A6 file delivery | Small, user-visible, touches live data | Signed download test passes |
| 2 | B1 to B5 ingress, lock, ledger | The safety base for triage | Duplicate push makes one row |
| 3 | B6 to B9 gate, publish, consumer, renewal | Needs phase 2 | A fake event makes one card |
| 4 | C1 to C3 escalation runtime | Needs phase 3 | Isolation test passes |
| 5 | D1 to D6 streaming | Independent | Stream ends on pause |
| 6 | E embeddings | Independent | 384 dims, live check |
| 7 | F widgets, MCP, connector items | Cleanup | Sweeper off, URL check on |
| 8 | Deployment split | Needs D2 | API outside Modal |

Phases 1 and 5 can run in parallel. Phase 6 can run in parallel with phase 2.

---

## 12. Test strategy

| Layer | Test |
|---|---|
| Unit | Fake volume, fake Pub/Sub publisher, fake model, fake HTTP for Workers AI |
| Integration | Real Postgres for the advisory lock, the ledger race and the cursor |
| Security | Tampered signature, expired signature, wrong user, SSRF ranges |
| Stream | One test per terminal state, cursor advance on skip |
| Live | One Gmail push to the real endpoint, one real artifact download |

Run the gate with:

```
cd backend && env -u PYTHONPATH uv run pytest tests/unit tests/integration -q -p no:cacheprovider --ignore=tests/integration/test_recall.py
```

Read the skip count before the pass count.

---

## 13. Risks

| Risk | Impact | Control |
|---|---|---|
| Two workers score one message | Duplicate cards and cost | Advisory lock plus unique constraint |
| Cursor moves back | Messages scored twice or lost | `GREATEST`, monotonic test |
| Signed URL leaks | Another user reads a file | 5-minute TTL, ownership check, `compare_digest` |
| Volume not synced before copy | Delivered file is stale or empty | Copy only after `sync`, assert the order |
| Migration numbering drift | Two cards use one number | Read the trunk list before each card |
| Host overload | Slow tests and failed cards | At most 3 running cards, check the host budget first |
| The doc is ahead of the repo | Cards build what main already has | Re-read main after every pull |

---

## 14. Open questions for the owner

1. Is the workspace key agent, user or project? (D1)
2. Which host runs the external API? (D2)
3. Do we start file delivery or triage events first? The plan says file delivery.
4. Do we keep Jev for one release? (D7)
5. Do we keep the widgets table after polling stops? (D5)

---

## 15. Status (updated 2026-12-07)

Landed on `main`:

| Item | Commit |
|---|---|
| Signed artifact content URLs (`A2`, `A3`) | `7991078` |
| Ownership checks on every artifact read route | `1fdecc4` |
| Migration `0024`: run `origin`, `thread_id`, `current_stage` | `0f720af` |
| Migration `0025`: `triaged_events` dedupe ledger | `0ff1a4f` |
| Migration `0026`: deliverables isolation and checksum | `22401f6` |
| MCP SSRF guard and no user stdio | `f4ff730` |
| Fixed stage labels, no reasoning deltas | `409416d` |
| Workers AI embedding provider | `ef22505` |
| Deliverables on the volume, streaming checksum | `8b991dc` |
| Web stream publishes steps to the query cache | `0782687` |

Production: the database is at revision `0026`. The API is deployed to Modal. The web is deployed to Vercel.

Still open:

- Uploads into the workspace (`A4`), and client use of signed URLs (`A5`).
- Advisory lock (`B3`), thin decision gate (`B6`), escalation isolation (`C2`, `C3`).
- SSE polling removal (`D`), widget polling off (`F1`), `connector_items` envelope (`F4`).
- Gmail webhook, watch and escalation topic. These wait for Google Cloud Pub/Sub.
- The external API host split. It waits for decision `D2`.
- Decisions `D1`, `D5` and `D7`.

The Kanban cards live in the local board database. They are not in this repo.
