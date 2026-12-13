"""SQL and in-memory chat stores, the runs-module journal pattern applied to chat."""
from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.exceptions import NotFoundError
from src.modules.chat.repository import (
    ChatArtifactDTO,
    ChatMessageCreateDTO,
    ChatMessageDTO,
    ChatRepository,
    ChatRunStepDTO,
    ChatSessionDTO,
)
from src.schemas.runtime import ArtifactModel, MessageModel, RunStepModel, ThreadModel


CHAT_HISTORY_ROLES: tuple[str, ...] = ("user", "assistant")
"""Roles the chat view renders. Tool rows belong to run transcripts, not the thread view."""


class InMemoryChatRepository:
    """Process-local chat store, the test and harness stand-in for the SQL repository."""

    _sessions: dict[UUID, ChatSessionDTO]
    _messages: dict[UUID, list[ChatMessageDTO]]

    def __init__(self) -> None:
        self._sessions = {}
        self._messages = {}

    async def get_session(self, session_id: UUID) -> ChatSessionDTO | None:
        return self._sessions.get(session_id)

    async def list_user_sessions(
        self,
        user_id: UUID,
        limit: int = 50,
        offset: int = 0,
    ) -> list[ChatSessionDTO]:
        user_sessions = [s for s in self._sessions.values() if s.user_id == user_id]
        user_sessions.sort(key=lambda s: s.updated_at, reverse=True)
        return user_sessions[offset : offset + limit]

    async def create_session(
        self,
        user_id: UUID,
        title: str | None = None,
        kind: str = "thread",
    ) -> ChatSessionDTO:
        session = ChatSessionDTO(
            session_id=uuid4(),
            user_id=user_id,
            title=title or "New Chat",
            created_at=_now(),
            updated_at=_now(),
            message_count=0,
            kind=kind,
        )
        self._sessions[session.session_id] = session
        self._messages[session.session_id] = []
        return session

    async def get_or_create_primary_session(self, user_id: UUID) -> ChatSessionDTO:
        """Return the user's single primary ambient session, creating it if absent."""
        ambient = [
            s
            for s in self._sessions.values()
            if s.user_id == user_id and s.kind == "ambient"
        ]
        if ambient:
            ambient.sort(key=lambda s: (s.updated_at, s.created_at), reverse=True)
            return ambient[0]
        return await self.create_session(user_id, title="Primary Stream", kind="ambient")

    async def save_message(self, data: ChatMessageCreateDTO) -> ChatMessageDTO:
        msg = ChatMessageDTO(
            id=uuid4(),
            session_id=data.session_id,
            role=data.role,
            content=data.content,
            created_at=_now(),
        )
        self._messages.setdefault(data.session_id, []).append(msg)
        if data.session_id in self._sessions:
            old = self._sessions[data.session_id]
            self._sessions[data.session_id] = replace(
                old,
                updated_at=_now(),
                message_count=old.message_count + 1,
            )
        return msg

    async def get_history(
        self,
        session_id: UUID,
        limit: int = 50,
        offset: int = 0,
    ) -> list[ChatMessageDTO]:
        rows = [
            msg
            for msg in self._messages.get(session_id, [])
            if msg.role in CHAT_HISTORY_ROLES
        ]
        return rows[offset : offset + limit]

    async def get_recent_history(
        self,
        session_id: UUID,
        limit: int = 100,
        before_id: UUID | None = None,
        include_run_data: bool = False,
    ) -> list[ChatMessageDTO]:
        """Return up to `limit` newest history turns in chronological order."""
        rows = [
            msg
            for msg in self._messages.get(session_id, [])
            if msg.role in CHAT_HISTORY_ROLES
        ]
        if before_id is not None:
            idx = next((i for i, m in enumerate(rows) if m.id == before_id), None)
            if idx is not None:
                rows = rows[:idx]
        page = rows[-limit:]
        if not include_run_data:
            return [replace(msg, run_steps=None, run_artifacts=None) for msg in page]
        seen_step_runs: set[UUID] = set()
        seen_artifact_runs: set[UUID] = set()
        enriched: list[ChatMessageDTO] = []
        for msg in page:
            if msg.run_id is None:
                enriched.append(msg)
                continue
            run_steps = msg.run_steps
            if msg.role == "assistant" and msg.run_id not in seen_step_runs:
                seen_step_runs.add(msg.run_id)
                if run_steps is None:
                    run_steps = []
                else:
                    run_steps = [s for s in run_steps if s.event_type != "message_delta"]
            else:
                run_steps = None
            run_artifacts = msg.run_artifacts
            if msg.run_id not in seen_artifact_runs:
                seen_artifact_runs.add(msg.run_id)
                if run_artifacts is None:
                    run_artifacts = []
            else:
                run_artifacts = None
            enriched.append(
                replace(msg, run_steps=run_steps, run_artifacts=run_artifacts)
            )
        return enriched

    async def delete_session(self, session_id: UUID) -> bool:
        if session_id not in self._sessions:
            return False
        del self._sessions[session_id]
        self._messages.pop(session_id, None)
        return True


