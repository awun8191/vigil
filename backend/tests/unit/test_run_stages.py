"""Unit tests for the fixed run stage labels.

The loop maps state and tool changes to a fixed label vocabulary and writes
``runs.current_stage`` only when the label changes, so a run records a
handful of stage rows instead of one per step. No database, no container
and no provider key are involved.
"""
from __future__ import annotations

from uuid import UUID

import pytest

from src.config.settings import Settings
from src.modules.runs.loop import RunLoop
from src.modules.runs.repository import MessageCreateDTO, RunCreateDTO
from src.modules.runs.service import RunsService
from src.modules.runs.stages import (
    ALL_STAGE_LABELS,
    STAGE_GMAIL,
    STAGE_MEMORY,
    STAGE_THINKING,
    STAGE_WAITING_APPROVAL,
    STAGE_WEB,
    STAGE_WORKSPACE,
    STAGE_WORKSPACE_STARTING,
    STAGE_WRITING,
    set_run_stage,
    stage_for_status,
    stage_for_tool,
)
from src.modules.runs.state import InMemoryRunJournal
from tests.unit.loop_fakes import (
    FakeToolExecutor,
    RecordingObserver,
    ScriptedModel,
    agent_config,
    text_response,
    tool_response,
)


def test_stage_vocabulary_matches_the_spec() -> None:
    """The loop stores eight fixed labels plus one reading label per file."""
    assert ALL_STAGE_LABELS == frozenset(
        {
            STAGE_THINKING,
            STAGE_MEMORY,
            STAGE_WEB,
            STAGE_GMAIL,
            STAGE_WORKSPACE_STARTING,
            STAGE_WORKSPACE,
            STAGE_WAITING_APPROVAL,
            STAGE_WRITING,
        }
    )
    assert STAGE_THINKING == "Thinking..."
    assert STAGE_MEMORY == "Checking memory..."
    assert STAGE_WEB == "Searching the web..."
    assert STAGE_GMAIL == "Connecting to Gmail..."
    assert STAGE_WORKSPACE_STARTING == "Starting workspace..."
    assert STAGE_WORKSPACE == "Working in workspace..."
    assert STAGE_WAITING_APPROVAL == "Waiting for approval"
    assert STAGE_WRITING == "Writing response..."
    assert stage_for_tool("read", {"path": "invoice.pdf"}) == "Reading invoice.pdf..."


def test_tool_names_map_to_fixed_labels() -> None:
    assert stage_for_tool("memory") == STAGE_MEMORY
    assert stage_for_tool("memory_search") == STAGE_MEMORY
    assert stage_for_tool("web_search") == STAGE_WEB
    assert stage_for_tool("web_fetch") == STAGE_WEB
    assert stage_for_tool("gmail_send", {"to": "a@b.c"}) == STAGE_GMAIL
    assert stage_for_tool("bash", {"command": "ls"}) == STAGE_WORKSPACE
    assert stage_for_tool("browser_navigate", {"url": "https://x"}) == STAGE_WORKSPACE
    assert stage_for_tool("spawn_subagent", {}) == STAGE_WORKSPACE_STARTING
    assert stage_for_tool("background_task", {}) == STAGE_WORKSPACE_STARTING
    assert stage_for_tool("ask_user", {"question": "q"}) == STAGE_WAITING_APPROVAL
    assert stage_for_tool("unknown_future_tool", {}) == STAGE_WORKSPACE
    assert stage_for_tool("", {}) == STAGE_WORKSPACE


def test_read_tools_name_the_file() -> None:
    assert stage_for_tool("read", {"path": "notes/invoice.pdf"}) == "Reading invoice.pdf..."
    assert stage_for_tool("read_document", {"path": "C:\\docs\\plan.docx"}) == "Reading plan.docx..."
    assert stage_for_tool("view_image", {}) == "Reading file..."


def test_statuses_map_to_fixed_labels() -> None:
    assert stage_for_status("queued") == STAGE_WORKSPACE_STARTING
    assert stage_for_status("running") == STAGE_THINKING
    assert stage_for_status("awaiting_approval") == STAGE_WAITING_APPROVAL
    assert stage_for_status("awaiting_background_job") == STAGE_WORKSPACE
    assert stage_for_status("paused_by_user") is None
    assert stage_for_status("completed") is None
    assert stage_for_status("failed") is None


