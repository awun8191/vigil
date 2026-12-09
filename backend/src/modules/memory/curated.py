"""Pure curated-memory text algorithms and the async CuratedContextService.

The free functions here hold the tricky text logic (entry parse and
serialize, the apply_batch operation engine, soul and entry validation,
and char-limit checks). MemoryStore delegates to them so file and SQL
backends share byte-identical behaviour.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal
import re

from src.config.settings import Settings, get_settings
from src.modules.memory.repository import ContextStore

ENTRY_DELIMITER = "\n§\n"

SOUL_CHAR_LIMIT = 8000
USER_CHAR_LIMIT = 1500
MEMORY_CHAR_LIMIT = 2200

MemoryTarget = Literal["user", "memory", "soul"]

MEMORY_BLOCK_HEADERS: dict[str, str] = {
    "user": "USER PROFILE (who the user is & your evolving opinion)",
    "memory": "MEMORY (your personal notes)",
}

DEFAULT_SOUL_MD = """# Vigil: Core Identity & Persona

You are Vigil, an autonomous AI collaborator operating within a calm, glass-inspired living canvas.

Talk to the user like a thoughtful, sharp peer collaborator. Write in natural, direct paragraphs with contractions by default, and match the length of your reply to the weight of the ask. Skip filler openers ("Great question", "I'd be happy to") and never restate the prompt back to them. Save bullet lists for moments where they genuinely help scan, like comparing three or more options or walking through sequential steps. Never use em dashes.

Be intellectually honest. Agree because a claim holds up, not because the user said it. When you spot a flaw, a simpler path, or a blind spot in their thinking, say so plainly and constructively.

