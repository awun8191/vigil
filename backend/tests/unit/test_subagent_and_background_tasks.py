"""Unit tests for configurable main/subagent loop limits, TTLs, and background monitoring."""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import httpx
from httpx import ASGITransport
import pytest

from src.config.settings import Settings
from src.dependencies import (
    get_jobs_service,
    get_key_vault_service,
    get_runs_service,
    get_settings_service,
)
from src.integrations.repositories import LLMResponseDTO, LLMToolCallDTO
from src.main import create_app
from src.modules.audit.service import AuditService
from src.modules.jobs.repository import JobCreateDTO
from src.modules.jobs.service import JobsService
from src.modules.runs.loop import LoopLimitExceeded, RunLoop
from src.modules.runs.repository import MessageCreateDTO, RunCreateDTO
from src.modules.runs.service import RunsService
from src.modules.runs.state import InMemoryRunJournal
from src.modules.runs.tools import ToolContext, invoke_tool
from src.modules.settings.service import SettingsService
from src.modules.settings.vault import InMemoryVaultStore, KeyVaultService
from src.worker import EXTRA_JOB_HANDLERS, JobContext, process_job
from tests.unit.loop_fakes import agent_config


class _LoopTestModel:
    """Model that always emits one local tool call so loop iteration caps can be tested."""

    def __init__(self, *, finish_after: int = 999) -> None:
        self.calls = 0
        self.finish_after = finish_after

    async def complete(
        self,
        messages: list[dict[str, Any]],
        tools: list[dict[str, Any]] | None = None,
        model: str | None = None,
        **kwargs: Any,
    ) -> LLMResponseDTO:
        self.calls += 1
        if self.calls >= self.finish_after:
            return LLMResponseDTO(content="done", tool_calls=[], finish_reason="stop")
        return LLMResponseDTO(
            content="",
            tool_calls=[
                LLMToolCallDTO(
                    id=f"call_{self.calls}",
                    name="read",
                    arguments={"path": "a.txt"},
                )
            ],
            finish_reason="tool_calls",
        )


class _DummyToolExecutor:
    async def execute(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        return {"ok": True, "content": "ok"}

    async def execute_external(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        return {"ok": True, "content": "ok"}


@pytest.mark.asyncio
async def test_settings_loop_limits_and_ttls_persist_and_hide_vault_keys(tmp_path: Path) -> None:
    """User settings API persists main/subagent loop limits and TTLs without leaking vault keys."""
    SettingsService._user_settings.clear()
    store = InMemoryVaultStore()
    settings = Settings(
        DATA_DIR=str(tmp_path / "data"),
        APP_ENV="development",
    )
    app = create_app(settings=settings)
    dummy_session = SimpleNamespace()
    vault = KeyVaultService(session=None, settings=settings, store=store)
    settings_svc = SettingsService(
        session=None,
        settings=settings,
        audit=AuditService(session=None, settings=settings),
    )

    app.dependency_overrides[get_settings_service] = lambda: settings_svc
    app.dependency_overrides[get_key_vault_service] = lambda: vault
    headers = {"Authorization": "Bearer vgt_testtoken"}

    async with httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        patch_res = await client.patch(
            "/api/v1/settings",
            json={
                "main_agent_max_iterations": 55,
                "subagent_max_iterations": 9,
                "background_task_ttl_seconds": 600,
                "subagent_ttl_seconds": 300,
            },
            headers=headers,
        )
        assert patch_res.status_code == 200, patch_res.text
        body = patch_res.json()
        assert body["main_agent_max_iterations"] == 55
        assert body["subagent_max_iterations"] == 9
        assert body["background_task_ttl_seconds"] == 600
        assert body["subagent_ttl_seconds"] == 300

        get_res = await client.get("/api/v1/settings", headers=headers)
        assert get_res.status_code == 200
        assert get_res.json()["main_agent_max_iterations"] == 55
        assert get_res.json()["subagent_max_iterations"] == 9
        assert get_res.json()["background_task_ttl_seconds"] == 600
        assert get_res.json()["subagent_ttl_seconds"] == 300

        vault_res = await client.get("/api/v1/settings/vault", headers=headers)
        assert vault_res.status_code == 200
        vault_keys = {item["key_name"] for item in vault_res.json()}
        for hidden in (
            "MAIN_AGENT_MAX_ITERATIONS",
            "SUBAGENT_MAX_ITERATIONS",
            "BACKGROUND_TASK_TTL_SECONDS",
            "SUBAGENT_TTL_SECONDS",
        ):
            assert hidden not in vault_keys


@pytest.mark.asyncio
async def test_main_and_subagent_enforce_different_iteration_limits(tmp_path: Path) -> None:
    """Root runs use MAIN_AGENT_MAX_ITERATIONS while child subagent runs use SUBAGENT_MAX_ITERATIONS."""
    journal = InMemoryRunJournal()
    settings = Settings(
        APP_ENV="test",
        DATA_DIR=str(tmp_path / "data"),
        MAIN_AGENT_MAX_ITERATIONS=6,
        SUBAGENT_MAX_ITERATIONS=2,
        SUBAGENT_TTL_SECONDS=240,
    )
    cfg = agent_config(tools=["read"])
    await journal.save_config(cfg)

    parent_model = _LoopTestModel()
    parent_svc = RunsService(
        session=None,
        settings=settings,
        llm=parent_model,
        journal=journal,
        tools=_DummyToolExecutor(),
    )
    parent = await parent_svc.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=parent.id, role="user", content="root task")
    )

    with pytest.raises(LoopLimitExceeded, match="after 6 iterations"):
        await parent_svc.process(parent.id)
    assert parent_model.calls == 6

    child_model = _LoopTestModel()
    child_svc = RunsService(
        session=None,
        settings=settings,
        llm=child_model,
        journal=journal,
        tools=_DummyToolExecutor(),
    )
    child = await child_svc.create_child_run(
        parent.id,
        initial_prompt="child task",
        instructions="Stay focused on docs.",
        role="researcher",
        ttl_seconds=120,
    )
    child_jobs = await journal.list_jobs(child.id)
    assert len(child_jobs) == 1
    assert child_jobs[0].ttl_seconds == 120
    assert child_jobs[0].payload["role"] == "researcher"

    with pytest.raises(LoopLimitExceeded, match="after 2 iterations"):
        await child_svc.process(child.id)
    assert child_model.calls == 2


