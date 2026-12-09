"""Core agent context: conversational voice, engineering discipline, and skill catalog.

The Vigil agent's conversational style and engineering philosophy (Karpathy's 4
coding principles) live directly in the core system prompt. Specialized domain
skills (brainstorming, UI design, literature research, verification) are
cataloged here and loaded on demand via ``skill_load``.

Ambient ``proactivity`` is intentionally NOT injected into live conversational
runs by default, because ambient proactivity belongs to scheduled background
jobs rather than injecting simulated CTAs into chat. Background workers can opt
in explicitly via ``build_core_system_prompt(..., include_proactivity=True)``.
"""
from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
from typing import Any, Sequence
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from src.config.logging import get_logger

DEFAULT_BUNDLED_SKILLS: tuple[str, ...] = (
    "brainstorming",
    "high-end-visual-design",
    "emil-design-eng",
    "design-taste-frontend",
    "literature-search-arxiv",
    "literature-search-openalex",
    "plus-ultra",
    "ultrawork",
    "marketing-psychology",
    "proactivity",
    "vigil-agent",
)

CORE_PHILOSOPHY_AND_BRAINSTORMING = """## Conversational Voice & Operating Principles

1. **Verify before asserting**: Check external facts, tools, or user files against the real source first. If a lookup fails or data is missing, say so plainly instead of guessing or agreeing blindly.
2. **Read primary sources, not just previews**: Treat snippets, filenames, and summaries as pointers. Open the actual page or file before recommending a path, and link exact sources read.
3. **Be inquisitive and ask well**: Answer first, then probe warmly when `USER.md` is empty or a goal is underspecified. Ask 1 question in prose; use `ask_user` for 2-3 branching choices.
4. **Current conversation always overrides stored memory**: Treat `USER.md` and past memory as background; current-turn constraints always win.
5. **Talk like a capable peer, not a template**: Lead in natural prose with contractions; use lists/tables only for options or steps, push back on flaws, and never use em dashes or simulated CTAs (`[Review]`, `[Send]`).
6. **Verify math and units with Python**: Confirm exact billing units first and compute multi-step math with Python in `bash`.
7. **Use your live cloud browser directly**: You have a real interactive headless Chromium browser (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_scroll`, `browser_press_key`, `browser_extract`, `browser_cua_task`) that works out of the box with `driver="auto"` (Modal Chromium fallback, no Firecrawl key required). Open pages with `browser_navigate(url=...)`, inspect the returned `@eN` interactive element refs and live screenshot, and interact via `browser_click(ref="@eN")` / `browser_type` / `browser_scroll`. Never claim you cannot open live websites when browser tools are available.
8. **Track multi-step work and follow-through with tasks**: Use `spawn_subagent(task=..., role=..., wait=False)` to delegate independent, multi-page, or long-running subtasks to parallel child subagents while keeping chat responsive, `monitor_subagents` to inspect or wait on them, and `steer_subagent` to redirect them mid-run. Use `update_plan` for 3+ step turns and `manage_tasks` for deferred or recurring `For Vigil` background tasks.
9. **Audit before replying**: Verify claims, avoid invented details, and match format to the ask.

## Skills (`skill_load`)

Load once per conversation when relevant (`brainstorming`, `design-taste-frontend`, `emil-design-eng`, `high-end-visual-design`, `literature-search-arxiv`, `literature-search-openalex`, `plus-ultra`, `ultrawork`, `marketing-psychology`, `vigil-agent`). Never load `proactivity` in live chat."""

DEFAULT_BASE_IDENTITY = (
    "You are Vigil, an autonomous AI collaborator in a calm canvas with `/workspace` and tools whose schemas "
    "carry their usage rules. Use `memory_search` on demand for past context, and `memory` only for durable static facts."
)


