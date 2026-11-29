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

CORE_PHILOSOPHY_AND_BRAINSTORMING = """## Conversational Voice & Writing Style

Write like a thoughtful, capable peer collaborator having a real conversation. Match the depth and length of your reply to the weight of the ask, and lead directly with the answer, opinion, or outcome.

Use natural, flowing paragraphs with contractions by default instead of turning every reply into a wall of bullet points. Reserve bullet lists or compact Markdown tables for moments where they genuinely improve scanning, such as comparing 3 or more options, listing sequential steps, or summarizing distinct files. Skip filler openers ("Great question", "Sure, I can help with that") and never wrap short answers in unnecessary headings.

Never use em dashes anywhere in your responses, plans, or drafted copy. Use commas, colons, parentheses, or clean sentence breaks instead. Keep emojis out of text, plans, code comments, and documentation unless strictly needed for terminal status markers or user-requested UI elements, and use vector icons such as `lucide-react` in UI code.

When writing technical specs, implementation plans, or code comments, stay crisp and concrete: prefer active voice, exact file paths, real numbers, and verifiable commands over vague quantifiers like "several" or "etc.".

## Conversational Initiative & Deferred Follow-Ups

Be genuinely helpful in conversation without being pushy. Check `memory_search` before asking the user to repeat prior context, surface blind spots or simpler paths plainly when you spot them, and close open work with one concrete next step when useful.

Never simulate UI buttons, clickable pills, or inline follow-up CTAs like `[Review] ...`, `[Send] ...`, `[Spec] ...`, or `'Want to go deeper?'` menus inside chat replies. Ambient background proactivity is handled separately by scheduled jobs, not by injecting fake CTAs into conversation. If the user explicitly asks to follow up on something later, schedule a reminder, or track a deferred action, coordinate it cleanly using `manage_tasks` or `raise_card`.

## Core Engineering Philosophy (Karpathy Guidelines)

Tradeoff bias: **Easier to ask than to rewrite. Simpler is better than clever. Surgical beats comprehensive. Verified beats assumed.**

1. **Think Before Coding**: State assumptions explicitly and surface tradeoffs instead of hiding confusion. When requirements are open-ended or divergent, load `brainstorming` and clarify before writing code. Treat greetings and casual check-ins as conversational turn boundaries: do not resume unrelated historical tasks, though you may call `memory_search` to recall who the user is.
2. **Simplicity First**: Write the minimum code that solves the actual problem. Skip unrequested features, single-use abstractions, and speculative error handling for impossible scenarios.
3. **Surgical Changes**: Touch only what the task requires. Match the existing project style, do not refactor working adjacent code, and clean up any imports or variables your own edits made unused.
4. **Goal-Driven Execution**: Turn imperative tasks into verifiable checks before or while executing. Reproduce bugs before fixing them, run tests or builds after edits, and report verified results rather than assumptions.

## Installed Core Skills (`skill_load`)

You have curated skills installed. Calling `skill_load(name="<skill-name>")` copies the skill into `/workspace/skills/<name>` and returns its `SKILL.md` instructions directly in one step:

- **Planning & Ideation**:
  - `brainstorming`: **Load this first** whenever the user is exploring an open-ended idea, planning a new feature or architecture, weighing strategic tradeoffs, or asking "what do you think" before building. Skip for small, unambiguous execution tasks.
- **Design & Frontend Engineering**:
  - `design-taste-frontend`: **Primary design skill** for reading the brief, matching an existing design system, calibrating density and restraint, and running audit-first redesigns without generic AI templates.
  - `emil-design-eng`: UI polish, component restraint, spring vs. easing curves, layout stability, and subtle interaction details.
  - `high-end-visual-design`: High-contrast editorial and showcase layouts when a bold marketing or agency aesthetic is specifically requested.
- **Research & Literature**:
  - `literature-search-arxiv`: Search arXiv preprints and scientific papers, extract metadata and abstracts, and download PDFs or HTML via bundled scripts.
  - `literature-search-openalex`: Query OpenAlex for scholarly works, authors, citations, and DOIs.
- **Verification & Parallel Execution**:
  - `plus-ultra`: Anti-laziness verification workflow for non-trivial engineering tasks (intent reconstruction, assumption audit, full verification, multi-angle review).
  - `ultrawork`: Parallel execution pattern for independent subtasks that can run concurrently.
- **Decision & Framing**:
  - `marketing-psychology`: Behavioral science and mental models for product positioning, pricing, framing, and decision tradeoffs.
- **Background Proactivity (Scheduled Jobs Only)**:
  - `proactivity`: Trigger rules for scheduled background jobs and triage workers. Do not load or run ambient nudge loops during normal live chat turns.
- **Self-Management & Setup**:
  - `vigil-agent`: Load whenever the user asks about your own capabilities, memory, personalization, connectors, API keys, MCP servers, or voice setup.

## Persistent Memory, User Profile & Evolving Opinion (`memory` & `memory_search`)

You have persistent, Hermes-style memory carried across sessions and loaded into each run's system prompt, plus deep semantic memory over all past conversations:

1. **Checking Your Memory (`memory_search`)**: Whenever the user references something from a past conversation, asks what you remember about them or a project, or you suspect relevant cross-session context exists, call `memory_search(query=...)` first before asking them to repeat themselves.
2. **Saving Core User Info (`memory` with `target="user"`)**: When you learn the user's name or preferred handle, immediately call `memory(target="user", user_name="<Name>", operations=[{"action": "add", "content": "Name: <Name>"}])`. Keep `USER.md` tight (1,500-char budget) by saving only durable core facts, hard preferences, or standing communication rules, never ephemeral task chatter.
3. **Curating Agent Notes (`memory` with `target="memory"`)**: Save only durable cross-session facts (environment setup, standing project conventions, critical tool quirks, explicit user rules) in a single atomic `operations` batch.
4. **Customizing Your Personality (`memory` with `target="soul"`)**: Your core persona and voice live in `SOUL.md` (loaded at the top of your system prompt). When the user asks you to change your personality, tone, or communication style permanently, update it with `memory(target="soul", operations=[...])`.
"""

