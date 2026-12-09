"""Comprehensive unit and HTTP tests for Phases 1-5 (Cloud Run, SSE Bus, Agent Upgrades, Ingress)."""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import json
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

from src.config.exceptions import register_exception_handlers
from src.config.settings import Settings
from src.modules.ingress.router import build_ingress_router
from src.modules.memory.curated import (
    DEFAULT_SOUL_MD,
    MEMORY_CHAR_LIMIT,
    USER_CHAR_LIMIT,
    build_snapshot,
)
from src.modules.runs.repository import RunStepDTO
from src.modules.runs.stream import (
    RunEventBus,
    STREAMED_UI_TOOL_NAMES,
    compact_sse_payload,
    should_stream,
)
from src.modules.runs.tools import ToolContext
from src.modules.runs.tools.tasks import PlanStep, UpdatePlanArgs, update_plan


# ---------------------------------------------------------------------------
# Phase 1: Live Visual SSE, Compact Payloads & In-Memory RunEventBus
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "tool_name",
    ["browser_navigate", "browser_snapshot", "browser_click", "deliver_file", "update_plan", "create_widget"],
)
def test_should_stream_allows_visual_ui_tools(tool_name: str) -> None:
    assert should_stream("tool_call", {"tool_name": tool_name}) is True
    assert should_stream("tool_result", {"tool_name": tool_name}) is True


@pytest.mark.parametrize("tool_name", ["bash", "read", "write", "memory_search", "web_fetch"])
def test_should_stream_suppresses_internal_tools(tool_name: str) -> None:
    assert should_stream("tool_call", {"tool_name": tool_name}) is False
    assert should_stream("tool_result", {"tool_name": tool_name}) is False


def test_compact_sse_payload_strips_bulky_browser_dom_and_preserves_ui_metadata() -> None:
    payload = {
        "tool_name": "browser_snapshot",
        "result": {
            "ok": True,
            "content": {
                "url": "https://example.com/dashboard",
                "title": "Dashboard",
                "live_view_url": "https://live.example.com/view",
                "artifact_id": "art-123",
                "elements": [{"id": i, "tag": "button"} for i in range(42)],
                "html": "<html>" + ("x" * 50000) + "</html>",
                "page_text": "very long page text" * 500,
            },
        },
    }
    compacted = compact_sse_payload("tool_result", payload)
    content = compacted["result"]["content"]
    assert content["url"] == "https://example.com/dashboard"
    assert content["title"] == "Dashboard"
    assert content["live_view_url"] == "https://live.example.com/view"
    assert content["artifact_id"] == "art-123"
    assert content["element_count"] == 42
    assert "elements" not in content
    assert "html" not in content
    assert "page_text" not in content
    # Original dict must not be mutated in place (Postgres audit copy stays intact)
    assert len(payload["result"]["content"]["elements"]) == 42


def test_run_event_bus_fanout_and_cleanup() -> None:
    bus = RunEventBus()
    run_id = uuid4()
    assert bus.is_locally_active(run_id) is False
    bus.mark_active(run_id)
    assert bus.is_locally_active(run_id) is True

    step = RunStepDTO(
        id=uuid4(),
        run_id=run_id,
        step_number=1,
        event_type="tool_call",
        payload={"tool_name": "browser_navigate", "args": {"url": "https://example.com"}},
        created_at=datetime.now(timezone.utc),
    )

    with bus.subscribe(run_id) as q1, bus.subscribe(run_id) as q2:
        bus.publish_step(step)
        assert q1.get_nowait() == step
        assert q2.get_nowait() == step

        bus.mark_inactive(run_id, terminal_status="completed")
        assert bus.is_locally_active(run_id) is False
        n1 = q1.get_nowait()
        n2 = q2.get_nowait()
        assert getattr(n1, "status", None) == "completed"
        assert getattr(n2, "status", None) == "completed"

    # Both queues exited context manager -> subscriber bucket cleaned up
    assert run_id not in bus._subscribers