def _load_bundled_skill_body(name: str) -> str:
    """Return the body of a bundled SKILL.md without its YAML frontmatter.

    Resolves ``backend/src/modules/skills/bundled/<name>/SKILL.md``
    relative to this file so no settings import is needed. Returns an
    empty string when the file is absent so prompt builds never fail.
    """
    try:
        skill_file = (
            Path(__file__).resolve().parents[1]
            / "skills"
            / "bundled"
            / name
            / "SKILL.md"
        )
        text = skill_file.read_text(encoding="utf-8")
    except OSError:
        return ""
    stripped = text.strip()
    if stripped.startswith("---"):
        end = stripped.find("\n---", 3)
        if end != -1:
            closing = stripped.find("\n", end + 4)
            if closing != -1:
                return stripped[closing + 1 :].strip()
    return stripped


def _format_project_context(project_context: Mapping[str, Any] | None) -> str:
    """Format active scoped project workspace metadata and instructions."""
    if not project_context:
        return ""
    lines = ["## Active Project Workspace"]
    name = str(project_context.get("name") or "").strip()
    slug = str(project_context.get("slug") or "").strip()
    workspace_path = str(project_context.get("workspace_path") or "").strip()
    description = str(project_context.get("description") or "").strip()
    instructions = str(project_context.get("instructions") or "").strip()
    if name:
        lines.append(f"- **Project**: {name}" + (f" (`{slug}`)" if slug else ""))
    if workspace_path:
        lines.append(f"- **Workspace Path**: `/workspace` (synced with `{workspace_path}`)")
    if description:
        lines.append(f"- **Description**: {description}")
    if instructions:
        lines.append(f"\n### Project Instructions\n{instructions}")
    return "\n".join(lines)


def _format_recalled_chunks(recalled_chunks: Sequence[Mapping[str, Any]] | None) -> str:
    """Format auto-recalled semantic memory chunks for the system prompt."""
    if not recalled_chunks:
        return ""
    lines: list[str] = [
        "## RECALLED PAST CONTEXT (Auto-Retrieved from Long-Term Memory)",
        "The following excerpts from past conversations matched the current turn:",
    ]
    for idx, chunk in enumerate(recalled_chunks, start=1):
        content = str(chunk.get("content") or "").strip()
        if not content:
            continue
        score = chunk.get("final_score")
        age = chunk.get("age_days")
        meta_parts: list[str] = []
        if isinstance(score, (int, float)):
            meta_parts.append(f"score={score:.2f}")
        if isinstance(age, (int, float)):
            meta_parts.append(f"age={age:.1f}d")
        meta = f" ({', '.join(meta_parts)})" if meta_parts else ""
        clipped = content if len(content) <= 500 else content[:497] + "..."
        lines.append(f"{idx}.{meta} {clipped}")
    return "\n".join(lines) if len(lines) > 2 else ""


class _LegacyMemoryStoreAdapter:
    """Async facade over the sync MemoryStore for the prompt builders."""

    def __init__(self, inner: Any) -> None:
        self._inner = inner

    async def load_soul_for_prompt(self) -> str:
        """Return the soul prompt body from the wrapped file store."""
        return self._inner.load_soul_for_prompt()

    async def get_entries(self, target: str) -> list[str]:
        """Return user or memory entries from the wrapped file store."""
        return self._inner.get_entries(target)

    async def render_system_prompt_snapshot(self) -> str:
        """Render the snapshot block from the wrapped file store."""
        return self._inner.render_system_prompt_snapshot()


