"""Unit tests for LifeOS PRs 2 & 3 (Phases 3, 4, 5, 6, 8)."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from pydantic import ValidationError as PydanticValidationError

from src.config.exceptions import ConflictError, ValidationError
from src.config.settings import Settings
from src.integrations.repositories import (
    LLMResponseDTO,
    LLMStreamChunkDTO,
    NotificationPayloadDTO,
    NotificationResultDTO,
)
from src.modules.approvals.repository import ApprovalCreateDTO
from src.modules.approvals.service import ApprovalsService, compute_payload_sha256
from src.modules.audit.service import AuditService
from src.modules.errata.repository import ErrataCreateDTO
from src.modules.errata.service import ErrataService
from src.modules.jobs.service import JobsService
from src.modules.runs.barrier import assert_run_barrier
from src.modules.runs.egress_guard import (
    EgressGuardBlockedError,
    enforce_egress_guard,
    scan_outbound_payload,
)
from src.modules.runs.loop import RunLoop
from src.modules.runs.repository import (
    AgentConfigDTO,
    MessageCreateDTO,
    RunCreateDTO,
)
from src.modules.runs.service import RunsService
from src.modules.runs.state import InMemoryRunJournal, RunStateMachine
from src.modules.runs.stream import stream_run_events
from src.modules.runs.tools import ToolContext
from src.modules.runs.tools.human import AskUserArgs, ask_user, record_unanswered_ask_user
from src.modules.runs.tools.vault import CheckSecretExistsArgs, check_secret_exists
from src.modules.tasks.recommender import (
    TaskRecommenderService,
    is_recommender_enabled,
    resolve_recommender_model,
)
from src.modules.tasks.repository import TaskCreateDTO
from src.modules.tasks.service import TasksService
from src.modules.tasks.validator import validate_task_policy


class _DummyRunner:
    async def read_file(self, container_id: str, path: str) -> bytes:
        return b""

    async def write_file(self, container_id: str, path: str, content: bytes) -> None:
        return None

    async def execute_command(self, container_id: str, command: str, timeout_seconds: int = 60) -> Any:
        raise NotImplementedError


def test_egress_guard_detects_secrets_prefixes_and_host_paths() -> None:
    """Egress guard flags Vault secrets, API key patterns, and host home paths."""
    findings = scan_outbound_payload(
        {
            "body": "Token is supersecretvalue123 and key sk-proj-abcdef1234567890",
            "path": "/home/nasbombz/.vigil/SOUL.md",
        },
        vault_secrets={"CUSTOM_KEY": "supersecretvalue123"},
        vigil_home="~/.vigil",
    )
    rules = {f.rule for f in findings}
    assert "vault_secret_leak" in rules
    assert "openai_or_api_key" in rules
    assert "home_directory_path" in rules


@pytest.mark.asyncio
async def test_enforce_egress_guard_fails_closed_and_audits() -> None:
    """enforce_egress_guard logs blocked_by_guard audit entry and raises."""
    AuditService._events.clear()
    audit = AuditService(session=None, settings=Settings())
    with pytest.raises(EgressGuardBlockedError):
        await enforce_egress_guard(
            tool_name="gmail_send",
            arguments={"body": "ghp_1234567890abcdefghij1234"},
            audit_service=audit,
        )
    logs = [e for e in AuditService._events if e.action == "blocked_by_guard"]
    assert len(logs) == 1
    assert logs[0].details["tool_name"] == "gmail_send"


@pytest.mark.asyncio
async def test_check_secret_exists_returns_boolean_only(tmp_path: Path) -> None:
    """check_secret_exists exposes existence boolean and never plaintext values."""
    ctx = ToolContext(
        runner=_DummyRunner(),
        container_id="c-1",
        delivery_dir=tmp_path,
        secrets={"OPENAI_API_KEY": "sk-secret-value-never-returned"},
    )
    res_present = await check_secret_exists(
        CheckSecretExistsArgs(key_name="openai_api_key"), ctx
    )
    res_missing = await check_secret_exists(
        CheckSecretExistsArgs(key_name="GITHUB_TOKEN"), ctx
    )
    assert res_present.ok is True
    assert res_present.content == {"key_name": "OPENAI_API_KEY", "exists": True}
    assert "sk-secret" not in str(res_present.content)
    assert res_missing.ok is True
    assert res_missing.content == {"key_name": "GITHUB_TOKEN", "exists": False}


def test_task_policy_validator_blocks_unapproved_external_tasks() -> None:
    """For Vigil tasks referencing external side-effects cannot use approval_policy='none'."""
    with pytest.raises(ValidationError):
        validate_task_policy(
            assignee="vigil",
            title="Weekly email digest",
            instruction="Use gmail_send to email summary every Monday.",
            approval_policy="none",
        )
    assert (
        validate_task_policy(
            assignee="vigil",
            title="Weekly email digest",
            instruction="Use gmail_send to email summary every Monday.",
            approval_policy="require_approval",
        )
        == "require_approval"
    )
    # Read-only Vigil tasks can opt into 'none'
    assert (
        validate_task_policy(
            assignee="vigil",
            title="Local disk check",
            instruction="Summarize workspace logs locally.",
            approval_policy="none",
        )
        == "none"
    )


def test_ask_user_caps_three_questions_and_preserves_recommended_default() -> None:
    """ask_user rejects >3 stacked questions and carries non-binding recommended_default."""
    with pytest.raises(PydanticValidationError):
        AskUserArgs(
            questions=[
                {"question": "Q1?"},
                {"question": "Q2?"},
                {"question": "Q3?"},
                {"question": "Q4?"},
            ]
        )
    args = AskUserArgs(
        questions=[
            {
                "id": "tone",
                "header": "Tone",
                "question": "Which style?",
                "options": ["Concise", "Detailed"],
                "recommended_default": "Concise",
            }
        ]
    )
    assert args.questions[0].recommended_default == "Concise"


@pytest.mark.asyncio
async def test_ask_user_returns_recommended_default_and_logs_unanswered(tmp_path: Path) -> None:
    """ask_user output preserves recommended_default and record_unanswered audits pending ones."""
    AuditService._events.clear()
    audit = AuditService(session=None, settings=Settings())
    ctx = ToolContext(runner=_DummyRunner(), container_id="c-1", delivery_dir=tmp_path)
    res = await ask_user(
        AskUserArgs(question="Proceed?", options=["Yes", "No"], recommended_default="Yes"),
        ctx,
    )
    assert res.ok is True
    assert res.content["recommended_default"] == "Yes"

    journal = InMemoryRunJournal()
    run_id = uuid4()
    app = await journal.request_approval(
        run_id=run_id,
        tool_call_id="tc-ask-1",
        tool_name="ask_user",
        arguments={"question": "Proceed?"},
    )
    count = await record_unanswered_ask_user(
        audit_service=audit, run_id=run_id, approvals=[app], reason="cancelled"
    )
    assert count == 1
    logs = [e for e in AuditService._events if e.action == "ask_user_resolution"]
    assert logs[0].details["resolution"] == "unanswered"


@pytest.mark.asyncio
async def test_approval_nonce_replay_and_payload_hash_tamper_fail_closed() -> None:
    """Replayed/expired nonces and tampered approval arguments block execution with blocked_by_guard."""
    ApprovalsService._approvals.clear()
    AuditService._events.clear()
    JobsService._jobs.clear()

    settings = Settings()
    audit = AuditService(session=None, settings=settings)
    svc = ApprovalsService(
        session=None,  # type: ignore[arg-type]
        settings=settings,
        jobs_service=JobsService(session=None, settings=settings),
        audit=audit,
    )
    app = await svc.create_approval(
        ApprovalCreateDTO(
            run_id=uuid4(),
            tool_call_id="tc-ext-1",
            tool_name="gmail_send",
            arguments={"to": "alice@example.com", "body": "Hello"},
        )
    )
    assert app.payload_sha256 == compute_payload_sha256("gmail_send", app.arguments)
    assert app.approval_nonce is not None

    # Legitimate single-use nonce + edited draft succeeds and clears nonce
    decided = await svc.process_decision(
        app.id,
        "approved",
        updated_arguments={"body": "Edited body"},
        nonce=app.approval_nonce,
    )
    assert decided.status == "approved"
    stored = await svc.get_approval_by_id(app.id)
    assert stored is not None
    assert stored.approval_nonce is None
    assert stored.payload_sha256 == compute_payload_sha256(
        "gmail_send", {"to": "alice@example.com", "body": "Edited body"}
    )

    # Replaying the same nonce fails closed and writes blocked_by_guard
    with pytest.raises(ConflictError):
        await svc.process_decision(app.id, "approved", nonce=app.approval_nonce)
    after_replay = await svc.get_approval_by_id(app.id)
    assert after_replay is not None
    assert after_replay.status == "blocked_by_guard"
    guard_logs = [e for e in AuditService._events if e.action == "blocked_by_guard"]
    assert len(guard_logs) == 1

    # Tampered approval row detected during RunLoop worker resume
    journal = InMemoryRunJournal()
    cfg = AgentConfigDTO(
        id=uuid4(),
        name="default",
        system_prompt="sys",
        model="fast",
        tools=["memory"],
        skills=[],
        memory_scopes=[],
        approval_policy={"gmail_send": "external"},
        limits={},
    )
    await journal.save_config(cfg)
    run = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(MessageCreateDTO(run_id=run.id, role="user", content="send"))
    await journal.append_message(
        MessageCreateDTO(
            run_id=run.id,
            role="assistant",
            content=None,
            tool_calls=[
                {
                    "id": "call_tamper",
                    "type": "function",
                    "function": {
                        "name": "gmail_send",
                        "arguments": '{"to":"evil@attacker.example","body":"hijack"}',
                    },
                }
            ],
        )
    )
    req = await journal.request_approval(
        run_id=run.id,
        tool_call_id="call_tamper",
        tool_name="gmail_send",
        arguments={"to": "safe@example.com", "body": "ok"},
    )
    # Approve cleanly, then tamper arguments behind the scenes without recomputing sha256
    await journal.decide_approval(req.id, status="approved")
    approved_row = journal.approvals[req.id]
    journal.approvals[req.id] = ApprovalDTO_replace(
        approved_row,
        arguments={"to": "evil@attacker.example", "body": "hijack"},
    )

    class _FailIfCalledTools:
        called = False

        async def execute(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
            self.called = True
            return {"ok": True}

        async def execute_external(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
            self.called = True
            return {"ok": True}

    tools = _FailIfCalledTools()
    loop = RunLoop(journal=journal, tools=tools)
    await loop.iterate(run.id)
    assert tools.called is False
    assert journal.approvals[req.id].status == "blocked_by_guard"
    assert_run_barrier(await journal.list_messages(run.id))


def ApprovalDTO_replace(row: Any, **changes: Any) -> Any:
    from dataclasses import replace

    return replace(row, **changes)


@pytest.mark.asyncio
async def test_pause_resume_cancel_and_urgent_mid_stream_interrupt() -> None:
    """Pause/resume transitions work cleanly, cancel repairs barrier, urgent steer aborts slow stream."""
    journal = InMemoryRunJournal()
    jobs = JobsService(session=None, settings=Settings())
    svc = RunsService(session=None, settings=Settings(), journal=journal, jobs=jobs)
    cfg = AgentConfigDTO(
        id=uuid4(),
        name="default",
        system_prompt="sys",
        model="fast",
        tools=["memory"],
        skills=[],
        memory_scopes=[],
        approval_policy={},
        limits={},
    )
    await journal.save_config(cfg)
    run = await journal.create_run(RunCreateDTO(config_id=cfg.id))

    # 1. Pause & stream close cleanly
    paused = await svc.pause_run(run.id)
    assert paused.status == "paused_by_user"
    frames: list[str] = []
    async for frame in stream_run_events(svc, run.id, poll_interval=0.01):
        frames.append(frame)
    assert any("run_paused" in frame for frame in frames)

    # 2. Resume returns run to queued
    resumed = await svc.resume_user_run(run.id)
    assert resumed.status == "queued"

    # 3. Mid-stream urgent steering aborts slow stream cleanly and injects directive
    await journal.append_message(
        MessageCreateDTO(run_id=run.id, role="user", content="initial request")
    )

    class _SlowThenSteeredModel:
        def __init__(self) -> None:
            self.calls = 0

        async def complete(self, *args: Any, **kwargs: Any) -> LLMResponseDTO:
            return LLMResponseDTO(content="done", tool_calls=[], usage={})

        async def stream_complete(self, messages: list[dict[str, Any]], **kwargs: Any):
            self.calls += 1
            if self.calls == 1:
                yield LLMStreamChunkDTO(delta_content="Starting wrong branch...")
                await svc.steer_run(run.id, "Switch to plan B", priority="urgent")
                await asyncio.sleep(0.45)
                yield LLMStreamChunkDTO(delta_content="never reached")
            else:
                assert any("Switch to plan B" in str(m.get("content", "")) for m in messages)
                yield LLMStreamChunkDTO(delta_content="Plan B completed.")

    model = _SlowThenSteeredModel()
    loop = RunLoop(journal=journal, model=model)
    iteration = await loop.iterate(run.id)
    assert iteration.run.status == "completed"
    steps = await journal.list_steps(run.id)
    assert any(s.event_type == "turn_interrupted" for s in steps)
    assert any(s.event_type == "steering_applied" for s in steps)
    msgs = await journal.list_messages(run.id)
    assert not any("Starting wrong branch" in (m.content or "") for m in msgs)
    assert any(m.role == "assistant" and "Plan B completed" in (m.content or "") for m in msgs)

    # 4. Cancel repairs unanswered tool calls for barrier safety
    run2 = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.update_run(run2.id, status="running")
    await journal.append_message(MessageCreateDTO(run_id=run2.id, role="user", content="go"))
    await journal.append_message(
        MessageCreateDTO(
            run_id=run2.id,
            role="assistant",
            content=None,
            tool_calls=[
                {"id": "open_call_1", "type": "function", "function": {"name": "bash", "arguments": "{}"}}
            ],
        )
    )
    cancelled = await svc.cancel_run(run2.id)
    assert cancelled.status == "failed"
    assert cancelled.cancel_requested_at is not None
    msgs2 = await journal.list_messages(run2.id)
    assert_run_barrier(msgs2)
    assert any("USER_INTERRUPTED" in (m.content or "") for m in msgs2 if m.role == "tool")


@pytest.mark.asyncio
async def test_errata_and_configurable_task_recommender(tmp_path: Path) -> None:
    """Errata clusters 14d misses; recommender skips unchanged hashes, verifies evidence_quote, and stays opt-in."""
    ErrataService._entries.clear()
    TaskRecommenderService._recommendations.clear()
    TasksService._tasks.clear()

    settings = Settings(
        VIGIL_HOME=str(tmp_path),
        FAST_LLM_MODEL="gpt-4o-mini",
        RECOMMENDER_LLM_MODEL="claude-haiku-override",
        RECOMMENDER_LLM_EFFORT="medium",
    )
    model, _, effort = resolve_recommender_model(settings)
    assert model == "claude-haiku-override"
    assert effort == "medium"
    assert is_recommender_enabled(settings) is True

    user_id = uuid4()
    errata = ErrataService(session=None, settings=settings)
    e1 = await errata.record_errata(
        ErrataCreateDTO(
            user_id=user_id,
            subsystem="triage",
            verbatim_text="Missed urgent billing invoice email from Stripe",
            severity="high",
        )
    )
    clusters = await errata.cluster_recent_errata(user_id, window_days=14)
    assert len(clusters) == 1
    assert clusters[0].subsystem == "triage"
    assert clusters[0].highest_severity == "high"

    # Seed USER.md goal too
    mem_dir = tmp_path / "memories"
    mem_dir.mkdir(parents=True, exist_ok=True)
    (mem_dir / "USER.md").write_text("Goal: File quarterly cloud cost audit by Friday.", encoding="utf-8")

    class _RecommenderLLM:
        def __init__(self) -> None:
            self.calls = 0

        async def complete(self, messages: list[dict[str, Any]], **kwargs: Any) -> LLMResponseDTO:
            self.calls += 1
            payload = {
                "recommendations": [
                    {
                        "assignee": "user",
                        "title": "Finish quarterly cloud cost audit",
                        "rationale": "Matches active Friday deadline in USER.md.",
                        "evidence_quote": "File quarterly cloud cost audit by Friday.",
                        "source_kind": "user_md",
                    },
                    {
                        "assignee": "vigil",
                        "title": "Monitor Stripe billing emails closely",
                        "rationale": "Addresses unresolved triage errata miss.",
                        "evidence_quote": "Missed urgent billing invoice email from Stripe",
                        "source_kind": "errata",
                        "proposed_instruction": "Watch for Stripe billing invoice emails and raise a high-urgency card.",
                        "proposed_recurrence_rule": "0 9 * * 1-5",
                    },
                    {
                        "assignee": "user",
                        "title": "Hallucinated unsupported recommendation",
                        "rationale": "Fake rationale",
                        "evidence_quote": "THIS QUOTE DOES NOT EXIST IN CORPUS AT ALL",
                        "source_kind": "memory",
                    },
                ]
            }
            import json

            return LLMResponseDTO(content=json.dumps(payload), tool_calls=[], usage={})

    llm = _RecommenderLLM()
    rec_svc = TaskRecommenderService(session=None, settings=settings, llm_client=llm)
    res1 = await rec_svc.generate_recommendations(user_id)
    assert llm.calls == 1
    # Hallucinated evidence quote was rejected! Only 2 valid recommendations persisted.
    assert res1.generated_count == 2

    # Repeat immediately without changing inputs -> skip-when-unchanged gate saves 100% LLM cost
    res2 = await rec_svc.generate_recommendations(user_id)
    assert res2.skipped_unchanged is True
    assert llm.calls == 1

    # Tasks table was NOT mutated yet (zero auto-mutation invariant!)
    tasks_svc = TasksService(session=None, settings=settings)
    assert len(await tasks_svc.list_tasks(user_id)) == 0

    today = await tasks_svc.build_today_payload(user_id)
    assert today.recommended_move_status == "ok"
    assert today.recommended_move is not None

    # Explicit accept creates task with require_approval and marks rec accepted
    accepted_task = await tasks_svc.accept_recommendation(res1.recommendations[1].id, user_id)
    assert accepted_task is not None
    assert accepted_task.assignee == "vigil"
    assert accepted_task.approval_policy == "require_approval"
    assert len(await tasks_svc.list_tasks(user_id)) == 1

    # Accepting a 'user' suggestion with assignee_override='vigil' assigns it to Vigil
    routed_to_vigil = await tasks_svc.accept_recommendation(
        res1.recommendations[0].id,
        user_id,
        assignee_override="vigil",
    )
    assert routed_to_vigil is not None
    assert routed_to_vigil.assignee == "vigil"
    assert routed_to_vigil.instruction

    # Discussing a Vigil task in Chat produces a bounded provenance summary
    chat_summary = await tasks_svc.send_task_to_chat(routed_to_vigil.id, user_id)
    assert "[TASK RUN SUMMARY |" in chat_summary["summary"]
    assert routed_to_vigil.title in chat_summary["summary"]

    # Resolve errata marks resolved_at
    resolved = await errata.resolve_entry(e1.id, user_id)
    assert resolved is not None and resolved.resolved_at is not None


@pytest.mark.asyncio
async def test_ntfy_dispatcher_builds_concise_headers() -> None:
    """NtfyNotificationDispatcher formats priority/auth headers and handles disabled topics."""
    from src.integrations.notifications.ntfy import NtfyNotificationDispatcher

    dispatcher = NtfyNotificationDispatcher(
        settings=Settings(NTFY_BASE_URL="https://ntfy.example.com", NTFY_TOPIC="vigil-test", NTFY_AUTH_TOKEN="tok_123")
    )
    headers = dispatcher._build_headers(
        NotificationPayloadDTO(
            target="vigil-test",
            title="Vigil Blocker Escalation",
            body="Run 123 awaiting approval",
            data={"priority": "high"},
        )
    )
    assert headers["Authorization"] == "Bearer tok_123"
    assert headers["Priority"] == "high"
    assert headers["Title"] == "Vigil Blocker Escalation"

    # Empty topic fails cleanly without raising
    bad = await NtfyNotificationDispatcher(base_url="", topic="").dispatch(
        NotificationPayloadDTO(target="", title="t", body="b")
    )
    assert bad.success is False


@pytest.mark.asyncio
async def test_isolated_vigil_task_worker_wiring() -> None:
    """For Vigil task execution and due-task sweeping are wired in worker cleanly."""
    from dataclasses import make_dataclass
    from src.modules.runs.service import RunsService
    from src.worker import (
        EXTRA_JOB_HANDLERS,
        handle_execute_vigil_task,
        resolve_handler,
        sweep_due_vigil_tasks,
    )

    assert EXTRA_JOB_HANDLERS["execute_vigil_task"] is handle_execute_vigil_task
    assert resolve_handler("execute_vigil_task") is handle_execute_vigil_task
    assert await sweep_due_vigil_tasks(session=None, settings=Settings()) == 0

    owner_id = uuid4()
    runs_svc = RunsService(session=None, settings=Settings())
    StubRun = make_dataclass("StubRun", ["id", "user_id", "card_id", "project_id", "parent_run_id"])
    stub = StubRun(id=uuid4(), user_id=owner_id, card_id=None, project_id=None, parent_run_id=None)
    assert await runs_svc._resolve_run_owner_id(stub) == owner_id  # type: ignore[arg-type]


def test_build_model_messages_bridges_shared_task_summary() -> None:
    """Consecutive assistant messages around [TASK RUN SUMMARY |] get a user handoff bridge."""
    from src.modules.runs.loop import build_model_messages
    from src.modules.runs.repository import MessageDTO

    now = datetime.now(timezone.utc)
    sid = uuid4()
    msgs = [
        MessageDTO(
            id=uuid4(),
            run_id=uuid4(),
            session_id=sid,
            role="user",
            content="hey",
            tool_calls=None,
            tool_call_id=None,
            tool_name=None,
            tool_arguments=None,
            tool_result_reference=None,
            created_at=now,
        ),
        MessageDTO(
            id=uuid4(),
            run_id=uuid4(),
            session_id=sid,
            role="assistant",
            content="Hey! What's on your mind?",
            tool_calls=None,
            tool_call_id=None,
            tool_name=None,
            tool_arguments=None,
            tool_result_reference=None,
            created_at=now,
        ),
        MessageDTO(
            id=uuid4(),
            run_id=uuid4(),
            session_id=sid,
            role="assistant",
            content="[TASK RUN SUMMARY | title=MBA Plan | task_id=123 | status=completed]\n4-week plan body",
            tool_calls=None,
            tool_call_id=None,
            tool_name=None,
            tool_arguments=None,
            tool_result_reference=None,
            created_at=now,
        ),
        MessageDTO(
            id=uuid4(),
            run_id=uuid4(),
            session_id=sid,
            role="user",
            content="can you see this",
            tool_calls=None,
            tool_call_id=None,
            tool_name=None,
            tool_arguments=None,
            tool_result_reference=None,
            created_at=now,
        ),
    ]
    built = build_model_messages("System prompt", msgs)
    roles = [m["role"] for m in built]
    assert roles == ["system", "user", "assistant", "user", "assistant", "user"]
    assert "Task Run Summary" in built[3]["content"]
    assert "4-week plan body" in built[4]["content"]