# ---------------------------------------------------------------------------
# Phase 2: Free-Tier Cloud Run & Modal Browser Guardrails
# ---------------------------------------------------------------------------


def test_cloud_run_and_modal_browser_deployment_guardrails() -> None:
    repo_root = Path(__file__).resolve().parents[3]
    cloud_run_sh = (repo_root / "deploy" / "cloud_run.sh").read_text()
    assert "--min-instances=0" in cloud_run_sh
    assert "--cpu-throttling" in cloud_run_sh
    assert "--memory=512Mi" in cloud_run_sh
    assert "keepCount" in cloud_run_sh

    modal_browser = (repo_root / "deploy" / "modal_browser.py").read_text()
    assert '"vigil-browser"' in modal_browser
    assert "modal.App(name=BROWSER_APP_NAME)" in modal_browser
    assert "scaledown_window=60" in modal_browser
    assert "modal.forward" not in modal_browser

    settings = Settings(
        RUN_DISPATCH_MODE="inline",
        EMBEDDING_PROVIDER="workers_ai",
        WIDGET_REFRESH_ENABLED=False,
        TRIAGE_ENGINE="thin",
        MODAL_BROWSER_APP_NAME="vigil-browser",
    )
    assert settings.RUN_DISPATCH_MODE == "inline"
    assert settings.WIDGET_REFRESH_ENABLED is False
    assert settings.MODAL_BROWSER_APP_NAME == "vigil-browser"


# ---------------------------------------------------------------------------
# Phase 3: First-Contact Curiosity & Dual-Layer Task System (update_plan)
# ---------------------------------------------------------------------------


def test_build_snapshot_injects_first_contact_cue_only_when_user_name_missing() -> None:
    empty_snap = build_snapshot([], [], USER_CHAR_LIMIT, MEMORY_CHAR_LIMIT)
    assert "first-contact" in empty_snap.lower()
    assert "—" not in empty_snap  # Core prompt policy forbids em dashes
    assert "—" not in DEFAULT_SOUL_MD

    nameless_snap = build_snapshot(["Prefers concise answers"], [], USER_CHAR_LIMIT, MEMORY_CHAR_LIMIT)
    assert "first-contact" in nameless_snap.lower()

    known_snap = build_snapshot(["Name: Nasir", "Role: Founder"], [], USER_CHAR_LIMIT, MEMORY_CHAR_LIMIT)
    assert "first-contact" not in known_snap.lower()
    assert "Nasir" in known_snap


@pytest.mark.asyncio
async def test_update_plan_tracks_progress_and_validates_bounds(tmp_path: Path) -> None:
    ctx = ToolContext(
        run_id=uuid4(),
        user_id=uuid4(),
        runner=None,  # type: ignore[arg-type]
        container_id="local",
        delivery_dir=tmp_path,
    )
    args = UpdatePlanArgs(
        summary="Deploying Cloud Run API",
        steps=[
            PlanStep(step="Build Docker image", status="completed"),
            PlanStep(step="Deploy to Cloud Run", status="in_progress"),
            PlanStep(step="Verify health endpoint", status="pending"),
        ],
    )
    result = await update_plan(args, ctx)
    assert result.ok is True
    assert result.content["completed_count"] == 1
    assert result.content["total_count"] == 3
    assert result.content["active_step"] == "Deploy to Cloud Run"
    assert "update_plan" in STREAMED_UI_TOOL_NAMES

    with pytest.raises(ValidationError):
        UpdatePlanArgs(steps=[])

    with pytest.raises(ValidationError):
        UpdatePlanArgs(steps=[PlanStep(step=f"Step {i}") for i in range(13)])


# ---------------------------------------------------------------------------
# Phase 4: Verified Pub/Sub Ingress & Escalation HTTP Endpoints
# ---------------------------------------------------------------------------


def _make_pubsub_body(data: dict) -> dict:
    encoded = base64.b64encode(json.dumps(data).encode("utf-8")).decode("ascii")
    return {"message": {"data": encoded, "messageId": "msg-1"}, "subscription": "projects/p/subscriptions/s"}