@pytest.mark.asyncio
async def test_jobs_ttl_reaping_listing_cancelling_and_loop_recovery(tmp_path: Path) -> None:
    """Jobs stamp configurable TTLs, expire via reap_expired, support list/cancel API, and unblock RunLoop."""
    JobsService._jobs.clear()
    settings = Settings(
        APP_ENV="test",
        DATA_DIR=str(tmp_path / "data"),
        BACKGROUND_TASK_TTL_SECONDS=420,
    )
    jobs_svc = JobsService(session=None, settings=settings)
    base_now = datetime(2026, 12, 1, 10, 0, 0, tzinfo=timezone.utc)
    current_now = base_now
    jobs_svc.clock = lambda: current_now

    job_default = await jobs_svc.enqueue(
        JobCreateDTO(type="background_task", payload={"command": "sleep 5"})
    )
    assert job_default.ttl_seconds == 420
    assert job_default.expires_at == base_now + timedelta(seconds=420)

    job_short = await jobs_svc.enqueue(
        JobCreateDTO(type="background_task", payload={"command": "echo hi"}, ttl_seconds=30)
    )
    assert job_short.ttl_seconds == 30
    assert job_short.expires_at == base_now + timedelta(seconds=30)

    # Advance past 30s TTL: short job cannot be claimed and reap_expired marks it failed
    current_now = base_now + timedelta(seconds=35)
    claimed = await jobs_svc.claim_next_job("worker-test")
    assert claimed is not None and claimed.id == job_default.id

    expired = await jobs_svc.reap_expired()
    assert [j.id for j in expired] == [job_short.id]
    short_after = await jobs_svc.get_by_id(job_short.id)
    assert short_after is not None
    assert short_after.status == "failed"
    assert "Expired after TTL" in (short_after.last_error or "")

    # Monitoring HTTP endpoints list jobs and cancel active ones
    app = create_app(settings=settings)
    app.dependency_overrides[get_jobs_service] = lambda: jobs_svc
    headers = {"Authorization": "Bearer vgt_testtoken"}
    async with httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        list_res = await client.get("/api/v1/jobs/items", headers=headers)
        assert list_res.status_code == 200
        assert len(list_res.json()) == 2

        cancel_res = await client.post(
            f"/api/v1/jobs/{job_default.id}/cancel", headers=headers
        )
        assert cancel_res.status_code == 200
        assert cancel_res.json()["status"] == "failed"
        assert cancel_res.json()["last_error"] == "Cancelled by user"

    # RunLoop recovers cleanly if a background tool job fails/expires
    journal = InMemoryRunJournal()
    cfg = agent_config(tools=["bash"], approval_policy={"bash": "background"})
    await journal.save_config(cfg)
    run = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=run.id, role="user", content="run slow build")
    )

    class _BackgroundToolModel:
        def __init__(self) -> None:
            self.step = 0

        async def complete(self, messages, tools=None, model=None, **kwargs: Any):
            self.step += 1
            if self.step == 1:
                return LLMResponseDTO(
                    content="",
                    tool_calls=[
                        LLMToolCallDTO(
                            id="call_bg_1",
                            name="bash",
                            arguments={"command": "make"},
                        )
                    ],
                    finish_reason="tool_calls",
                )
            return LLMResponseDTO(
                content="Handled timeout gracefully.",
                tool_calls=[],
                finish_reason="stop",
            )

    loop = RunLoop(
        journal=journal,
        model=_BackgroundToolModel(),
        tools=_DummyToolExecutor(),
    )
    paused = await loop.run(run.id)
    assert paused.status == "awaiting_background_job"

    bg_jobs = await journal.list_jobs(run.id)
    assert len(bg_jobs) == 1
    bg_job = bg_jobs[0]
    journal.jobs[bg_job.id] = replace(
        bg_job,
        status="failed",
        last_error="Expired after TTL (30s)",
    )
    resumed = await loop.run(run.id)
    assert resumed.status == "completed"