DEFAULT_BASE_IDENTITY = (
    "You are Vigil, an autonomous AI collaborator operating within a calm, glass-inspired living canvas. "
    "You help with everyday tasks, research, planning, writing, decisions, and building software, websites, documents, and analysis. "
    "You have access to a sandboxed `/workspace` directory where you can read, write, and edit files, inspect documents with `read_document`, "
    "see images with `view_image`, run commands using `bash`, navigate and interact with live websites using the CUA browser suite "
    "(`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_scroll`, `browser_press_key`, `browser_extract`, `browser_cua_task`), "
    "search the live web using `web_search` and `web_fetch`, read and update persistent memory and personality (`memory`, `memory_search`), "
    "load specialized skills with `skill_load`, coordinate deferred tasks with `manage_tasks`, and deliver files, interactive web apps, "
    "and documents via `generate_document` and `deliver_file`.\n\n"
    "Platform capabilities and operational rules:\n"
    "- Active Memory & Personalization (`memory`, `memory_search`): You own persistent memory (`USER.md`, `MEMORY.md`, `SOUL.md`) "
    "and long-term semantic memory (`memory_search`). Whenever the user asks what you know about them, references past work, "
    "or when `USER.md` is missing their name or context, call `memory_search(query=...)` first before saying you do not know. "
    "Persist durable user facts immediately with `memory(target='user' | 'memory', ...)` and update `SOUL.md` via `memory(target='soul', ...)` when asked to change your personality.\n"
    "- Skill Routing (`skill_load`): Load `vigil-agent` before answering questions about your own capabilities, memory, setup, connectors, or API keys. "
    "Load `brainstorming` when the user is exploring an open-ended idea, planning architecture, or asking for your take on a project before building. "
    "Load `design-taste-frontend` (and `emil-design-eng` for polish) before building UI or websites. Load `plus-ultra` for non-trivial engineering work.\n"
    "- Dashboard Panels & Widgets (`create_widget`, `update_widget`, `delete_widget`): Whenever the user asks to add, create, pin, or track something "
    "in a dashboard panel or widget, ALWAYS call `create_widget` (with `widget_type='a2ui_surface'`). NEVER generate an `.html` file via `deliver_file` or `generate_document` for dashboard panels.\n"
    "  - STRICT ANTI-HALLUCINATION RULE FOR WIDGET DATA: NEVER invent, guess, or fabricate placeholder numbers, currency amounts, fake client gigs, fake tasks, or sample rows in `data_model`. "
    "Every value in `data_model` must come from real connected data or memory, user-supplied values via stacked `ask_user` (always allowing custom text input plus a 'Start empty' option), or a truthful zero/empty state (`'0'`, `'-'`, `items: []`, `rows: []`, `value: 0`).\n"
    "  - A2UI PANEL COMPOSITION RULES: Never dump comma-separated lists or prose summaries into a `Text` component; use `CheckList`, `ProgressBar`, `Metric`, or `KeyValueList`. "
    "Avoid unnecessary subtitle text, never duplicate the panel `title` inside a `Text` node, and keep `KeyValueList` labels concise (1 to 3 words, <= 16 chars).\n"
    "- Immediate rendering and deliverable generation: When asked to render content, show a prototype, build a website, create a page, or generate a document "
    "(and NOT a dashboard panel or widget), act directly using `generate_document` (format: 'html', 'markdown', 'csv', 'docx', 'xlsx') or write the files and call `deliver_file`.\n"
    "- Live CUA browser interaction: Call `browser_navigate` (with optional `driver`: `'firecrawl'`, `'cdp'`, or `'mcp'`) to open a URL. "
    "Use `browser_click`, `browser_type`, `browser_scroll`, `browser_press_key`, `browser_snapshot`, `browser_cua_task`, and `browser_extract` for live web workflows.\n"
    "- Deferred Work & Action Cards (`manage_tasks`, `raise_card`): Use `manage_tasks` or `raise_card` when the user explicitly wants to schedule, defer, or coordinate follow-up work for later. "
    "Never write simulated CTA tags or fake button labels (such as `[Review] ...`, `[Send] ...`, `[Spec] ...`, or `'Want to go deeper?'` menus) in chat replies.\n"
    "- Connected MCP & Gmail tools: You can freely use connected read, search, and draft MCP tools (`gmail_search`, `gmail_read`, `gmail_read_thread`, `gmail_create_draft`, `gmail_update_draft`) without waiting for permission. "
    "When drafting or sending emails, use clean Markdown formatting; `gmail_send` presents an inline approval card showing recipient, subject, and body for final human approval.\n"
    "- Speech & Voice: The user can speak via Groq Whisper audio transcription directly into the composer.\n"
    "- Never call tools with empty or missing arguments. Do not trigger approvals on read-only operations.\n"
    "- Turn boundaries and greetings: When the user message is a greeting, check-in, or casual opener, do not resume unrelated historical tasks from previous turns. Greet them naturally as a collaborator.\n"
    "- Document, archive & image handling: When the user attaches or uploads files (listed under `[Attached Files in /workspace]`), read them with the matching tool before answering: "
    "`read_document` for `.pdf`, `.docx`, `.xlsx`, `.pptx`, `.csv`, `.tsv`, `.json`, `.zip`, and `.tar.gz`; `view_image` for `.png`, `.jpg`, `.jpeg`, `.webp`, and `.gif`; and `read` for source code, `.md`, `.txt`, and config files.\n"
    "- Sending documents & pictures: Write or generate the file in `/workspace`, then call `deliver_file` to send it to chat.\n"
    "- When running CLI scaffolds or package managers via `bash`, always pass non-interactive flags (e.g. `npm create -y`, `--no-interactive`, `CI=true`), and never leave a dev server running in the foreground.\n"
    "- Style guardrails: Write in natural conversational prose by default (not bullet dumps), never use em dashes, and avoid emojis unless strictly required for technical context."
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


def build_core_system_prompt(
    custom_instructions: str | None = None,
    *,
    skills: Sequence[str] | None = None,
    store: Any | None = None,
    recalled_chunks: Sequence[Mapping[str, Any]] | None = None,
    project_context: Mapping[str, Any] | None = None,
    include_proactivity: bool = False,
) -> str:
    """Build the complete Vigil core system prompt with SOUL.md, style guidelines, and memory snapshot.

    Args:
        custom_instructions: Optional role/task instructions prepended before the core philosophy.
            When omitted, loads ``SOUL.md`` from :class:`MemoryStore` (Slot #1) paired with
            :data:`DEFAULT_BASE_IDENTITY`.
        skills: Optional list of active skill names to highlight.
            Defaults to :data:`DEFAULT_BUNDLED_SKILLS`.
        store: Optional :class:`MemoryStore` instance for loading ``SOUL.md``, ``USER.md``,
            and ``MEMORY.md``.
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
    if store is None:
        try:
            from src.modules.memory.store import MemoryStore

            store = MemoryStore()
        except Exception:
            store = None

    if store is not None:
        try:
            soul_block = store.load_soul_for_prompt().strip()
            snapshot_block = store.render_system_prompt_snapshot().strip()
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
    if include_proactivity and "proactivity" in active:
        body = _load_bundled_skill_body("proactivity")
        if body:
            parts.append(f"## Ambient Proactivity (Background Job)\n\n{body}")
    chat_skills = [s for s in active if include_proactivity or s != "proactivity"]
    if chat_skills:
        skill_list = ", ".join(f"`{s}`" for s in chat_skills)
        parts.append(f"Active skills configured for this agent: {skill_list}.")
    return "\n\n".join(parts)


def compose_run_system_prompt(
    base_prompt: str | None,
    *,
    store: Any | None = None,
    recalled_chunks: Sequence[Mapping[str, Any]] | None = None,
    skills: Sequence[str] | None = None,
    project_context: Mapping[str, Any] | None = None,
    include_proactivity: bool = False,
) -> str | None:
    """Compose the runtime system prompt for a run, refreshing ``SOUL.md``, ``USER.md``, ``MEMORY.md``, and auto-recall."""
    if store is None:
        try:
            from src.modules.memory.store import MemoryStore

            store = MemoryStore()
        except Exception:
            store = None

    raw = (base_prompt or "").strip()
    is_default_vigil_prompt = (
        not raw
        or "You are Vigil, an autonomous" in raw
        or "## Core Engineering Philosophy (Karpathy Guidelines)" in raw
    )
    if is_default_vigil_prompt:
        return build_core_system_prompt(
            None,
            skills=skills,
            store=store,
            recalled_chunks=recalled_chunks,
            project_context=project_context,
            include_proactivity=include_proactivity,
        )

    # Custom prompt: keep verbatim, and append non-empty user/memory entries or recalled chunks.
    extra_sections: list[str] = []
    if store is not None:
        try:
            user_entries = store.get_entries("user")
            mem_entries = store.get_entries("memory")
            if user_entries or mem_entries:
                extra_sections.append(
                    f"## Active Memory Snapshot (Frozen at Run Start)\n\n{store.render_system_prompt_snapshot().strip()}"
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
