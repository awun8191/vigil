"""Unit tests for the triaged_events dedupe ledger (migration 0025)."""
from __future__ import annotations

import asyncio
import uuid
from uuid import uuid4

import pytest
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from src.config.settings import Settings
from src.modules.triage.service import TriageService
from src.schemas import Base, TriagedEventModel


def test_triaged_events_table_contract() -> None:
    """Verify the ledger columns and the dedupe key."""
    table = Base.metadata.tables["triaged_events"]
    assert [c.name for c in table.columns] == [
        "id",
        "user_id",
        "source",
        "external_id",
        "received_at",
        "verdict",
        "relevance_score",
        "processed_at",
    ]
    assert [c.name for c in table.primary_key.columns] == ["id"]

    uq = next(
        (
            uq
            for uq in table.constraints
            if isinstance(uq, sa.UniqueConstraint)
            and uq.name == "uq_triaged_events_user_source_external"
        ),
        None,
    )
    assert uq is not None
    assert [c.name for c in uq.columns] == ["user_id", "source", "external_id"]

    fk = next((fk for fk in table.foreign_keys if fk.parent.name == "user_id"), None)
    assert fk is not None
    assert fk.target_fullname == "users.id"
    assert fk.ondelete.upper() == "CASCADE"

    assert table.c.verdict.nullable is True
    assert table.c.relevance_score.nullable is True
    assert table.c.processed_at.nullable is True
    assert table.c.received_at.nullable is False

    idx = next(
        (idx for idx in table.indexes if idx.name == "ix_triaged_events_user_received"),
        None,
    )
    assert idx is not None
    assert [c.name for c in idx.columns] == ["user_id", "received_at"]


def test_claim_statement_uses_insert_on_conflict_do_nothing_returning() -> None:
    """Verify the claim is one atomic INSERT ... ON CONFLICT DO NOTHING RETURNING."""
    stmt = TriageService.build_claim_statement(uuid4(), "gmail", "msg-1")
    compiled = str(stmt.compile(dialect=postgresql.dialect()))
    assert "ON CONFLICT" in compiled
    assert "DO NOTHING" in compiled
    assert "uq_triaged_events_user_source_external" in compiled
    assert "RETURNING" in compiled
    assert "triaged_events" in compiled


@pytest.mark.asyncio
async def test_two_concurrent_claims_for_one_event_leave_one_winner() -> None:
    """Verify two concurrent claims for one event yield exactly one winner."""
    service = TriageService(session=None, settings=Settings())
    user_id = uuid4()

    winners = await asyncio.gather(
        service.claim_triaged_event(user_id, "gmail", "msg-race-1"),
        service.claim_triaged_event(user_id, "gmail", "msg-race-1"),
    )
    assert sum(1 for w in winners if w is not None) == 1
    assert sum(1 for w in winners if w is None) == 1

    # A later claim for the same event also loses.
    assert await service.claim_triaged_event(user_id, "gmail", "msg-race-1") is None

    # A different event still claims fine.
    assert (
        await service.claim_triaged_event(user_id, "gmail", "msg-other")
    ) is not None


@pytest.mark.asyncio
async def test_triage_item_skips_model_call_for_duplicate_claim() -> None:
    """Verify the loser of a claim race makes no model call."""

    class CountingJev:
        def __init__(self) -> None:
            self.calls = 0

        async def evaluate(self, state, questions, model=None):  # noqa: ANN001, ANN202
            self.calls += 1
            from src.integrations.repositories import JevEvaluationResultDTO

            return JevEvaluationResultDTO(
                answers={"action_required": "no"},
                probabilities={"action_required": 0.1, "is_bulk": 0.9, "urgency": 0.1},
                model_version="jev-test",
            )

        async def evaluate_batch(self, states, questions, model=None):  # noqa: ANN001, ANN202
            return [await self.evaluate(s, questions, model) for s in states]

    settings = Settings(APP_ENV="test")
    jev = CountingJev()
    service = TriageService(session=None, settings=settings, jev_client=jev)  # type: ignore[arg-type]
    user_id = uuid4()
    item_id = uuid4()
    item_data = {
        "subject": "Weekly newsletter",
        "body": "Bulk content.",
        "source": "gmail",
        "external_id": "msg-dupe-1",
    }

    first = await service.triage_item(
        item_id=item_id, item_data=dict(item_data), user_id=user_id
    )
    assert first.decision == "discarded"
    assert jev.calls == 1

    second = await service.triage_item(
        item_id=item_id, item_data=dict(item_data), user_id=user_id
    )
    assert jev.calls == 1
    assert second.id == first.id
