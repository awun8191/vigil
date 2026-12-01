"""Unit tests for the Pi-style harness redesign (Steps 2-5)."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest

from connectors.gmail.server import GmailMCPServer
from src.config.settings import Settings
from src.integrations.repositories import LLMResponseDTO
from src.modules.cards.service import CardsService
from src.modules.jobs.proactivity import (
    is_within_quiet_hours,
    normalize_single_word_verb,
    resolve_user_quiet_hours,
    run_ambient_proactivity_pass,
)
from src.modules.memory.store import MemoryStore
from src.modules.runs.core_context import (
    CORE_PHILOSOPHY_AND_BRAINSTORMING,
    DEFAULT_BASE_IDENTITY,
    build_core_system_prompt,
)
from src.modules.runs.repository import AgentConfigDTO, MessageCreateDTO
from src.modules.runs.service import RunsService
from src.modules.runs.tools import TOOLS
from src.modules.skills.service import BUNDLED_SKILLS_ROOT, read_manifest
from src.worker import PermanentJobError, resolve_handler
from tests.unit.test_job_dispatch import make_context, make_job


async def test_core_prompt_is_slim_and_embeds_six_principles(tmp_path: Path) -> None:
    """Core identity + philosophy stays under 300 words and carries the 6 universal principles."""
    combined = f"{DEFAULT_BASE_IDENTITY}\n\n{CORE_PHILOSOPHY_AND_BRAINSTORMING}"
    word_count = len(combined.split())
    assert 150 <= word_count < 300, f"Expected <300-word core prompt, got {word_count} words"

    store = MemoryStore(home_dir=tmp_path)
    prompt = await build_core_system_prompt(store=store)
    for principle in (
        "Verify before asserting",
        "Read primary sources, not just previews",
        "Do the unblocked work first, then ask once",
        "Current conversation always overrides stored memory",
        "Talk like a capable peer, not a template",
        "Verify math and units with Python",
        "Audit before replying",
        "Never use em dashes",
        "Load once per conversation",
    ):
        assert principle in prompt
    assert "## Ambient Proactivity" not in prompt


def test_specialized_instructions_live_in_tool_schemas() -> None:
    """Tool-specific rules live in tool descriptions rather than DEFAULT_BASE_IDENTITY."""
    assert "a2ui_surface" in TOOLS["create_widget"].description
    assert "deliver_file" in TOOLS["create_widget"].description
    assert "KeyValueList" in TOOLS["create_widget"].description
    assert "firecrawl" in TOOLS["browser_navigate"].description
    assert ".pdf" in TOOLS["read_document"].description
    assert ".png" in TOOLS["view_image"].description
    assert ".md" in TOOLS["read"].description
    assert "non-interactive" in TOOLS["bash"].description
    assert "at most once per topic" in TOOLS["ask_user"].description
    assert "at most once per active conversation" in TOOLS["skill_load"].description
    assert "NOT auto-injected" in TOOLS["memory_search"].description
    assert "create_widget" in TOOLS["generate_document"].description
    assert "/workspace" in TOOLS["deliver_file"].description

    gmail_tools = {t["name"]: t["description"] for t in GmailMCPServer.TOOL_DEFINITIONS}
    assert "Markdown" in gmail_tools["gmail_create_draft"]
    assert "approval card" in gmail_tools["gmail_send"]


@pytest.mark.asyncio
async def test_personalized_run_prompt_does_not_auto_recall_semantic_memory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """_build_personalized_run_prompt omits automatic semantic chunk injection."""
    monkeypatch.setenv("VIGIL_HOME", str(tmp_path))
    settings = Settings(APP_ENV="test", VIGIL_HOME=str(tmp_path))
    service = RunsService(session=None, settings=settings)

    class _FakeSession:
        async def execute(self, *args: Any, **kwargs: Any) -> Any:
            raise AssertionError("No automatic semantic memory query should execute")

    # Even with a session present, search_memory must not be invoked automatically.
    def _fail_if_called(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("MemoryService.search_memory must not run on every turn")

    monkeypatch.setattr(
        "src.modules.memory.service.MemoryService.search_memory",
        _fail_if_called,
    )

    cfg = AgentConfigDTO(
        id=uuid4(),
        name="vigil-default",
        system_prompt="",
        model="test-model",
        tools=list(TOOLS.keys()),
        skills=["brainstorming", "vigil-agent"],
        memory_scopes=["global"],
        approval_policy={"ask_user": "external"},
        limits={"max_cost_micros": 0},
    )
    await service.save_agent_config(cfg)
    run = await service.start_run(cfg.id, initial_prompt="Brainstorm a SaaS idea in Nigeria")
    await service.journal.append_message(
        MessageCreateDTO(run_id=run.id, role="user", content="Brainstorm a SaaS idea in Nigeria")
    )

    # Simulate an active session attribute on service without real DB
    service.session = _FakeSession()  # type: ignore[assignment]
    prompt = await service._build_personalized_run_prompt(run, cfg)
    assert prompt is not None
    assert "## RECALLED PAST CONTEXT" not in prompt
    assert "## Ambient Proactivity" not in prompt


def test_brainstorming_skill_enforces_intake_lock_and_prose_rules() -> None:
    """Brainstorming skill separates Turn 1 intake from prose follow-ups and bans headers."""
    skill_dir = BUNDLED_SKILLS_ROOT / "brainstorming"
    manifest = read_manifest(skill_dir)
    assert manifest.name == "brainstorming"

    body = (skill_dir / "SKILL.md").read_text(encoding="utf-8")
    assert "\u2014" not in body
    assert "Turn 1" in body
    assert "Subsequent Turns" in body
    assert "memory_search" in body
    assert "allow_other=True" in body
    assert "Problem:" in body and "Ban rigid template headers" in body


def test_quiet_hours_and_single_word_verb_helpers() -> None:
    """Quiet-hours checks handle overnight windows, timezones, and disabled state."""
    # Overnight 22:00 -> 07:00 UTC
    assert is_within_quiet_hours(
        datetime(2026, 11, 29, 23, 0, tzinfo=timezone.utc),
        start_hour=22,
        end_hour=7,
        tz_name="UTC",
    )
    assert is_within_quiet_hours(
        datetime(2026, 11, 29, 6, 30, tzinfo=timezone.utc),
        start_hour=22,
        end_hour=7,
        tz_name="UTC",
    )
    assert not is_within_quiet_hours(
        datetime(2026, 11, 29, 12, 0, tzinfo=timezone.utc),
        start_hour=22,
        end_hour=7,
        tz_name="UTC",
    )
    # Lagos is UTC+1: 21:30 UTC == 22:30 WAT (inside 22..7 quiet window)
    assert is_within_quiet_hours(
        datetime(2026, 11, 29, 21, 30, tzinfo=timezone.utc),
        start_hour=22,
        end_hour=7,
        tz_name="Africa/Lagos",
    )
    # Disabled when start == end
    assert not is_within_quiet_hours(
        datetime(2026, 11, 29, 23, 0, tzinfo=timezone.utc),
        start_hour=22,
        end_hour=22,
        tz_name="UTC",
    )
    assert normalize_single_word_verb("  send email now ") == "Send"
    assert normalize_single_word_verb(None) == "Review"


@pytest.mark.asyncio
async def test_ambient_proactivity_worker_respects_quiet_hours_and_raises_home_cards(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Ambient proactivity skips quiet hours and renders Home cards with include_proactivity=True."""
    monkeypatch.setenv("VIGIL_HOME", str(tmp_path))
    CardsService._cards.clear()
    settings = Settings(APP_ENV="test", VIGIL_HOME=str(tmp_path))
    user_id = uuid4()

    class _FakeLLM:
        def __init__(self) -> None:
            self.calls: list[list[dict[str, Any]]] = []

        async def complete(
            self,
            messages: list[dict[str, Any]],
            tools: list[dict[str, Any]] | None = None,
            temperature: float = 0.7,
            tier: str = "reasoning",
            max_tokens: int | None = None,
        ) -> LLMResponseDTO:
            self.calls.append(messages)
            return LLMResponseDTO(
                content=(
                    '{"should_surface": true, "title": "Pending reply to Sarah", '
                    '"summary": "Draft has waited 2 days.", "verb": "Send", '
                    '"urgency": "high", "type": "email", "thread_id": "thr-sarah", '
                    '"initial_prompt": "Review and send the draft to Sarah."}'
                ),
                tool_calls=[],
                usage={},
            )

    llm = _FakeLLM()
    store = MemoryStore(home_dir=tmp_path)

    # 1. Inside quiet hours (23:00 UTC) -> skipped, LLM not called, no cards created
    skipped = await run_ambient_proactivity_pass(
        user_id=user_id,
        session=None,
        settings=settings,
        llm=llm,
        user_settings={"quiet_hours": {"enabled": True, "start_hour": 22, "end_hour": 7, "timezone": "UTC"}},
        store=store,
        now=datetime(2026, 11, 29, 23, 0, tzinfo=timezone.utc),
    )
    assert skipped["status"] == "skipped_quiet_hours"
    assert skipped["cards_created"] == 0
    assert llm.calls == []

    # 2. Outside quiet hours (14:00 UTC) -> uses include_proactivity=True and surfaces a Home card
    surfaced = await run_ambient_proactivity_pass(
        user_id=user_id,
        session=None,
        settings=settings,
        llm=llm,
        user_settings={"quiet_hours": {"enabled": True, "start_hour": 22, "end_hour": 7, "timezone": "UTC"}},
        store=store,
        now=datetime(2026, 11, 29, 14, 0, tzinfo=timezone.utc),
    )
    assert surfaced["status"] == "surfaced"
    assert surfaced["cards_created"] == 1
    assert surfaced["verb"] == "Send"
    assert len(llm.calls) == 1
    assert "## Ambient Proactivity (Background Job)" in llm.calls[0][0]["content"]

    cards = await CardsService(session=None, settings=settings).list_cards_by_user(user_id)
    assert len(cards) == 1
    assert cards[0].verb == "Send"
    assert cards[0].proactivity_tag == "Ambient Check-In"
    assert cards[0].actions[0].label == "Send"


