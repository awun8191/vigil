"""The SSE poll must carry its cursor into SQL.

The stream reads ``run_steps`` every 0.2 s. A read that fetches every step of
the run and filters in Python costs polls x steps for the life of the stream,
which grows with the square of the stream length. These tests pin the two
properties that stop that: the cursor reaches the journal, and the cursor ends
up in the WHERE clause where the composite index can serve it.
"""
from __future__ import annotations

from uuid import uuid4

from sqlalchemy.dialects import postgresql

from src.modules.runs.repository import RunCreateDTO, RunStepCreateDTO
from src.modules.runs.service import RunsService
from src.modules.runs.state import (
    InMemoryRunJournal,
    RunStepModel,
    SqlRunJournal,
    steps_select,
)


def _compiled(after: int) -> str:
    """Compile the cursor read the way the suite compiles other statements."""
    return str(
        steps_select(uuid4(), after).compile(
            dialect=postgresql.dialect(),
            compile_kwargs={"literal_binds": True},
        )
    )


def test_cursor_read_carries_both_predicates_in_sql() -> None:
    """The run filter and the cursor reach the WHERE clause, not Python."""
    sql = _compiled(42)

    assert "run_steps.run_id" in sql
    assert "run_steps.step_number > " in sql
    # The cursor is a bound value, and it is the value that was asked for.
    assert "42" in sql
    assert "ORDER BY run_steps.step_number ASC" in sql


def test_cursor_predicate_is_served_by_the_existing_index() -> None:
    """``ix_run_steps_run_step`` covers both columns, so no migration is needed."""
    index = next(
        (
            candidate
            for candidate in RunStepModel.__table__.indexes
            if candidate.name == "ix_run_steps_run_step"
        ),
        None,
    )
    assert index is not None, "the composite index was expected to exist"
    assert [column.name for column in index.columns] == ["run_id", "step_number"]


def test_cursor_read_selects_from_run_steps_only() -> None:
    """One table, one statement, no join that could widen the read."""
    sql = _compiled(0)
    assert sql.count("FROM run_steps") == 1
    assert "JOIN" not in sql


class _RecordingJournal(InMemoryRunJournal):
    """Records the arguments the service passes to the step read."""

    def __init__(self) -> None:
        super().__init__()
        self.calls: list[dict[str, object]] = []

    async def list_steps(self, run_id, *, after: int = 0):  # type: ignore[no-untyped-def]
        self.calls.append({"run_id": run_id, "after": after})
        return await super().list_steps(run_id, after=after)


async def test_service_passes_the_cursor_instead_of_filtering_itself() -> None:
    """One read, and the cursor rides on it."""
    journal = _RecordingJournal()
    service = RunsService(session=None, settings=None)  # type: ignore[arg-type]
    service.journal = journal

    run_id = await _seed(journal, 6)

    steps = await service.get_steps_since(run_id, 4)

    # A single read, carrying the cursor. No full read followed by a filter.
    assert len(journal.calls) == 1
    assert journal.calls[0]["after"] == 4
    assert [step.step_number for step in steps] == [5, 6]


async def test_service_returns_what_the_journal_returned() -> None:
    """The service does not re-filter rows the journal already narrowed."""
    journal = _RecordingJournal()
    service = RunsService(session=None, settings=None)  # type: ignore[arg-type]
    service.journal = journal

    run_id = await _seed(journal, 5)

    steps = await service.get_steps_since(run_id, 0)

    assert [step.step_number for step in steps] == [1, 2, 3, 4, 5]


async def test_journal_filters_on_the_cursor() -> None:
    """The in-memory journal answers the same contract as the SQL journal."""
    journal = InMemoryRunJournal()
    run_id = await _seed(journal, 5)

    assert [s.step_number for s in await journal.list_steps(run_id, after=3)] == [
        4,
        5,
    ]
    assert [
        s.step_number for s in await journal.list_steps(run_id, after=0)
    ] == [1, 2, 3, 4, 5]


async def test_reading_without_a_cursor_returns_every_step() -> None:
    """The seven callers that want the whole run keep working unchanged."""
    journal = InMemoryRunJournal()
    run_id = await _seed(journal, 4)

    steps = await journal.list_steps(run_id)

    assert [step.step_number for step in steps] == [1, 2, 3, 4]


async def test_a_cursor_above_the_last_step_returns_nothing() -> None:
    """A client caught up to the tail asks for rows that do not exist yet."""
    journal = InMemoryRunJournal()
    run_id = await _seed(journal, 3)

    assert await journal.list_steps(run_id, after=3) == []


async def test_sql_journal_signature_accepts_the_cursor() -> None:
    """The production journal exposes the same keyword as the in-memory one."""
    import inspect

    sql_signature = inspect.signature(SqlRunJournal.list_steps)
    memory_signature = inspect.signature(InMemoryRunJournal.list_steps)

    assert "after" in sql_signature.parameters
    assert "after" in memory_signature.parameters
    for parameters in (sql_signature, memory_signature):
        assert parameters.parameters["after"].kind is inspect.Parameter.KEYWORD_ONLY
        assert parameters.parameters["after"].default == 0


async def _seed(journal: InMemoryRunJournal, count: int):  # type: ignore[no-untyped-def]
    """Create one run with steps numbered 1..count and return the run id."""
    run = await journal.create_run(
        RunCreateDTO(config_id=uuid4(), status="running")
    )
    for number in range(1, count + 1):
        await journal.append_step(
            RunStepCreateDTO(
                run_id=run.id,
                step_number=number,
                event_type="thought",
                payload={"step": number},
            )
        )
    return run.id