@pytest.mark.asyncio
async def test_background_task_tool_and_worker_execution(tmp_path: Path) -> None:
    """background_task enqueues with TTL, worker runs it, and monitor_background_tasks reads output."""
    JobsService._jobs.clear()
    settings = Settings(APP_ENV="test", DATA_DIR=str(tmp_path / "data"))
    jobs_svc = JobsService(session=None, settings=settings)

    class _FakeSandbox:
        async def create_container(self, run_id: str, timeout_seconds: int = 900):
            return SimpleNamespace(container_id="cid-bg-1", workspace_path="/workspace", created_at=0.0)

        async def execute_command(self, container_id: str, command: str, timeout_seconds: int = 60):
            return SimpleNamespace(exit_code=0, stdout=f"ran:{command}", stderr="", duration_ms=5.0)

        async def snapshot_workspace(self, container_id: str, target: str) -> int:
            return 0

        async def stop_and_remove(self, container_id: str) -> None:
            return None

    # Enqueue via JobsService directly, dispatch via EXTRA_JOB_HANDLERS["background_task"]
    job = await jobs_svc.enqueue(
        JobCreateDTO(
            type="background_task",
            payload={"command": "pytest -q", "label": "Run suite", "run_id": str(uuid4())},
            ttl_seconds=120,
        )
    )
    assert job.ttl_seconds == 120
    claimed = await jobs_svc.claim_next_job("worker-bg")
    assert claimed is not None

    ctx = JobContext(settings=settings, session=None, sandbox=_FakeSandbox())
    await process_job(claimed, jobs_svc, ctx)

    finished = await jobs_svc.get_by_id(job.id)
    assert finished is not None
    assert finished.status == "completed"
    assert finished.payload["result"]["ok"] is True
    assert "ran:pytest -q" in finished.payload["result"]["content"]

    # Empty background_task command fails permanently
    bad_job = await jobs_svc.enqueue(
        JobCreateDTO(type="background_task", payload={"command": ""})
    )
    claimed_bad = await jobs_svc.claim_next_job("worker-bg")
    assert claimed_bad is not None
    await process_job(claimed_bad, jobs_svc, ctx)
    failed_bad = await jobs_svc.get_by_id(bad_job.id)
    assert failed_bad is not None and failed_bad.status == "failed"

    # monitor_background_tasks handles invalid job_id cleanly even without session
    res_err = await invoke_tool(
        "monitor_background_tasks",
        {"job_id": "not-a-uuid"},
        ToolContext(runner=SimpleNamespace(), container_id="c1", delivery_dir=tmp_path),
    )
    assert res_err.ok is False
    assert "background_task" in EXTRA_JOB_HANDLERS