@pytest.mark.asyncio
async def test_worker_ambient_proactivity_handler_validates_payload() -> None:
    """worker.resolve_handler finds ambient_proactivity and rejects invalid user_id."""
    handler = resolve_handler("ambient_proactivity")
    with pytest.raises(PermanentJobError):
        await handler(make_job("ambient_proactivity", payload={}), make_context())
    with pytest.raises(PermanentJobError):
        await handler(make_job("ambient_proactivity", payload={"user_id": "not-a-uuid"}), make_context())
    enabled, start_h, end_h, tz = resolve_user_quiet_hours(None, Settings(APP_ENV="test"))
    assert (enabled, start_h, end_h, tz) == (True, 22, 7, "UTC")


@pytest.mark.asyncio
async def test_llm_client_stream_complete_emits_reasoning_deltas() -> None:
    """LLMClient.stream_complete forwards delta.reasoning_content / delta.reasoning chunks."""
    import json
    from contextlib import asynccontextmanager

    from src.integrations.llm.client import LLMClient

    sse_lines = [
        f"data: {json.dumps({'choices': [{'delta': {'reasoning_content': 'Checking '}}]})}",
        f"data: {json.dumps({'choices': [{'delta': {'reasoning': 'details...'}}]})}",
        f"data: {json.dumps({'choices': [{'delta': {'content': 'Done.'}, 'finish_reason': 'stop'}]})}",
        "data: [DONE]",
    ]

    class _FakeResp:
        def raise_for_status(self) -> None:
            return None

        async def aiter_lines(self):
            for line in sse_lines:
                yield line

    class _FakeHttp:
        @asynccontextmanager
        async def stream(self, *args: Any, **kwargs: Any):
            yield _FakeResp()

    settings = Settings(APP_ENV="development", REASONING_LLM_API_KEY="sk-test")
    client = LLMClient(settings=settings, client=_FakeHttp())  # type: ignore[arg-type]
    chunks = [
        chunk
        async for chunk in client.stream_complete(
            [{"role": "user", "content": "hi"}],
            tier="reasoning",
        )
    ]
    reasoning_parts = [c.delta_reasoning for c in chunks if c.delta_reasoning]
    content_parts = [c.delta_content for c in chunks if c.delta_content]
    assert reasoning_parts == ["Checking ", "details..."]
    assert content_parts == ["Done."]