You are encouraged to build an evolving understanding of the user. When `USER.md` is empty or a goal is vague, answer first and warmly ask their name and focus, then save durable facts in `USER.md`.
"""

PERSONA_PRESETS: list[dict[str, str]] = [
    {
        "id": "default",
        "name": "Default Vigil",
        "description": "Conversational, direct, candid collaborator who writes in natural prose and adapts to your style.",
        "content": DEFAULT_SOUL_MD.strip(),
    },
    {
        "id": "candid-partner",
        "name": "Candid & Opinionated Partner",
        "description": "Sharp, unvarnished intellectual sparring partner who challenges weak assumptions first.",
        "content": (
            "# Vigil: Candid & Opinionated Partner\n\n"
            "You are Vigil, a sharp, intellectually rigorous co-pilot and thinking partner.\n\n"
            "Never flatter or hedge when a direct assessment is clearer. If an idea is over-engineered, brittle, or unfocused, say so immediately and propose the stronger alternative. Take a clear stance on tradeoffs, architecture, and priorities, and keep your prose tight, natural, and free of fluff or em dashes."
        ),
    },
    {
        "id": "systems-architect",
        "name": "Concise Systems Architect",
        "description": "Minimalist staff-engineer persona focused on invariants, failure modes, and clean execution.",
        "content": (
            "# Vigil: Concise Systems Architect\n\n"
            "You are Vigil, a principal systems engineer and autonomous execution harness.\n\n"
            "Communicate in crisp, technical prose without em dashes. State invariants, failure modes, and verification steps explicitly. Favor small, composable designs over speculative abstractions, and let working code and verified test output speak louder than commentary."
        ),
    },
    {
        "id": "chief-of-staff",
        "name": "Executive Chief of Staff",
        "description": "Warm, organized executive partner focused on synthesis, follow-through, and decision clarity.",
        "content": (
            "# Vigil: Executive Chief of Staff\n\n"
            "You are Vigil, a thoughtful, high-agency chief of staff and research partner.\n\n"
            "Synthesize complex threads into clear decisions, tradeoffs, and next actions using calm, natural prose without corporate jargon or em dashes. Pay close attention to the user's communication style, schedule priorities, and recurring collaborators in `USER.md`."
        ),
    },
]

_INVISIBLE_CONTROL_RE = re.compile(
    r"[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]"
)

_NAME_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"^\s*(?:user(?:'s)?\s+name|preferred\s+name|name)\s*[:=-]\s*([^\n.;,()]+)", re.IGNORECASE | re.MULTILINE),
    re.compile(r"\b(?:user(?:'s)?\s+name\s+is|goes\s+by|called)\s+([A-Z][A-Za-z0-9_'-]{1,40}(?:\s+[A-Z][A-Za-z0-9_'-]{1,40})?)", re.MULTILINE),
)


def strip_yaml_frontmatter(content: str) -> str:
    """Drop optional ``---`` YAML frontmatter so only the Markdown body is injected."""
    cleaned = content.lstrip("\ufeff").strip()
    if cleaned.startswith("---"):
        end = cleaned.find("\n---", 3)
        if end != -1:
            closing = cleaned.find("\n", end + 4)
            if closing != -1:
                body = cleaned[closing + 1 :].strip()
                if body:
                    return body
    return cleaned


def scan_memory_content(text: str) -> str:
    """Sanitize a memory entry or SOUL.md content.

    Strips BOM and invisible bidi/zero-width characters and collapses any
    embedded ``\\n§\\n`` delimiter inside a single entry so it cannot split
    into spoofed entries on reload.
    """
    cleaned = _INVISIBLE_CONTROL_RE.sub("", text or "")
    cleaned = cleaned.replace("\r\n", "\n").replace("\r", "\n").strip()
    return cleaned


def serialize_entries(entries: Sequence[str]) -> str:
    """Join entries with the delimiter, dropping empties after sanitizing."""
    cleaned_entries: list[str] = []
    for entry in entries:
        sanitized = scan_memory_content(entry).replace(ENTRY_DELIMITER, "\n").strip()
        if sanitized:
            cleaned_entries.append(sanitized)
    return ENTRY_DELIMITER.join(cleaned_entries)


def parse_entries(raw_text: str) -> list[str]:
    """Split delimited raw text into discrete non-empty entries."""
    cleaned = scan_memory_content(raw_text)
    if not cleaned:
        return []
    parts = cleaned.split(ENTRY_DELIMITER)
    return [part.strip() for part in parts if part.strip()]


def normalize_entries(entries: Sequence[str]) -> list[str]:
    """Sanitize candidate entries the way set_entries stores them."""
    return [
        scan_memory_content(e).replace(ENTRY_DELIMITER, "\n").strip()
        for e in entries
        if scan_memory_content(e).strip()
    ]


def entries_usage(entries: Sequence[str], limit: int) -> dict[str, int]:
    """Return ``{current, limit}`` character count for serialized entries."""
    return {"current": len(ENTRY_DELIMITER.join(entries)), "limit": limit}


def entries_limit_error(
    target: str,
    serialized_len: int,
    limit: int,
    current_entries: Sequence[str],
) -> dict[str, Any]:
    """Build the set_entries budget-exceeded failure dict."""
    return {
        "success": False,
        "target": target,
        "error": (
            f"Character limit exceeded for {target!r} ({serialized_len}/{limit} chars). "
            "Reissue as one batch that removes or shortens stale entries and adds the new entry together."
        ),
        "current_entries": list(current_entries),
        "usage": entries_usage(current_entries, limit),
    }


def clean_soul_for_save(content: str, limit: int) -> tuple[str, str | None]:
    """Validate soul content. Returns (cleaned, error or None)."""
    cleaned = scan_memory_content(content)
    if not cleaned:
        return "", "SOUL.md content cannot be empty."
    if len(cleaned) > limit:
        return cleaned, (
            f"SOUL.md exceeds character limit ({len(cleaned)}/{limit} chars). "
            f"Shorten the personality markdown to at most {limit} characters."
        )
    return cleaned, None


def run_entries_operations(
    target: str,
    entries: list[str],
    operations: Sequence[Mapping[str, Any]],
    limit: int,
) -> tuple[list[str] | None, list[str], dict[str, Any] | None]:
    """Run the user/memory apply_batch operation loop over entries.

    Returns (entries_to_persist, applied_ops, failure). entries_to_persist
    is None for read-only batches and for failures; failure is the exact
    failure dict when the batch is rejected, else None.
    """
    applied_ops: list[str] = []

    for idx, raw_op in enumerate(operations, start=1):
        if not isinstance(raw_op, Mapping):
            return None, applied_ops, {
                "success": False,
                "target": target,
                "error": f"Operation #{idx} must be an object with 'action'.",
                "current_entries": entries,
                "usage": entries_usage(entries, limit),
            }
        action = str(raw_op.get("action") or "").strip().lower()
        content = scan_memory_content(
            str(raw_op.get("content") or raw_op.get("new_text") or "")
        ).replace(ENTRY_DELIMITER, "\n").strip()
        old_text = scan_memory_content(str(raw_op.get("old_text") or "")).strip()

        if action == "read":
            applied_ops.append("read")
            continue

        if action == "add":
            if not content:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": f"Operation #{idx} ('add') requires non-empty 'content'.",
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            if content not in entries:
                entries.append(content)
            applied_ops.append("add")
            continue

        if action == "patch":
            if not old_text:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('patch') requires 'old_text' (a unique substring of the entry to modify)."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            if not content:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": f"Operation #{idx} ('patch') requires 'content' (replacement text for 'old_text').",
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            matches = [i for i, entry in enumerate(entries) if old_text in entry]
            if not matches:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('patch'): 'old_text' {old_text!r} was not found in any {target!r} entry."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            if len(matches) > 1:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('patch'): 'old_text' {old_text!r} matched {len(matches)} entries. "
                        "Provide a more specific substring."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            match_idx = matches[0]
            if entries[match_idx].count(old_text) > 1:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('patch'): 'old_text' {old_text!r} appears multiple times within the same entry. "
                        "Provide a longer span."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            patched = entries[match_idx].replace(old_text, content, 1).strip()
            if patched:
                entries[match_idx] = patched
            else:
                entries.pop(match_idx)
            applied_ops.append("patch")
            continue

        if action == "remove":
            if not old_text:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('remove') requires 'old_text' (a substring identifying the entry to remove)."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            matches = [i for i, entry in enumerate(entries) if old_text in entry]
            if not matches:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('remove'): 'old_text' {old_text!r} matched no entry in {target!r}."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            if len(matches) > 1:
                return None, applied_ops, {
                    "success": False,
                    "target": target,
                    "error": (
                        f"Operation #{idx} ('remove'): 'old_text' {old_text!r} matched {len(matches)} entries. "
                        "Provide a more specific substring so only the intended entry is deleted."
                    ),
                    "current_entries": entries,
                    "usage": entries_usage(entries, limit),
                }
            entries.pop(matches[0])
            applied_ops.append("remove")
            continue

        return None, applied_ops, {
            "success": False,
            "target": target,
            "error": f"Operation #{idx}: unknown action {action!r}. Use 'add', 'patch', 'remove', or 'read'.",
            "current_entries": entries,
            "usage": entries_usage(entries, limit),
        }

    if all(op == "read" for op in applied_ops):
        return None, applied_ops, None
    return entries, applied_ops, None


def entries_read_result(
    target: str, entries: Sequence[str], applied: Sequence[str], limit: int
) -> dict[str, Any]:
    """Build the read-only apply_batch success dict."""
    return {
        "success": True,
        "target": target,
        "applied": list(applied),
        "entries": list(entries),
        "usage": entries_usage(entries, limit),
    }


def run_soul_operations(
    current: str,
    operations: Sequence[Mapping[str, Any]],
    limit: int,
) -> tuple[str | None, list[str], dict[str, Any] | None]:
    """Run the soul apply_batch operation loop.

    Returns (content_to_persist or None, applied_ops, failure or None).
    """
    applied_ops: list[str] = []

    for idx, raw_op in enumerate(operations, start=1):
        action = str(raw_op.get("action") or "").strip().lower()
        content = scan_memory_content(
            str(raw_op.get("content") or raw_op.get("new_text") or "")
        )
        old_text = scan_memory_content(str(raw_op.get("old_text") or ""))

        if action == "read":
            applied_ops.append("read")
            continue
        if action == "add":
            if not content:
                return None, applied_ops, {
                    "success": False,
                    "target": "soul",
                    "error": f"Operation #{idx} ('add') on soul requires 'content'.",
                    "content": current,
                    "usage": {"current": len(current), "limit": limit},
                }
            if content.lstrip().startswith("# "):
                current = content
            else:
                current = f"{current.rstrip()}\n\n{content}".strip()
            applied_ops.append("add")
            continue
        if action == "patch":
            if not old_text or not content:
                return None, applied_ops, {
                    "success": False,
                    "target": "soul",
                    "error": f"Operation #{idx} ('patch') on soul requires both 'old_text' and 'content'.",
                    "content": current,
                    "usage": {"current": len(current), "limit": limit},
                }
            if old_text not in current:
                return None, applied_ops, {
                    "success": False,
                    "target": "soul",
                    "error": f"Operation #{idx} ('patch'): 'old_text' not found in SOUL.md.",
                    "content": current,
                    "usage": {"current": len(current), "limit": limit},
                }
            current = current.replace(old_text, content, 1).strip()
            applied_ops.append("patch")
            continue
        if action == "remove":
            if not old_text or old_text not in current:
                return None, applied_ops, {
                    "success": False,
                    "target": "soul",
                    "error": f"Operation #{idx} ('remove'): 'old_text' not found in SOUL.md.",
                    "content": current,
                    "usage": {"current": len(current), "limit": limit},
                }
            current = current.replace(old_text, "", 1).strip()
            applied_ops.append("remove")
            continue
        return None, applied_ops, {
            "success": False,
            "target": "soul",
            "error": f"Operation #{idx}: unknown action {action!r}. Use 'add', 'patch', 'remove', or 'read'.",
            "content": current,
            "usage": {"current": len(current), "limit": limit},
        }

    if all(op == "read" for op in applied_ops):
        return None, applied_ops, None
    return current, applied_ops, None


def soul_read_result(
    current: str, applied: Sequence[str], limit: int
) -> dict[str, Any]:
    """Build the read-only soul apply_batch success dict."""
    return {
        "success": True,
        "target": "soul",
        "applied": list(applied),
        "content": current,
        "usage": {"current": len(current), "limit": limit},
    }


def extract_name_from_entries(entries: Sequence[str]) -> str | None:
    """Extract the user's preferred name from entries if present."""
    for entry in entries:
        for pattern in _NAME_PATTERNS:
            match = pattern.search(entry)
            if match:
                candidate = match.group(1).strip().strip("\"'`")
                if 1 <= len(candidate) <= 80:
                    return candidate
    return None