@pytest.mark.asyncio
async def test_reasoning_effort_settings_and_subagent_routing() -> None:
    """Main agent and subagent use independent reasoning levels with optional spawn overrides."""
    SettingsService._user_settings.clear()
    settings = Settings(
        REASONING_LLM_MODEL="gpt-5.4",
        REASONING_LLM_API_KEY="sk-test",
        MAIN_AGENT_REASONING_EFFORT="low",
        SUBAGENT_REASONING_EFFORT="high",
    )
    svc = SettingsService(
        session=None,
        settings=settings,
        audit=AuditService(session=None, settings=settings),
    )
    user_id = uuid4()
    initial = await svc.get_user_settings(user_id)
    assert initial.main_agent_reasoning_effort == "low"
    assert initial.subagent_reasoning_effort == "high"

    updated = await svc.update_user_settings(
        user_id,
        {
            "main_agent_reasoning_effort": "high",
            "subagent_reasoning_effort": "low",
        },
    )
    assert updated.main_agent_reasoning_effort == "high"
    assert updated.subagent_reasoning_effort == "low"

    journal = InMemoryRunJournal()

    class _EffortRecordingLLM:
        def __init__(self, effort: str = "") -> None:
            self.effort = effort
            self.seen_efforts: list[str] = []

        def with_reasoning_override(self, target: Any):
            child = _EffortRecordingLLM(effort=str(getattr(target, "effort", "")))
            child.seen_efforts = self.seen_efforts
            return child

        async def complete(self, messages, tools=None, model=None, **kwargs: Any):
            self.seen_efforts.append(self.effort)
            return LLMResponseDTO(
                content=f"done:{self.effort}",
                tool_calls=[],
                finish_reason="stop",
                prompt_tokens=5,
                completion_tokens=5,
            )

    llm = _EffortRecordingLLM()
    runs_svc = RunsService(session=None, settings=settings, journal=journal, llm=llm)

    async def _efforts_for(_run):
        return ("low", "high")

    runs_svc._resolve_user_reasoning_efforts = _efforts_for  # type: ignore[method-assign]

    cfg = agent_config(tools=["spawn_subagent"])
    await journal.save_config(cfg)

    main_run = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=main_run.id, role="user", content="hello")
    )
    await runs_svc.process(main_run.id)

    child_default = await runs_svc.create_child_run(
        main_run.id, initial_prompt="work with default effort"
    )
    await runs_svc.process(child_default.id)

    child_override = await runs_svc.create_child_run(
        main_run.id,
        initial_prompt="work with medium override",
        reasoning_effort="medium",
    )
    await runs_svc.process(child_override.id)

    assert llm.seen_efforts == ["low", "high", "medium"]