@pytest.mark.asyncio
async def test_run_loop_streams_reasoning_deltas_before_content() -> None:
    """RunLoop._infer_streaming flushes reasoning deltas as live thought steps."""
    from src.integrations.repositories import LLMStreamChunkDTO
    from src.modules.runs.repository import RunCreateDTO
    from src.modules.runs.state import InMemoryRunJournal
    from tests.unit.loop_fakes import FakeToolExecutor, RecordingObserver, ScriptedModel, agent_config

    class _ReasoningStreamModel(ScriptedModel):
        async def stream_complete(
            self,
            messages: list[dict[str, Any]],
            tools: list[dict[str, Any]] | None = None,
            temperature: float = 0.7,
            tier: str = "reasoning",
            max_tokens: int | None = None,
        ):
            yield LLMStreamChunkDTO(delta_reasoning="Thinking through step one. " * 3, done=False)
            yield LLMStreamChunkDTO(delta_content="Final answer.", done=False)
            yield LLMStreamChunkDTO(delta_content="", done=True, finish_reason="stop", usage={"prompt_tokens": 5, "completion_tokens": 5})

    journal = InMemoryRunJournal()
    cfg = agent_config()
    await journal.save_config(cfg)
    run = await journal.create_run(RunCreateDTO(config_id=cfg.id, status="queued"))
    await journal.append_message(MessageCreateDTO(run_id=run.id, role="user", content="hello"))

    service = RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        llm=_ReasoningStreamModel([]),
        journal=journal,
        tools=FakeToolExecutor(),
    )
    result = await service.process(run.id, observer=RecordingObserver())
    assert result.status == "completed"

    steps = await journal.list_steps(run.id)
    reasoning_steps = [
        s for s in steps if s.event_type == "thought" and s.payload.get("stage") == "reasoning"
    ]
    delta_steps = [s for s in steps if s.event_type == "message_delta"]
    assert len(reasoning_steps) >= 1
    assert "Thinking through step one." in "".join(s.payload["delta"] for s in reasoning_steps)
    assert len(delta_steps) >= 1
    assert reasoning_steps[0].step_number < delta_steps[0].step_number


