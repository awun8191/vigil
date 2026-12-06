"""One workspace tree per agent, and a guard that keeps files inside it.

Each provisioned agent gets its own root::

    <WORKSPACE_BASE_PATH>/agents/<agent_id>/
        projects/<slug>/
        sessions/<session_id>/
        delivery/<run_id>/

Scoping by user is not sufficient. Two agents can belong to one user and must
still not read each other's files, and a session directory named only by its
session id has no owner at all. Scoping by agent makes the root a single value
that a run carries, and every path is joined to that root.

``safe_join`` is the only supported way to build a path under a root. It
rejects absolute input and any traversal out of the root, so a tool cannot climb
into another agent's tree even if it is handed a hostile file name.
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from uuid import UUID

#: A path segment we are willing to create. Letters, digits, dash, underscore,
#: and a dot only for a leading dot file. No separators, no traversal.
_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")


class WorkspaceEscape(ValueError):
    """Raised when a path would leave its agent workspace."""


def _clean_segment(segment: str) -> str:
    text = (segment or "").strip()
    if not text or text in (".", ".."):
        raise WorkspaceEscape(f"invalid path segment: {segment!r}")
    if not _SEGMENT_RE.match(text):
        raise WorkspaceEscape(f"invalid path segment: {segment!r}")
    return text


def agent_root(settings: object, agent_id: UUID | str) -> Path:
    """Return ``<base>/agents/<agent_id>`` without creating it."""
    base = Path(getattr(settings, "WORKSPACE_BASE_PATH", "") or "/var/vigil/workspaces")
    return base / "agents" / str(agent_id)


def safe_join(root: Path | str, *parts: str) -> Path:
    """Join clean segments under ``root`` and prove the result stays inside.

    Raises ``WorkspaceEscape`` for an absolute part, a traversal, or a segment
    that is not a plain file name. The resolved result is compared against the
    resolved root, so a symlink cannot be used to step outside either.
    """
    base = Path(root).resolve()
    current = base
    for part in parts:
        # An explicit argument that is empty or not a string is a caller bug,
        # not a no-op: silently treating it as "root" hides mistakes.
        if not isinstance(part, str) or not part.strip():
            raise WorkspaceEscape(f"empty path segment: {part!r}")
        raw = part.replace("\\", "/")
        if raw.startswith("/"):
            raise WorkspaceEscape(f"absolute path not allowed: {part!r}")
        pieces = [piece for piece in raw.split("/") if piece not in ("", ".")]
        if not pieces:
            raise WorkspaceEscape(f"empty path segment: {part!r}")
        for piece in pieces:
            current = current / _clean_segment(piece)

    resolved = current.resolve()
    if base != resolved and base not in resolved.parents:
        raise WorkspaceEscape(f"path escapes the workspace: {current}")
    return resolved


def ensure_agent_dir(settings: object, agent_id: UUID | str, *parts: str) -> Path:
    """Create and return a directory inside the agent's root."""
    root = agent_root(settings, agent_id)
    path = safe_join(root, *parts)
    if path != root.resolve():
        path.mkdir(parents=True, exist_ok=True)
    else:
        root.mkdir(parents=True, exist_ok=True)
    return path


def slugify_project_name(name: str) -> str:
    """Return a clean lowercase filesystem-safe slug for a project name."""
    cleaned = re.sub(r"[^a-z0-9]+", "-", (name or "").strip().lower()).strip("-")
    return (cleaned or "project")[:80]
