"""Unit and router tests for batch-embedding run_steps and artifacts in chat history.

Verifies:
- `GET /api/v1/chat/sessions/{session_id}/messages` defaults `include_run_data=false`
  for backward compatibility.
- `SqlChatRepository.get_recent_history(..., include_run_data=True)` executes at most
  3 SQL queries (messages, batch run_steps IN, batch artifacts IN) regardless of
  message count (e.g., 100 messages across 50 distinct runs).
- `message_delta` steps are excluded in the batch `run_steps` query.
- `run_steps` are attached only to assistant messages, and `run_artifacts` are attached
  once per `run_id` to avoid duplicate serialization across user/assistant pairs.
- Runs with 0 steps or 0 artifacts receive empty lists `[]` so the client caches them
  without firing fallback requests.
"""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.dialects import postgresql

from src.config.settings import Settings
from src.dependencies import get_chat_service, get_current_user
from src.modules.auth.repository import UserDTO
from src.modules.chat.repository import (
    ChatArtifactDTO,
    ChatMessageCreateDTO,
    ChatRunStepDTO,
)
from src.modules.chat.router import build_chat_router
from src.modules.chat.service import ChatService
from src.modules.chat.state import InMemoryChatRepository, SqlChatRepository
from src.schemas.runtime import ArtifactModel, MessageModel, RunStepModel


class _FakeScalarsResult:
    def __init__(self, rows: list[Any]) -> None:
        self._rows = rows

    def scalars(self) -> _FakeScalarsResult:
        return self

    def all(self) -> list[Any]:
        return list(self._rows)


class _RecordingBatchSession:
    """Fake AsyncSession that compiles SQL for Postgres and serves seeded rows."""

    def __init__(
        self,
        *,
        messages: list[MessageModel],
        steps: list[RunStepModel],
        artifacts: list[ArtifactModel],
    ) -> None:
        self._messages = messages
        self._steps = steps
        self._artifacts = artifacts
        self.compiled_sql: list[str] = []

    async def execute(self, statement: Any, *args: Any, **kwargs: Any) -> _FakeScalarsResult:
        sql = str(
            statement.compile(
                dialect=postgresql.dialect(),
                compile_kwargs={"literal_binds": True},
            )
        )
        self.compiled_sql.append(sql)
        lower = sql.lower()
        if "from messages" in lower:
            # SqlChatRepository orders DESC and reverses in Python
            ordered = sorted(
                self._messages,
                key=lambda m: (m.created_at, m.id),
                reverse=True,
            )
            return _FakeScalarsResult(ordered)
        if "from run_steps" in lower:
            # Respect the event_type != 'message_delta' predicate from the query
            filtered = [s for s in self._steps if s.event_type != "message_delta"]
            filtered.sort(key=lambda s: (s.run_id, s.step_number))
            return _FakeScalarsResult(filtered)
        if "from artifacts" in lower:
            ordered_art = sorted(self._artifacts, key=lambda a: (a.run_id, a.created_at))
            return _FakeScalarsResult(ordered_art)
        raise AssertionError(f"Unexpected SQL statement: {sql}")

    async def get(self, *args: Any, **kwargs: Any) -> Any:
        return None


