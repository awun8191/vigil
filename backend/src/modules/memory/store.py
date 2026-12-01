"""Hermes-adapted file-backed memory and personality store (SOUL.md, USER.md, MEMORY.md).

Manages three persistent Markdown files under ``VIGIL_HOME`` (default ``~/.vigil``):
- ``SOUL.md``: Configurable agent identity, persona, voice, and behavioral style.
  Injected into Slot #1 of the system prompt at the start of every run.
- ``memories/USER.md``: Curated user profile (name, role, preferences, technical stack)
  and Vigil's candid, evolving opinion/impression of the user.
- ``memories/MEMORY.md``: Curated agent notes (environment facts, standing conventions,
  tool quirks, and lessons learned across sessions).

``USER.md`` and ``MEMORY.md`` store discrete entries separated by ``ENTRY_DELIMITER``
(``"\\n§\\n"``) and enforce strict character budgets so the frozen system-prompt snapshot
remains compact and high-signal. Mutations acquire an advisory file lock and write
atomically via a sibling temporary file + ``os.replace``.

The text algorithms live in :mod:`src.modules.memory.curated` so the SQL-backed
service shares byte-identical behaviour. This module keeps the file IO.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from contextlib import contextmanager
import os
from pathlib import Path
import tempfile
from typing import Any, Iterator, Literal

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows fallback
    fcntl = None  # type: ignore[assignment]

from src.config.settings import Settings, get_settings
from src.modules.memory import curated as _curated
from src.modules.memory.curated import (
    DEFAULT_SOUL_MD,
    ENTRY_DELIMITER,
    MEMORY_BLOCK_HEADERS,
    MEMORY_CHAR_LIMIT,
    PERSONA_PRESETS,
    SOUL_CHAR_LIMIT,
    USER_CHAR_LIMIT,
    MemoryTarget,
    build_snapshot,
    clean_name_for_upsert,
    clean_soul_for_save,
    entries_limit_error,
    entries_read_result,
    extract_name_from_entries,
    normalize_entries,
    parse_entries,
    place_name_entry,
    run_entries_operations,
    run_soul_operations,
    scan_memory_content,
    serialize_entries,
    soul_read_result,
    strip_yaml_frontmatter,
)

_INVISIBLE_CONTROL_RE = _curated._INVISIBLE_CONTROL_RE
_NAME_PATTERNS = _curated._NAME_PATTERNS


def _scan_memory_content(text: str) -> str:
    """Sanitize a memory entry or SOUL.md content (compat alias)."""
    return scan_memory_content(text)


def resolve_vigil_home(settings: Settings | None = None) -> Path:
    """Resolve the writable ``VIGIL_HOME`` directory on disk.

    Expands ``~`` from ``settings.VIGIL_HOME`` (or the ``VIGIL_HOME`` env var).
    Falls back to ``<WORKSPACE_BASE_PATH>/vigil_home`` or ``/tmp/vigil/home``
    if the primary directory cannot be created in a sandboxed environment.
    """
    env_override = os.environ.get("VIGIL_HOME")
    cfg = settings or get_settings()
    raw = env_override or getattr(cfg, "VIGIL_HOME", "~/.vigil") or "~/.vigil"
    candidates = [
        Path(raw).expanduser(),
        Path(getattr(cfg, "WORKSPACE_BASE_PATH", "/tmp/vigil/workspaces")) / "vigil_home",
        Path("/tmp/vigil/home"),
    ]
    for candidate in candidates:
        try:
            (candidate / "memories").mkdir(parents=True, exist_ok=True)
            return candidate
        except OSError:
            continue
    return candidates[-1]


@contextmanager
def _locked_file(lock_path: Path) -> Iterator[None]:
    """Acquire an advisory exclusive lock on ``lock_path`` when ``fcntl`` is available."""
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(lock_path), os.O_CREAT | os.O_RDWR, 0o600)
    try:
        if fcntl is not None:
            fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        try:
            if fcntl is not None:
                fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


def _atomic_write_text(path: Path, content: str) -> None:
    """Write ``content`` to ``path`` atomically via a temporary file in the same directory."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".tmp",
        dir=str(path.parent),
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(content)
            handle.flush()
            try:
                os.fsync(handle.fileno())
            except OSError:
                pass
        os.replace(tmp_name, path)
    except BaseException:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