@pytest.mark.asyncio
async def test_llm_client_applies_reasoning_effort_safely() -> None:
    """LLMClient sends reasoning_effort for muse-spark or explicit overrides, not arbitrary models."""
    from contextlib import asynccontextmanager

    from src.integrations.llm.client import LLMClient

    captured_payloads: list[dict[str, Any]] = []

    class _FakeResp:
        def raise_for_status(self) -> None:
            return None

        async def aiter_lines(self):
            yield 'data: {"choices": [{"delta": {"content": "ok"}, "finish_reason": "stop"}]}'
            yield "data: [DONE]"

    class _FakeHttp:
        @asynccontextmanager
        async def stream(self, *args: Any, **kwargs: Any):
            captured_payloads.append(kwargs["json"])
            yield _FakeResp()

    # 1) muse-spark defaults to low (reasoning) and minimal (fast)
    muse_client = LLMClient(
        settings=Settings(
            APP_ENV="development",
            REASONING_LLM_API_KEY="sk-test",
            REASONING_LLM_MODEL="muse-spark-1.3-contributor",
            FAST_LLM_API_KEY="sk-test",
            FAST_LLM_MODEL="muse-spark-1.3-contributor",
        ),
        client=_FakeHttp(),  # type: ignore[arg-type]
    )
    async for _ in muse_client.stream_complete([{"role": "user", "content": "hi"}], tier="reasoning"):
        pass
    async for _ in muse_client.stream_complete([{"role": "user", "content": "hi"}], tier="fast"):
        pass

    assert captured_payloads[0]["reasoning_effort"] == "low"
    assert captured_payloads[1]["reasoning_effort"] == "minimal"

    # 2) Non-muse model omits reasoning_effort unless explicitly configured
    gpt_client = LLMClient(
        settings=Settings(
            APP_ENV="development",
            FAST_LLM_API_KEY="sk-test",
            FAST_LLM_MODEL="gpt-4o-mini",
            REASONING_LLM_API_KEY="sk-test",
            REASONING_LLM_MODEL="gpt-4o",
            REASONING_LLM_EFFORT="medium",
        ),
        client=_FakeHttp(),  # type: ignore[arg-type]
    )
    async for _ in gpt_client.stream_complete([{"role": "user", "content": "hi"}], tier="fast"):
        pass
    async for _ in gpt_client.stream_complete([{"role": "user", "content": "hi"}], tier="reasoning"):
        pass

    assert "reasoning_effort" not in captured_payloads[2]
    assert captured_payloads[3]["reasoning_effort"] == "medium"