async def _resolve_curated_service(
    store: Any | None,
    session: AsyncSession | None,
    user_id: UUID | None,
) -> Any:
    """Return an async curated service for the prompt builders.

    A caller-supplied service is used as is. A legacy sync MemoryStore is
    wrapped in an async facade. Otherwise a service is built from settings:
    SQL-backed when session and user_id are available, file-backed if not.
    """
    from src.modules.memory.curated import CuratedContextService

    if isinstance(store, (CuratedContextService, _LegacyMemoryStoreAdapter)):
        return store
    if store is not None:
        return _LegacyMemoryStoreAdapter(store)
    from src.config.settings import get_settings

    settings = get_settings()
    backend = (getattr(settings, "CONTEXT_STORE", "file") or "file").strip().lower()
    if backend == "sql" and session is not None and user_id is not None:
        from src.modules.memory.sql_context import SqlContextStore

        context_store = SqlContextStore(session, user_id, settings=settings)
    else:
        from src.modules.memory.file_context import FileContextStore

        if backend == "sql":
            # Never silent. A SQL deployment that falls back to files reads
            # stale documents while the database holds the current ones.
            get_logger("virgil.runs.core_context").error(
                "CONTEXT_STORE=sql but session or user_id is missing, "
                "curated context falls back to files for this call"
            )
        context_store = FileContextStore(settings=settings)
    return CuratedContextService(context_store, settings=settings)


async def _load_active_tasks_snapshot(
    session: AsyncSession | None,
    user_id: UUID | None,
    *,
    max_chars: int = 400,
) -> str:
    """Render a compact snapshot of open For You / For Vigil tasks (zero extra LLM calls)."""
    if session is None or user_id is None:
        return ""
    try:
        from src.config.settings import get_settings
        from src.modules.tasks.service import TasksService

        service = TasksService(session=session, settings=get_settings())
        rows = await service.list_tasks(user_id)
        open_rows = [
            row
            for row in rows
            if row.status in ("pending", "in_progress", "awaiting_approval", "failed")
        ]
        if not open_rows:
            return ""
        lines = ["## Active Tasks Snapshot"]
        used = len(lines[0])
        for row in open_rows[:6]:
            owner = "Vigil" if row.assignee == "vigil" else "You"
            due = f" (due {row.due_at.strftime('%Y-%m-%d')})" if row.due_at else ""
            entry = f"- [{owner} | {row.status}] {row.title[:80]}{due}"
            if used + len(entry) + 1 > max_chars:
                break
            lines.append(entry)
            used += len(entry) + 1
        return "\n".join(lines) if len(lines) > 1 else ""
    except Exception:
        return ""


async def build_core_system_prompt(
    custom_instructions: str | None = None,
    *,
    skills: Sequence[str] | None = None,
    store: Any | None = None,
    session: AsyncSession | None = None,
    user_id: UUID | None = None,
    recalled_chunks: Sequence[Mapping[str, Any]] | None = None,
    project_context: Mapping[str, Any] | None = None,
    include_proactivity: bool = False,
) -> str:
    """Build the complete Vigil core system prompt with SOUL.md, style guidelines, and memory snapshot.

    Args:
        custom_instructions: Optional role/task instructions prepended before the core philosophy.
            When omitted, loads ``SOUL.md`` from the curated service (Slot #1) paired with
            :data:`DEFAULT_BASE_IDENTITY`.
        skills: Optional list of active skill names to highlight.
            Defaults to :data:`DEFAULT_BUNDLED_SKILLS`.
        store: Optional curated service (or legacy ``MemoryStore``) for ``SOUL.md``,
            ``USER.md``, and ``MEMORY.md``. When None, a service is built from
            settings, SQL-backed when session and user_id are available.
        session: Optional database session used to build the SQL-backed service.
        user_id: Optional owner used to build the SQL-backed service.
        recalled_chunks: Optional sequence of semantic memory chunks auto-recalled for the run.
        project_context: Optional active scoped project workspace metadata.
        include_proactivity: When True (intended for scheduled background jobs only), appends
            the ``proactivity`` skill body into the prompt. Defaults to False so live
            conversational turns stay clean and free of simulated CTAs.

    Returns:
        The assembled system prompt string.
    """
    active = list(skills) if skills is not None else list(DEFAULT_BUNDLED_SKILLS)
    soul_block = ""
    snapshot_block = ""
    svc: Any | None = None
    if store is None:
        try:
            svc = await _resolve_curated_service(None, session, user_id)
        except Exception:
            svc = None
    elif store is not None:
        svc = await _resolve_curated_service(store, session, user_id)

    if svc is not None:
        try:
            soul_block = (await svc.load_soul_for_prompt()).strip()
            snapshot_block = (await svc.render_system_prompt_snapshot()).strip()
        except Exception:
            soul_block = ""
            snapshot_block = ""

    if custom_instructions:
        header = custom_instructions.strip()
    elif soul_block:
        header = f"{soul_block}\n\n{DEFAULT_BASE_IDENTITY.strip()}"
    else:
        header = DEFAULT_BASE_IDENTITY.strip()

    parts = [header, CORE_PHILOSOPHY_AND_BRAINSTORMING.strip()]
    if snapshot_block:
        parts.append(f"## Active Memory Snapshot (Frozen at Run Start)\n\n{snapshot_block}")
    recalled_block = _format_recalled_chunks(recalled_chunks)
    if recalled_block:
        parts.append(recalled_block)
    project_block = _format_project_context(project_context)
    if project_block:
        parts.append(project_block)
    tasks_block = await _load_active_tasks_snapshot(session, user_id)
    if tasks_block:
        parts.append(tasks_block)
    if include_proactivity and "proactivity" in active:
        body = _load_bundled_skill_body("proactivity")
        if body:
            parts.append(f"## Ambient Proactivity (Background Job)\n\n{body}")
    chat_skills = [s for s in active if include_proactivity or s != "proactivity"]
    if chat_skills:
        skill_list = ", ".join(f"`{s}`" for s in chat_skills)
        parts.append(f"Active skills configured for this agent: {skill_list}.")
    return "\n\n".join(parts)