def _build_100_message_fixture(
    session_id: UUID,
) -> tuple[list[MessageModel], list[RunStepModel], list[ArtifactModel], list[UUID]]:
    """Build 100 messages (50 user + 50 assistant) across 50 distinct runs."""
    started = datetime(2026, 12, 1, 12, 0, 0, tzinfo=timezone.utc)
    messages: list[MessageModel] = []
    steps: list[RunStepModel] = []
    artifacts: list[ArtifactModel] = []
    run_ids: list[UUID] = []

    for i in range(50):
        run_id = uuid4()
        run_ids.append(run_id)
        t_user = started + timedelta(seconds=i * 2)
        t_asst = started + timedelta(seconds=i * 2 + 1)

        messages.append(
            MessageModel(
                id=uuid4(),
                session_id=session_id,
                run_id=run_id,
                role="user",
                content=f"User prompt {i}",
                created_at=t_user,
            )
        )
        messages.append(
            MessageModel(
                id=uuid4(),
                session_id=session_id,
                run_id=run_id,
                role="assistant",
                content=f"Assistant reply {i}",
                created_at=t_asst,
            )
        )

        # Give runs 0..39 steps (including a message_delta that must be excluded)
        # and leave runs 40..49 with 0 steps to test empty-list seeding.
        if i < 40:
            steps.append(
                RunStepModel(
                    id=uuid4(),
                    run_id=run_id,
                    step_number=1,
                    event_type="thought",
                    payload={"content": f"Thinking {i}"},
                    created_at=t_user,
                )
            )
            steps.append(
                RunStepModel(
                    id=uuid4(),
                    run_id=run_id,
                    step_number=2,
                    event_type="message_delta",
                    payload={"delta": "partial token"},
                    created_at=t_user,
                )
            )
            steps.append(
                RunStepModel(
                    id=uuid4(),
                    run_id=run_id,
                    step_number=3,
                    event_type="run_completed",
                    payload={"content": f"Assistant reply {i}"},
                    created_at=t_asst,
                )
            )

        # Give even runs an artifact, odd runs 0 artifacts
        if i % 2 == 0:
            artifacts.append(
                ArtifactModel(
                    id=uuid4(),
                    run_id=run_id,
                    kind="document",
                    path=f"/workspace/report-{i}.md",
                    size_bytes=512,
                    preview=f"Report {i}",
                    created_at=t_asst,
                )
            )

    return messages, steps, artifacts, run_ids


@pytest.mark.asyncio
async def test_sql_recent_history_include_run_data_uses_at_most_3_queries() -> None:
    """100 messages across 50 runs execute at most 3 SQL queries and exclude message_delta."""
    session_id = uuid4()
    messages, steps, artifacts, run_ids = _build_100_message_fixture(session_id)

    recorder = _RecordingBatchSession(
        messages=messages,
        steps=steps,
        artifacts=artifacts,
    )
    repo = SqlChatRepository(recorder)  # type: ignore[arg-type]

    result = await repo.get_recent_history(
        session_id,
        limit=100,
        include_run_data=True,
    )

    assert len(result) == 100
    assert len(recorder.compiled_sql) == 3

    # Verify the batch SQL shapes
    msg_sql, step_sql, art_sql = recorder.compiled_sql
    assert "from messages" in msg_sql.lower()
    assert "from run_steps" in step_sql.lower()
    assert "run_steps.run_id in (" in step_sql.lower()
    assert "message_delta" in step_sql
    assert "from artifacts" in art_sql.lower()
    assert "artifacts.run_id in (" in art_sql.lower()

    # Verify attachment rules:
    # - User messages never carry run_steps.
    # - Assistant messages carry filtered run_steps (no message_delta, [] when empty).
    # - run_artifacts is serialized at most once per run_id (no duplication across user+assistant).
    artifact_runs_serialized: list[UUID] = []
    for idx, dto in enumerate(result):
        turn_index = idx // 2
        assert dto.run_id == run_ids[turn_index]
        if dto.role == "user":
            assert dto.run_steps is None
            assert dto.run_artifacts is not None
            artifact_runs_serialized.append(dto.run_id)
            if turn_index % 2 == 0:
                assert len(dto.run_artifacts) == 1
                assert dto.run_artifacts[0].path == f"/workspace/report-{turn_index}.md"
            else:
                assert dto.run_artifacts == []
        else:
            assert dto.role == "assistant"
            assert dto.run_steps is not None
            assert all(s.event_type != "message_delta" for s in dto.run_steps)
            if turn_index < 40:
                assert [s.event_type for s in dto.run_steps] == ["thought", "run_completed"]
            else:
                assert dto.run_steps == []
            # Artifacts already attached to the user message for the same run_id
            assert dto.run_artifacts is None

    assert len(artifact_runs_serialized) == 50
    assert len(set(artifact_runs_serialized)) == 50


@pytest.mark.asyncio
async def test_sql_recent_history_default_flag_executes_single_query() -> None:
    """When include_run_data=False (default), only 1 SQL query runs and run data is None."""
    session_id = uuid4()
    messages, steps, artifacts, _ = _build_100_message_fixture(session_id)

    recorder = _RecordingBatchSession(
        messages=messages,
        steps=steps,
        artifacts=artifacts,
    )
    repo = SqlChatRepository(recorder)  # type: ignore[arg-type]

    result = await repo.get_recent_history(session_id, limit=100)

    assert len(result) == 100
    assert len(recorder.compiled_sql) == 1
    assert all(m.run_steps is None and m.run_artifacts is None for m in result)


