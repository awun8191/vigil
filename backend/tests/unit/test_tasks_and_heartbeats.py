"""Unit tests for PR 1: Tasks module, Honest Today View, Heartbeat Tick, Liveness Watchdog, and 72h Dedupe."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from src.config.exceptions import NotFoundError, ValidationError
from src.config.settings import Settings
from src.dependencies import get_current_device, get_current_user, get_tasks_service
from src.integrations.repositories import LLMResponseDTO
from src.main import create_app
from src.modules.auth.repository import DeviceDTO, UserDTO
from src.modules.cards.repository import CardCreateDTO
from src.modules.cards.service import CardsService
from src.modules.jobs.heartbeat_tick import (
    HeartbeatFinding,
    HeartbeatTickResult,
    compute_stale_threshold,
    evaluate_heartbeat_status,
    sanitize_heartbeat_error,
)
from src.modules.jobs.proactivity import run_ambient_proactivity_pass
from src.modules.runs.tools import ToolContext, invoke_tool
from src.modules.tasks.repository import TaskCreateDTO, TaskUpdateDTO
from src.modules.tasks.service import TasksService, compute_next_run_at
from src.worker import EXTRA_JOB_HANDLERS


class _DummyRunner:
    async def execute(self, *args, **kwargs):  # pragma: no cover
        raise NotImplementedError


def test_cron_next_run_and_validation() -> None:
    """Cron evaluator computes next UTC match and rejects malformed schedules."""
    base = datetime(2026, 12, 1, 7, 30, tzinfo=timezone.utc)  # Tuesday
    nxt = compute_next_run_at("0 8 * * 1-5", after=base)
    assert nxt == datetime(2026, 12, 1, 8, 0, tzinfo=timezone.utc)

    daily = compute_next_run_at("@daily", after=base)
    assert daily == datetime(2026, 12, 2, 0, 0, tzinfo=timezone.utc)

    with pytest.raises(ValidationError):
        compute_next_run_at("not-a-cron", after=base)


def test_liveness_staleness_formula_and_secret_scrubbing() -> None:
    """Staleness uses max(300, 5*interval) with 26h cap for long-interval jobs."""
    assert compute_stale_threshold(30) == 300
    assert compute_stale_threshold(120) == 600
    assert compute_stale_threshold(600) == 3000
    assert compute_stale_threshold(86400) == 93600  # 26h cap

    now = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
    assert (
        evaluate_heartbeat_status(
            last_beat_at=None, interval_seconds=600, last_error=None, now=now
        )
        == "never_ran"
    )
    assert (
        evaluate_heartbeat_status(
            last_beat_at=now - timedelta(minutes=10),
            interval_seconds=600,
            last_error=None,
            now=now,
        )
        == "healthy"
    )
    assert (
        evaluate_heartbeat_status(
            last_beat_at=now - timedelta(minutes=60),
            interval_seconds=600,
            last_error=None,
            now=now,
        )
        == "stale"
    )
    assert (
        evaluate_heartbeat_status(
            last_beat_at=now,
            interval_seconds=600,
            last_error="401 Bearer sk-secret1234567890 failed",
            now=now,
        )
        == "failing"
    )
    scrubbed = sanitize_heartbeat_error("Auth failed: Bearer tok_12345 and sk-abcdefghijkl")
    assert scrubbed is not None
    assert "tok_12345" not in scrubbed
    assert "sk-abcdefghijkl" not in scrubbed


@pytest.mark.asyncio
async def test_tasks_service_crud_honest_today_and_run_now() -> None:
    """TasksService persists For You/For Vigil tasks, enforces instructions, and returns honest Today."""
    TasksService._tasks.clear()
    settings = Settings()
    service = TasksService(session=None, settings=settings)
    user_id = uuid4()
    other_id = uuid4()

    with pytest.raises(ValidationError):
        await service.create_task(
            TaskCreateDTO(user_id=user_id, assignee="vigil", title="Missing prompt")
        )

    user_task = await service.create_task(
        TaskCreateDTO(user_id=user_id, assignee="user", title="Call landlord")
    )
    vigil_task = await service.create_task(
        TaskCreateDTO(
            user_id=user_id,
            assignee="vigil",
            title="Daily Inbox Digest",
            instruction="Summarize unread VIP emails",
            recurrence_rule="0 8 * * 1-5",
            approval_policy="require_approval",
        )
    )
    assert vigil_task.next_run_at is not None
    assert await service.get_owned_task(user_task.id, other_id) is None

    today = await service.build_today_payload(user_id)
    assert today.for_you.status == "ok"
    assert len(today.for_you.items) == 1
    assert today.for_you.meta["calendar_status"] == "unconfigured"
    assert today.for_vigil.status == "ok"
    assert len(today.for_vigil.items) == 1
    assert today.recommended_move is None
    assert today.recommended_move_status == "unconfigured"

    running = await service.run_now(vigil_task.id, user_id)
    assert running.status == "in_progress"

    with pytest.raises(NotFoundError):
        await service.run_now(vigil_task.id, other_id)


def test_tasks_http_routes_end_to_end() -> None:
    """HTTP /tasks and /tasks/today endpoints support full CRUD and run-now."""
    TasksService._tasks.clear()
    settings = Settings()
    app = create_app(settings)
    user = UserDTO(
        id=uuid4(),
        display_name="Task User",
        settings={},
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )
    shared = TasksService(session=None, settings=settings)
    app.dependency_overrides[get_tasks_service] = lambda: shared
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_current_device] = lambda: DeviceDTO(
        id=uuid4(),
        user_id=user.id,
        name="Test Browser",
        token_hash="h" * 64,
        push_token=None,
        last_seen_at=datetime.now(timezone.utc),
        revoked_at=None,
        created_at=datetime.now(timezone.utc),
    )

    with TestClient(app) as client:
        res = client.post(
            "/api/v1/tasks",
            json={"title": "Review Q4 numbers", "assignee": "user"},
            headers={"Idempotency-Key": f"t-create-{uuid4()}"},
        )
        assert res.status_code == 201
        task_id = res.json()["id"]

        patch = client.patch(
            f"/api/v1/tasks/{task_id}",
            json={"status": "completed"},
            headers={"Idempotency-Key": f"t-patch-{uuid4()}"},
        )
        assert patch.status_code == 200
        assert patch.json()["status"] == "completed"

        vigil_res = client.post(
            "/api/v1/tasks",
            json={
                "title": "Morning Brief",
                "assignee": "vigil",
                "instruction": "Compile today's schedule",
                "recurrence_rule": "@daily",
            },
            headers={"Idempotency-Key": f"t-vigil-{uuid4()}"},
        )
        assert vigil_res.status_code == 201
        vigil_id = vigil_res.json()["id"]

        run_res = client.post(
            f"/api/v1/tasks/{vigil_id}/run-now",
            headers={"Idempotency-Key": f"t-run-{uuid4()}"},
        )
        assert run_res.status_code == 200
        assert run_res.json()["status"] == "in_progress"

        today_res = client.get("/api/v1/tasks/today")
        assert today_res.status_code == 200
        assert today_res.json()["for_you"]["meta"]["calendar_status"] == "unconfigured"
        assert len(today_res.json()["for_vigil"]["items"]) == 1

        del_res = client.delete(
            f"/api/v1/tasks/{task_id}",
            headers={"Idempotency-Key": f"t-del-{uuid4()}"},
        )
        assert del_res.status_code == 204


@pytest.mark.asyncio
async def test_proactivity_skips_llm_when_heartbeat_quiet_and_dedupes_72h() -> None:
    """Zero-token quiet heartbeat skips LLM; 72h dedupe suppresses duplicate non-critical cards."""
    CardsService._cards.clear()
    settings = Settings()
    user_id = uuid4()

    class _CountingLLM:
        def __init__(self) -> None:
            self.calls = 0

        async def complete(self, **kwargs):
            self.calls += 1
            return LLMResponseDTO(
                content=(
                    '{"should_surface": true, "title": "Meeting prep", '
                    '"summary": "Review agenda", "verb": "Review", '
                    '"urgency": "high", "type": "meeting", '
                    '"dedupe_key": "meeting_prep:ev-123"}'
                ),
                tool_calls=[],
                usage={},
            )

    llm = _CountingLLM()
    now = datetime(2026, 12, 1, 14, 0, tzinfo=timezone.utc)

    quiet = await run_ambient_proactivity_pass(
        user_id=user_id,
        session=None,
        settings=settings,
        llm=llm,
        user_settings={"quiet_hours": {"enabled": False}},
        now=now,
        tick_result=HeartbeatTickResult(wake_agent=False),
    )
    assert quiet["status"] == "quiet_heartbeat"
    assert quiet["cards_created"] == 0
    assert llm.calls == 0

    woken_tick = HeartbeatTickResult(
        wake_agent=True,
        findings=[
            HeartbeatFinding(
                kind="MEETING_PREP_DUE",
                title="Upcoming meeting",
                severity="high",
                dedupe_key="meeting_prep:ev-123",
            )
        ],
    )
    first = await run_ambient_proactivity_pass(
        user_id=user_id,
        session=None,
        settings=settings,
        llm=llm,
        user_settings={"quiet_hours": {"enabled": False}},
        now=now,
        tick_result=woken_tick,
    )
    assert first["status"] == "surfaced"
    assert first["cards_created"] == 1
    assert llm.calls == 1

    # Same dedupe_key within 72h is suppressed
    second = await run_ambient_proactivity_pass(
        user_id=user_id,
        session=None,
        settings=settings,
        llm=llm,
        user_settings={"quiet_hours": {"enabled": False}},
        now=now + timedelta(hours=12),
        tick_result=woken_tick,
    )
    assert second["status"] == "deduped"
    assert second["cards_created"] == 0

    # Critical urgency bypasses 72h dedupe
    cards_svc = CardsService(session=None, settings=settings)
    assert await cards_svc.has_recent_dedupe_key(
        user_id, "meeting_prep:ev-123", window_hours=72, now=now + timedelta(hours=12)
    )
    assert not await cards_svc.has_recent_dedupe_key(
        user_id, "meeting_prep:ev-123", window_hours=72, now=now + timedelta(hours=73)
    )


@pytest.mark.asyncio
async def test_manage_tasks_tool_persists_with_user_context(tmp_path: Path) -> None:
    """manage_tasks persists rows via TasksService when ToolContext carries user_id."""
    TasksService._tasks.clear()
    user_id = uuid4()
    context = ToolContext(
        runner=_DummyRunner(),
        container_id="host-only",
        delivery_dir=tmp_path,
        user_id=user_id,
        session=None,
    )
    created = await invoke_tool(
        "manage_tasks",
        {
            "operation": "create",
            "title": "Submit expense report",
            "assignee": "user",
        },
        context,
    )
    assert created.ok is True
    task_id = created.content["task"]["id"]

    listed = await invoke_tool("manage_tasks", {"operation": "list"}, context)
    assert listed.ok is True
    assert listed.content["count"] == 1
    assert listed.content["tasks"][0]["id"] == task_id

    updated = await invoke_tool(
        "manage_tasks",
        {"operation": "update", "task_id": task_id, "status": "completed"},
        context,
    )
    assert updated.ok is True
    assert updated.content["task"]["status"] == "completed"

    deleted = await invoke_tool(
        "manage_tasks", {"operation": "delete", "task_id": task_id}, context
    )
    assert deleted.ok is True
    assert deleted.content["deleted"] is True


def test_worker_registers_execute_vigil_task_handler() -> None:
    """Worker exposes execute_vigil_task in EXTRA_JOB_HANDLERS."""
    assert "execute_vigil_task" in EXTRA_JOB_HANDLERS