def test_ingress_webhooks_enforce_oidc_and_isolation(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(
        APP_ENV="production",
        SECRET_KEY="unit-test-only-non-default-secret-key-0123456789",
        TRIAGE_ENGINE="thin",
        PUBSUB_PUSH_AUDIENCE="https://vigil-api.run.app",
        PUBSUB_SERVICE_ACCOUNT_EMAIL="pubsub@vigil-cloud-api.iam.gserviceaccount.com",
    )
    app = FastAPI()
    register_exception_handlers(app)
    app.include_router(build_ingress_router(settings), prefix="/api/v1")
    client = TestClient(app)

    # 1. Missing Authorization header -> 401
    res = client.post(
        "/api/v1/webhooks/gmail",
        json=_make_pubsub_body({"emailAddress": "nasir@example.com", "historyId": "9901"}),
    )
    assert res.status_code == 401

    res_esc = client.post("/api/v1/webhooks/escalations", json=_make_pubsub_body({}))
    assert res_esc.status_code == 401

    res_renew = client.post("/api/v1/webhooks/maintenance/renew-watches")
    assert res_renew.status_code == 401

    # 2. Bypass OIDC verification via monkeypatch to test valid push handling
    async def _allow_oidc(_auth, _settings):
        return {"email": "pubsub@vigil-cloud-api.iam.gserviceaccount.com"}

    monkeypatch.setattr("src.modules.ingress.router.verify_pubsub_oidc_token", _allow_oidc)

    ok_gmail = client.post(
        "/api/v1/webhooks/gmail",
        headers={"Authorization": "Bearer valid-test-token"},
        json=_make_pubsub_body({"emailAddress": "nasir@example.com", "historyId": "9901"}),
    )
    assert ok_gmail.status_code == 200
    assert ok_gmail.json()["status"] == "accepted"
    assert ok_gmail.json()["history_id"] == "9901"

    bad_gmail = client.post(
        "/api/v1/webhooks/gmail",
        headers={"Authorization": "Bearer valid-test-token"},
        json=_make_pubsub_body({"emailAddress": "nasir@example.com"}),
    )
    assert bad_gmail.status_code == 400

    # 3. Escalation consumer enforces isolated origin, thread_id=None, and read-only toolset
    envelope = {
        "event_id": str(uuid4()),
        "user_id": str(uuid4()),
        "source": "gmail",
        "external_id": "msg-abc",
        "verdict": "escalate_subagent",
        "relevance_score": 0.92,
        "urgency": "high",
    }
    ok_esc = client.post(
        "/api/v1/webhooks/escalations",
        headers={"Authorization": "Bearer valid-test-token"},
        json=_make_pubsub_body(envelope),
    )
    assert ok_esc.status_code == 200
    body = ok_esc.json()
    assert body["origin"] == "escalation_subagent"
    assert body["thread_id"] is None
    assert "gmail_send" not in body["allowed_tools"]
    assert "bash" not in body["allowed_tools"]

    # 4. Watch renewal returns 200 with 48h renewal window
    ok_renew = client.post(
        "/api/v1/webhooks/maintenance/renew-watches",
        headers={"Authorization": "Bearer valid-test-token"},
    )
    assert ok_renew.status_code == 200
    assert ok_renew.json()["window_hours"] == 48


# ---------------------------------------------------------------------------
# Regression Tests: Inline Run Tool Executor & Modal Browser Driver
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_spawn_inline_run_wires_real_tool_executor(monkeypatch: pytest.MonkeyPatch) -> None:
    """Inline Cloud Run dispatch must always construct a RunToolExecutor (never tools=None)."""
    from contextlib import asynccontextmanager
    from types import SimpleNamespace
    from src.modules.runs.service import spawn_inline_run

    run_id = uuid4()
    built_executors: list[object] = []
    received_tools: list[object] = []
    closed_flags: list[bool] = []

    class _FakeSession:
        async def commit(self) -> None:
            pass

        async def rollback(self) -> None:
            pass

    @asynccontextmanager
    async def _fake_factory():
        yield _FakeSession()

    class _FakeExecutor:
        async def close(self, *, close_browser: bool = True) -> None:
            closed_flags.append(close_browser)

    class _FakeRunsSvc:
        def __init__(self, tools=None) -> None:
            self.tools = tools
            self.journal = SimpleNamespace(get_run=self._get_run)

        async def _get_run(self, _rid):
            return SimpleNamespace(id=run_id, status="queued")

        async def process(self, _rid):
            received_tools.append(self.tools)
            return SimpleNamespace(id=run_id, status="completed")

    def _fake_build_executor(session, settings, rid, **kwargs):
        ex = _FakeExecutor()
        built_executors.append(ex)
        return ex

    def _fake_build_runs_service(session, settings, run_id=None, llm=None, tools=None, **kwargs):
        return _FakeRunsSvc(tools=tools)

    monkeypatch.setattr("src.dependencies._get_sessionmaker", lambda _s: _fake_factory)
    monkeypatch.setattr("src.dependencies.build_tool_executor", _fake_build_executor)
    monkeypatch.setattr("src.dependencies.build_runs_service", _fake_build_runs_service)

    settings = Settings(RUN_DISPATCH_MODE="inline")
    task = spawn_inline_run(run_id, settings)
    await task

    assert len(built_executors) == 1
    assert received_tools == [built_executors[0]]
    assert closed_flags == [True]


@pytest.mark.asyncio
async def test_modal_browser_driver_navigate_click_and_screenshot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """When local Chromium and Firecrawl are absent, browser_* uses Modal vigil-browser."""
    from types import SimpleNamespace
    from src.modules.runs.tools import browser as browser_mod

    run_id = uuid4()
    ctx = ToolContext(
        run_id=run_id,
        user_id=uuid4(),
        runner=None,  # type: ignore[arg-type]
        container_id="local",
        delivery_dir=tmp_path,
    )

    monkeypatch.setenv("MODAL_TOKEN_ID", "ak-test")
    monkeypatch.setenv("MODAL_TOKEN_SECRET", "as-test")
    monkeypatch.setattr(browser_mod, "_find_chromium_binary", lambda _s: None)
    monkeypatch.setattr(browser_mod, "_find_mcp_browser_server", lambda: None)
    monkeypatch.setattr(browser_mod, "_firecrawl_key", lambda _c: (None, "https://api.firecrawl.dev"))
    monkeypatch.setattr(
        browser_mod,
        "get_settings",
        lambda: Settings(
            APP_ENV="production",
            SECRET_KEY="unit-test-only-non-default-secret-key-0123456789",
            MODAL_BROWSER_APP_NAME="vigil-browser",
        ),
    )

    driver, _, _ = browser_mod._resolve_driver(ctx)
    assert driver == "modal"

    calls: list[dict] = []
    png_b64 = base64.b64encode(browser_mod.FALLBACK_PNG_BYTES).decode("ascii")

    async def _fake_remote_aio(**kwargs):
        calls.append(kwargs)
        next_url = "https://example.com/about" if kwargs["action"] == "click" else kwargs["url"]
        return {
            "ok": True,
            "url": next_url,
            "title": "About Page" if kwargs["action"] == "click" else "Home Page",
            "status": 200,
            "action": kwargs["action"],
            "driver": "modal_browser",
            "screenshot_b64": png_b64,
            "elements": [{"ref": "@e1", "tag": "a", "text": "About", "href": "/about"}],
            "text_excerpt": "Welcome to Example",
            "cookies": [{"name": "sid", "value": "1"}],
        }

    fake_fn = SimpleNamespace(remote=SimpleNamespace(aio=_fake_remote_aio))
    monkeypatch.setattr("modal.Function.from_name", lambda app, name: fake_fn)

    nav = await browser_mod.browser_navigate(
        browser_mod.BrowserNavigateArgs(url="https://example.com", capture_screenshot=True),
        ctx,
    )
    assert nav.ok is True
    assert nav.content["driver"] == "modal_browser"
    assert nav.content["title"] == "Home Page"
    assert nav.artifact_ref is not None and Path(nav.artifact_ref).is_file()

    clk = await browser_mod.browser_click(
        browser_mod.BrowserClickArgs(selector="@e1", capture_screenshot=True),
        ctx,
    )
    assert clk.ok is True
    assert clk.content["url"] == "https://example.com/about"
    assert calls[1]["cookies"] == [{"name": "sid", "value": "1"}]

    await browser_mod.close_browser_session(tmp_path)


@pytest.mark.asyncio
async def test_inline_mode_streams_message_deltas_in_memory_without_db_writes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """In RUN_DISPATCH_MODE=inline, message_delta publishes onto RUN_EVENT_BUS with 0 DB writes."""
    from src.modules.runs.loop import RunLoop
    from src.modules.runs.state import InMemoryRunJournal
    from src.modules.runs.stream import RUN_EVENT_BUS

    journal = InMemoryRunJournal()
    loop = RunLoop(journal=journal)
    run_id = uuid4()

    monkeypatch.setattr(
        "src.config.settings.get_settings",
        lambda: Settings(RUN_DISPATCH_MODE="inline"),
    )

    RUN_EVENT_BUS.mark_active(run_id)
    try:
        with RUN_EVENT_BUS.subscribe(run_id) as q:
            await loop._record_step(run_id, "message_delta", {"delta": "Hello "})
            await loop._record_step(run_id, "message_delta", {"delta": "world!"})
            await loop._record_step(run_id, "thought", {"content": "Hello world!"})

            s1 = q.get_nowait()
            s2 = q.get_nowait()
            s3 = q.get_nowait()
            assert (s1.step_number, s1.event_type) == (1, "message_delta")
            assert (s2.step_number, s2.event_type) == (2, "message_delta")
            assert (s3.step_number, s3.event_type) == (3, "thought")
    finally:
        RUN_EVENT_BUS.mark_inactive(run_id)

    persisted = await journal.list_steps(run_id)
    assert len(persisted) == 1
    assert persisted[0].event_type == "thought"
    assert persisted[0].step_number == 3


# ---------------------------------------------------------------------------
# Regression Tests: Inline Job Dispatch, Task Dedupe, Delegation & Browser Prompt
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_claim_job_by_id_and_has_active_job() -> None:
    """claim_job_by_id atomically claims once; has_active_job detects open task jobs."""
    from src.modules.jobs.repository import JobCreateDTO
    from src.modules.jobs.service import JobsService

    JobsService._jobs.clear()
    svc = JobsService(session=None, settings=Settings(APP_ENV="test"))  # type: ignore[arg-type]
    task_id = str(uuid4())
    job = await svc.enqueue(
        JobCreateDTO(
            type="execute_vigil_task",
            payload={"task_id": task_id, "user_id": str(uuid4())},
        )
    )
    assert await svc.has_active_job(
        job_type="execute_vigil_task",
        payload_key="task_id",
        payload_value=task_id,
    ) is True

    first = await svc.claim_job_by_id(job.id, worker_id="inline-control-plane")
    second = await svc.claim_job_by_id(job.id, worker_id="modal-worker")
    assert first is not None
    assert first.status == "locked"
    assert first.locked_by == "inline-control-plane"
    assert second is None

    await svc.mark_completed(job.id)
    assert await svc.has_active_job(
        job_type="execute_vigil_task",
        payload_key="task_id",
        payload_value=task_id,
    ) is False


@pytest.mark.asyncio
async def test_tasks_run_now_dedupes_active_execute_vigil_task_job() -> None:
    """Clicking Run Now twice on a For Vigil task must not enqueue duplicate jobs."""
    from src.modules.jobs.service import JobsService
    from src.modules.tasks.repository import TaskCreateDTO
    from src.modules.tasks.service import TasksService

    JobsService._jobs.clear()
    TasksService._tasks.clear()
    user_id = uuid4()
    tasks_svc = TasksService(session=None, settings=Settings(APP_ENV="test"))
    task = await tasks_svc.create_task(
        TaskCreateDTO(
            user_id=user_id,
            title="Submit build lab",
            assignee="vigil",
            instruction="Verify build lab status and summarize.",
        )
    )

    await tasks_svc.run_now(task.id, user_id)
    await tasks_svc.run_now(task.id, user_id)

    matching = [
        j
        for j in JobsService._jobs.values()
        if j.type == "execute_vigil_task" and j.payload.get("task_id") == str(task.id)
    ]
    assert len(matching) == 1


def test_should_dispatch_inline_respects_mode_and_schedule() -> None:
    from datetime import datetime, timedelta, timezone
    from src.modules.jobs.inline_runner import should_dispatch_inline

    assert should_dispatch_inline(Settings(RUN_DISPATCH_MODE="worker")) is False
    assert should_dispatch_inline(Settings(RUN_DISPATCH_MODE="inline")) is True
    future = datetime.now(timezone.utc) + timedelta(minutes=5)
    assert should_dispatch_inline(Settings(RUN_DISPATCH_MODE="inline"), run_at=future) is False


@pytest.mark.asyncio
async def test_greeting_in_existing_session_keeps_full_tools() -> None:
    """A greeting follow-up in a session with prior turns must NOT strip tool schemas."""
    from types import SimpleNamespace
    from src.modules.runs.service import RunsService

    class _SessionHistoryJournal:
        async def list_messages(self, _run_id):  # type: ignore[no-untyped-def]
            return [SimpleNamespace(role="user", content="hey")]

        async def list_session_history(self, _run_id):  # type: ignore[no-untyped-def]
            return [
                SimpleNamespace(role="user", content="open raregazzetto.me"),
                SimpleNamespace(role="assistant", content="Working on it."),
                SimpleNamespace(role="user", content="hey"),
            ]

    svc = RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        journal=_SessionHistoryJournal(),  # type: ignore[arg-type]
    )
    assert await svc.is_greeting_only_run(uuid4()) is False


