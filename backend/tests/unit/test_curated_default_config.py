"""Curated factory default: cheap schemas by default, bound cap, safe upgrade.

The factory ``vigil-default`` row ships 14 tools instead of all 33 so every
model call skips roughly 6.5k tokens of schema preamble, and it binds the
$0.50 per-run budget instead of the old unlimited 0. A row that is still
exactly what the old factory wrote is upgraded in place; any edited row is
never touched.
"""
from __future__ import annotations

import json
from dataclasses import replace

import pytest

from src.config.settings import Settings
from src.modules.runs.service import (
    CURATED_DEFAULT_TOOLS,
    DEFAULT_RUN_BUDGET_MICROS,
    TOOL_COHORT_EXPANSION_LIMIT_KEY,
    RunsService,
)
from src.modules.runs.state import InMemoryRunJournal
from src.modules.runs.tools import TOOLS


def _service(journal: InMemoryRunJournal) -> RunsService:
    return RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        journal=journal,  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_new_factory_row_is_curated_and_capped() -> None:
    service = _service(InMemoryRunJournal())
    config = await service.get_or_create_default_agent_config()
    assert list(config.tools) == list(CURATED_DEFAULT_TOOLS)
    assert set(config.tools) < set(TOOLS.keys())
    assert config.limits["max_cost_micros"] == DEFAULT_RUN_BUDGET_MICROS == 500_000
    assert config.limits[TOOL_COHORT_EXPANSION_LIMIT_KEY] is False
    assert set(config.approval_policy.keys()) == set(CURATED_DEFAULT_TOOLS)
    assert config.approval_policy["ask_user"] == "external"


@pytest.mark.asyncio
async def test_stale_factory_row_upgrades_in_place() -> None:
    journal = InMemoryRunJournal()
    service = _service(journal)
    stale = await service.get_or_create_default_agent_config()
    assert list(stale.tools) == list(CURATED_DEFAULT_TOOLS)
    # Simulate the old factory: every tool, no ceiling.
    await journal.save_config(
        replace(stale, tools=list(TOOLS.keys()), limits={"max_cost_micros": 0})
    )

    upgraded = await service.get_or_create_default_agent_config()
    assert upgraded.id == stale.id, "upgrade keeps the row, it never inserts a second default"
    assert list(upgraded.tools) == list(CURATED_DEFAULT_TOOLS)
    assert upgraded.limits["max_cost_micros"] == 500_000
    assert upgraded.limits[TOOL_COHORT_EXPANSION_LIMIT_KEY] is False
    assert upgraded.system_prompt == stale.system_prompt
    assert upgraded.model == stale.model
    assert upgraded.skills == stale.skills


@pytest.mark.asyncio
async def test_edited_row_is_never_upgraded() -> None:
    journal = InMemoryRunJournal()
    service = _service(journal)
    created = await service.get_or_create_default_agent_config()
    edited = replace(
        created, tools=["web_search"], limits={"max_cost_micros": 0}
    )
    await journal.save_config(edited)

    kept = await service.get_or_create_default_agent_config()
    assert kept.id == created.id
    assert list(kept.tools) == ["web_search"]
    assert kept.limits["max_cost_micros"] == 0


@pytest.mark.asyncio
async def test_curated_row_skips_cohort_expansion() -> None:
    service = _service(InMemoryRunJournal())
    declared = service._expand_declared_tools(
        list(CURATED_DEFAULT_TOOLS), expand_cohort=False
    )
    assert set(declared) == set(CURATED_DEFAULT_TOOLS)
    assert "spawn_subagent" in declared
    assert "monitor_subagents" in declared
    assert "steer_subagent" in declared
    assert "manage_tasks" in declared
    assert "update_plan" in declared
    assert "background_task" not in declared
    assert "create_widget" not in declared
    assert "raise_card" not in declared


@pytest.mark.asyncio
async def test_legacy_skill_load_still_expands() -> None:
    service = _service(InMemoryRunJournal())
    declared = service._expand_declared_tools(["skill_load", "browser_navigate"])
    assert "spawn_subagent" in declared
    assert "raise_card" in declared
    assert "create_widget" in declared
    assert "memory" in declared


def test_curated_schemas_cost_far_less_than_full() -> None:
    service = _service(InMemoryRunJournal())
    full = service.resolve_tool_schemas(list(TOOLS.keys()))
    curated = service.resolve_tool_schemas(list(CURATED_DEFAULT_TOOLS))
    full_chars = len(json.dumps(full, default=str))
    curated_chars = len(json.dumps(curated, default=str))
    assert full_chars > 40_000
    assert curated_chars < 40_000
    saved = full_chars - curated_chars
    assert saved > 10_000, f"expected >10k chars saved, got {saved}"


@pytest.mark.asyncio
async def test_budget_trip_marks_run_failed_with_machine_code() -> None:
    """A subtree cost past the cap hard-fails with a client-matchable code.

    The step payload carries ``code: budget_exceeded`` alongside the
    diagnostic message, so copy binds the cap message to the code and the
    audit record keeps the numbers.
    """
    from src.modules.runs.repository import RunCreateDTO

    journal = InMemoryRunJournal()
    service = _service(journal)
    config = await service.get_or_create_default_agent_config()
    assert config.limits["max_cost_micros"] == 500_000
    run = await journal.create_run(RunCreateDTO(config_id=config.id))
    await journal.update_run(run.id, status="running")

    await service.record_cost_micros(run.id, 500_001)

    failed = await journal.get_run(run.id)
    assert failed is not None
    assert failed.status == "failed"
    steps = await journal.list_steps(run.id)
    budget_steps = [s for s in steps if s.event_type == "run_failed"]
    assert len(budget_steps) == 1
    payload = budget_steps[0].payload
    assert payload["code"] == "budget_exceeded"
    assert "run budget exceeded" in payload["message"]
    assert failed.status == "failed"


@pytest.mark.asyncio
async def test_spend_under_cap_leaves_run_alive() -> None:
    from src.modules.runs.repository import RunCreateDTO

    journal = InMemoryRunJournal()
    service = _service(journal)
    config = await service.get_or_create_default_agent_config()
    run = await journal.create_run(RunCreateDTO(config_id=config.id))

    await service.record_cost_micros(run.id, 499_999)

    alive = await journal.get_run(run.id)
    assert alive is not None
    assert alive.status != "failed"