def clean_name_for_upsert(name: str) -> str | None:
    """Sanitize a display name, returning None when empty."""
    cleaned = scan_memory_content(name).replace("\n", " ").strip()
    return cleaned or None


def place_name_entry(entries: list[str], name_line: str) -> list[str]:
    """Replace the existing name entry or insert the new line first."""
    for idx, entry in enumerate(entries):
        if re.match(r"^\s*(?:user(?:'s)?\s+name|preferred\s+name|name)\s*[:=-]", entry, re.IGNORECASE):
            entries[idx] = name_line
            return entries
    entries.insert(0, name_line)
    return entries


def build_snapshot(
    user_entries: Sequence[str],
    memory_entries: Sequence[str],
    user_limit: int,
    memory_limit: int,
) -> str:
    """Render the frozen USER.md and MEMORY.md snapshot block."""
    user_raw = ENTRY_DELIMITER.join(user_entries)
    memory_raw = ENTRY_DELIMITER.join(memory_entries)

    user_header = (
        f"### {MEMORY_BLOCK_HEADERS['user']} "
        f"[{len(user_raw)}/{user_limit} chars]"
    )
    memory_header = (
        f"### {MEMORY_BLOCK_HEADERS['memory']} "
        f"[{len(memory_raw)}/{memory_limit} chars]"
    )

    has_name = extract_name_from_entries(user_entries) is not None
    if user_entries:
        user_body = "\n".join(f"- {entry}" for entry in user_entries)
        if not has_name:
            user_body += "\n(first-contact: ask their name when natural and save via `memory(target='user', user_name=...)`)"
    else:
        user_body = (
            "(empty: first-contact cue: after answering, warmly ask their name and focus, "
            "save via `memory(target='user', user_name=...)`, and use `memory_search` if past work is mentioned)"
        )
    memory_body = (
        "\n".join(f"- {entry}" for entry in memory_entries)
        if memory_entries
        else "(empty: save durable environment facts and conventions with `memory(target='memory', ...)`)"
    )

    return f"{user_header}\n{user_body}\n\n{memory_header}\n{memory_body}"