def test_default_agent_has_subagent_delegation_and_browser_guidance() -> None:
    from src.modules.runs.core_context import CORE_PHILOSOPHY_AND_BRAINSTORMING
    from src.modules.runs.service import CURATED_DEFAULT_TOOLS
    from src.modules.runs.tools.browser import browser_navigate_tool

    for tool_name in ("spawn_subagent", "monitor_subagents", "steer_subagent", "update_plan", "manage_tasks"):
        assert tool_name in CURATED_DEFAULT_TOOLS
    assert "spawn_subagent" in CORE_PHILOSOPHY_AND_BRAINSTORMING
    assert "browser_navigate" in CORE_PHILOSOPHY_AND_BRAINSTORMING
    assert "@eN" in CORE_PHILOSOPHY_AND_BRAINSTORMING
    assert "modal" in browser_navigate_tool.description.lower()


@pytest.mark.asyncio
async def test_spawn_inline_job_constructs_valid_job_context_and_runs_process_job(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """spawn_inline_job must construct a real JobContext and pass it to worker.process_job."""
    from contextlib import asynccontextmanager
    from src.modules.jobs.inline_runner import spawn_inline_job
    from src.modules.jobs.repository import JobCreateDTO
    from src.modules.jobs.service import JobsService
    from src.worker import JobContext

    JobsService._jobs.clear()
    settings = Settings(APP_ENV="test", RUN_DISPATCH_MODE="inline")
    seed_svc = JobsService(session=None, settings=settings)  # type: ignore[arg-type]
    enqueued = await seed_svc.enqueue(
        JobCreateDTO(type="index_memory", payload={"session_id": str(uuid4())})
    )

    seen_contexts: list[JobContext] = []

    class _FakeSession:
        async def commit(self) -> None:
            pass

        async def rollback(self) -> None:
            pass

    @asynccontextmanager
    async def _fake_factory():
        yield _FakeSession()

    async def _fake_process_job(job, jobs_service, context, heartbeat=None, logger=None):
        assert isinstance(context, JobContext)
        seen_contexts.append(context)
        await jobs_service.mark_completed(job.id)

    monkeypatch.setattr("src.dependencies._get_sessionmaker", lambda _s: _fake_factory)
    monkeypatch.setattr("src.dependencies.get_llm_client", lambda _s: None)
    monkeypatch.setattr("src.dependencies.get_sandbox_runner", lambda _s: None)
    monkeypatch.setattr("src.worker.process_job", _fake_process_job)

    task = spawn_inline_job(enqueued.id, settings)
    assert task is not None
    await task

    assert len(seen_contexts) == 1
    assert seen_contexts[0].settings is settings
    completed = await seed_svc.get_by_id(enqueued.id)
    assert completed is not None and completed.status == "completed"


def test_reap_is_due_fires_first_sweep_on_fresh_container() -> None:
    """Short-lived containers with monotonic uptime < 3600s must still run their first proactivity sweep."""
    from src.worker import reap_is_due

    assert reap_is_due(now_monotonic=45.0, last_reap=0.0, interval_seconds=3600.0) is True
    assert reap_is_due(now_monotonic=100.0, last_reap=45.0, interval_seconds=3600.0) is False
    assert reap_is_due(now_monotonic=3645.0, last_reap=45.0, interval_seconds=3600.0) is True


def test_recommender_validation_strips_surrounding_quotes_and_skips_policy_failures() -> None:
    from src.modules.tasks.recommender import TaskRecommenderService

    corpus = "user: please audit my raregazzetto.me portfolio links before friday"
    ok = TaskRecommenderService.validate_proposed_item(
        {
            "assignee": "vigil",
            "title": "Audit portfolio links",
            "rationale": "User asked to audit links before Friday.",
            "evidence_quote": '"please audit my raregazzetto.me portfolio links"',
            "source_kind": "recent_chat",
            "proposed_instruction": "Open https://raregazzetto.me and verify all project links.",
        },
        corpus_normalized=corpus,
        seen_titles=set(),
    )
    assert ok is not None
    assert ok["evidence_quote"] == "please audit my raregazzetto.me portfolio links"


def test_settings_vault_exposes_server_default_groq_key_masked() -> None:
    from types import SimpleNamespace
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from src.dependencies import get_current_user, get_key_vault_service
    from src.modules.settings.router import build_settings_router
    from src.modules.settings.vault import KeyVaultService

    settings = Settings(APP_ENV="test", GROQ_API_KEY="gsk_default_server_key_9999")
    user = SimpleNamespace(id=uuid4())
    vault = KeyVaultService(session=None, settings=settings)

    app = FastAPI()
    app.include_router(build_settings_router(settings), prefix="/api/v1")
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_key_vault_service] = lambda: vault

    client = TestClient(app)
    res = client.get("/api/v1/settings/vault")
    assert res.status_code == 200
    keys = {item["key_name"]: item["masked_value"] for item in res.json()}
    assert "GROQ_API_KEY" in keys
    assert keys["GROQ_API_KEY"].startswith("gsk")
    assert "default_server_key" not in keys["GROQ_API_KEY"]


@pytest.mark.asyncio
async def test_ambient_proactivity_honors_per_user_opt_out() -> None:
    from src.modules.jobs.proactivity import run_ambient_proactivity_pass

    res = await run_ambient_proactivity_pass(
        user_id=uuid4(),
        session=None,
        settings=Settings(APP_ENV="test"),
        llm=None,
        user_settings={"ambient_proactivity_enabled": False},
    )
    assert res["status"] == "disabled_by_user"
    assert res["cards_created"] == 0






