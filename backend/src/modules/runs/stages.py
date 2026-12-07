"""Fixed stage labels for runs.

The loop writes ``runs.current_stage`` only when the label changes, so a run
records a handful of stage rows instead of one per step. The web and mobile
capsules render the label as a single line and never parse reasoning deltas.

The labels below are the whole vocabulary. A state change and a tool change
both map into it through :func:`stage_for_status` and :func:`stage_for_tool`.
"""
from __future__ import annotations

from typing import Any, Mapping
from uuid import UUID

STAGE_THINKING = "Thinking..."
"""The model is producing the next assistant turn."""

STAGE_MEMORY = "Checking memory..."
"""A memory tool is reading or searching stored context."""

STAGE_WEB = "Searching the web..."
"""A web search or fetch tool is running."""

STAGE_GMAIL = "Connecting to Gmail..."
"""A Gmail tool is running."""

STAGE_WORKSPACE_STARTING = "Starting workspace..."
"""A run or an isolated job is starting its workspace."""

STAGE_WORKSPACE = "Working in workspace..."
"""A workspace tool (shell, file, browser, task) is running."""

STAGE_WAITING_APPROVAL = "Waiting for approval"
"""A tool call waits for a human decision."""

STAGE_WRITING = "Writing response..."
"""The model output is being written to the message stream."""

ALL_STAGE_LABELS: frozenset[str] = frozenset(
    {
        STAGE_THINKING,
        STAGE_MEMORY,
        STAGE_WEB,
        STAGE_GMAIL,
        STAGE_WORKSPACE_STARTING,
        STAGE_WORKSPACE,
        STAGE_WAITING_APPROVAL,
        STAGE_WRITING,
    }
)
"""Every label the loop may store in ``runs.current_stage``."""

_READ_TOOLS: frozenset[str] = frozenset({"read", "read_document", "view_image"})
"""Tools that open one file. The label names that file."""

_MEMORY_TOOLS: frozenset[str] = frozenset({"memory", "memory_search"})
"""Tools that read stored context."""

_WEB_TOOLS: frozenset[str] = frozenset({"web_search", "web_fetch"})
"""Tools that query the public web."""

_START_TOOLS: frozenset[str] = frozenset({"spawn_subagent", "background_task"})
"""Tools that start isolated work in a fresh workspace."""

_FILENAME_KEYS: tuple[str, ...] = (
    "path",
    "file_path",
    "file",
    "filename",
    "name",
    "document",
    "title",
)
"""Argument keys that may hold the file a tool reads, in lookup order."""


def _leaf_name(value: Any) -> str | None:
    """Return the file name of a tool argument value, or None."""
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip().replace("\\", "/")
    leaf = text.split("/")[-1].strip()
    return leaf or None


def _read_label(arguments: Mapping[str, Any] | None) -> str:
    """Return the reading label for a file tool, naming the file when known."""
    args = arguments if isinstance(arguments, Mapping) else {}
    for key in _FILENAME_KEYS:
        leaf = _leaf_name(args.get(key))
        if leaf:
            return f"Reading {leaf}..."
    return "Reading file..."


def stage_for_tool(tool_name: str, arguments: Mapping[str, Any] | None = None) -> str:
    """Map a tool call to its fixed stage label.

    Args:
        tool_name: The tool the loop is about to run or just ran.
        arguments: The tool arguments, used only to name a read file.

    Returns:
        One of the fixed stage labels.
    """
    name = (tool_name or "").strip()
    if not name:
        return STAGE_WORKSPACE
    if name in _MEMORY_TOOLS or name.startswith("memory_"):
        return STAGE_MEMORY
    if name in _WEB_TOOLS or name.startswith("web_"):
        return STAGE_WEB
    if name.startswith("gmail_"):
        return STAGE_GMAIL
    if name in _READ_TOOLS:
        return _read_label(arguments)
    if name in _START_TOOLS:
        return STAGE_WORKSPACE_STARTING
    if name == "ask_user":
        return STAGE_WAITING_APPROVAL
    return STAGE_WORKSPACE


def stage_for_status(status: str) -> str | None:
    """Map a run status to its fixed stage label.

    Args:
        status: The new run status after a transition.

    Returns:
        The label for the status, or None when the status keeps the
        label the run already has (paused, completed, failed).
    """
    if status == "queued":
        return STAGE_WORKSPACE_STARTING
    if status == "running":
        return STAGE_THINKING
    if status == "awaiting_approval":
        return STAGE_WAITING_APPROVAL
    if status == "awaiting_background_job":
        return STAGE_WORKSPACE
    return None


async def set_run_stage(journal: Any, run_id: UUID, label: str):
    """Write ``current_stage`` only when the label changes.

    A transition-only write keeps the column to a few rows per run: a
    repeated label is a no-op and never touches the database.

    Args:
        journal: The run journal (anything with ``get_run``/``update_run``).
        run_id: The run whose stage changes.
        label: The new fixed stage label.

    Returns:
        The current run row, or None when the run is absent.
    """
    run = await journal.get_run(run_id)
    if run is None:
        return None
    if getattr(run, "current_stage", None) == label:
        return run
    return await journal.update_run(run_id, current_stage=label)
