"""Core tool harness: stateless tools over the sandbox runner and the model clients.

Every tool declares a name, a JSON schema, and an approval level. The level is ``read``,
``local`` or ``external``. A call validates its arguments against the tool schema first.
Only then does the handler run. The handler calls the sandbox runner protocol or it
writes a file to the delivery directory.

A call returns a :class:`ToolResult` with ``{ok, content, artifact_ref, error}``. A tool
never raises across this boundary. Approval logic is not here. V-07 owns the approval
gate. ``ask_user`` is the only ``external`` tool. It returns a pending marker and does
not block.
"""
from __future__ import annotations

import importlib
import inspect
import threading
from collections.abc import Awaitable, Callable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from types import MappingProxyType
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from src.integrations.repositories import SandboxRunnerProtocol

ApprovalLevel = Literal["read", "local", "external"]

#: Every approval level that a tool can declare.
APPROVAL_LEVELS: tuple[ApprovalLevel, ...] = ("read", "local", "external")

#: The harness exposes built-in tools.
TOOL_COUNT = 34


class ToolResult(BaseModel):
    """The structured result of one tool call.

    The object has the four keys of the tool call contract. ``content`` holds the tool
    output. ``artifact_ref`` holds a host path when the tool produced a file. ``error``
    holds a message when ``ok`` is false.
    """

    model_config = ConfigDict(frozen=True)

    ok: bool = Field(..., description="True when the call succeeded.")
    content: Any = Field(
        default=None,
        description="Tool output. A string, a dictionary, or null.",
    )
    artifact_ref: str | None = Field(
        default=None,
        description="Host path of a produced file, or null.",
    )
    error: str | None = Field(
        default=None,
        description="Failure message when ok is false, else null.",
    )

    @classmethod
    def success(cls, content: Any = None, *, artifact_ref: str | None = None) -> "ToolResult":
        """Build a successful result."""
        return cls(ok=True, content=content, artifact_ref=artifact_ref, error=None)

    @classmethod
    def failure(cls, error: str, *, content: Any = None) -> "ToolResult":
        """Build a failed result."""
        return cls(ok=False, content=content, artifact_ref=None, error=error)


@dataclass(frozen=True)
class ToolContext:
    """The runner and the delivery directory for one tool call.

    The context holds no state. The caller builds it for each call.
    """

    runner: SandboxRunnerProtocol
    container_id: str
    delivery_dir: Path
    llm: Any | None = None
    """Model client for tools that need inference, such as ``view_image``."""
    secrets: Mapping[str, str] = field(default_factory=dict)
    """Vault secrets resolved for the run owner, keyed by environment name."""
    run_id: UUID | None = None
    """Run that owns this call. Never set from tool args, only by the executor."""
    user_id: UUID | None = None
    """User that owns the run. Never set from tool args, only by the executor."""
    session: Any | None = None
    """Database session for tools that persist rows. Set by the executor."""
    workspace_dir: Path | None = None
    """Optional host workspace directory backing /workspace for uploaded and project files."""
    deliverables_root: Path | None = None
    """Optional host deliverables root. When set, deliver_file copies there."""


Handler = Callable[[Any, ToolContext], Awaitable[ToolResult]]


@dataclass(frozen=True)
class Tool:
    """One tool: a name, a description, a JSON schema, a level, and a handler."""

    name: str
    description: str
    level: ApprovalLevel
    args_model: type[BaseModel]
    handler: Handler
    input_schema: dict[str, Any]

    @classmethod
    def define(
        cls,
        *,
        name: str,
        description: str,
        level: ApprovalLevel,
        args_model: type[BaseModel],
        handler: Handler,
    ) -> "Tool":
        """Build a tool and derive its JSON schema from the argument model."""
        if not name or not name.strip():
            raise ValueError("a tool name must not be empty")
        if level not in APPROVAL_LEVELS:
            raise ValueError(f"unknown approval level: {level!r}")
        if not issubclass(args_model, BaseModel):
            raise TypeError("args_model must be a pydantic BaseModel subclass")
        return cls(
            name=name,
            description=description,
            level=level,
            args_model=args_model,
            handler=handler,
            input_schema=args_model.model_json_schema(),
        )

    def validate(self, arguments: Mapping[str, Any]) -> BaseModel:
        """Validate the arguments against the tool schema.

        The method raises ``TypeError`` for a non mapping and ``ValidationError`` for a
        bad value. It does not touch the runner.
        """
        if not isinstance(arguments, Mapping):
            raise TypeError("tool arguments must be a mapping")
        return self.args_model.model_validate(dict(arguments))

    async def invoke(self, arguments: Mapping[str, Any], context: ToolContext) -> ToolResult:
        """Validate the arguments, then run the handler. It never raises."""
        try:
            parsed = self.validate(arguments)
        except (ValidationError, TypeError, ValueError) as exc:
            return ToolResult.failure(f"invalid arguments for tool {self.name!r}: {exc}")
        try:
            outcome = self.handler(parsed, context)
            if inspect.isawaitable(outcome):
                outcome = await outcome
        except Exception as exc:  # noqa: BLE001 - the boundary must not raise
            return ToolResult.failure(
                f"tool {self.name!r} failed: {type(exc).__name__}: {exc}"
            )
        if not isinstance(outcome, ToolResult):
            return ToolResult.failure(
                f"tool {self.name!r} returned {type(outcome).__name__}, not ToolResult"
            )
        return outcome


