"""Greeting fast path: small talk runs the loop with no tool schemas.

A "hi" must cost one short model call, not the full ~11k-token tool preamble
on every iteration. These tests pin the matcher (pure function) and the
single-user-turn gate (stub journal) so a greeting can never steal tools from
a real task or fail a run.
"""
from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest

from src.config.settings import Settings
from src.modules.runs.service import RunsService, is_trivial_greeting


@pytest.mark.parametrize(
    "text",
    [
        "hi",
        "Hi",
        "HI!!",
        "hii",
        "hey",
        "Hey!",
        "hello",
        "Hello.",
        "yo",
        "sup",
        "howdy",
        "good morning",
        "Good evening!",
        "  hi  ",
    ],
)
def test_trivial_greetings_match(text: str) -> None:
    assert is_trivial_greeting(text) is True


@pytest.mark.parametrize(
    "text",
    [
        None,
        "",
        "   ",
        "hi, can you search the web for me",
        "hello what is the weather today?",
        "hey, book me a flight",
        "hi hi hi, please summarize this long document for me today",
        "good morning, here is my report",
        "h",
        "history",
        "high priority task",
        "ship it",
        "thanks!",
        "ok",
        "yes please proceed with the migration",
    ],
)
def test_non_greetings_do_not_match(text: str | None) -> None:
    assert is_trivial_greeting(text) is False


def _message(role: str, content: str) -> SimpleNamespace:
    return SimpleNamespace(role=role, content=content)


class _StubJournal:
    def __init__(self, messages: list[SimpleNamespace]) -> None:
        self._messages = messages

    async def list_messages(self, run_id):  # type: ignore[no-untyped-def]
        return self._messages


def _service_with(messages: list[SimpleNamespace]) -> RunsService:
    return RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        journal=_StubJournal(messages),  # type: ignore[arg-type]
    )


@pytest.mark.asyncio
async def test_single_greeting_is_greeting_only() -> None:
    service = _service_with([_message("user", "hi")])
    assert await service.is_greeting_only_run(uuid4()) is True


@pytest.mark.asyncio
async def test_task_prompt_is_not_greeting_only() -> None:
    service = _service_with([_message("user", "hi, search the web for x")])
    assert await service.is_greeting_only_run(uuid4()) is False


@pytest.mark.asyncio
async def test_second_user_turn_keeps_full_tools() -> None:
    service = _service_with(
        [
            _message("user", "search the web for x"),
            _message("assistant", "done"),
            _message("user", "hi"),
        ]
    )
    assert await service.is_greeting_only_run(uuid4()) is False


@pytest.mark.asyncio
async def test_journal_failure_keeps_full_tools() -> None:
    class _FailingJournal:
        async def list_messages(self, run_id):  # type: ignore[no-untyped-def]
            raise RuntimeError("db down")

    service = RunsService(
        session=None,
        settings=Settings(APP_ENV="test"),
        journal=_FailingJournal(),  # type: ignore[arg-type]
    )
    assert await service.is_greeting_only_run(uuid4()) is False
