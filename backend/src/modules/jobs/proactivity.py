"""Scheduled ambient proactivity worker pass.

Ambient proactivity runs strictly outside live chat turns as a periodic
background job. It builds its prompt with ``include_proactivity=True``,
respects user quiet hours, and surfaces single-word actionable cards
(such as ``Review`` or ``Send``) exclusively on the Home view via
:class:`CardsService` without inserting messages into any chat thread.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import re
from typing import Any, Mapping
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings
from src.modules.cards.repository import CardActionDTO, CardCreateDTO
from src.modules.cards.service import CardsService
from src.modules.runs.core_context import build_core_system_prompt

MAX_DAILY_AMBIENT_CARDS = 3
_VALID_URGENCY = frozenset({"critical", "high", "medium", "low"})
_VALID_CARD_TYPES = frozenset(
    {
        "email",
        "calendar",
        "inquiry",
        "billing",
        "deadline",
        "subscription",
        "meeting",
        "security",
        "general",
    }
)


def is_within_quiet_hours(
    now: datetime | None = None,
    *,
    start_hour: int = 22,
    end_hour: int = 7,
    tz_name: str = "UTC",
) -> bool:
    """Return True when ``now`` falls inside the configured local quiet window."""
    if start_hour == end_hour:
        return False
    utc_now = now if now is not None else datetime.now(timezone.utc)
    if utc_now.tzinfo is None:
        utc_now = utc_now.replace(tzinfo=timezone.utc)
    try:
        tz = ZoneInfo(tz_name or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        tz = timezone.utc
    local_hour = utc_now.astimezone(tz).hour
    if start_hour < end_hour:
        return start_hour <= local_hour < end_hour
    return local_hour >= start_hour or local_hour < end_hour


def resolve_user_quiet_hours(
    user_settings: Mapping[str, Any] | None,
    settings: Settings,
) -> tuple[bool, int, int, str]:
    """Resolve ``(enabled, start_hour, end_hour, tz_name)`` from user settings and defaults."""
    raw_settings = user_settings if isinstance(user_settings, Mapping) else {}
    qh = raw_settings.get("quiet_hours")
    qh_map = qh if isinstance(qh, Mapping) else {}

    enabled = bool(qh_map.get("enabled", True))
    start_hour = _clamp_hour(
        qh_map.get("start_hour"),
        default=int(getattr(settings, "AMBIENT_QUIET_HOURS_START", 22)),
    )
    end_hour = _clamp_hour(
        qh_map.get("end_hour"),
        default=int(getattr(settings, "AMBIENT_QUIET_HOURS_END", 7)),
    )
    tz_name = str(
        qh_map.get("timezone")
        or raw_settings.get("timezone")
        or getattr(settings, "AMBIENT_QUIET_HOURS_TIMEZONE", "UTC")
        or "UTC"
    ).strip()
    return enabled, start_hour, end_hour, tz_name


def _clamp_hour(value: Any, *, default: int) -> int:
    """Return an integer hour in 0..23, falling back to ``default``."""
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return parsed if 0 <= parsed <= 23 else default


def normalize_single_word_verb(raw: str | None, *, default: str = "Review") -> str:
    """Normalize a card CTA verb to a clean single capitalized word."""
    if not raw:
        return default
    tokens = re.findall(r"[A-Za-z]+", str(raw))
    if not tokens:
        return default
    return tokens[0].capitalize()[:32]


def _extract_json_payload(raw_text: str) -> dict[str, Any] | None:
    """Parse a JSON object from an LLM response, tolerating code fences."""
    text = (raw_text or "").strip()
    if not text:
        return None
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        match = re.search(r"\{[\s\S]*\}", text)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except ValueError:
            return None


async def _gather_ambient_signals(
    session: AsyncSession | None,
    user_id: UUID,
    cards_service: CardsService,
    settings: Settings | None = None,
) -> dict[str, Any]:
    """Collect read-only, context-aware signals (tasks, inbox, USER.md, MEMORY.md, embeddings)."""
    existing_cards = await cards_service.list_cards_by_user(user_id=user_id, limit=25)
    open_cards = [
        {"id": str(c.id), "title": c.title, "verb": c.verb, "status": c.status, "thread_id": c.thread_id}
        for c in existing_cards
        if c.status in {"new", "in_progress", "awaiting_approval"}
    ]
    today_utc = datetime.now(timezone.utc).date()
    ambient_today = sum(
        1
        for c in existing_cards
        if c.proactivity_tag == "Ambient Check-In" and c.created_at.date() == today_utc
    )

    signals: dict[str, Any] = {
        "open_cards": open_cards[:10],
        "ambient_cards_today": ambient_today,
        "awaiting_approvals": [],
        "recent_connector_items": [],
        "active_tasks": [],
        "user_profile": [],
        "curated_memory": [],
        "recent_conversations": [],
        "semantic_memory": [],
    }
    if not isinstance(session, AsyncSession):
        return signals

    try:
        from src.schemas.connectors import ConnectedAccountModel, ConnectorItemModel
        from src.schemas.runtime import ApprovalModel, MessageModel, RunModel, ThreadModel
        from src.schemas.tasks import TaskModel

        approval_rows = (
            await session.execute(
                select(ApprovalModel.id, ApprovalModel.tool_name, ApprovalModel.created_at)
                .join(RunModel, RunModel.id == ApprovalModel.run_id)
                .where(ApprovalModel.status == "pending")
                .order_by(ApprovalModel.created_at.desc())
                .limit(5)
            )
        ).all()
        signals["awaiting_approvals"] = [
            {"id": str(r.id), "tool_name": r.tool_name, "created_at": r.created_at.isoformat()}
            for r in approval_rows
        ]

        task_rows = (
            await session.execute(
                select(
                    TaskModel.id,
                    TaskModel.title,
                    TaskModel.assignee,
                    TaskModel.status,
                    TaskModel.due_at,
                )
                .where(
                    TaskModel.user_id == user_id,
                    TaskModel.status.in_(("pending", "in_progress", "awaiting_approval", "failed")),
                )
                .order_by(TaskModel.updated_at.desc())
                .limit(10)
            )
        ).all()
        signals["active_tasks"] = [
            {
                "id": str(r.id),
                "title": r.title,
                "assignee": r.assignee,
                "status": r.status,
                "due_at": r.due_at.isoformat() if r.due_at else None,
            }
            for r in task_rows
        ]

        try:
            from src.modules.memory.curated import CuratedMemoryService

            curated = CuratedMemoryService(session=session, user_id=user_id)
            user_entries = await curated.get_entries("user")
            mem_entries = await curated.get_entries("memory")
            signals["user_profile"] = [str(e)[:240] for e in user_entries[:10] if str(e).strip()]
            signals["curated_memory"] = [str(e)[:240] for e in mem_entries[:10] if str(e).strip()]
        except Exception:
            pass

        try:
            cutoff_chat = datetime.now(timezone.utc) - timedelta(days=7)
            msg_rows = (
                await session.execute(
                    select(MessageModel.role, MessageModel.content)
                    .join(ThreadModel, ThreadModel.id == MessageModel.session_id)
                    .where(
                        ThreadModel.user_id == user_id,
                        MessageModel.role.in_(("user", "assistant")),
                        MessageModel.content.is_not(None),
                        MessageModel.created_at >= cutoff_chat,
                    )
                    .order_by(MessageModel.created_at.desc())
                    .limit(12)
                )
            ).all()
            signals["recent_conversations"] = [
                f"{role}: {str(content).strip()[:220]}"
                for role, content in reversed(msg_rows)
                if str(content or "").strip()
            ]
        except Exception:
            pass

        # Semantic embedding recall anchored on the user's active tasks, profile, and recent topics
        try:
            query_parts: list[str] = []
            for t in signals["active_tasks"][:4]:
                query_parts.append(str(t["title"]))
            for entry in signals["user_profile"][:3]:
                query_parts.append(entry[:120])
            for line in signals["recent_conversations"][-3:]:
                query_parts.append(line[:140])
            recall_query = " | ".join(p for p in query_parts if p).strip()[:500] or (
                "current projects goals deadlines follow-ups"
            )
            recalled: list[dict[str, Any]] = []
            if settings is not None:
                from src.modules.memory.service import MemoryService

                mem_svc = MemoryService(session=session, settings=settings)
                hits = await mem_svc.search_memory(user_id=user_id, query=recall_query, top_n=6)
                recalled = [
                    {
                        "content": (h.chunk.summary or h.chunk.content)[:360],
                        "final_score": round(float(h.final_score), 3),
                        "age_days": round(float(h.age_days), 1),
                    }
                    for h in hits
                    if (h.chunk.summary or h.chunk.content)
                ]
            if not recalled:
                from src.schemas.memory import MemoryChunkModel

                chunk_rows = (
                    await session.execute(
                        select(MemoryChunkModel.summary, MemoryChunkModel.content)
                        .where(
                            MemoryChunkModel.user_id == user_id,
                            MemoryChunkModel.excluded.is_(False),
                        )
                        .order_by(MemoryChunkModel.created_at.desc())
                        .limit(6)
                    )
                ).all()
                recalled = [
                    {"content": str(summary or content).strip()[:360]}
                    for summary, content in chunk_rows
                    if str(summary or content or "").strip()
                ]
            signals["semantic_memory"] = recalled
        except Exception:
            pass

        item_rows = (
            await session.execute(
                select(
                    ConnectorItemModel.id,
                    ConnectorItemModel.thread_id,
                    ConnectorItemModel.sender,
                    ConnectorItemModel.subject,
                    ConnectorItemModel.received_at,
                )
                .join(
                    ConnectedAccountModel,
                    ConnectedAccountModel.id == ConnectorItemModel.connector_account_id,
                )
                .where(ConnectedAccountModel.user_id == user_id)
                .order_by(ConnectorItemModel.received_at.desc())
                .limit(5)
            )
        ).all()
        signals["recent_connector_items"] = [
            {
                "id": str(r.id),
                "thread_id": r.thread_id,
                "sender": r.sender,
                "subject": r.subject,
                "received_at": r.received_at.isoformat(),
            }
            for r in item_rows
        ]
    except Exception:
        pass
    return signals


async def run_ambient_proactivity_pass(
    *,
    user_id: UUID,
    session: AsyncSession | None,
    settings: Settings,
    llm: Any | None,
    user_settings: Mapping[str, Any] | None = None,
    store: Any | None = None,
    now: datetime | None = None,
    force: bool = False,
    tick_result: Any | None = None,
) -> dict[str, Any]:
    """Run one ambient proactivity check for a user, surfacing Home cards only.

    Executes the zero-token deterministic heartbeat pre-check when a database
    session is active (or ``tick_result`` is supplied) so quiet periods wake
    zero LLM calls. Never writes to chat sessions or message tables.
    """
    if not getattr(settings, "AMBIENT_PROACTIVITY_ENABLED", True) and not force:
        return {"status": "disabled", "cards_created": 0}

    resolved_settings = dict(user_settings or {})
    if not resolved_settings and isinstance(session, AsyncSession):
        try:
            from src.schemas.identity import UserModel

            user_row = await session.get(UserModel, user_id)
            if user_row is not None and isinstance(user_row.settings, Mapping):
                resolved_settings = dict(user_row.settings)
        except Exception:
            resolved_settings = {}

    if not force and resolved_settings.get("ambient_proactivity_enabled") is False:
        return {"status": "disabled_by_user", "cards_created": 0}

    qh_enabled, start_hour, end_hour, tz_name = resolve_user_quiet_hours(
        resolved_settings, settings
    )
    if (
        qh_enabled
        and not force
        and is_within_quiet_hours(
            now,
            start_hour=start_hour,
            end_hour=end_hour,
            tz_name=tz_name,
        )
    ):
        return {"status": "skipped_quiet_hours", "cards_created": 0, "timezone": tz_name}

    if tick_result is None and isinstance(session, AsyncSession):
        from src.modules.jobs.heartbeat_tick import run_heartbeat_tick

        tick_result = await run_heartbeat_tick(
            session=session,
            settings=settings,
            user_id=user_id,
            now=now,
        )

    if tick_result is not None and not tick_result.wake_agent and not force:
        return {
            "status": "quiet_heartbeat",
            "cards_created": 0,
            "enqueued_tasks": len(getattr(tick_result, "enqueued_task_ids", [])),
            "digest_items": len(getattr(tick_result, "digest_items", [])),
        }

    cards_service = CardsService(session=session, settings=settings)
    signals = await _gather_ambient_signals(
        session, user_id, cards_service, settings=settings
    )
    if tick_result is not None and getattr(tick_result, "findings", None):
        signals["heartbeat_findings"] = [
            {
                "kind": f.kind,
                "title": f.title,
                "severity": f.severity,
                "dedupe_key": f.dedupe_key,
                "details": f.details,
            }
            for f in tick_result.findings
        ]
    if signals["ambient_cards_today"] >= MAX_DAILY_AMBIENT_CARDS and not force:
        return {"status": "daily_cap_reached", "cards_created": 0}

    if llm is None:
        return {"status": "no_llm", "cards_created": 0}

    system_prompt = await build_core_system_prompt(
        store=store,
        session=session,
        user_id=user_id,
        recalled_chunks=signals.get("semantic_memory") or None,
        include_proactivity=True,
    )
    user_prompt = (
        "Evaluate the background signals below for the user's Home view. "
        "Only propose a card when there is a concrete, unaddressed item worth surfacing. "
        "Respond with a single JSON object using keys: "
        '{"should_surface": bool, "title": str, "summary": str, "verb": "Review"|"Send"|"Draft"|"Reply"|"Accept", '
        '"urgency": "critical"|"high"|"medium"|"low", "type": "email"|"calendar"|"inquiry"|"billing"|"deadline"|"subscription"|"meeting"|"security"|"general", '
        '"thread_id": str|null, "initial_prompt": str}.\n\n'
        f"Signals:\n{json.dumps(signals, default=str)}"
    )
    response = await llm.complete(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        tier="fast",
        temperature=0.2,
    )
    parsed = _extract_json_payload(getattr(response, "content", "") or "")
    if not parsed or not parsed.get("should_surface"):
        return {"status": "no_action_needed", "cards_created": 0}

    title = str(parsed.get("title") or "").strip()[:250]
    if not title:
        return {"status": "no_action_needed", "cards_created": 0}

    verb = normalize_single_word_verb(parsed.get("verb"), default="Review")
    summary = str(parsed.get("summary") or "").strip()[:1000] or None
    urgency = str(parsed.get("urgency") or "medium").lower()
    if urgency not in _VALID_URGENCY:
        urgency = "medium"
    card_type = str(parsed.get("type") or "general").lower()
    if card_type not in _VALID_CARD_TYPES:
        card_type = "general"
    thread_id = parsed.get("thread_id")
    thread_key = str(thread_id).strip()[:255] if thread_id else f"ambient:{user_id}:{title[:64]}"
    raw_dedupe = parsed.get("dedupe_key")
    if not raw_dedupe and tick_result is not None and getattr(tick_result, "findings", None):
        raw_dedupe = tick_result.findings[0].dedupe_key
    dedupe_key = str(raw_dedupe).strip()[:255] if raw_dedupe else None
    if (
        dedupe_key
        and urgency != "critical"
        and await cards_service.has_recent_dedupe_key(
            user_id, dedupe_key, window_hours=72, now=now
        )
    ):
        return {"status": "deduped", "cards_created": 0, "dedupe_key": dedupe_key}

    initial_prompt = str(
        parsed.get("initial_prompt") or f"Help me with: {title}. {summary or ''}".strip()
    )[:2000]

    card = await cards_service.upsert_card_for_thread(
        CardCreateDTO(
            user_id=user_id,
            thread_id=thread_key,
            type=card_type,
            urgency=urgency,
            proactivity_tag="Ambient Check-In",
            dedupe_key=dedupe_key,
            verb=verb,
            title=title,
            summary=summary,
            actions=[
                CardActionDTO(
                    id="act_primary",
                    label=verb,
                    action_type="run",
                    verb=verb,
                    payload={"initial_prompt": initial_prompt},
                ),
                CardActionDTO(
                    id="act_dismiss",
                    label="Dismiss",
                    action_type="dismiss",
                    verb="Dismiss",
                    payload={},
                ),
            ],
        )
    )
    return {"status": "surfaced", "cards_created": 1, "card_id": str(card.id), "verb": verb}


__all__ = [
    "MAX_DAILY_AMBIENT_CARDS",
    "is_within_quiet_hours",
    "normalize_single_word_verb",
    "resolve_user_quiet_hours",
    "run_ambient_proactivity_pass",
]