_TOOL_MODULE_SPECS: tuple[tuple[str, str], ...] = (
    ("src.modules.runs.tools.files", "FILE_TOOLS"),
    ("src.modules.runs.tools.shell", "SHELL_TOOLS"),
    ("src.modules.runs.tools.delivery", "DELIVERY_TOOLS"),
    ("src.modules.runs.tools.human", "HUMAN_TOOLS"),
    ("src.modules.runs.tools.tasks", "TASK_TOOLS"),
    ("src.modules.runs.tools.skills", "SKILL_TOOLS"),
    ("src.modules.runs.tools.search", "EXA_TOOLS"),
    ("src.modules.runs.tools.browser", "BROWSER_TOOLS"),
    ("src.modules.runs.tools.widgets", "WIDGET_TOOLS"),
    ("src.modules.runs.tools.cards", "CARD_TOOLS"),
    ("src.modules.runs.tools.memory", "MEMORY_TOOLS"),
    ("src.modules.runs.tools.subagents", "SUBAGENT_TOOLS"),
    ("src.modules.runs.tools.vault", "VAULT_TOOLS"),
)


def build_registry(tools: Sequence[Tool]) -> Mapping[str, Tool]:
    """Index tools by name. A duplicate name is an error."""
    registry: dict[str, Tool] = {}
    for tool in tools:
        if tool.name in registry:
            raise ValueError(f"duplicate tool name: {tool.name!r}")
        registry[tool.name] = tool
    return MappingProxyType(registry)


class _LazyToolRegistry(Mapping[str, Tool]):
    """Read-only Mapping proxy that hydrates built-in tool submodules on first access."""

    __slots__ = ("_registry", "_lock")

    def __init__(self) -> None:
        self._registry: Mapping[str, Tool] | None = None
        self._lock = threading.RLock()

    def _load(self) -> Mapping[str, Tool]:
        registry = self._registry
        if registry is not None:
            return registry
        with self._lock:
            if self._registry is not None:
                return self._registry
            tools: list[Tool] = []
            for module_path, attr_name in _TOOL_MODULE_SPECS:
                mod = importlib.import_module(module_path)
                tools.extend(getattr(mod, attr_name))
            self._registry = build_registry(tools)
            return self._registry

    def __getitem__(self, key: str) -> Tool:
        return self._load()[key]

    def __iter__(self) -> Iterator[str]:
        return iter(self._load())

    def __len__(self) -> int:
        return len(self._load())

    def __contains__(self, key: object) -> bool:
        return key in self._load()

    def __repr__(self) -> str:
        if self._registry is None:
            return f"<{type(self).__name__} (unloaded)>"
        return repr(self._registry)


#: The core tools of the harness, indexed by name. Read-only and lazily hydrated.
TOOLS: Mapping[str, Tool] = _LazyToolRegistry()



def get_tool(name: str) -> Tool:
    """Return the tool with this name. A missing name raises ``KeyError``."""
    try:
        return TOOLS[name]
    except KeyError:
        raise KeyError(f"unknown tool: {name!r}") from None


async def invoke_tool(
    name: str,
    arguments: Mapping[str, Any],
    context: ToolContext,
) -> ToolResult:
    """Call a tool by name. An unknown name returns a failed result."""
    tool = TOOLS.get(name)
    if tool is None:
        return ToolResult.failure(f"unknown tool: {name!r}")
    return await tool.invoke(arguments, context)


def openai_tool_declarations(names: Sequence[str] | None = None) -> list[dict[str, Any]]:
    """Return tools in the OpenAI `tools` wire shape.

    The provider expects `{"type": "function", "function": {...}}`. Passing the
    internal declaration shape straight through makes the model believe it has
    no tools at all, and it answers "I cannot run commands".

    Args:
        names: Tool names to include. ``None`` includes the whole registry.

    Returns:
        One declaration per tool, ready for the request payload.
    """
    selected = (
        list(names) if names is not None
        else list(TOOLS.keys())
    )
    declarations: list[dict[str, Any]] = []
    for name in selected:
        tool = TOOLS.get(name)
        if tool is None:
            continue
        declarations.append(
            {
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": dict(tool.input_schema),
                },
            }
        )
    return declarations


def tool_definitions() -> list[dict[str, Any]]:
    """Return the tool declarations for the model prompt."""
    return [
        {
            "name": tool.name,
            "description": tool.description,
            "parameters": tool.input_schema,
            "level": tool.level,
        }
        for tool in TOOLS.values()
    ]


__all__ = [
    "APPROVAL_LEVELS",
    "ApprovalLevel",
    "Handler",
    "TOOLS",
    "TOOL_COUNT",
    "Tool",
    "ToolContext",
    "ToolResult",
    "build_registry",
    "get_tool",
    "openai_tool_declarations",
    "invoke_tool",
    "tool_definitions",
]