class SqlChatRepository:
    """Chat repository over the unified ``threads`` and ``messages`` tables.

    Both runs and chat write turn rows into the single ``messages`` table. The
    chat view therefore reads rows of a thread directly from the same table the
    RunLoop persists to, so a run-driven agent conversation and an interactive
    one share one history.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _session_dto(model: ThreadModel, message_count: int) -> ChatSessionDTO:
        return ChatSessionDTO(
            session_id=model.id,
            user_id=model.user_id,
            title=model.title,
            created_at=model.created_at,
            updated_at=model.updated_at,
            message_count=message_count,
            kind=getattr(model, "kind", "ambient") or "ambient",
            rolling_summary=getattr(model, "rolling_summary", None),
            compacted_through_message_id=getattr(model, "compacted_through_message_id", None),
            compacted_through_at=getattr(model, "compacted_through_at", None),
        )

    @staticmethod
    def _message_dto(
        model: MessageModel,
        *,
        run_steps: list[ChatRunStepDTO] | None = None,
        run_artifacts: list[ChatArtifactDTO] | None = None,
    ) -> ChatMessageDTO:
        return ChatMessageDTO(
            id=model.id,
            session_id=model.session_id or uuid4(),  # always set for chat rows
            role=model.role,
            content=model.content or "",
            created_at=model.created_at,
            run_id=model.run_id,
            run_steps=run_steps,
            run_artifacts=run_artifacts,
        )

    @staticmethod
    def _run_step_dto(model: RunStepModel) -> ChatRunStepDTO:
        return ChatRunStepDTO(
            id=model.id,
            run_id=model.run_id,
            step_number=model.step_number,
            event_type=model.event_type,
            payload=dict(model.payload or {}),
            created_at=model.created_at,
        )

    @staticmethod
    def _artifact_dto(model: ArtifactModel) -> ChatArtifactDTO:
        return ChatArtifactDTO(
            id=model.id,
            run_id=model.run_id,
            kind=model.kind,
            path=model.path,
            size_bytes=model.size_bytes,
            preview=model.preview,
            created_at=model.created_at,
            sha256=model.sha256,
        )

    async def get_session(self, session_id: UUID) -> ChatSessionDTO | None:
        model = await self.session.get(ThreadModel, session_id)
        if model is None:
            return None
        count = await self._message_count(session_id)
        return self._session_dto(model, count)

    async def list_user_sessions(
        self,
        user_id: UUID,
        limit: int = 50,
        offset: int = 0,
    ) -> list[ChatSessionDTO]:
        count_sub = (
            select(func.count(MessageModel.id))
            .where(MessageModel.session_id == ThreadModel.id)
            .correlate(ThreadModel)
            .scalar_subquery()
        )
        result = await self.session.execute(
            select(ThreadModel, count_sub.label("message_count"))
            .where(ThreadModel.user_id == user_id)
            .order_by(ThreadModel.updated_at.desc())
            .offset(offset)
            .limit(limit)
        )
        return [
            self._session_dto(thread, int(count))
            for thread, count in result.all()
        ]

    async def create_session(
        self,
        user_id: UUID,
        title: str | None = None,
        kind: str = "thread",
    ) -> ChatSessionDTO:
        model = ThreadModel(id=uuid4(), user_id=user_id, title=title or "New Chat", kind=kind)
        self.session.add(model)
        await self.session.flush()
        return self._session_dto(model, 0)

    async def get_or_create_primary_session(self, user_id: UUID) -> ChatSessionDTO:
        """Return the user's single primary ambient session, creating it idempotently."""
        from sqlalchemy.exc import IntegrityError

        count_sub = (
            select(func.count(MessageModel.id))
            .where(*self._history_filter(ThreadModel.id))
            .correlate(ThreadModel)
            .scalar_subquery()
        )
        stmt = (
            select(ThreadModel, count_sub.label("message_count"))
            .where(ThreadModel.user_id == user_id, ThreadModel.kind == "ambient")
            .order_by(ThreadModel.updated_at.desc(), ThreadModel.created_at.desc())
            .limit(1)
        )
        row = (await self.session.execute(stmt)).first()
        if row is not None:
            thread, count = row
            return self._session_dto(thread, int(count))

        try:
            async with self.session.begin_nested():
                return await self.create_session(
                    user_id, title="Primary Stream", kind="ambient"
                )
        except IntegrityError:
            row = (await self.session.execute(stmt)).first()
            if row is not None:
                thread, count = row
                return self._session_dto(thread, int(count))
            raise

    async def save_message(self, data: ChatMessageCreateDTO) -> ChatMessageDTO:
        thread = await self.session.get(ThreadModel, data.session_id)
        if thread is None:
            raise NotFoundError(f"Chat session {data.session_id} not found")
        msg = MessageModel(
            id=uuid4(),
            session_id=data.session_id,
            run_id=None,
            role=data.role,
            content=data.content,
        )
        self.session.add(msg)
        thread.updated_at = _now()
        await self.session.flush()
        return self._message_dto(msg)

    @staticmethod
    def _history_filter(session_id: Any) -> tuple[Any, ...]:
        """Return the WHERE terms the chat view applies to one thread.

        A user row is always history. An assistant row is history only when it
        carries prose: a row that requested tools, or that has no content yet,
        belongs to the run transcript.
        """
        no_tool_calls = (
            case(
                (
                    func.jsonb_typeof(MessageModel.tool_calls) == "array",
                    func.jsonb_array_length(MessageModel.tool_calls),
                ),
                else_=0,
            )
            == 0
        )
        has_content = and_(
            MessageModel.content.is_not(None),
            MessageModel.content != "",
        )
        return (
            MessageModel.session_id == session_id,
            MessageModel.role.in_(CHAT_HISTORY_ROLES),
            or_(
                MessageModel.role == "user",
                and_(MessageModel.role == "assistant", no_tool_calls, has_content),
            ),
        )

    async def get_history(
        self,
        session_id: UUID,
        limit: int = 200,
        offset: int = 0,
    ) -> list[ChatMessageDTO]:
        result = await self.session.execute(
            select(MessageModel)
            .where(*self._history_filter(session_id))
            .order_by(MessageModel.created_at.asc(), MessageModel.id.asc())
            .offset(offset)
            .limit(limit)
        )
        return [self._message_dto(m) for m in result.scalars().all()]

    async def get_recent_history(
        self,
        session_id: UUID,
        limit: int = 100,
        before_id: UUID | None = None,
        include_run_data: bool = False,
    ) -> list[ChatMessageDTO]:
        """Return up to `limit` newest history turns in chronological order."""
        filters = list(self._history_filter(session_id))
        if before_id is not None:
            anchor = await self.session.get(MessageModel, before_id)
            if anchor is not None and anchor.session_id == session_id:
                filters.append(
                    or_(
                        MessageModel.created_at < anchor.created_at,
                        and_(
                            MessageModel.created_at == anchor.created_at,
                            MessageModel.id < anchor.id,
                        ),
                    )
                )
        result = await self.session.execute(
            select(MessageModel)
            .where(*filters)
            .order_by(MessageModel.created_at.desc(), MessageModel.id.desc())
            .limit(limit)
        )
        rows = list(result.scalars().all())
        rows.reverse()
        if not include_run_data or not rows:
            return [self._message_dto(m) for m in rows]

        all_run_ids = list({m.run_id for m in rows if m.run_id is not None})
        step_run_ids = list(
            {m.run_id for m in rows if m.run_id is not None and m.role == "assistant"}
        )

        steps_by_run: dict[UUID, list[ChatRunStepDTO]] = {}
        if step_run_ids:
            step_rows = await self.session.execute(
                select(RunStepModel)
                .where(
                    RunStepModel.run_id.in_(step_run_ids),
                    RunStepModel.event_type != "message_delta",
                )
                .order_by(RunStepModel.run_id.asc(), RunStepModel.step_number.asc())
            )
            for step in step_rows.scalars().all():
                steps_by_run.setdefault(step.run_id, []).append(
                    self._run_step_dto(step)
                )

        artifacts_by_run: dict[UUID, list[ChatArtifactDTO]] = {}
        if all_run_ids:
            artifact_rows = await self.session.execute(
                select(ArtifactModel)
                .where(ArtifactModel.run_id.in_(all_run_ids))
                .order_by(ArtifactModel.run_id.asc(), ArtifactModel.created_at.asc())
            )
            for artifact in artifact_rows.scalars().all():
                artifacts_by_run.setdefault(artifact.run_id, []).append(
                    self._artifact_dto(artifact)
                )

        seen_step_runs: set[UUID] = set()
        seen_artifact_runs: set[UUID] = set()
        dtos: list[ChatMessageDTO] = []
        for m in rows:
            if m.run_id is None:
                dtos.append(self._message_dto(m))
                continue
            run_steps: list[ChatRunStepDTO] | None = None
            if m.role == "assistant" and m.run_id not in seen_step_runs:
                seen_step_runs.add(m.run_id)
                run_steps = steps_by_run.get(m.run_id, [])
            run_artifacts: list[ChatArtifactDTO] | None = None
            if m.run_id not in seen_artifact_runs:
                seen_artifact_runs.add(m.run_id)
                run_artifacts = artifacts_by_run.get(m.run_id, [])
            dtos.append(
                self._message_dto(
                    m,
                    run_steps=run_steps,
                    run_artifacts=run_artifacts,
                )
            )
        return dtos

    async def delete_session(self, session_id: UUID) -> bool:
        model = await self.session.get(ThreadModel, session_id)
        if model is None:
            return False
        await self.session.delete(model)
        await self.session.flush()
        return True

    async def _message_count(self, session_id: UUID) -> int:
        result = await self.session.execute(
            select(func.count(MessageModel.id)).where(*self._history_filter(session_id))
        )
        return int(result.scalar_one())


def _now() -> datetime:
    return datetime.now(timezone.utc)


__all__ = [
    "CHAT_HISTORY_ROLES",
    "InMemoryChatRepository",
    "SqlChatRepository",
]