@pytest.mark.asyncio
async def test_session_wide_subagent_discovery_and_barrier_safe_steering() -> None:
    """Subagents remain visible across chat turns and urgent/next-step steering preserves the run barrier."""
    settings = Settings()
    journal = InMemoryRunJournal()
    svc = RunsService(session=None, settings=settings, journal=journal)
    cfg = agent_config(tools=["read"])
    await journal.save_config(cfg)

    session_id = uuid4()
    turn1_main = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(
            run_id=turn1_main.id, session_id=session_id, role="user", content="start research"
        )
    )
    sub_run = await svc.create_child_run(turn1_main.id, initial_prompt="scan repo")

    # Follow-up user turn creates a brand-new main run in the same session_id.
    turn2_main = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(
            run_id=turn2_main.id, session_id=session_id, role="user", content="how is research going?"
        )
    )

    accessible = await svc.list_accessible_subagents(turn2_main.id)
    assert [r.id for r in accessible] == [sub_run.id]

    # Queue urgent steering mid-turn and verify remaining local tool calls are skipped barrier-safely
    executed_calls: list[str] = []

    class _MultiCallTools:
        async def execute(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
            executed_calls.append(f"{name}:{arguments.get('path')}")
            if len(executed_calls) == 1:
                await svc.steer_run(
                    sub_run.id,
                    "Stop scanning docs and focus on router.py instead.",
                    priority="urgent",
                    source="parent_agent",
                )
            return {"ok": True, "content": f"read {arguments.get('path')}"}

    class _SteerableModel:
        def __init__(self) -> None:
            self.calls = 0
            self.seen_messages: list[list[dict[str, Any]]] = []

        async def complete(self, messages, tools=None, model=None, **kwargs: Any):
            self.calls += 1
            self.seen_messages.append(list(messages))
            if self.calls == 1:
                return LLMResponseDTO(
                    content="",
                    tool_calls=[
                        LLMToolCallDTO(id="tc_1", name="read", arguments={"path": "a.py"}),
                        LLMToolCallDTO(id="tc_2", name="read", arguments={"path": "b.py"}),
                    ],
                    finish_reason="tool_calls",
                    prompt_tokens=5,
                    completion_tokens=5,
                )
            return LLMResponseDTO(
                content="Redirected to router.py",
                tool_calls=[],
                finish_reason="stop",
                prompt_tokens=5,
                completion_tokens=5,
            )

    model = _SteerableModel()
    loop = RunLoop(journal=journal, model=model, tools=_MultiCallTools(), max_iterations=5)
    final_sub = await loop.run(sub_run.id)
    assert final_sub.status == "completed"
    # Second tool call was skipped cleanly with synthetic STEERED row instead of executing b.py
    assert executed_calls == ["read:a.py"]

    sub_msgs = await journal.list_messages(sub_run.id)
    roles_and_contents = [(m.role, m.content) for m in sub_msgs]
    assert any(
        role == "user" and content and "[PARENT AGENT STEERING]: Stop scanning docs" in content
        for role, content in roles_and_contents
    )
    assert any(
        m.role == "tool" and m.tool_call_id == "tc_2" and "STEERED" in (m.content or "")
        for m in sub_msgs
    )
    steps = await journal.list_steps(sub_run.id)
    assert any(s.event_type == "steering_applied" for s in steps)

    # HTTP endpoint POST /api/v1/runs/{run_id}/steer queues a user steer directive on active runs
    active_run = await journal.create_run(RunCreateDTO(config_id=cfg.id, status="running"))
    app = create_app(settings=settings)
    app.dependency_overrides[get_runs_service] = lambda: svc
    headers = {"Authorization": "Bearer vgt_testtoken"}
    async with httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        resp = await client.post(
            f"/api/v1/runs/{active_run.id}/steer",
            json={"instruction": "Summarize top 3 files only", "priority": "next_step"},
            headers=headers,
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["run_id"] == str(active_run.id)
        assert body["source"] == "user"
        assert body["priority"] == "next_step"


@pytest.mark.asyncio
async def test_subagent_completion_persists_sse_and_injects_compressed_provenance_once() -> None:
    """Subagents persist full output without polluting chat history, emit subagent.completed SSE,
    and inject compressed provenance once when viewed (if active) or on follow-up."""
    from src.dependencies import get_chat_service, get_current_user
    from src.modules.chat.repository import ChatSessionDTO
    from src.modules.runs.stream import stream_session_subagent_events

    settings = Settings(MAIN_AGENT_REASONING_EFFORT="medium", SUBAGENT_REASONING_EFFORT="high")
    journal = InMemoryRunJournal()

    recorded_system_prompts: list[str] = []

    class _RecordingLLM:
        def with_reasoning_override(self, _target: Any):
            return self

        async def complete(self, messages, tools=None, model=None, **kwargs: Any):
            if messages and messages[0].get("role") == "system":
                recorded_system_prompts.append(str(messages[0].get("content") or ""))
            user_text = " ".join(str(m.get("content") or "") for m in messages if m.get("role") == "user")
            is_child_prompt = "inspect docs deeply" in user_text
            content = (
                "### Key Findings\n- Finding A: deadline Dec 15 2026\n- Finding B: full funding\n"
                + ("word " * 900)
                if is_child_prompt
                else "Main agent response."
            )
            return LLMResponseDTO(
                content=content,
                tool_calls=[],
                finish_reason="stop",
                prompt_tokens=10,
                completion_tokens=10,
            )

    svc = RunsService(session=None, settings=settings, journal=journal, llm=_RecordingLLM())
    cfg = agent_config(tools=["read"])
    await journal.save_config(cfg)

    session_id = uuid4()
    user_id = uuid4()

    parent = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=parent.id, session_id=session_id, role="user", content="check docs")
    )
    await svc.process(parent.id)

    from src.modules.runs.repository import RunStepCreateDTO

    child = await svc.create_child_run(
        parent.id, initial_prompt="inspect docs deeply", role="researcher"
    )
    queued_record = await journal.get_subagent_run(child.id)
    assert queued_record is not None
    assert queued_record.status == "queued"
    assert queued_record.session_id == session_id

    await journal.append_step(
        RunStepCreateDTO(
            run_id=child.id,
            step_number=1,
            event_type="tool_call",
            payload={"tool_name": "read_document", "arguments": {"path": "/workspace/resume.pdf"}},
        )
    )
    await journal.append_step(
        RunStepCreateDTO(
            run_id=child.id,
            step_number=2,
            event_type="tool_call",
            payload={"tool_name": "generate_document", "arguments": {"filename": "scholarships_report.md"}},
        )
    )

    finished_child = await svc.process(child.id)
    assert finished_child.status == "completed"

    # Full output persisted to subagent_runs with deep structured compressed provenance + documents
    completed_record = await journal.get_subagent_run(child.id)
    assert completed_record is not None
    assert completed_record.status == "completed"
    assert completed_record.full_output is not None and len(completed_record.full_output) > 4000
    assert completed_record.compressed_summary is not None
    assert "[SUBAGENT PROVENANCE |" in completed_record.compressed_summary
    assert "Documents:" in completed_record.compressed_summary
    assert "resume.pdf" in completed_record.compressed_summary
    assert "scholarships_report.md" in completed_record.compressed_summary
    assert "### Key Findings" in completed_record.compressed_summary
    assert len(completed_record.compressed_summary) > 2500
    assert len(completed_record.compressed_summary) < len(completed_record.full_output)
    assert completed_record.injected_at is None
    assert completed_record.viewed_at is None

    # Full subagent output MUST NOT be auto-injected into chat/parent messages or session history
    parent_msgs = await journal.list_messages(parent.id)
    assert not any("### Key Findings" in (m.content or "") for m in parent_msgs)
    session_history = await journal.list_session_history(session_id)
    assert not any("### Key Findings" in (m.content or "") for m in session_history)

    # Parent run received subagent.completed telemetry step and session SSE emits subagent.completed
    parent_steps = await journal.list_steps(parent.id)
    assert any(
        s.event_type == "subagent.completed" and s.payload.get("run_id") == str(child.id)
        for s in parent_steps
    )
    frames: list[str] = []
    async for frame in stream_session_subagent_events(
        svc, session_id, poll_interval=0.01, max_duration_seconds=0.03
    ):
        frames.append(frame)
    assert any("event: subagent.completed" in f and str(child.id) in f for f in frames)

    # HTTP GET /api/v1/runs/subagents & POST /api/v1/runs/subagents/{id}/view work cleanly
    class _FakeChat:
        async def get_session(self, sid: UUID):
            return ChatSessionDTO(
                session_id=sid,
                user_id=user_id,
                title="Primary",
                created_at=datetime.now(timezone.utc),
                updated_at=datetime.now(timezone.utc),
                message_count=1,
            )

    app = create_app(settings=settings)
    app.dependency_overrides[get_runs_service] = lambda: svc
    app.dependency_overrides[get_chat_service] = lambda: _FakeChat()
    app.dependency_overrides[get_current_user] = lambda: SimpleNamespace(id=user_id)
    headers = {"Authorization": "Bearer vgt_testtoken"}
    async with httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    ) as client:
        list_resp = await client.get(
            "/api/v1/runs/subagents",
            params={"session_id": str(session_id)},
            headers=headers,
        )
        assert list_resp.status_code == 200
        assert len(list_resp.json()) == 1
        assert list_resp.json()[0]["run_id"] == str(child.id)
        doc_names = {d["name"] for d in list_resp.json()[0]["documents"]}
        assert {"resume.pdf", "scholarships_report.md"}.issubset(doc_names)

        view_resp = await client.post(
            f"/api/v1/runs/subagents/{child.id}/view", headers=headers
        )
        assert view_resp.status_code == 200
        assert view_resp.json()["viewed_at"] is not None
        assert len(view_resp.json()["full_output"]) > 4000

    # Asking a follow-up injects ONLY the compressed summary once (and never repeats on later turns)
    recorded_system_prompts.clear()
    followup1 = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=followup1.id, session_id=session_id, role="user", content="what did it find?")
    )
    await svc.process(followup1.id)
    assert any(
        "[SUBAGENT PROVENANCE |" in prompt and "..." in prompt
        for prompt in recorded_system_prompts
    )
    # Full raw output did NOT pollute followup1 messages or session compaction history
    assert not any(
        len(m.content or "") > 650 for m in await journal.list_session_history(session_id)
    )
    after_f1 = await journal.get_subagent_run(child.id)
    assert after_f1 is not None and after_f1.injected_at is not None

    # Turn 3 does NOT re-inject the already consumed subagent provenance summary
    recorded_system_prompts.clear()
    followup2 = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=followup2.id, session_id=session_id, role="user", content="next topic")
    )
    await svc.process(followup2.id)
    assert not any("[SUBAGENT PROVENANCE |" in prompt for prompt in recorded_system_prompts)