@pytest.mark.asyncio
async def test_sql_recent_history_without_run_ids_skips_batch_queries() -> None:
    """Messages with run_id=None trigger only 1 SQL query even with include_run_data=True."""
    session_id = uuid4()
    now = datetime.now(timezone.utc)
    messages = [
        MessageModel(
            id=uuid4(),
            session_id=session_id,
            run_id=None,
            role="user",
            content="No run attached",
            created_at=now,
        )
    ]
    recorder = _RecordingBatchSession(messages=messages, steps=[], artifacts=[])
    repo = SqlChatRepository(recorder)  # type: ignore[arg-type]

    result = await repo.get_recent_history(session_id, limit=100, include_run_data=True)
    assert len(result) == 1
    assert len(recorder.compiled_sql) == 1
    assert result[0].run_steps is None
    assert result[0].run_artifacts is None


@pytest.mark.asyncio
async def test_chat_router_include_run_data_query_param() -> None:
    """HTTP GET /api/v1/chat/sessions/{id}/messages respects include_run_data=true/false."""
    user_id = uuid4()
    repo = InMemoryChatRepository()
    service = ChatService(session=None, settings=Settings(DEBUG=True), repository=repo)
    chat_session = await service.create_session(user_id, title="Batch Test")

    run_id = uuid4()
    now = datetime.now(timezone.utc)
    user_msg = await service.save_message(
        ChatMessageCreateDTO(session_id=chat_session.session_id, role="user", content="Hi")
    )
    asst_msg = await service.save_message(
        ChatMessageCreateDTO(session_id=chat_session.session_id, role="assistant", content="Hello!")
    )

    step_thought = ChatRunStepDTO(
        id=uuid4(),
        run_id=run_id,
        step_number=1,
        event_type="thought",
        payload={"content": "Planning"},
        created_at=now,
    )
    step_delta = ChatRunStepDTO(
        id=uuid4(),
        run_id=run_id,
        step_number=2,
        event_type="message_delta",
        payload={"delta": "Hel"},
        created_at=now,
    )
    artifact = ChatArtifactDTO(
        id=uuid4(),
        run_id=run_id,
        kind="document",
        path="/workspace/out.md",
        size_bytes=123,
        preview="Hello doc",
        created_at=now,
    )
    # Attach run_id and embedded records to the in-memory store
    repo._messages[chat_session.session_id] = [
        replace(user_msg, run_id=run_id, run_artifacts=[artifact]),
        replace(asst_msg, run_id=run_id, run_steps=[step_thought, step_delta], run_artifacts=[artifact]),
    ]

    app = FastAPI()
    app.include_router(build_chat_router(Settings(DEBUG=True)), prefix="/api/v1")
    app.dependency_overrides[get_chat_service] = lambda: service
    app.dependency_overrides[get_current_user] = lambda: UserDTO(
        id=user_id,
        display_name="Tester",
        settings={},
        created_at=now,
        updated_at=now,
    )

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        # Default (include_run_data=false)
        res_default = await client.get(
            f"/api/v1/chat/sessions/{chat_session.session_id}/messages"
        )
        assert res_default.status_code == 200
        default_data = res_default.json()
        assert len(default_data) == 2
        assert all(
            m["run_steps"] is None and m["run_artifacts"] is None
            for m in default_data
        )

        # With include_run_data=true
        res_batch = await client.get(
            f"/api/v1/chat/sessions/{chat_session.session_id}/messages",
            params={"include_run_data": "true"},
        )
        assert res_batch.status_code == 200
        batch_data = res_batch.json()
        assert len(batch_data) == 2

        user_wire, asst_wire = batch_data
        assert user_wire["role"] == "user"
        assert user_wire["run_steps"] is None
        assert len(user_wire["run_artifacts"]) == 1
        assert user_wire["run_artifacts"][0]["path"] == "/workspace/out.md"

        assert asst_wire["role"] == "assistant"
        assert [s["event_type"] for s in asst_wire["run_steps"]] == ["thought"]
        # Deduplicated: user message already carried artifacts for this run_id
        assert asst_wire["run_artifacts"] is None