class _CountingJournal(InMemoryRunJournal):
    """An in-memory journal that counts ``update_run`` writes."""

    def __init__(self) -> None:
        super().__init__()
        self.update_calls = 0

    async def update_run(self, run_id: UUID, **kwargs):  # type: ignore[no-untyped-def]
        self.update_calls += 1
        return await super().update_run(run_id, **kwargs)


@pytest.mark.asyncio
async def test_stage_writes_only_on_a_transition() -> None:
    """A repeated label is a no-op and never touches the journal."""
    journal = _CountingJournal()
    config = agent_config()
    await journal.save_config(config)
    run = await journal.create_run(RunCreateDTO(config_id=config.id))
    assert run.current_stage is None

    await set_run_stage(journal, run.id, STAGE_THINKING)
    assert (await journal.get_run(run.id)).current_stage == STAGE_THINKING  # type: ignore[union-attr]
    assert journal.update_calls == 1

    await set_run_stage(journal, run.id, STAGE_THINKING)
    assert journal.update_calls == 1

    await set_run_stage(journal, run.id, STAGE_WRITING)
    assert (await journal.get_run(run.id)).current_stage == STAGE_WRITING  # type: ignore[union-attr]
    assert journal.update_calls == 2


@pytest.mark.asyncio
async def test_stage_write_of_a_missing_run_returns_none() -> None:
    journal = InMemoryRunJournal()
    assert await set_run_stage(journal, UUID("00000000-0000-0000-0000-000000000000"), STAGE_THINKING) is None


def _service(
    journal: InMemoryRunJournal,
    model: ScriptedModel,
    tools: FakeToolExecutor,
) -> RunsService:
    return RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        llm=model,
        tools=tools,
        journal=journal,
    )


@pytest.mark.asyncio
async def test_text_turn_ends_writing_response() -> None:
    """A reply with no tool call moves thinking, then writing."""
    journal = InMemoryRunJournal()
    config = agent_config()
    await journal.save_config(config)
    run = await journal.create_run(RunCreateDTO(config_id=config.id))
    service = _service(journal, ScriptedModel([text_response("Done.")]), FakeToolExecutor())

    finished = await service.process(run.id, observer=RecordingObserver())

    assert finished.status == "completed"
    assert finished.current_stage == STAGE_WRITING


@pytest.mark.asyncio
async def test_tool_turn_ends_writing_after_tools() -> None:
    """A tool call labels the run, then the final answer labels it writing."""
    journal = InMemoryRunJournal()
    config = agent_config(tools=("read",))
    await journal.save_config(config)
    run = await journal.create_run(RunCreateDTO(config_id=config.id))
    service = _service(
        journal,
        ScriptedModel(
            [
                tool_response(("c1", "read", {"path": "notes/invoice.pdf"})),
                text_response("Here it is."),
            ]
        ),
        FakeToolExecutor(),
    )

    finished = await service.process(run.id, observer=RecordingObserver())

    assert finished.status == "completed"
    assert finished.current_stage == STAGE_WRITING


@pytest.mark.asyncio
async def test_tool_label_is_written_while_the_tool_runs() -> None:
    """The partition stage names the file tool before the tool result lands."""
    journal = InMemoryRunJournal()
    config = agent_config(tools=("read",))
    await journal.save_config(config)
    run = await journal.create_run(RunCreateDTO(config_id=config.id))

    loop = RunLoop(
        journal=journal,
        model=ScriptedModel(
            [
                tool_response(("c1", "read", {"path": "notes/invoice.pdf"})),
                text_response("Here it is."),
            ]
        ),
        tools=FakeToolExecutor(),
    )
    await journal.append_message(
        MessageCreateDTO(run_id=run.id, role="user", content="read it")
    )
    iteration = await loop.iterate(run.id)

    assert (await journal.get_run(run.id)).current_stage == "Reading invoice.pdf..."  # type: ignore[union-attr]
    assert iteration.run.status == "running"


@pytest.mark.asyncio
async def test_approval_turn_ends_waiting_for_approval() -> None:
    """An external tool parks the run and the stage says so."""
    journal = InMemoryRunJournal()
    config = agent_config()
    await journal.save_config(config)
    run = await journal.create_run(RunCreateDTO(config_id=config.id))
    service = _service(
        journal,
        ScriptedModel([tool_response(("c1", "gmail_send", {"to": "a@b.c"}))]),
        FakeToolExecutor(),
    )

    finished = await service.process(run.id, observer=RecordingObserver())

    assert finished.status == "awaiting_approval"
    assert finished.current_stage == STAGE_WAITING_APPROVAL