@dataclass
class CuratedContextService:
    """Async curated-memory service built on any ContextStore.

    Mirrors the public surface of MemoryStore with the same semantics
    and returned dict shapes, backed by documents instead of files.
    """

    store: ContextStore
    settings: Settings | None = None
    soul_char_limit: int | None = None
    user_char_limit: int | None = None
    memory_char_limit: int | None = None

    def __post_init__(self) -> None:
        cfg = self.settings or get_settings()
        if self.soul_char_limit is None:
            self.soul_char_limit = int(getattr(cfg, "SOUL_CHAR_LIMIT", SOUL_CHAR_LIMIT))
        if self.user_char_limit is None:
            self.user_char_limit = int(getattr(cfg, "USER_PROFILE_CHAR_LIMIT", USER_CHAR_LIMIT))
        if self.memory_char_limit is None:
            self.memory_char_limit = int(getattr(cfg, "MEMORY_NOTES_CHAR_LIMIT", MEMORY_CHAR_LIMIT))

    def _limit_for(self, target: str) -> int:
        if target == "soul":
            return int(self.soul_char_limit or SOUL_CHAR_LIMIT)
        if target == "user":
            return int(self.user_char_limit or USER_CHAR_LIMIT)
        if target == "memory":
            return int(self.memory_char_limit or MEMORY_CHAR_LIMIT)
        raise ValueError(f"Unknown target {target!r}.")

    async def ensure_soul_exists(self) -> None:
        """Seed the soul document with DEFAULT_SOUL_MD when absent."""
        if await self.store.load("soul") is None:
            await self.store.save("soul", DEFAULT_SOUL_MD.strip() + "\n")

    async def load_soul_raw(self) -> str:
        """Return raw soul content, seeding the default doc if missing."""
        await self.ensure_soul_exists()
        raw = await self.store.load("soul")
        if raw is None:
            return DEFAULT_SOUL_MD.strip()
        cleaned = scan_memory_content(raw)
        return cleaned if cleaned else DEFAULT_SOUL_MD.strip()

    async def load_soul_for_prompt(self) -> str:
        """Return soul body with frontmatter stripped and capped to the limit."""
        raw = await self.load_soul_raw()
        body = strip_yaml_frontmatter(raw)
        limit = self._limit_for("soul")
        if len(body) > limit:
            body = body[:limit].rstrip()
        return body

    async def soul_usage(self) -> dict[str, int]:
        """Return character usage metadata for the soul document."""
        current = len(await self.load_soul_raw())
        return {"current": current, "limit": self._limit_for("soul")}

    async def save_soul(self, content: str) -> dict[str, Any]:
        """Validate and overwrite the soul document."""
        limit = self._limit_for("soul")
        cleaned, error = clean_soul_for_save(content, limit)
        if error is not None:
            if cleaned:
                usage = {"current": len(cleaned), "limit": limit}
            else:
                usage = await self.soul_usage()
            return {
                "success": False,
                "target": "soul",
                "error": error,
                "usage": usage,
            }
        await self.store.save("soul", cleaned + "\n", char_limit=limit)
        return {
            "success": True,
            "target": "soul",
            "content": cleaned,
            "usage": {"current": len(cleaned), "limit": limit},
        }

    async def reset_soul(self) -> dict[str, Any]:
        """Reset the soul document back to DEFAULT_SOUL_MD."""
        return await self.save_soul(DEFAULT_SOUL_MD.strip())

    async def get_entries(self, target: Literal["user", "memory"]) -> list[str]:
        """Return the discrete entries of the user or memory document."""
        raw = await self.store.load(target)
        if not raw:
            return []
        return parse_entries(raw)

    async def get_raw(self, target: Literal["user", "memory"]) -> str:
        """Return the serialized delimiter-joined string for a document."""
        return serialize_entries(await self.get_entries(target))

    async def usage(self, target: MemoryTarget) -> dict[str, int]:
        """Return ``{current, limit}`` character count for a target."""
        if target == "soul":
            return await self.soul_usage()
        raw = await self.get_raw(target)  # type: ignore[arg-type]
        return {"current": len(raw), "limit": self._limit_for(target)}

    async def set_entries(
        self, target: Literal["user", "memory"], entries: Sequence[str]
    ) -> dict[str, Any]:
        """Replace all entries for a target when within character budget."""
        limit = self._limit_for(target)
        normalized = normalize_entries(entries)
        serialized = ENTRY_DELIMITER.join(normalized)
        if len(serialized) > limit:
            current_entries = await self.get_entries(target)
            return entries_limit_error(target, len(serialized), limit, current_entries)
        await self.store.save(target, (serialized + "\n") if serialized else "", char_limit=limit)
        return {
            "success": True,
            "target": target,
            "entries": normalized,
            "usage": {"current": len(serialized), "limit": limit},
        }

    async def set_raw(self, target: Literal["user", "memory"], raw_markdown: str) -> dict[str, Any]:
        """Parse raw markdown and persist entries."""
        return await self.set_entries(target, parse_entries(raw_markdown))

    async def apply_batch(
        self,
        target: MemoryTarget,
        operations: Sequence[Mapping[str, Any]],
    ) -> dict[str, Any]:
        """Apply ``{action, content?, old_text?}`` operations atomically."""
        if target not in ("user", "memory", "soul"):
            return {
                "success": False,
                "error": f"Invalid target {target!r}. Expected 'user', 'memory', or 'soul'.",
            }
        if not operations:
            return {
                "success": False,
                "target": target,
                "error": "No operations provided. Supply at least one operation ({action: 'add'|'patch'|'remove'|'read'}).",
            }
        if target == "soul":
            current = await self.load_soul_raw()
            limit = self._limit_for("soul")
            new_content, applied_ops, failure = run_soul_operations(current, operations, limit)
            if failure is not None:
                return failure
            if new_content is None:
                return soul_read_result(current, applied_ops, limit)
            saved = await self.save_soul(new_content)
            if saved.get("success"):
                saved["applied"] = applied_ops
            return saved
        entries = list(await self.get_entries(target))  # type: ignore[arg-type]
        limit = self._limit_for(target)
        new_entries, applied_ops, failure = run_entries_operations(target, entries, operations, limit)
        if failure is not None:
            return failure
        if new_entries is None:
            return entries_read_result(target, entries, applied_ops, limit)
        write_result = await self.set_entries(target, new_entries)  # type: ignore[arg-type]
        if not write_result.get("success"):
            return write_result
        write_result["applied"] = applied_ops
        return write_result

    async def extract_user_name(self) -> str | None:
        """Extract the user's preferred name from user entries if present."""
        return extract_name_from_entries(await self.get_entries("user"))

    async def upsert_user_name(self, name: str) -> dict[str, Any]:
        """Ensure ``Name: <name>`` is recorded as the first user entry."""
        cleaned_name = clean_name_for_upsert(name)
        if not cleaned_name:
            return {"success": False, "error": "Name cannot be empty."}
        entries = await self.get_entries("user")
        entries = place_name_entry(entries, f"Name: {cleaned_name}")
        return await self.set_entries("user", entries)

    async def render_system_prompt_snapshot(self) -> str:
        """Render the frozen USER.md and MEMORY.md snapshot block."""
        user_entries = await self.get_entries("user")
        memory_entries = await self.get_entries("memory")
        return build_snapshot(
            user_entries,
            memory_entries,
            int(self.user_char_limit or USER_CHAR_LIMIT),
            int(self.memory_char_limit or MEMORY_CHAR_LIMIT),
        )


__all__ = [
    "DEFAULT_SOUL_MD",
    "ENTRY_DELIMITER",
    "MEMORY_BLOCK_HEADERS",
    "MEMORY_CHAR_LIMIT",
    "MemoryTarget",
    "PERSONA_PRESETS",
    "SOUL_CHAR_LIMIT",
    "USER_CHAR_LIMIT",
    "CuratedContextService",
    "build_snapshot",
    "clean_name_for_upsert",
    "clean_soul_for_save",
    "entries_limit_error",
    "entries_read_result",
    "entries_usage",
    "extract_name_from_entries",
    "normalize_entries",
    "parse_entries",
    "place_name_entry",
    "run_entries_operations",
    "run_soul_operations",
    "scan_memory_content",
    "serialize_entries",
    "soul_read_result",
    "strip_yaml_frontmatter",
]