@pytest.mark.asyncio
async def test_session_context_usage_reports_live_breakdown_and_provider_prompt_tokens() -> None:
    """RunsService.get_session_context_usage returns system/tool/history tokens and last_prompt."""
    from uuid import uuid4

    from src.integrations.repositories import LLMStreamChunkDTO
    from src.modules.runs.repository import MessageCreateDTO, RunCreateDTO
    from src.modules.runs.service import RunsService
    from src.modules.runs.state import InMemoryRunJournal
    from tests.unit.loop_fakes import FakeToolExecutor, RecordingObserver, ScriptedModel, agent_config

    class _CountingModel(ScriptedModel):
        async def stream_complete(
            self,
            messages: list[dict[str, Any]],
            tools: list[dict[str, Any]] | None = None,
            temperature: float = 0.7,
            tier: str = "reasoning",
            max_tokens: int | None = None,
        ):
            yield LLMStreamChunkDTO(delta_content="Done.", done=False)
            yield LLMStreamChunkDTO(
                delta_content="",
                done=True,
                finish_reason="stop",
                usage={"prompt_tokens": 12_345, "completion_tokens": 25},
            )

    journal = InMemoryRunJournal()
    cfg = agent_config(tools=["memory_search"])
    journal.configs[cfg.id] = cfg
    session_id = uuid4()
    run = await journal.create_run(RunCreateDTO(config_id=cfg.id))
    await journal.append_message(
        MessageCreateDTO(
            run_id=run.id,
            session_id=session_id,
            role="user",
            content="Check my context size please.",
        )
    )

    service = RunsService(
        session=None,
        settings=Settings(APP_ENV="test", CONTEXT_TOKEN_LIMIT=64_000),
        llm=_CountingModel([]),
        journal=journal,
        tools=FakeToolExecutor(),
    )
    await service.process(run.id, observer=RecordingObserver())

    usage = await service.get_session_context_usage(session_id)
    assert usage.session_id == session_id
    assert usage.context_limit_tokens == 64_000
    assert usage.compaction_threshold_tokens == int(64_000 * 0.7)
    assert usage.system_prompt_tokens > 0
    assert usage.tool_schemas_tokens > 0
    assert usage.tool_count >= 1
    assert usage.history_tokens > 0
    assert usage.estimated_tokens == (
        usage.system_prompt_tokens
        + usage.tool_schemas_tokens
        + usage.rolling_summary_tokens
        + usage.history_tokens
    )
    assert usage.last_provider_prompt_tokens == 12_345
    assert usage.last_run_id == run.id
