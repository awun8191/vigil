"""Configurable Proactive Task Recommender (LifeOS Phase 3 / PR 3).

Gathers deterministic candidate signals across Hermes ``USER.md`` / ``MEMORY.md``,
unresolved 14-day ``errata_entries``, deferred tasks, and recent session rolling
summaries. Uses an input-hash skip gate to spend zero LLM tokens when inputs have
not changed, routes inference to the configurable recommender model (falling back
to ``FAST_LLM_MODEL``), enforces strict verbatim ``evidence_quote`` grounding and
deduplication, records ``cost_micros``, and stores bounded suggestions in
``task_recommendations`` without ever mutating ``tasks`` automatically.
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
from typing import Any, ClassVar
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config.settings import Settings
from src.integrations.repositories import LLMClientProtocol
from src.modules.errata.service import ErrataService
from src.modules.tasks.validator import validate_task_policy
from src.schemas.errata import TaskRecommendationModel
from src.schemas.identity import UserModel
from src.schemas.runtime import ThreadModel
from src.schemas.tasks import TaskModel

MAX_USER_RECOMMENDATIONS = 3
MAX_VIGIL_RECOMMENDATIONS = 2
RECOMMENDATION_TTL_DAYS = 7


def _utc_now(now: datetime | None = None) -> datetime:
    current = now if now is not None else datetime.now(timezone.utc)
    if current.tzinfo is None:
        return current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc)


def _normalize_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip()).lower()


def _extract_json_payload(raw_text: str) -> dict[str, Any]:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start >= 0 and end > start:
        cleaned = cleaned[start : end + 1]
    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Recommender response must be a JSON object")
    return parsed


@dataclass(frozen=True)
class TaskRecommendationDTO:
    """Transfer object for one pending or decided task recommendation."""

    id: UUID
    user_id: UUID
    assignee: str
    title: str
    rationale: str
    evidence_quote: str
    source_kind: str
    proposed_instruction: str | None
    proposed_recurrence_rule: str | None
    proposed_due_at: datetime | None
    input_hash: str
    status: str
    accepted_task_id: UUID | None
    cost_micros: int
    created_at: datetime
    decided_at: datetime | None
    expires_at: datetime | None


@dataclass(frozen=True)
class RecommenderRunResult:
    """Summary returned by one recommender generation pass."""

    generated_count: int = 0
    skipped_unchanged: bool = False
    disabled: bool = False
    input_hash: str = ""
    cost_micros: int = 0
    model_used: str = ""
    recommendations: list[TaskRecommendationDTO] = field(default_factory=list)


def resolve_recommender_model(
    settings: Settings, user_settings: dict[str, Any] | None = None
) -> tuple[str, str | None, str]:
    """Return ``(model, provider, effort)`` honoring user override -> settings -> FAST_LLM."""
    u = user_settings or {}
    model = (
        str(u.get("recommender_model") or "").strip()
        or (settings.RECOMMENDER_LLM_MODEL or "").strip()
        or settings.FAST_LLM_MODEL
    )
    provider = (
        str(u.get("recommender_provider") or "").strip()
        or (settings.RECOMMENDER_LLM_PROVIDER or "").strip()
        or None
    )
    effort = (
        str(u.get("recommender_effort") or "").strip()
        or settings.RECOMMENDER_LLM_EFFORT
        or "low"
    )
    if effort not in ("low", "medium", "high"):
        effort = "low"
    return model, provider, effort


def is_recommender_enabled(
    settings: Settings, user_settings: dict[str, Any] | None = None
) -> bool:
    """Return whether background task recommendations are enabled."""
    if user_settings and "recommender_enabled" in user_settings:
        return bool(user_settings["recommender_enabled"])
    return bool(settings.RECOMMENDER_ENABLED)


class TaskRecommenderService:
    """Generates, validates, and manages explicit opt-in task recommendations."""

    _recommendations: ClassVar[dict[UUID, TaskRecommendationDTO]] = {}

    def __init__(
        self,
        *,
        session: AsyncSession | None,
        settings: Settings,
        llm_client: LLMClientProtocol | None = None,
    ) -> None:
        self.session = session
        self.settings = settings
        self.llm = llm_client

    def _is_db_session_active(self) -> bool:
        return isinstance(self.session, AsyncSession)

    @staticmethod
    def _to_dto(row: TaskRecommendationModel) -> TaskRecommendationDTO:
        return TaskRecommendationDTO(
            id=row.id,
            user_id=row.user_id,
            assignee=row.assignee,
            title=row.title,
            rationale=row.rationale,
            evidence_quote=row.evidence_quote,
            source_kind=row.source_kind,
            proposed_instruction=row.proposed_instruction,
            proposed_recurrence_rule=row.proposed_recurrence_rule,
            proposed_due_at=row.proposed_due_at,
            input_hash=row.input_hash,
            status=row.status,
            accepted_task_id=row.accepted_task_id,
            cost_micros=int(row.cost_micros or 0),
            created_at=row.created_at,
            decided_at=row.decided_at,
            expires_at=row.expires_at,
        )

    async def _load_user_settings(self, user_id: UUID) -> dict[str, Any]:
        merged: dict[str, Any] = {}
        if not self._is_db_session_active():
            return merged
        assert self.session is not None
        user = await self.session.get(UserModel, user_id)
        if user is not None and isinstance(user.settings, dict):
            merged.update(user.settings)
        try:
            from src.modules.settings.vault import KeyVaultService

            vault = KeyVaultService(session=self.session, settings=self.settings)
            raw_enabled = await vault.get_secret(user_id, "RECOMMENDER_ENABLED")
            if raw_enabled is not None:
                merged["recommender_enabled"] = (
                    raw_enabled.strip().lower() in ("1", "true", "yes", "on")
                )
            raw_model = await vault.get_secret(user_id, "RECOMMENDER_LLM_MODEL")
            if raw_model is not None and raw_model.strip():
                merged["recommender_model"] = raw_model.strip()
            raw_effort = await vault.get_secret(user_id, "RECOMMENDER_LLM_EFFORT")
            if raw_effort is not None and raw_effort.strip():
                merged["recommender_effort"] = raw_effort.strip().lower()
        except Exception:
            pass
        return merged

    async def gather_candidate_pool(
        self,
        user_id: UUID,
        *,
        extra_context: list[dict[str, str]] | None = None,
        now: datetime | None = None,
    ) -> tuple[list[dict[str, str]], set[str]]:
        """Collect bounded, zero-token candidate evidence + existing normalized task titles."""
        current = _utc_now(now)
        signals: list[dict[str, str]] = []
        existing_titles: set[str] = set()

        # 1. Hermes USER.md & MEMORY.md (SQL curated memory first, local disk fallback)
        loaded_curated = False
        if self._is_db_session_active():
            try:
                from src.modules.memory.curated import CuratedMemoryService

                curated = CuratedMemoryService(session=self.session, user_id=user_id)
                for target, label in (("user", "USER.md"), ("memory", "MEMORY.md")):
                    entries = await curated.get_entries(target)
                    text = "\n".join(str(e).strip() for e in entries if str(e).strip()).strip()
                    if text:
                        signals.append({"source_kind": "user_md", "label": label, "text": text[:2000]})
                        loaded_curated = True
            except Exception:
                pass
        if not loaded_curated:
            try:
                vigil_home = Path(self.settings.VIGIL_HOME).expanduser()
                mem_dir = vigil_home / "memories"
                for fname, kind in (("USER.md", "user_md"), ("MEMORY.md", "user_md")):
                    path = mem_dir / fname
                    if path.is_file():
                        text = path.read_text(encoding="utf-8", errors="ignore").strip()
                        if text:
                            signals.append({"source_kind": kind, "label": fname, "text": text[:2000]})
            except Exception:
                pass

        # 2. Unresolved 14-day errata clusters & raw entries
        errata_service = ErrataService(session=self.session, settings=self.settings)
        entries = await errata_service.list_entries(
            user_id, unresolved_only=True, since_days=14, limit=20
        )
        if entries:
            snippets = [f"[{e.subsystem}/{e.severity}] {e.verbatim_text}" for e in entries[:10]]
            signals.append(
                {
                    "source_kind": "errata",
                    "label": "unresolved_errata_14d",
                    "text": "\n".join(snippets)[:2500],
                }
            )

        # 3. Existing & deferred tasks + recent rolling summaries (when DB active)
        if self._is_db_session_active():
            assert self.session is not None
            task_rows = (
                await self.session.execute(
                    select(TaskModel)
                    .where(TaskModel.user_id == user_id)
                    .order_by(TaskModel.updated_at.desc())
                    .limit(100)
                )
            ).scalars().all()
            deferred: list[str] = []
            for t in task_rows:
                existing_titles.add(_normalize_whitespace(t.title))
                if (t.assignee == "user" and t.status in ("pending", "in_progress")) or (
                    t.assignee == "vigil"
                    and t.status in ("failed", "paused", "awaiting_approval", "in_progress")
                ):
                    deferred.append(f"({t.assignee}/{t.status}) {t.title}")
            if deferred:
                signals.append(
                    {
                        "source_kind": "deferred_task",
                        "label": "deferred_or_stalled_tasks",
                        "text": "\n".join(deferred[:12])[:1500],
                    }
                )

            cutoff_threads = current - timedelta(days=7)
            thread_rows = (
                await self.session.execute(
                    select(ThreadModel)
                    .where(
                        ThreadModel.user_id == user_id,
                        ThreadModel.rolling_summary.is_not(None),
                        ThreadModel.updated_at >= cutoff_threads,
                    )
                    .order_by(ThreadModel.updated_at.desc())
                    .limit(5)
                )
            ).scalars().all()
            summaries = [
                str(th.rolling_summary).strip()[:600]
                for th in thread_rows
                if th.rolling_summary and th.rolling_summary.strip()
            ]
            if summaries:
                signals.append(
                    {
                        "source_kind": "session_summary",
                        "label": "recent_sessions",
                        "text": "\n---\n".join(summaries)[:2500],
                    }
                )

            # 4. Recent chat turns (when rolling summaries haven't been compacted yet)
            try:
                from src.schemas.runtime import MessageModel

                cutoff_msgs = current - timedelta(days=14)
                msg_rows = (
                    await self.session.execute(
                        select(MessageModel.role, MessageModel.content)
                        .join(ThreadModel, ThreadModel.id == MessageModel.session_id)
                        .where(
                            ThreadModel.user_id == user_id,
                            MessageModel.role.in_(("user", "assistant")),
                            MessageModel.content.is_not(None),
                            MessageModel.created_at >= cutoff_msgs,
                        )
                        .order_by(MessageModel.created_at.desc())
                        .limit(24)
                    )
                ).all()
                convo_lines: list[str] = []
                for role, content in reversed(msg_rows):
                    clean = str(content or "").strip()
                    if not clean or len(clean) < 4:
                        continue
                    convo_lines.append(f"{role}: {clean[:280]}")
                if convo_lines:
                    signals.append(
                        {
                            "source_kind": "recent_chat",
                            "label": "recent_conversations_14d",
                            "text": "\n".join(convo_lines)[:3000],
                        }
                    )
            except Exception:
                pass

            # 5. Semantic embedding recall anchored on USER.md, active tasks, and recent chat
            try:
                from src.modules.memory.service import MemoryService
                from src.schemas.memory import MemoryChunkModel

                chunk_lines: list[str] = []
                query_seed = " | ".join(
                    s["text"][:160]
                    for s in signals[:3]
                    if s.get("text")
                ).strip()[:450] or "current projects goals priorities follow-ups"
                try:
                    mem_svc = MemoryService(session=self.session, settings=self.settings)
                    hits = await mem_svc.search_memory(
                        user_id=user_id, query=query_seed, top_n=6
                    )
                    chunk_lines = [
                        str(h.chunk.summary or h.chunk.content or "").strip()[:300]
                        for h in hits
                        if str(h.chunk.summary or h.chunk.content or "").strip()
                    ]
                except Exception:
                    chunk_lines = []

                if not chunk_lines:
                    chunk_rows = (
                        await self.session.execute(
                            select(MemoryChunkModel.summary, MemoryChunkModel.content)
                            .where(
                                MemoryChunkModel.user_id == user_id,
                                MemoryChunkModel.excluded.is_(False),
                            )
                            .order_by(MemoryChunkModel.created_at.desc())
                            .limit(8)
                        )
                    ).all()
                    chunk_lines = [
                        str(summary or content or "").strip()[:300]
                        for summary, content in chunk_rows
                        if str(summary or content or "").strip()
                    ]
                if chunk_lines:
                    signals.append(
                        {
                            "source_kind": "memory",
                            "label": "semantic_memory_chunks",
                            "text": "\n".join(chunk_lines)[:1800],
                        }
                    )
            except Exception:
                pass

            # 6. Recent connector items (emails / external inbox signals)
            try:
                from src.schemas.connectors import ConnectedAccountModel, ConnectorItemModel

                item_rows = (
                    await self.session.execute(
                        select(
                            ConnectorItemModel.sender,
                            ConnectorItemModel.subject,
                            ConnectorItemModel.body_text,
                        )
                        .join(
                            ConnectedAccountModel,
                            ConnectedAccountModel.id == ConnectorItemModel.connector_account_id,
                        )
                        .where(ConnectedAccountModel.user_id == user_id)
                        .order_by(ConnectorItemModel.received_at.desc())
                        .limit(8)
                    )
                ).all()
                item_lines = [
                    f"From {sender or 'unknown'} | {subject or '(no subject)'}: {str(body or '').strip()[:160]}"
                    for sender, subject, body in item_rows
                ]
                if item_lines:
                    signals.append(
                        {
                            "source_kind": "connector_item",
                            "label": "recent_inbox_items",
                            "text": "\n".join(item_lines)[:1800],
                        }
                    )
            except Exception:
                pass

        if extra_context:
            for item in extra_context:
                txt = str(item.get("text") or "").strip()
                if txt:
                    signals.append(
                        {
                            "source_kind": str(item.get("source_kind") or "memory"),
                            "label": str(item.get("label") or "context"),
                            "text": txt[:2500],
                        }
                    )

        return signals, existing_titles

    @staticmethod
    def compute_input_hash(
        signals: list[dict[str, str]], existing_titles: set[str]
    ) -> str:
        canonical = json.dumps(
            {
                "signals": signals,
                "existing_titles": sorted(existing_titles),
            },
            sort_keys=True,
            separators=(",", ":"),
            ensure_ascii=False,
        )
        return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

    async def list_recommendations(
        self,
        user_id: UUID,
        *,
        status: str | None = "pending",
        limit: int = 20,
    ) -> list[TaskRecommendationDTO]:
        if self._is_db_session_active():
            assert self.session is not None
            stmt = select(TaskRecommendationModel).where(
                TaskRecommendationModel.user_id == user_id
            )
            if status is not None:
                stmt = stmt.where(TaskRecommendationModel.status == status)
            stmt = stmt.order_by(TaskRecommendationModel.created_at.desc()).limit(limit)
            rows = (await self.session.execute(stmt)).scalars().all()
            return [self._to_dto(r) for r in rows]

        items = [r for r in self._recommendations.values() if r.user_id == user_id]
        if status is not None:
            items = [r for r in items if r.status == status]
        items.sort(key=lambda r: r.created_at, reverse=True)
        return items[:limit]

    async def _has_matching_recent_hash(
        self, user_id: UUID, input_hash: str, *, now: datetime
    ) -> bool:
        cutoff = now - timedelta(seconds=max(300, self.settings.RECOMMENDER_INTERVAL_SECONDS))
        if self._is_db_session_active():
            assert self.session is not None
            row = (
                await self.session.execute(
                    select(TaskRecommendationModel.id)
                    .where(
                        TaskRecommendationModel.user_id == user_id,
                        TaskRecommendationModel.input_hash == input_hash,
                        TaskRecommendationModel.created_at >= cutoff,
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            return row is not None
        return any(
            r.user_id == user_id
            and r.input_hash == input_hash
            and _utc_now(r.created_at) >= cutoff
            for r in self._recommendations.values()
        )

    @staticmethod
    def validate_proposed_item(
        item: dict[str, Any],
        *,
        corpus_normalized: str,
        seen_titles: set[str],
    ) -> dict[str, Any] | None:
        """Code-enforced gate validating evidence_quote grounding and deduplication."""
        assignee = str(item.get("assignee") or "user").strip().lower()
        if assignee not in ("user", "vigil"):
            return None
        title = str(item.get("title") or "").strip()[:500]
        rationale = str(item.get("rationale") or "").strip()
        evidence = str(item.get("evidence_quote") or "").strip().strip("\"'“”").strip()
        source_kind = str(item.get("source_kind") or "memory").strip()[:64] or "memory"
        if not title or not rationale or len(evidence) < 6:
            return None

        norm_title = _normalize_whitespace(title)
        if not norm_title or norm_title in seen_titles:
            return None

        # Strict substring check: model must cite real evidence from the corpus.
        if _normalize_whitespace(evidence) not in corpus_normalized:
            return None

        instruction = item.get("proposed_instruction")
        if assignee == "vigil":
            inst_clean = str(instruction or "").strip()
            if not inst_clean:
                return None
            # Pre-check external side-effect policy compatibility; saved suggestions always require approval.
            try:
                validate_task_policy(
                    assignee="vigil",
                    title=title,
                    instruction=inst_clean,
                    approval_policy="require_approval",
                )
            except Exception:
                return None
            instruction = inst_clean
        else:
            instruction = str(instruction).strip() if isinstance(instruction, str) and instruction.strip() else None

        recurrence = item.get("proposed_recurrence_rule")
        recurrence = str(recurrence).strip()[:128] if isinstance(recurrence, str) and recurrence.strip() else None

        seen_titles.add(norm_title)
        return {
            "assignee": assignee,
            "title": title,
            "rationale": rationale,
            "evidence_quote": evidence,
            "source_kind": source_kind,
            "proposed_instruction": instruction,
            "proposed_recurrence_rule": recurrence,
        }

    async def generate_recommendations(
        self,
        user_id: UUID,
        *,
        extra_context: list[dict[str, str]] | None = None,
        force: bool = False,
        now: datetime | None = None,
    ) -> RecommenderRunResult:
        """Run one bounded recommender pass with input-hash skip gate and evidence verification."""
        current = _utc_now(now)
        user_settings = await self._load_user_settings(user_id)
        if not force and not is_recommender_enabled(self.settings, user_settings):
            return RecommenderRunResult(disabled=True)

        signals, existing_titles = await self.gather_candidate_pool(
            user_id, extra_context=extra_context, now=current
        )
        if not signals:
            return RecommenderRunResult(skipped_unchanged=True)

        input_hash = self.compute_input_hash(signals, existing_titles)
        if not force and await self._has_matching_recent_hash(user_id, input_hash, now=current):
            return RecommenderRunResult(skipped_unchanged=True, input_hash=input_hash)

        if self.llm is None:
            return RecommenderRunResult(skipped_unchanged=True, input_hash=input_hash)

        model_name, provider_name, effort = resolve_recommender_model(
            self.settings, user_settings
        )
        corpus_blocks = [
            f"### {sig['label']} ({sig['source_kind']})\n{sig['text']}" for sig in signals
        ]
        corpus_text = "\n\n".join(corpus_blocks)
        corpus_normalized = _normalize_whitespace(corpus_text)

        prompt_messages = [
            {
                "role": "system",
                "content": (
                    "You are Vigil's proactive task recommender. Return STRICT JSON ONLY: "
                    '{"recommendations": [{"assignee": "user"|"vigil", "title": str, '
                    '"rationale": str, "evidence_quote": str, "source_kind": str, '
                    '"proposed_instruction": str|null, "proposed_recurrence_rule": str|null}]}. '
                    "Assign 'vigil' (with a crisp actionable 'proposed_instruction') whenever Vigil "
                    "can handle the research, drafting, inbox/calendar monitoring, planning, or "
                    "background audit asynchronously; assign 'user' only for real-world actions "
                    "requiring the human personally. "
                    f"Propose at most {MAX_USER_RECOMMENDATIONS} 'user' tasks and at most "
                    f"{MAX_VIGIL_RECOMMENDATIONS} 'vigil' tasks. Every 'evidence_quote' MUST be "
                    "an exact verbatim quote copied from the provided context. Never propose "
                    "duplicates of existing tasks."
                ),
            },
            {
                "role": "user",
                "content": (
                    f"Existing tasks (do NOT duplicate): {sorted(existing_titles)[:40]}\n\n"
                    f"Context signals:\n{corpus_text}"
                ),
            },
        ]

        llm_kwargs: dict[str, Any] = {
            "temperature": 0.2,
            "tier": "fast",
            "model": model_name,
        }
        try:
            response = await self.llm.complete(prompt_messages, **llm_kwargs)
        except TypeError:
            response = await self.llm.complete(prompt_messages, temperature=0.2, tier="fast")

        cost_micros = 0
        try:
            from src.modules.pricing.service import PricingService

            pricing = PricingService(session=self.session, settings=self.settings)
            cost_micros = await pricing.cost_micros(
                model_name,
                int(getattr(response, "prompt_tokens", 0) or 0),
                int(getattr(response, "completion_tokens", 0) or 0),
            )
        except Exception:
            cost_micros = 0

        raw_content = getattr(response, "content", None) or "{}"
        parsed = _extract_json_payload(raw_content)
        raw_items = parsed.get("recommendations") or []
        if not isinstance(raw_items, list):
            raw_items = []

        pending_existing = await self.list_recommendations(user_id, status="pending", limit=50)
        seen_titles = set(existing_titles) | {
            _normalize_whitespace(r.title) for r in pending_existing
        }

        accepted_payloads: list[dict[str, Any]] = []
        counts = {"user": 0, "vigil": 0}
        for candidate in raw_items:
            if not isinstance(candidate, dict):
                continue
            validated = self.validate_proposed_item(
                candidate,
                corpus_normalized=corpus_normalized,
                seen_titles=seen_titles,
            )
            if validated is None:
                continue
            assignee = validated["assignee"]
            cap = MAX_USER_RECOMMENDATIONS if assignee == "user" else MAX_VIGIL_RECOMMENDATIONS
            if counts[assignee] >= cap:
                continue
            counts[assignee] += 1
            accepted_payloads.append(validated)

        created: list[TaskRecommendationDTO] = []
        per_item_cost = (
            cost_micros // max(1, len(accepted_payloads)) if accepted_payloads else 0
        )
        expires = current + timedelta(days=RECOMMENDATION_TTL_DAYS)
        for item in accepted_payloads:
            rec_id = uuid4()
            if self._is_db_session_active():
                assert self.session is not None
                row = TaskRecommendationModel(
                    id=rec_id,
                    user_id=user_id,
                    assignee=item["assignee"],
                    title=item["title"],
                    rationale=item["rationale"],
                    evidence_quote=item["evidence_quote"],
                    source_kind=item["source_kind"],
                    proposed_instruction=item["proposed_instruction"],
                    proposed_recurrence_rule=item["proposed_recurrence_rule"],
                    input_hash=input_hash,
                    status="pending",
                    cost_micros=per_item_cost,
                    created_at=current,
                    expires_at=expires,
                )
                self.session.add(row)
                await self.session.flush()
                created.append(self._to_dto(row))
            else:
                dto = TaskRecommendationDTO(
                    id=rec_id,
                    user_id=user_id,
                    assignee=item["assignee"],
                    title=item["title"],
                    rationale=item["rationale"],
                    evidence_quote=item["evidence_quote"],
                    source_kind=item["source_kind"],
                    proposed_instruction=item["proposed_instruction"],
                    proposed_recurrence_rule=item["proposed_recurrence_rule"],
                    proposed_due_at=None,
                    input_hash=input_hash,
                    status="pending",
                    accepted_task_id=None,
                    cost_micros=per_item_cost,
                    created_at=current,
                    decided_at=None,
                    expires_at=expires,
                )
                self._recommendations[rec_id] = dto
                created.append(dto)

        if self._is_db_session_active() and created:
            await self.session.commit()

        return RecommenderRunResult(
            generated_count=len(created),
            skipped_unchanged=False,
            input_hash=input_hash,
            cost_micros=cost_micros,
            model_used=f"{provider_name or 'default'}:{model_name}@{effort}",
            recommendations=created,
        )

    async def get_recommendation(
        self, rec_id: UUID, user_id: UUID
    ) -> TaskRecommendationDTO | None:
        if self._is_db_session_active():
            assert self.session is not None
            row = await self.session.get(TaskRecommendationModel, rec_id)
            if row is None or row.user_id != user_id:
                return None
            return self._to_dto(row)
        rec = self._recommendations.get(rec_id)
        if rec is None or rec.user_id != user_id:
            return None
        return rec

    async def mark_accepted(
        self, rec_id: UUID, user_id: UUID, *, task_id: UUID
    ) -> TaskRecommendationDTO | None:
        now = _utc_now()
        if self._is_db_session_active():
            assert self.session is not None
            row = await self.session.get(TaskRecommendationModel, rec_id)
            if row is None or row.user_id != user_id:
                return None
            row.status = "accepted"
            row.accepted_task_id = task_id
            row.decided_at = now
            await self.session.commit()
            await self.session.refresh(row)
            return self._to_dto(row)
        rec = self._recommendations.get(rec_id)
        if rec is None or rec.user_id != user_id:
            return None
        updated = replace(
            rec, status="accepted", accepted_task_id=task_id, decided_at=now
        )
        self._recommendations[rec_id] = updated
        return updated

    async def dismiss_recommendation(
        self, rec_id: UUID, user_id: UUID
    ) -> TaskRecommendationDTO | None:
        now = _utc_now()
        if self._is_db_session_active():
            assert self.session is not None
            row = await self.session.get(TaskRecommendationModel, rec_id)
            if row is None or row.user_id != user_id:
                return None
            row.status = "dismissed"
            row.decided_at = now
            await self.session.commit()
            await self.session.refresh(row)
            return self._to_dto(row)
        rec = self._recommendations.get(rec_id)
        if rec is None or rec.user_id != user_id:
            return None
        updated = replace(rec, status="dismissed", decided_at=now)
        self._recommendations[rec_id] = updated
        return updated
