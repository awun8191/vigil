"""A factory-curated row must receive later additions to the tool list.

The default config was once upgraded to the curated list with a budget. After
that, ``_is_untouched_factory_default`` no longer matched it, so a later build
that added the document tools could never deliver them to that row. This is the
state the live default agent was in: it answered "I don't have a file write or
document generation tool" while the tools were registered.
"""
from __future__ import annotations

import uuid

import pytest

from src.modules.runs import service as runs_service
from src.modules.runs.repository import AgentConfigDTO
from src.modules.runs.service import (
    CURATED_DEFAULT_TOOLS,
    DEFAULT_RUN_BUDGET_MICROS,
    FACTORY_CURATED_HISTORY,
    RunsService,
    TOOL_COHORT_EXPANSION_LIMIT_KEY,
)


def _row(tools: tuple[str, ...], *, budget: int = DEFAULT_RUN_BUDGET_MICROS, marker: object = False) -> AgentConfigDTO:
    limits: dict[str, object] = {"max_cost_micros": budget}
    if marker is not None:
        limits[TOOL_COHORT_EXPANSION_LIMIT_KEY] = marker
    return AgentConfigDTO(
        id=uuid.uuid4(),
        name="vigil-default",
        system_prompt="x",
        model="m",
        tools=list(tools),
        skills=[],
        memory_scopes=[],
        approval_policy={},
        limits=limits,
    )


EARLIER = tuple(sorted(FACTORY_CURATED_HISTORY[0]))


def test_a_current_curated_row_is_not_rewritten() -> None:
    """Nothing to widen, so a read must leave the row alone."""
    assert RunsService._is_factory_curated(_row(CURATED_DEFAULT_TOOLS)) is False


def test_an_earlier_curated_row_is_widened() -> None:
    assert RunsService._is_factory_curated(_row(EARLIER)) is True


def test_a_row_with_a_different_budget_is_left_alone() -> None:
    assert RunsService._is_factory_curated(_row(EARLIER, budget=123)) is False


def test_a_row_with_expansion_turned_on_is_left_alone() -> None:
    assert RunsService._is_factory_curated(_row(EARLIER, marker=True)) is False


def test_a_row_with_extra_tools_is_left_alone() -> None:
    edited = tuple(sorted(set(EARLIER) | {"custom_tool"}))
    assert RunsService._is_factory_curated(_row(edited)) is False


def test_a_row_missing_a_curated_tool_is_left_alone() -> None:
    narrowed = tuple(sorted(set(EARLIER) - {"web_search"}))
    assert RunsService._is_factory_curated(_row(narrowed)) is False


def test_the_document_tools_are_in_the_current_list_but_not_the_earlier_one() -> None:
    assert "deliver_file" in CURATED_DEFAULT_TOOLS
    assert "generate_document" in CURATED_DEFAULT_TOOLS
    assert "deliver_file" not in EARLIER
    assert "generate_document" not in EARLIER


@pytest.mark.asyncio
async def test_a_curated_row_is_widened_on_read(monkeypatch) -> None:
    """The read path must return the new list, not the stored one."""
    stored = _row(EARLIER)
    saved: dict[str, AgentConfigDTO] = {}

    service = RunsService(session=None, settings=None)  # type: ignore[arg-type]

    async def fake_get(_name):  # noqa: ANN001, ANN202
        return stored

    async def fake_save(config):  # noqa: ANN001, ANN202
        saved["config"] = config
        return config

    monkeypatch.setattr(service, "journal", type("J", (), {
        "get_config_by_name": staticmethod(fake_get),
        "save_config": staticmethod(fake_save),
    })(), raising=False)

    async def fake_prompt(*_a, **_k):  # noqa: ANN002, ANN003, ANN202
        return "prompt"

    monkeypatch.setattr(runs_service, "build_core_system_prompt", fake_prompt)

    result = await service.get_or_create_default_agent_config()

    assert "deliver_file" in result.tools
    assert "generate_document" in result.tools
    assert saved["config"].tools == list(CURATED_DEFAULT_TOOLS)