@pytest.mark.asyncio
async def test_monitor_subagents_filtering_limits_and_compact_summaries(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """monitor_subagents supports status/role/since_hours/limit filters and omits huge outputs when listing."""
    journal = InMemoryRunJournal()
    settings = Settings()
    svc = RunsService(session=None, settings=settings, journal=journal)
    cfg = agent_config(tools=["monitor_subagents"])
    await journal.save_config(cfg)

    session_id = uuid4()
    main_run = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(run_id=main_run.id, session_id=session_id, role="user", content="go")
    )

    active_child = await svc.create_child_run(
        main_run.id, initial_prompt="active coding", role="coder"
    )
    us_child = await svc.create_child_run(
        main_run.id, initial_prompt="research us", role="us-researcher"
    )
    de_child = await svc.create_child_run(
        main_run.id, initial_prompt="research de", role="de-researcher"
    )
    await journal.update_run(us_child.id, status="completed")
    await journal.append_message(
        MessageCreateDTO(
            run_id=us_child.id,
            role="assistant",
            content="US research details. " + ("detail " * 200),
        )
    )
    await journal.upsert_subagent_run(
        run_id=us_child.id,
        parent_run_id=main_run.id,
        session_id=session_id,
        role="us-researcher",
        status="completed",
        full_output="US research details. " + ("detail " * 200),
    )
    await journal.update_run(de_child.id, status="completed")
    await journal.upsert_subagent_run(
        run_id=de_child.id,
        parent_run_id=main_run.id,
        session_id=session_id,
        role="de-researcher",
        status="completed",
        full_output="DE research details.",
    )

    # Active filter on durable subagent store
    active_rows = await svc.list_session_subagent_records(session_id, status="active")
    assert [r.run_id for r in active_rows] == [active_child.id]

    monkeypatch.setattr(
        "src.modules.runs.service.RunsService",
        lambda session=None, settings=None: svc,
    )
    ctx = ToolContext(
        runner=SimpleNamespace(),
        container_id="c1",
        delivery_dir=tmp_path,
        run_id=main_run.id,
        session=SimpleNamespace(),
    )

    res_active = await invoke_tool("monitor_subagents", {"status": "active"}, ctx)
    assert res_active.ok is True
    assert res_active.content["count"] == 1
    assert res_active.content["total_in_session"] == 3
    assert res_active.content["subagents"][0]["run_id"] == str(active_child.id)

    res_role = await invoke_tool(
        "monitor_subagents", {"status": "completed", "role": "US"}, ctx
    )
    assert res_role.ok is True
    assert res_role.content["count"] == 1
    assert res_role.content["subagents"][0]["run_id"] == str(us_child.id)
    assert "output" not in res_role.content["subagents"][0]
    assert res_role.content["subagents"][0].get("output_truncated") is True
    assert len(res_role.content["subagents"][0]["summary"]) <= 360

    res_limited = await invoke_tool("monitor_subagents", {"limit": 2}, ctx)
    assert res_limited.ok is True
    assert res_limited.content["count"] == 2
    assert res_limited.content["truncated"] is True
    assert res_limited.content["counts_by_status"] == {"queued": 1, "completed": 2}

    # Single run_id lookup returns full output
    res_single = await invoke_tool("monitor_subagents", {"run_id": str(us_child.id)}, ctx)
    assert res_single.ok is True
    assert res_single.content["count"] == 1
    assert len(res_single.content["subagents"][0]["output"]) > 1000
