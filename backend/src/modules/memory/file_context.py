"""File-backed ContextStore over the same files MemoryStore uses."""
from __future__ import annotations

from pathlib import Path

from src.config.settings import Settings, get_settings
from src.modules.memory.repository import ContextStore
from src.modules.memory.store import (
    MEMORY_CHAR_LIMIT,
    SOUL_CHAR_LIMIT,
    USER_CHAR_LIMIT,
    resolve_vigil_home,
)


class FileContextStore(ContextStore):
    """ContextStore that reads and writes SOUL.md/USER.md/MEMORY.md files."""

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

    def _path_for(self, doc_type: str, name: str = "default") -> Path:
        if doc_type == "soul":
            return self.home_dir / "SOUL.md"
        if doc_type == "user":
            return self.memories_dir / "USER.md"
        if doc_type == "memory":
            return self.memories_dir / "MEMORY.md"
        if doc_type in ("personality", "general"):
            return self.memories_dir / f"{name}.md"
        raise ValueError(f"Unknown doc_type {doc_type!r}.")

    async def load(self, doc_type: str, name: str = "default") -> str | None:
        """Return file content, or None when the file is missing or unreadable."""
        try:
            path = self._path_for(doc_type, name)
        except ValueError:
            raise
        try:
            return path.read_text(encoding="utf-8-sig")
        except OSError:
            return None

    async def save(
        self,
        doc_type: str,
        content: str,
        name: str = "default",
        char_limit: int | None = None,
    ) -> None:
        """Write content to the mapped file, creating parent dirs as needed."""
        from src.modules.memory.store import _atomic_write_text, _locked_file

        path = self._path_for(doc_type, name)
        path.parent.mkdir(parents=True, exist_ok=True)
        lock_path = path.parent / f".{path.name}.lock"
        with _locked_file(lock_path):
            _atomic_write_text(path, content)

    async def delete(self, doc_type: str, name: str = "default") -> None:
        """Remove the mapped file when present, no-op otherwise."""
        try:
            path = self._path_for(doc_type, name)
        except ValueError:
            raise
        try:
            path.unlink()
        except OSError:
            pass

    async def default_char_limit(self, doc_type: str) -> int:
        """Return the character budget for a document type."""
        if doc_type in ("soul", "personality"):
            return self.soul_char_limit
        if doc_type == "user":
            return self.user_char_limit
        if doc_type in ("memory", "general"):
            return self.memory_char_limit
        raise ValueError(f"Unknown doc_type {doc_type!r}.")


__all__ = ["FileContextStore"]