class MemoryStore:
    """Hermes-style file-backed store for ``SOUL.md``, ``USER.md``, and ``MEMORY.md``."""

    def __init__(
        self,
        home_dir: Path | str | None = None,
        *,
        settings: Settings | None = None,
        soul_char_limit: int | None = None,
        user_char_limit: int | None = None,
        memory_char_limit: int | None = None,
    ) -> None:
        cfg = settings or get_settings()
        self.home_dir = (
            Path(home_dir).expanduser()
            if home_dir is not None
            else resolve_vigil_home(cfg)
        )
        self.memories_dir = self.home_dir / "memories"
        self.soul_path = self.home_dir / "SOUL.md"
        self.user_path = self.memories_dir / "USER.md"
        self.memory_path = self.memories_dir / "MEMORY.md"

        self.soul_char_limit = int(
            soul_char_limit
            if soul_char_limit is not None
            else getattr(cfg, "SOUL_CHAR_LIMIT", SOUL_CHAR_LIMIT)
        )
        self.user_char_limit = int(
            user_char_limit
            if user_char_limit is not None
            else getattr(cfg, "USER_PROFILE_CHAR_LIMIT", USER_CHAR_LIMIT)
        )
        self.memory_char_limit = int(
            memory_char_limit
            if memory_char_limit is not None
            else getattr(cfg, "MEMORY_NOTES_CHAR_LIMIT", MEMORY_CHAR_LIMIT)
        )

    # ------------------------------------------------------------------ SOUL.md

    def ensure_soul_exists(self) -> Path:
        """Seed ``SOUL.md`` with ``DEFAULT_SOUL_MD`` if it does not exist yet."""
        self.home_dir.mkdir(parents=True, exist_ok=True)
        if not self.soul_path.exists():
            with _locked_file(self.home_dir / ".soul.lock"):
                if not self.soul_path.exists():
                    _atomic_write_text(self.soul_path, DEFAULT_SOUL_MD.strip() + "\n")
        return self.soul_path

    def load_soul_raw(self) -> str:
        """Return the raw contents of ``SOUL.md``, seeding the default file if missing."""
        self.ensure_soul_exists()
        try:
            text = self.soul_path.read_text(encoding="utf-8-sig")
        except OSError:
            return DEFAULT_SOUL_MD.strip()
        cleaned = scan_memory_content(text)
        return cleaned if cleaned else DEFAULT_SOUL_MD.strip()

    def load_soul_for_prompt(self) -> str:
        """Return ``SOUL.md`` with YAML frontmatter stripped and capped to ``soul_char_limit``."""
        raw = self.load_soul_raw()
        body = strip_yaml_frontmatter(raw)
        if len(body) > self.soul_char_limit:
            body = body[: self.soul_char_limit].rstrip()
        return body

    def soul_usage(self) -> dict[str, int]:
        """Return character usage metadata for ``SOUL.md``."""
        current = len(self.load_soul_raw())
        return {"current": current, "limit": self.soul_char_limit}

    def save_soul(self, content: str) -> dict[str, Any]:
        """Validate and atomically overwrite ``SOUL.md``."""
        cleaned, error = clean_soul_for_save(content, self.soul_char_limit)
        if error is not None:
            if cleaned:
                usage = {"current": len(cleaned), "limit": self.soul_char_limit}
            else:
                usage = self.soul_usage()
            return {
                "success": False,
                "target": "soul",
                "error": error,
                "usage": usage,
            }
        with _locked_file(self.home_dir / ".soul.lock"):
            _atomic_write_text(self.soul_path, cleaned + "\n")
        return {
            "success": True,
            "target": "soul",
            "content": cleaned,
            "usage": {"current": len(cleaned), "limit": self.soul_char_limit},
        }

    def reset_soul(self) -> dict[str, Any]:
        """Reset ``SOUL.md`` back to ``DEFAULT_SOUL_MD``."""
        return self.save_soul(DEFAULT_SOUL_MD.strip())

    # ------------------------------------------------------- USER.md & MEMORY.md

    def _path_for(self, target: str) -> Path:
        if target == "user":
            return self.user_path
        if target == "memory":
            return self.memory_path
        if target == "soul":
            return self.soul_path
        raise ValueError(f"Unknown memory target {target!r}. Expected 'user', 'memory', or 'soul'.")

    def _limit_for(self, target: str) -> int:
        if target == "user":
            return self.user_char_limit
        if target == "memory":
            return self.memory_char_limit
        if target == "soul":
            return self.soul_char_limit
        raise ValueError(f"Unknown memory target {target!r}.")

    @staticmethod
    def _serialize_entries(entries: Sequence[str]) -> str:
        return serialize_entries(entries)

    @staticmethod
    def _parse_entries(raw_text: str) -> list[str]:
        return parse_entries(raw_text)

    def get_entries(self, target: Literal["user", "memory"]) -> list[str]:
        """Return the list of discrete entries from ``USER.md`` or ``MEMORY.md``."""
        path = self._path_for(target)
        if not path.exists():
            return []
        try:
            raw = path.read_text(encoding="utf-8-sig")
        except OSError:
            return []
        return self._parse_entries(raw)

    def get_raw(self, target: Literal["user", "memory"]) -> str:
        """Return the serialized ``\\n§\\n``-delimited string for ``USER.md`` or ``MEMORY.md``."""
        return self._serialize_entries(self.get_entries(target))

    def usage(self, target: MemoryTarget) -> dict[str, int]:
        """Return ``{current, limit}`` character count for ``target``."""
        if target == "soul":
            return self.soul_usage()
        raw = self.get_raw(target)
        return {"current": len(raw), "limit": self._limit_for(target)}

    def set_entries(self, target: Literal["user", "memory"], entries: Sequence[str]) -> dict[str, Any]:
        """Atomically replace all entries for ``target`` if within character budget."""
        limit = self._limit_for(target)
        normalized = normalize_entries(entries)
        serialized = ENTRY_DELIMITER.join(normalized)
        if len(serialized) > limit:
            current_entries = self.get_entries(target)
            return entries_limit_error(target, len(serialized), limit, current_entries)
        path = self._path_for(target)
        self.memories_dir.mkdir(parents=True, exist_ok=True)
        with _locked_file(self.memories_dir / f".{target}.lock"):
            _atomic_write_text(path, (serialized + "\n") if serialized else "")
        return {
            "success": True,
            "target": target,
            "entries": normalized,
            "usage": {"current": len(serialized), "limit": limit},
        }

    def set_raw(self, target: Literal["user", "memory"], raw_markdown: str) -> dict[str, Any]:
        """Parse ``raw_markdown`` (supporting ``\\n§\\n`` delimiter) and persist entries."""
        entries = self._parse_entries(raw_markdown)
        return self.set_entries(target, entries)

    # --------------------------------------------------------- Batch Operations

    def apply_batch(
        self,
        target: MemoryTarget,
        operations: Sequence[Mapping[str, Any]],
    ) -> dict[str, Any]:
        """Apply a list of ``{action, content?, old_text?}`` operations atomically.

        Adapted from Hermes Agent's ``MemoryStore.apply_batch``:
        - Checks the character budget only on the **final** resulting state, so a
          single batch call can remove/patch stale entries and add new ones even
          when an ``add`` alone would overflow.
        - Supports ``target=\"soul\"`` (``read``, ``patch``, ``add``/``replace``)
          as well as ``target=\"user\"`` and ``target=\"memory\"``.
        """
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
            return self._apply_soul_batch(operations)

        entries = list(self.get_entries(target))
        limit = self._limit_for(target)
        new_entries, applied_ops, failure = run_entries_operations(
            target, entries, operations, limit
        )
        if failure is not None:
            return failure
        if new_entries is None:
            return entries_read_result(target, entries, applied_ops, limit)

        write_result = self.set_entries(target, new_entries)
        if not write_result.get("success"):
            return write_result
        write_result["applied"] = applied_ops
        return write_result

    def _apply_soul_batch(self, operations: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
        """Apply ``read``, ``patch``, ``add``, or ``remove`` operations to ``SOUL.md``."""
        current = self.load_soul_raw()
        limit = self.soul_char_limit
        new_content, applied_ops, failure = run_soul_operations(current, operations, limit)
        if failure is not None:
            return failure
        if new_content is None:
            return soul_read_result(current, applied_ops, limit)
        saved = self.save_soul(new_content)
        if saved.get("success"):
            saved["applied"] = applied_ops
        return saved

    # --------------------------------------------------------- Name Extraction

    def extract_user_name(self) -> str | None:
        """Extract the user's preferred name from ``USER.md`` entries if present."""
        return extract_name_from_entries(self.get_entries("user"))

    def upsert_user_name(self, name: str) -> dict[str, Any]:
        """Ensure ``Name: <name>`` is recorded as the first entry in ``USER.md``."""
        cleaned_name = clean_name_for_upsert(name)
        if not cleaned_name:
            return {"success": False, "error": "Name cannot be empty."}
        entries = self.get_entries("user")
        entries = place_name_entry(entries, f"Name: {cleaned_name}")
        return self.set_entries("user", entries)

    # --------------------------------------------------- System Prompt Snapshot

    def render_system_prompt_snapshot(self) -> str:
        """Render the frozen ``USER.md`` and ``MEMORY.md`` snapshot block for the system prompt."""
        return build_snapshot(
            self.get_entries("user"),
            self.get_entries("memory"),
            self.user_char_limit,
            self.memory_char_limit,
        )


__all__ = [
    "DEFAULT_SOUL_MD",
    "ENTRY_DELIMITER",
    "MEMORY_BLOCK_HEADERS",
    "MEMORY_CHAR_LIMIT",
    "MemoryStore",
    "MemoryTarget",
    "PERSONA_PRESETS",
    "SOUL_CHAR_LIMIT",
    "USER_CHAR_LIMIT",
    "resolve_vigil_home",
    "strip_yaml_frontmatter",
]