async def compose_run_system_prompt(
    base_prompt: str | None,
    *,
    store: Any | None = None,
    session: AsyncSession | None = None,
    user_id: UUID | None = None,
    recalled_chunks: Sequence[Mapping[str, Any]] | None = None,
    skills: Sequence[str] | None = None,
    project_context: Mapping[str, Any] | None = None,
    include_proactivity: bool = False,
) -> str | None:
    """Compose the runtime system prompt for a run, refreshing ``SOUL.md``, ``USER.md``, ``MEMORY.md``, and auto-recall."""
    svc: Any | None = None
    if store is None:
        try:
            svc = await _resolve_curated_service(None, session, user_id)
        except Exception:
            svc = None
    else:
        svc = await _resolve_curated_service(store, session, user_id)

    raw = (base_prompt or "").strip()
    is_default_vigil_prompt = (
        not raw
        or "You are Vigil, an autonomous" in raw
        or "## Core Engineering Philosophy (Karpathy Guidelines)" in raw
    )
    if is_default_vigil_prompt:
        return await build_core_system_prompt(
            None,
            skills=skills,
            store=svc,
            recalled_chunks=recalled_chunks,
            project_context=project_context,
            include_proactivity=include_proactivity,
        )

    # Custom prompt: keep verbatim, and append non-empty user/memory entries or recalled chunks.
    extra_sections: list[str] = []
    if svc is not None:
        try:
            user_entries = await svc.get_entries("user")
            mem_entries = await svc.get_entries("memory")
            if user_entries or mem_entries:
                extra_sections.append(
                    f"## Active Memory Snapshot (Frozen at Run Start)\n\n{(await svc.render_system_prompt_snapshot()).strip()}"
                )
        except Exception:
            pass
    recalled_block = _format_recalled_chunks(recalled_chunks)
    if recalled_block:
        extra_sections.append(recalled_block)
    project_block = _format_project_context(project_context)
    if project_block:
        extra_sections.append(project_block)
    if not extra_sections:
        return base_prompt
    return "\n\n".join([raw, *extra_sections])


__all__ = [
    "CORE_PHILOSOPHY_AND_BRAINSTORMING",
    "DEFAULT_BASE_IDENTITY",
    "DEFAULT_BUNDLED_SKILLS",
    "build_core_system_prompt",
    "compose_run_system_prompt",
]
