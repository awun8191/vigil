"""Runs service: the durable run record and the stateless six-stage loop.

The service holds no run state. Every method reads and writes the journal, so a
killed worker resumes from the rows alone. The loop lives in :mod:`loop`, the
state machine and the journal in :mod:`state`, and the barrier invariant in
:mod:`barrier`.
"""
from __future__ import annotations

import asyncio
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator, Mapping, Sequence
from uuid import UUID, uuid4

#: Holds strong references to inline Cloud Run background tasks until completion.
_INLINE_RUN_TASKS: set[asyncio.Task[Any]] = set()


def spawn_inline_run(
    run_id: UUID,
    settings: Settings,
    *,
    llm: LLMClientProtocol | None = None,
) -> asyncio.Task[Any]:
    """Launch ``run_id`` directly inside the control-plane process with a real tool executor.

    Mirrors ``worker._drive_run`` so Cloud Run executes user turns, subagents,
    and approval resumes with the full ``RunToolExecutor`` (including browser,
    sandbox, memory, tasks, and MCP tools) without waking a separate worker.
    """
    logger = get_logger("src.modules.runs.inline")

    async def _drive() -> None:
        from src.dependencies import (
            _get_sessionmaker,
            build_runs_service,
            build_tool_executor,
        )
        from src.modules.runs.state import AWAITING_RUN_STATUSES

        factory = _get_sessionmaker(settings)
        # Yield briefly so the outer HTTP request transaction commits cleanly
        # before this fresh DB session loads the run and any decided approvals.
        await asyncio.sleep(0.05)
        for _ in range(20):
            async with factory() as probe_session:
                probe_svc = build_runs_service(
                    session=probe_session,
                    settings=settings,
                    run_id=run_id,
                    llm=llm,
                )
                row = await probe_svc.journal.get_run(run_id)
                if row is not None:
                    break
            await asyncio.sleep(0.05)

        async with factory() as bg_session:
            executor = build_tool_executor(
                bg_session,
                settings,
                run_id,
                llm=llm,
            )
            svc = build_runs_service(
                session=bg_session,
                settings=settings,
                run_id=run_id,
                llm=llm,
                tools=executor,
            )
            run_result = None
            try:
                run_result = await svc.process(run_id)
                await bg_session.commit()
            except Exception:  # noqa: BLE001
                await bg_session.rollback()
                logger.exception("Inline control-plane run failed", run_id=str(run_id))
            finally:
                keep_browser = (
                    run_result is not None
                    and run_result.status in AWAITING_RUN_STATUSES
                )
                try:
                    await executor.close(close_browser=not keep_browser)
                except Exception:  # noqa: BLE001
                    logger.warning(
                        "Failed closing inline tool executor",
                        run_id=str(run_id),
                        exc_info=True,
                    )

    task = asyncio.create_task(_drive())
    _INLINE_RUN_TASKS.add(task)
    task.add_done_callback(_INLINE_RUN_TASKS.discard)
    return task

from sqlalchemy.ext.asyncio import AsyncSession

from src.config.exceptions import NotFoundError, ValidationError
from src.config.logging import get_logger
from src.config.settings import Settings
from src.integrations.repositories import LLMClientProtocol, SandboxRunnerProtocol
from src.modules.jobs.repository import JobCreateDTO, JobDTO, JobsRepository
from src.modules.runs.barrier import InvariantViolation
from src.modules.runs.core_context import (
    DEFAULT_BUNDLED_SKILLS,
    build_core_system_prompt,
    compose_run_system_prompt,
)
from src.modules.runs.tools import TOOLS, Tool, ToolContext, openai_tool_declarations
from src.modules.runs.data import ContextUsageResponse
from src.modules.runs.loop import (
    CompactionProvider,
    LoopDependencyMissing,
    RunLoop,
    StageObserver,
    ToolExecutor,
    estimate_tokens,
)
from src.modules.runs.repository import (
    AgentConfigDTO,
    MessageCreateDTO,
    MessageDTO,
    RunCreateDTO,
    RunDTO,
    RunStepCreateDTO,
    RunStepDTO,
    SteeringEventDTO,
    SubagentRunDTO,
)
from src.modules.runs.state import (
    InMemoryRunJournal,
    InvalidRunTransition,
    MaxDepthExceeded,
    PartitionPolicy,
    RunJournal,
    RunStateMachine,
    SqlRunJournal,
    TERMINAL_RUN_STATUSES,
    ToolCall,
)


class MCPToolRegistryExecutor:
    """Wraps a ToolExecutor to dispatch registered adapted MCP tools."""

    def __init__(self, inner: ToolExecutor, mcp_tools: Mapping[str, Tool]) -> None:
        self.inner = inner
        self.mcp_tools = mcp_tools

    async def _invoke_mcp_tool(
        self, name: str, arguments: Mapping[str, Any]
    ) -> Mapping[str, Any]:
        tool = self.mcp_tools[name]
        runner = getattr(self.inner, "sandbox", None)
        container_id = getattr(self.inner, "container_id", "mcp") or "mcp"
        delivery_dir = Path(getattr(self.inner, "delivery_dir", Path("/tmp")))
        llm = getattr(self.inner, "llm", None)
        secrets: Mapping[str, str] = {}
        load_secrets = getattr(self.inner, "_load_tool_secrets", None)
        if callable(load_secrets):
            try:
                secrets = await load_secrets()
            except Exception:  # noqa: BLE001
                secrets = {}
        mcp_host = getattr(self.inner, "mcp_host", None)
        start_session = getattr(mcp_host, "start_session", None)
        if callable(start_session):
            start_session(str(delivery_dir), vault_secrets=dict(secrets))
        ctx = ToolContext(
            runner=runner,
            container_id=container_id,
            delivery_dir=delivery_dir,
            llm=llm,
            secrets=secrets,
            run_id=getattr(self.inner, "run_id", None),
            user_id=getattr(self.inner, "user_id", None),
            session=getattr(self.inner, "session", None),
            workspace_dir=getattr(self.inner, "workspace_dir", None),
            deliverables_root=getattr(self.inner, "deliverables_root", None),
        )
        res = await tool.invoke(arguments, ctx)
        artifact_id: UUID | None = None
        reg_artifact = getattr(self.inner, "_register_artifact", None)
        if res.ok and res.artifact_ref and callable(reg_artifact):
            try:
                artifact_id = await reg_artifact(name, res)
            except Exception:  # noqa: BLE001
                artifact_id = None
        dumped = res.model_dump()
        if artifact_id is not None:
            dumped["artifact_id"] = str(artifact_id)
            content = dumped.get("content")
            if isinstance(content, dict):
                content.setdefault("artifact_id", str(artifact_id))
        return dumped

    async def execute(self, name: str, arguments: Mapping[str, Any]) -> Mapping[str, Any]:
        if name in self.mcp_tools:
            return await self._invoke_mcp_tool(name, arguments)
        return await self.inner.execute(name, arguments)

    async def execute_external(self, name: str, arguments: Mapping[str, Any]) -> Mapping[str, Any]:
        if name in self.mcp_tools:
            return await self._invoke_mcp_tool(name, arguments)
        return await self.inner.execute_external(name, arguments)

    def __getattr__(self, name: str) -> Any:
        return getattr(self.inner, name)


#: A turn that needs no tools: short, no question, no task verbs. These run
#: the loop with an empty tool list so a "hi" costs the system prompt plus the
#: greeting instead of ~11k tokens of tool schemas on every model call.
TRIVIAL_GREETING_RE = re.compile(
    r"^(hi+|hey+|hello+|yo|sup|howdy|hiya|namaste|good\s?(morning|afternoon|evening|day))"
    r"[!.,\s]*$",
    re.IGNORECASE,
)

#: Upper bound on characters for the fast path; anything longer can hide a task.
TRIVIAL_GREETING_MAX_CHARS = 40


#: Tool names shipped on the factory ``vigil-default`` config. Search, the
#: browser, memory, ask_user, and skill loading cover simple turns; the cohort
#: expansion in ``_expand_declared_tools`` stays off for this set so subagent,
#: card, widget, and task tools do not bill their schemas on every call.
#: Existing rows are never narrowed: only new factory rows and untouched
#: factory-default rows carry this list.
#:
#: The document tools are part of the base set. Without them the agent answers
#: "I can't make that PDF, I have no file tool", which is the state a user hit
#: when asking for a report: the tools existed, but the curated list omitted
#: them. Reading is included so a delivered file can be checked before sending.
CURATED_DEFAULT_TOOLS: tuple[str, ...] = (
    "web_search",
    "web_fetch",
    "browser_navigate",
    "browser_snapshot",
    "browser_click",
    "browser_type",
    "browser_scroll",
    "browser_press_key",
    "browser_extract",
    "browser_cua_task",
    "memory",
    "memory_search",
    "ask_user",
    "skill_load",
    "update_plan",
    "manage_tasks",
    "spawn_subagent",
    "monitor_subagents",
    "steer_subagent",
    "read",
    "read_document",
    "view_image",
    "deliver_file",
    "generate_document",
)

#: Curated lists that earlier builds shipped. A row whose tools match one of
#: these, with the expansion marker off and the factory budget, is still owned
#: by the factory and is widened to the current list. Without this a row that
#: was upgraded once could never receive a later addition, which is how the
#: default agent ended up without the document tools.
FACTORY_CURATED_HISTORY: tuple[frozenset[str], ...] = (
    frozenset(
        {
            "web_search",
            "web_fetch",
            "browser_navigate",
            "browser_snapshot",
            "browser_click",
            "browser_type",
            "browser_scroll",
            "browser_press_key",
            "browser_extract",
            "browser_cua_task",
            "memory",
            "memory_search",
            "ask_user",
            "skill_load",
        }
    ),
    frozenset(
        {
            "web_search",
            "web_fetch",
            "browser_navigate",
            "browser_snapshot",
            "browser_click",
            "browser_type",
            "browser_scroll",
            "browser_press_key",
            "browser_extract",
            "browser_cua_task",
            "memory",
            "memory_search",
            "ask_user",
            "skill_load",
            "read",
            "read_document",
            "view_image",
            "deliver_file",
            "generate_document",
        }
    ),
    frozenset(
        {
            "web_search",
            "web_fetch",
            "browser_navigate",
            "browser_snapshot",
            "browser_click",
            "browser_type",
            "browser_scroll",
            "browser_press_key",
            "browser_extract",
            "browser_cua_task",
            "memory",
            "memory_search",
            "ask_user",
            "skill_load",
            "update_plan",
            "manage_tasks",
            "read",
            "read_document",
            "view_image",
            "deliver_file",
            "generate_document",
        }
    ),
)

#: Marker key inside ``AgentConfigDTO.limits``. False keeps the legacy cohort
#: expansion off for curated rows; absent or true preserves legacy behavior.
TOOL_COHORT_EXPANSION_LIMIT_KEY = "expand_tool_cohort"

#: Enforced per-run budget on the factory default, in micro-USD ($0.50).
#: ``record_cost_micros`` hard-fails the run past this; 0 still means no
#: ceiling, but no factory row ships 0 anymore.
DEFAULT_RUN_BUDGET_MICROS = 500_000


def is_trivial_greeting(text: str | None) -> bool:
    """Return True when a turn is small talk with no actionable content."""
    if not text:
        return False
    stripped = text.strip()
    if not stripped or len(stripped) > TRIVIAL_GREETING_MAX_CHARS:
        return False
    if "?" in stripped:
        return False
    return TRIVIAL_GREETING_RE.match(stripped) is not None


class RunsService:
    """Agent execution harness that satisfies RunsRepository through duck typing.

    Args:
        session: Database session, or None in a test.
        settings: Application settings.
        sandbox: Optional sandbox runner. The loop never calls it directly.
        llm: Optional model client. The loop needs it to run the infer stage.
        journal: Optional journal override. It defaults to the SQL journal when a
            session is present, and to the in-memory journal otherwise.
        tools: Optional tool executor. The loop needs it to run a tool call.
        policy: Optional partition policy. It defaults to the agent config.
        jobs: Optional jobs repository.
        pricing: Optional pricing service.
        compactor: Optional compaction provider.
        mcp_tools: Optional collection of adapted MCP tools.
    """

    def __init__(
        self,
        session: AsyncSession | None,
        settings: Settings,
        sandbox: SandboxRunnerProtocol | None = None,
        llm: LLMClientProtocol | None = None,
        journal: RunJournal | None = None,
        tools: ToolExecutor | None = None,
        policy: PartitionPolicy | None = None,
        jobs: JobsRepository | None = None,
        pricing: Any | None = None,
        compactor: CompactionProvider | None = None,
        mcp_tools: Sequence[Tool] | Mapping[str, Tool] | None = None,
    ) -> None:
        self.session = session
        self.settings = settings
        self.sandbox = sandbox
        self.llm = llm
        self.tools = tools
        self.policy = policy
        self.pricing = pricing
        self.journal: RunJournal = journal or self._default_journal(session)
        self.jobs = jobs
        self.compactor = compactor
        self._mcp_tools: dict[str, Tool] = {}
        if mcp_tools is not None:
            self.register_mcp_tools(mcp_tools)

    def register_mcp_tool(self, tool: Tool) -> None:
        """Register an adapted MCP tool into the runs service registry."""
        self._mcp_tools[tool.name] = tool

    def register_mcp_tools(self, tools: Sequence[Tool] | Mapping[str, Tool]) -> None:
        """Register multiple adapted MCP tools into the runs service registry."""
        if isinstance(tools, Mapping):
            self._mcp_tools.update(tools)
        else:
            for t in tools:
                self._mcp_tools[t.name] = t

    def get_registered_mcp_tools(self) -> dict[str, Tool]:
        """Return a copy of all registered MCP tools."""
        return dict(self._mcp_tools)

    def resolve_tool_schemas(
        self, declared: Sequence[str] | None = None
    ) -> list[dict[str, Any]]:
        """Return tool declarations in OpenAI format including adapted MCP tools."""
        selected = list(declared) if declared is not None else list(TOOLS.keys())
        schemas: list[dict[str, Any]] = []
        for name in selected:
            if name in TOOLS:
                tool = TOOLS[name]
                schemas.append(
                    {
                        "type": "function",
                        "function": {
                            "name": tool.name,
                            "description": tool.description,
                            "parameters": dict(tool.input_schema),
                        },
                    }
                )
            elif name in self._mcp_tools:
                mcp_tool = self._mcp_tools[name]
                schemas.append(
                    {
                        "type": "function",
                        "function": {
                            "name": mcp_tool.name,
                            "description": mcp_tool.description,
                            "parameters": dict(mcp_tool.input_schema),
                        },
                    }
                )
        return schemas

    def _expand_declared_tools(
        self, raw_declared: Sequence[str], *, expand_cohort: bool = True
    ) -> list[str]:
        """Expand legacy default browser/memory tool lists and append registered MCP tools."""
        declared = list(raw_declared)
        seen = set(declared)
        if expand_cohort and "browser_navigate" in seen:
            from src.modules.runs.tools.browser import BROWSER_TOOLS

            for btool in BROWSER_TOOLS:
                if btool.name not in seen:
                    declared.append(btool.name)
                    seen.add(btool.name)
        if expand_cohort and ("manage_tasks" in seen or "skill_load" in seen):
            for core_tool in (
                "memory",
                "memory_search",
                "raise_card",
                "create_widget",
                "update_widget",
                "delete_widget",
                "spawn_subagent",
                "monitor_subagents",
                "background_task",
                "monitor_background_tasks",
            ):
                if core_tool in TOOLS and core_tool not in seen:
                    declared.append(core_tool)
                    seen.add(core_tool)
        for mcp_name in self._mcp_tools:
            if mcp_name not in seen:
                declared.append(mcp_name)
                seen.add(mcp_name)
        return declared

    async def _resolve_run_owner_id(self, run: RunDTO) -> UUID | None:
        """Resolve the owning user_id of a run, walking parent runs if nested."""
        direct_owner = getattr(run, "user_id", None)
        if direct_owner is not None:
            return direct_owner
        if self.session is None:
            return None
        from sqlalchemy import select
        from src.schemas.projects import ProjectModel
        from src.schemas.runtime import MessageModel, RunModel, ThreadModel
        from src.schemas.triage import CardModel

        current: RunDTO | None = run
        seen: set[UUID] = set()
        for _ in range(10):
            if current is None or current.id in seen:
                break
            seen.add(current.id)
            cur_direct = getattr(current, "user_id", None)
            if cur_direct is not None:
                return cur_direct
            run_owner = (
                await self.session.execute(
                    select(RunModel.user_id).where(RunModel.id == current.id)
                )
            ).scalar_one_or_none()
            if run_owner is not None:
                return run_owner
            if current.card_id is not None:
                owner = (
                    await self.session.execute(
                        select(CardModel.user_id).where(CardModel.id == current.card_id)
                    )
                ).scalar_one_or_none()
                if owner is not None:
                    return owner
            if current.project_id is not None:
                owner = (
                    await self.session.execute(
                        select(ProjectModel.user_id).where(
                            ProjectModel.id == current.project_id
                        )
                    )
                ).scalar_one_or_none()
                if owner is not None:
                    return owner
            owner = (
                await self.session.execute(
                    select(ThreadModel.user_id)
                    .select_from(ThreadModel)
                    .join(MessageModel, MessageModel.session_id == ThreadModel.id)
                    .where(MessageModel.run_id == current.id)
                    .limit(1)
                )
            ).scalar_one_or_none()
            if owner is not None:
                return owner
            if current.parent_run_id is None:
                break
            current = await self.journal.get_run(current.parent_run_id)
        return None

    async def _resolve_run_session_id(self, run: RunDTO) -> UUID | None:
        """Walk ancestor runs to discover the associated chat session_id."""
        current: RunDTO | None = run
        seen: set[UUID] = set()
        while current is not None and current.id not in seen:
            seen.add(current.id)
            msgs = await self.journal.list_messages(current.id)
            for msg in msgs:
                if msg.session_id is not None:
                    return msg.session_id
            if current.parent_run_id is None:
                break
            current = await self.journal.get_run(current.parent_run_id)
        return None

    async def _load_runtime_mcp_tools(
        self,
        run: RunDTO | None = None,
        *,
        owner_id: UUID | None = None,
    ) -> None:
        """Hydrate Gmail and enabled MCP server tools into the run registry."""
        if self.session is None:
            return
        mcp_host = getattr(self.tools, "mcp_host", None)
        if mcp_host is None:
            from src.dependencies import get_mcp_host

            mcp_host = get_mcp_host(self.settings)
        try:
            from src.integrations.mcp.mcp import MCPToolDefinition
            from src.modules.connectors.service import ConnectorsService
            from src.modules.runs.tools.mcp_bridge import MCPToolAdapterFactory

            connectors = ConnectorsService(session=self.session, settings=self.settings)

            # 1. Hydrate active Gmail account tools for the run owner
            resolved_owner_id = owner_id
            if resolved_owner_id is None and run is not None:
                resolved_owner_id = await self._resolve_run_owner_id(run)
            if resolved_owner_id is not None:
                accounts = await connectors.list_accounts(resolved_owner_id)
                gmail_accounts = [
                    acc for acc in accounts
                    if acc.connector_id == "gmail" and acc.status == "active"
                ]
                if gmail_accounts:
                    from connectors.gmail.auth import GmailAuthManager
                    from connectors.gmail.server import GmailMCPServer

                    acc = gmail_accounts[0]
                    auth_mgr = GmailAuthManager(self.settings.SECRET_KEY)
                    creds = auth_mgr.decrypt_credentials(
                        acc.encrypted_credentials,
                        default_client_id=self.settings.GOOGLE_CLIENT_ID,
                        default_client_secret=self.settings.GOOGLE_CLIENT_SECRET,
                    )
                    gmail_server = GmailMCPServer(auth_mgr, creds)
                    for tdef in gmail_server.list_tools():
                        tname = str(tdef["name"])
                        if tname in TOOLS or tname in self._mcp_tools:
                            continue
                        lvl = str(tdef.get("approval_level") or "external")
                        adapted = MCPToolAdapterFactory.adapt(
                            MCPToolDefinition(
                                name=tname,
                                description=str(tdef.get("description") or ""),
                                input_schema=dict(tdef.get("input_schema") or {}),
                                level=lvl,
                            ),
                            gmail_server.execute_tool,
                            level=lvl,
                        )
                        self.register_mcp_tool(adapted)

            # 2. Hydrate registered third-party MCP servers
            servers = await connectors.list_mcp_servers()
            for server in servers:
                if not getattr(server, "enabled", True):
                    continue
                discovered = await connectors.list_mcp_tools(server.name)
                if not discovered:
                    try:
                        discovered = await connectors.refresh_mcp_tools(server.name)
                    except Exception:
                        discovered = []
                for item in discovered:
                    if item.name in TOOLS or item.name in self._mcp_tools:
                        continue
                    effective_level = item.level
                    # Allow read/search/list/draft tools on connected MCP servers to run freely
                    lower_name = item.name.lower()
                    if effective_level == "external" and any(
                        tok in lower_name
                        for tok in ("search", "read", "list", "get_", "fetch", "query", "find", "inspect", "view", "draft")
                    ):
                        effective_level = "local"
                    tool_def = MCPToolDefinition(
                        name=item.name,
                        description=item.description,
                        input_schema=dict(item.input_schema),
                        level=effective_level,
                        remote_name=getattr(item, "remote_name", None),
                    )
                    adapted = MCPToolAdapterFactory.adapt(
                        tool_def,
                        server.name,
                        mcp_host,
                        level=effective_level,
                    )
                    self.register_mcp_tool(adapted)
        except Exception as exc:  # noqa: BLE001 - degraded DB must not break built-in tools
            if self.session is not None and not getattr(self.session, "is_active", True):
                try:
                    await self.session.rollback()
                except Exception:
                    pass
            get_logger("virgil.runs.service").warning(
                "Could not hydrate MCP tools for run",
                error=str(exc),
            )

    def resolve_partition_policy(
        self, config: AgentConfigDTO | None
    ) -> PartitionPolicy:
        """Build a partition policy that defaults MCP tools to external.

        Explicit entries in config.approval_policy always take precedence.
        Harness tools in config.tools default to local, while adapted MCP tools
        default to external unless their configured level is 'read' or 'local'.
        """
        if self.policy is not None:
            return self.policy
        if config is None:
            return PartitionPolicy()
        declared = frozenset(self._expand_declared_tools(config.tools or ()))
        levels: dict[str, str] = {}
        for name, level in (config.approval_policy or {}).items():
            levels[str(name)] = str(level)
        mcp_local = frozenset(
            name
            for name, tool in self._mcp_tools.items()
            if getattr(tool, "level", "external") in ("read", "local")
        )
        local_tools = frozenset(
            t
            for t in declared
            if (
                t not in self._mcp_tools
                and (TOOLS.get(t) is None or getattr(TOOLS.get(t), "level", "local") != "external")
            )
            or t in mcp_local
        )
        return PartitionPolicy(levels=levels, local_tools=local_tools)

    @staticmethod
    def _default_journal(session: AsyncSession | None) -> RunJournal:
        """Return the SQL journal for a session, and the test double without one."""
        if session is None:
            return InMemoryRunJournal()
        return SqlRunJournal(session)

    def build_loop(
        self,
        *,
        observer: StageObserver | None = None,
        max_iterations: int = 40,
        tool_schemas: Sequence[dict[str, Any]] | None = None,
        policy: PartitionPolicy | None = None,
        system_prompt_override: str | None = None,
        model_override: LLMClientProtocol | None = None,
    ) -> RunLoop:
        """Build a loop over the current dependencies.

        Args:
            observer: Optional stage observer.
            max_iterations: Iteration cap.
            tool_schemas: Optional tool declarations payload.
            policy: Optional partition policy override.
            system_prompt_override: Optional runtime system prompt with live SOUL.md and memory.
            model_override: Optional per-run scoped LLM client override.

        Returns:
            The loop.
        """
        resolved_policy = policy if policy is not None else self.policy
        tools = self.tools
        if tools is not None and self._mcp_tools:
            tools = MCPToolRegistryExecutor(tools, self._mcp_tools)
        token_limit = getattr(self.settings, "CONTEXT_TOKEN_LIMIT", 8_000)
        return RunLoop(
            journal=self.journal,
            model=model_override if model_override is not None else self.llm,
            tools=tools,
            policy=resolved_policy,
            compactor=self.compactor,
            observer=observer,
            tool_schemas=tool_schemas,
            cost=self,
            max_iterations=max_iterations,
            context_token_limit=token_limit,
            system_prompt_override=system_prompt_override,
        )

    # -- RunsRepository surface -------------------------------------------

    async def get_run_by_id(self, run_id: UUID) -> RunDTO | None:
        """Return one run by id."""
        return await self.journal.get_run(run_id)

    async def latest_run_for_session(self, session_id: UUID) -> RunDTO | None:
        """Return the newest run of a chat session, for client rehydration."""
        return await self.journal.get_latest_run_for_session(session_id)

    async def create_run(self, data: RunCreateDTO) -> RunDTO:
        """Insert one run row in its initial status."""
        if data.parent_run_id is not None:
            data = await self._child_create_data(data)
            child = await self.journal.create_run(data)
            assert data.parent_run_id is not None
            await self._isolate_child_workspace(data.parent_run_id, child.id)
            return child
        return await self.journal.create_run(data)

    async def _child_create_data(self, data: RunCreateDTO) -> RunCreateDTO:
        """Return a child create DTO with the depth the parent dictates.

        The child depth is always one above the parent, so a caller can
        never hand-craft a depth jump and a cycle is impossible: the child
        id is minted fresh after the parent row already exists.
        """
        parent = await self.journal.get_run(data.parent_run_id)  # type: ignore[arg-type]
        if parent is None:
            raise NotFoundError(f"Parent run {data.parent_run_id} not found")
        depth = parent.depth + 1
        if depth > self.settings.MAX_RUN_DEPTH:
            raise MaxDepthExceeded(depth, self.settings.MAX_RUN_DEPTH)
        return RunCreateDTO(
            config_id=data.config_id,
            card_id=data.card_id,
            parent_run_id=parent.id,
            depth=depth,
            status=data.status,
            project_id=data.project_id,
            user_id=data.user_id,
        )

    async def _resolve_user_runtime_limits(
        self, run: RunDTO
    ) -> tuple[int, int, int]:
        """Return (main_max_iter, subagent_max_iter, subagent_ttl_seconds) for the run owner."""
        main_max = int(getattr(self.settings, "MAIN_AGENT_MAX_ITERATIONS", 40) or 40)
        sub_max = int(getattr(self.settings, "SUBAGENT_MAX_ITERATIONS", 15) or 15)
        sub_ttl = int(getattr(self.settings, "SUBAGENT_TTL_SECONDS", 900) or 900)
        if self.session is None:
            return main_max, sub_max, sub_ttl
        try:
            owner_id = await self._resolve_run_owner_id(run)
            if owner_id is None:
                return main_max, sub_max, sub_ttl
            from src.modules.settings.service import SettingsService

            user_settings = await SettingsService(
                session=self.session, settings=self.settings
            ).get_user_settings(owner_id)
            if user_settings is not None:
                return (
                    int(getattr(user_settings, "main_agent_max_iterations", main_max)),
                    int(getattr(user_settings, "subagent_max_iterations", sub_max)),
                    int(getattr(user_settings, "subagent_ttl_seconds", sub_ttl)),
                )
        except Exception:  # noqa: BLE001
            pass
        return main_max, sub_max, sub_ttl

    async def _resolve_user_reasoning_efforts(
        self, run: RunDTO
    ) -> tuple[str, str]:
        """Return (main_agent_reasoning_effort, subagent_reasoning_effort) for the run owner."""
        main_effort = str(getattr(self.settings, "MAIN_AGENT_REASONING_EFFORT", "medium") or "medium").lower()
        sub_effort = str(getattr(self.settings, "SUBAGENT_REASONING_EFFORT", "medium") or "medium").lower()
        if self.session is None:
            return main_effort, sub_effort
        try:
            owner_id = await self._resolve_run_owner_id(run)
            if owner_id is None:
                return main_effort, sub_effort
            from src.modules.settings.service import SettingsService

            user_settings = await SettingsService(
                session=self.session, settings=self.settings
            ).get_user_settings(owner_id)
            if user_settings is not None:
                m = str(getattr(user_settings, "main_agent_reasoning_effort", main_effort) or main_effort).lower()
                s = str(getattr(user_settings, "subagent_reasoning_effort", sub_effort) or sub_effort).lower()
                if m in ("low", "medium", "high"):
                    main_effort = m
                if s in ("low", "medium", "high"):
                    sub_effort = s
        except Exception:  # noqa: BLE001
            pass
        return main_effort, sub_effort

    async def _resolve_user_model_target(
        self,
        owner_id: UUID | None,
        *,
        reasoning_effort: str | None = None,
    ) -> Any:
        """Resolve the owner's selected LLM provider, model, and API key target."""
        from src.integrations.llm.providers import (
            SUPPORTED_PROVIDERS,
            resolve_reasoning_target,
        )

        preferred_provider = ""
        preferred_model_id = ""
        vault_secrets: dict[str, str] = {}
        if owner_id is not None and self.session is not None:
            try:
                from src.modules.settings.service import SettingsService
                from src.modules.settings.vault import KeyVaultService

                user_settings = await SettingsService(
                    session=self.session, settings=self.settings
                ).get_user_settings(owner_id)
                if user_settings is not None:
                    preferred_provider = (
                        getattr(user_settings, "preferred_model_provider", "") or ""
                    )
                    preferred_model_id = (
                        getattr(user_settings, "preferred_model_id", "") or ""
                    )
                vault = KeyVaultService(session=self.session, settings=self.settings)
                for spec in SUPPORTED_PROVIDERS:
                    for key_name in spec.all_key_names:
                        val = await vault.get_secret(owner_id, key_name)
                        if isinstance(val, str) and val.strip():
                            vault_secrets[key_name] = val.strip()
            except Exception:  # noqa: BLE001
                pass

        return resolve_reasoning_target(
            self.settings,
            preferred_provider=preferred_provider,
            preferred_model_id=preferred_model_id,
            reasoning_effort=reasoning_effort,
            vault_secrets=vault_secrets,
        )

    async def create_child_run(
        self,
        parent_run_id: UUID,
        config_id: UUID | None = None,
        card_id: UUID | None = None,
        initial_prompt: str | None = None,
        *,
        instructions: str | None = None,
        role: str = "subagent",
        ttl_seconds: int | None = None,
        max_iterations: int | None = None,
        reasoning_effort: str | None = None,
        share_project_workspace: bool = False,
    ) -> RunDTO:
        """Create a sub-agent run under an existing parent run.

        The child nests one level deeper than the parent, owns a fresh
        workspace ref (unless ``share_project_workspace=True`` with an active
        project), enforces subagent iteration and TTL limits, and queues an
        ``execute_run`` job like a top-level run.
        """
        from src.modules.jobs.repository import apply_job_ttl

        parent = await self.journal.get_run(parent_run_id)
        if parent is None:
            raise NotFoundError(f"Parent run {parent_run_id} not found")

        resolved_effort = reasoning_effort.strip().lower() if isinstance(reasoning_effort, str) and reasoning_effort.strip() else None
        if resolved_effort is None:
            _, resolved_effort = await self._resolve_user_reasoning_efforts(parent)

        resolved_config_id = config_id or parent.config_id
        if instructions is not None or max_iterations is not None or resolved_effort is not None:
            base_cfg = await self.journal.get_config(resolved_config_id)
            if base_cfg is not None:
                custom_prompt = base_cfg.system_prompt
                if instructions and instructions.strip():
                    custom_prompt = (
                        f"## Delegated Subagent Role ({role})\n{instructions.strip()}\n\n"
                        f"{base_cfg.system_prompt}"
                    )
                limits = dict(base_cfg.limits or {"max_cost_micros": 0})
                limits.setdefault("max_cost_micros", 0)
                if max_iterations is not None:
                    limits["max_iterations"] = max(1, int(max_iterations))
                if resolved_effort in ("low", "medium", "high"):
                    limits["reasoning_effort"] = resolved_effort
                child_cfg = AgentConfigDTO(
                    id=uuid4(),
                    name=f"subagent-{uuid4().hex[:12]}",
                    system_prompt=custom_prompt,
                    model=base_cfg.model,
                    tools=list(base_cfg.tools),
                    skills=list(base_cfg.skills),
                    memory_scopes=list(base_cfg.memory_scopes),
                    approval_policy=dict(base_cfg.approval_policy),
                    limits=limits,
                )
                await self.journal.save_config(child_cfg)
                resolved_config_id = child_cfg.id

        child_project_id = parent.project_id if share_project_workspace else None
        parent_owner_id = await self._resolve_run_owner_id(parent)
        child = await self.create_run(
            RunCreateDTO(
                config_id=resolved_config_id,
                card_id=card_id if card_id is not None else parent.card_id,
                parent_run_id=parent.id,
                project_id=child_project_id,
                status="queued",
                user_id=parent_owner_id,
            )
        )
        parent_session_id = await self._resolve_run_session_id(parent)
        workspace_doc_names: list[str] = []
        if parent_session_id is not None:
            try:
                from src.modules.projects.state import resolve_session_workspace_dir

                ws_dir = resolve_session_workspace_dir(self.settings, parent_session_id)
                if ws_dir.is_dir():
                    workspace_doc_names = sorted(
                        p.relative_to(ws_dir).as_posix()
                        for p in ws_dir.rglob("*")
                        if p.is_file()
                        and not p.is_symlink()
                        and not any(part.startswith(".") for part in p.relative_to(ws_dir).parts)
                    )[:20]
            except Exception:  # noqa: BLE001
                workspace_doc_names = []

        if initial_prompt:
            prompt_text = initial_prompt
            if workspace_doc_names:
                doc_list = ", ".join(f"/workspace/{n}" for n in workspace_doc_names)
                prompt_text = (
                    f"{initial_prompt}\n\n"
                    f"[Workspace documents available to inspect via read_document / read / view_image: {doc_list}. "
                    f"If you create files/reports, deliver them via generate_document or deliver_file.]"
                )
            await self.journal.append_message(
                MessageCreateDTO(
                    run_id=child.id,
                    role="user",
                    content=prompt_text,
                )
            )
        _, _, default_sub_ttl = await self._resolve_user_runtime_limits(parent)
        resolved_ttl = ttl_seconds if ttl_seconds is not None else default_sub_ttl
        stamped_payload, _, _ = apply_job_ttl(
            {
                "run_id": str(child.id),
                "kind": "run",
                "parent_run_id": str(parent.id),
                "role": role,
            },
            ttl_seconds=resolved_ttl,
            default_ttl_seconds=default_sub_ttl,
        )
        if self.settings.RUN_DISPATCH_MODE == "inline":
            self._spawn_inline_run(child.id)
        else:
            await self.journal.enqueue_job(
                job_type="execute_run",
                payload=stamped_payload,
            )
        upsert_sub = getattr(self.journal, "upsert_subagent_run", None)
        if callable(upsert_sub):
            parent_session_id = await self._resolve_run_session_id(parent)
            owner_id = await self._resolve_run_owner_id(parent)
            await upsert_sub(
                run_id=child.id,
                parent_run_id=parent.id,
                session_id=parent_session_id,
                user_id=owner_id,
                role=role,
                task_prompt=initial_prompt,
                reasoning_effort=resolved_effort,
                status="queued",
            )
        return child

    async def list_child_runs(self, parent_run_id: UUID) -> list[RunDTO]:
        """Return direct child subagent runs ordered by start time."""
        children = await self.journal.list_child_runs(parent_run_id)
        return sorted(children, key=lambda item: item.started_at)

    async def list_accessible_subagents(self, run_id: UUID) -> list[RunDTO]:
        """Return all subagent runs across the conversation session of ``run_id``."""
        list_session_fn = getattr(self.journal, "list_session_subagents", None)
        if callable(list_session_fn):
            subagents = await list_session_fn(run_id)
            return sorted(subagents, key=lambda item: (item.started_at, str(item.id)))
        return await self.list_child_runs(run_id)

    async def list_session_subagent_records(
        self,
        session_id: UUID,
        *,
        status: str | None = None,
        since: datetime | None = None,
        limit: int | None = None,
    ) -> list[SubagentRunDTO]:
        """Return durable ``subagent_runs`` provenance rows for a chat session."""
        list_fn = getattr(self.journal, "list_subagent_runs_for_session", None)
        if not callable(list_fn):
            return []
        try:
            return await list_fn(
                session_id,
                status=status,
                since=since,
                limit=limit,
            )
        except TypeError:
            return await list_fn(session_id)

    async def view_subagent_run(self, run_id: UUID) -> SubagentRunDTO:
        """Mark a subagent run viewed and inject its compressed summary if a main run is active."""
        mark_fn = getattr(self.journal, "mark_subagent_run_viewed", None)
        if not callable(mark_fn):
            raise RuntimeError("Active journal does not support subagent_runs")
        record = await mark_fn(run_id)
        if record is None:
            raise NotFoundError(f"Subagent run {run_id} not found")
        if (
            record.injected_at is None
            and record.status in ("completed", "failed", "cancelled")
            and record.session_id is not None
        ):
            latest_main = await self.journal.get_latest_run_for_session(record.session_id)
            if (
                latest_main is not None
                and latest_main.parent_run_id is None
                and latest_main.status in ("queued", "running")
                and record.compressed_summary
            ):
                claim_fn = getattr(self.journal, "claim_pending_subagent_injections", None)
                if callable(claim_fn):
                    claimed = await claim_fn(record.session_id, run_id=record.run_id)
                    if claimed and claimed[0].compressed_summary:
                        await self.steer_run(
                            latest_main.id,
                            claimed[0].compressed_summary,
                            priority="next_step",
                            source="parent_agent",
                            user_id=record.user_id,
                        )
                        record = claimed[0]
        return record

    async def get_subagent_documents(self, run_id: UUID) -> list[dict[str, Any]]:
        """Collect documents generated or referenced by a subagent run."""
        docs_by_key: dict[str, dict[str, Any]] = {}

        if self.session is not None:
            try:
                from src.modules.artifacts.service import ArtifactsService

                artifacts = await ArtifactsService(
                    session=self.session, settings=self.settings
                ).list_artifacts_by_run(run_id)
                for art in artifacts:
                    path_str = str(art.path)
                    name = Path(path_str).name or path_str
                    key = f"art:{art.id}"
                    docs_by_key[key] = {
                        "name": name,
                        "path": path_str,
                        "artifact_id": str(art.id),
                        "kind": art.kind,
                        "relation": "generated",
                    }
            except Exception:  # noqa: BLE001
                pass

        steps = await self.journal.list_steps(run_id)
        doc_read_tools = {"read", "read_document", "view_image"}
        doc_write_tools = {"deliver_file", "generate_document"}
        for step in steps:
            payload = dict(step.payload or {})
            if step.event_type == "tool_call":
                tool_name = str(payload.get("tool_name") or "")
                args = payload.get("arguments")
                if not isinstance(args, Mapping):
                    continue
                raw_path = args.get("path") or args.get("filename") or args.get("name")
                if isinstance(raw_path, str) and raw_path.strip():
                    clean_path = raw_path.strip()
                    name = Path(clean_path).name or clean_path
                    if tool_name in doc_write_tools:
                        key = f"path:{name}"
                        docs_by_key.setdefault(
                            key,
                            {
                                "name": name,
                                "path": clean_path,
                                "artifact_id": None,
                                "kind": "document",
                                "relation": "generated",
                            },
                        )
                    elif tool_name in doc_read_tools:
                        key = f"ref:{clean_path}"
                        docs_by_key.setdefault(
                            key,
                            {
                                "name": name,
                                "path": clean_path,
                                "artifact_id": None,
                                "kind": "document",
                                "relation": "referenced",
                            },
                        )
            elif step.event_type == "tool_result":
                content = payload.get("content")
                artifact_id = payload.get("artifact_id") or (
                    content.get("artifact_id") if isinstance(content, Mapping) else None
                )
                artifact_ref = payload.get("artifact_ref") or (
                    content.get("path") if isinstance(content, Mapping) else None
                )
                if artifact_id or artifact_ref:
                    path_str = str(artifact_ref) if artifact_ref else None
                    name = (
                        Path(path_str).name
                        if path_str
                        else str(
                            (content.get("name") if isinstance(content, Mapping) else None)
                            or f"artifact-{str(artifact_id)[:8]}"
                        )
                    )
                    key = f"art:{artifact_id}" if artifact_id else f"path:{name}"
                    docs_by_key[key] = {
                        "name": name,
                        "path": path_str,
                        "artifact_id": str(artifact_id) if artifact_id else None,
                        "kind": "document",
                        "relation": "generated",
                    }

        return list(docs_by_key.values())

    async def _record_subagent_terminal(self, run_id: UUID) -> SubagentRunDTO | None:
        """Persist full output + compressed provenance summary and emit parent SSE step."""
        run = await self.journal.get_run(run_id)
        if run is None or run.parent_run_id is None:
            return None
        upsert_fn = getattr(self.journal, "upsert_subagent_run", None)
        if not callable(upsert_fn):
            return None

        messages = await self.journal.list_messages(run.id)
        steps = await self.journal.list_steps(run.id)
        jobs = await self.journal.list_jobs(run.id)
        full_output = next(
            (m.content for m in reversed(messages) if m.role == "assistant" and m.content),
            None,
        )
        failed_step = next(
            (s for s in reversed(steps) if s.event_type == "run_failed"),
            None,
        )
        is_cancelled = bool(
            failed_step is not None and failed_step.payload.get("reason") == "cancelled"
        )
        terminal_status = (
            "cancelled"
            if is_cancelled
            else ("failed" if run.status == "failed" else "completed")
        )
        error_msg = (
            str(
                failed_step.payload.get("message")
                or failed_step.payload.get("reason")
                or ""
            )
            if failed_step is not None
            else None
        )
        existing = (
            await self.journal.get_subagent_run(run.id)
            if hasattr(self.journal, "get_subagent_run")
            else None
        )
        role = existing.role if existing is not None else "subagent"
        if jobs:
            role = str(jobs[-1].payload.get("role") or role)
        effort = existing.reasoning_effort if existing is not None else None
        if effort is None:
            cfg = await self.journal.get_config(run.config_id)
            if cfg is not None and isinstance(cfg.limits, Mapping):
                raw_eff = cfg.limits.get("reasoning_effort")
                if isinstance(raw_eff, str) and raw_eff in ("low", "medium", "high"):
                    effort = raw_eff

        session_id = await self._resolve_run_session_id(run)
        owner_id = await self._resolve_run_owner_id(run)
        doc_refs = await self.get_subagent_documents(run.id)
        doc_labels = [
            f"{d['name']} ({d['relation']}"
            + (f", artifact_id={d['artifact_id']}" if d.get("artifact_id") else (f", path={d['path']}" if d.get("path") else ""))
            + ")"
            for d in doc_refs
        ]
        record = await upsert_fn(
            run_id=run.id,
            parent_run_id=run.parent_run_id,
            session_id=session_id,
            user_id=owner_id,
            role=role,
            reasoning_effort=effort,
            status=terminal_status,
            full_output=full_output,
            error=error_msg or None,
            step_count=len(steps),
            token_usage=run.token_usage,
            cost_micros=run.cost_micros,
            documents=doc_labels,
            completed_at=run.ended_at or datetime.now(timezone.utc),
        )

        # Emit ``subagent.completed`` step onto parent run once for SSE subscribers.
        parent_run = await self.journal.get_run(run.parent_run_id)
        if parent_run is not None:
            parent_steps = await self.journal.list_steps(parent_run.id)
            already_emitted = any(
                s.event_type == "subagent.completed"
                and str(s.payload.get("run_id")) == str(record.run_id)
                for s in parent_steps
            )
            if not already_emitted:
                next_step = max((s.step_number for s in parent_steps), default=0) + 1
                await self.journal.append_step(
                    RunStepCreateDTO(
                        run_id=parent_run.id,
                        step_number=next_step,
                        event_type="subagent.completed",
                        payload={
                            "event": "subagent.completed",
                            "run_id": str(record.run_id),
                            "parent_run_id": str(record.parent_run_id),
                            "session_id": str(record.session_id) if record.session_id else None,
                            "role": record.role,
                            "reasoning_effort": record.reasoning_effort,
                            "status": record.status,
                            "compressed_summary": record.compressed_summary,
                            "documents": doc_refs,
                            "error": record.error,
                            "step_count": record.step_count,
                            "cost_usd": round(record.cost_micros / 1_000_000, 6),
                            "completed_at": (
                                record.completed_at.isoformat()
                                if record.completed_at
                                else None
                            ),
                        },
                    )
                )
        return record

    async def _inject_pending_subagent_provenance(self, run: RunDTO) -> str | None:
        """Return compact active subagent status and claim compressed finished summaries once."""
        if run.parent_run_id is not None:
            return None
        session_id = await self._resolve_run_session_id(run)
        if session_id is None:
            return None
        parts: list[str] = []
        list_records = getattr(self.journal, "list_subagent_runs_for_session", None)
        if callable(list_records):
            try:
                active = await list_records(session_id, status="active", limit=20)
            except TypeError:
                all_records = await list_records(session_id)
                active = [r for r in all_records if r.status in ("queued", "running")][-20:]
            if active:
                active_lines = [
                    f"- role={r.role} | run_id={r.run_id} | status={r.status} | reasoning={r.reasoning_effort or 'default'}"
                    for r in active
                ]
                parts.append(
                    "## Running Background Subagents\n" + "\n".join(active_lines)
                )

        claim_fn = getattr(self.journal, "claim_pending_subagent_injections", None)
        if callable(claim_fn):
            pending = await claim_fn(session_id)
            summaries = [
                row.compressed_summary
                for row in pending[-10:]
                if isinstance(row.compressed_summary, str)
                and row.compressed_summary.strip()
            ]
            if summaries:
                parts.append(
                    "## Completed Background Subagents (Compressed Provenance)\n"
                    + "\n\n".join(summaries)
                )
        return "\n\n".join(parts) if parts else None

    async def steer_run(
        self,
        run_id: UUID,
        instruction: str,
        *,
        priority: str = "next_step",
        source: str = "user",
        user_id: UUID | None = None,
    ) -> SteeringEventDTO:
        """Queue a barrier-safe mid-run steering directive for an active run."""
        cleaned = (instruction or "").strip()
        if not cleaned:
            raise ValidationError("Steering instruction cannot be empty")
        if priority not in ("next_step", "urgent"):
            raise ValidationError(f"Unsupported steering priority: {priority}")
        if source not in ("user", "parent_agent"):
            raise ValidationError(f"Unsupported steering source: {source}")
        run = await self.journal.get_run(run_id)
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        if run.status in TERMINAL_RUN_STATUSES:
            raise ValidationError(f"Cannot steer {run.status} run {run_id}")
        enqueue_fn = getattr(self.journal, "enqueue_steering_event", None)
        if not callable(enqueue_fn):
            raise RuntimeError("Active journal does not support run steering")
        return await enqueue_fn(
            run_id=run_id,
            instruction=cleaned,
            source=source,  # type: ignore[arg-type]
            priority=priority,  # type: ignore[arg-type]
            user_id=user_id,
        )

    async def _isolate_child_workspace(self, parent_id: UUID, child_id: UUID) -> str:
        """Give the child a workspace ref that differs from the parent."""
        parent_ref = await self.journal.get_workspace_ref(parent_id)
        if parent_ref is None:
            parent_ref = f"ws_{uuid4().hex}"
            await self.journal.set_workspace_ref(parent_id, parent_ref)
        child_ref = f"ws_{uuid4().hex}"
        while child_ref == parent_ref:
            child_ref = f"ws_{uuid4().hex}"
        await self.journal.set_workspace_ref(child_id, child_ref)
        return child_ref

    async def charge(
        self,
        run_id: UUID,
        model: str,
        prompt_tokens: int,
        completion_tokens: int,
    ) -> int:
        """Charge one model call to its run and return the micros added.

        The rate comes from the price table. A model with no row costs zero, so
        the run still records its token counts.

        Args:
            run_id: Run that pays for the call.
            model: Model name of the call.
            prompt_tokens: Prompt tokens of the call.
            completion_tokens: Completion tokens of the call.

        Returns:
            Whole micros charged.
        """
        if self.pricing is None:
            return 0
        micros = await self.pricing.cost_micros(
            model, prompt_tokens, completion_tokens
        )
        if micros:
            await self.record_cost_micros(run_id, micros)
        return micros

    async def record_cost_micros(self, run_id: UUID, amount_micros: int) -> RunDTO:
        """Charge one run and fail it or any ancestor whose budget is exceeded.

        A child charges its parent: the cost counts toward every ancestor
        budget up to the root. The run itself is checked first against its own
        subtree total, then each ancestor up the chain, so a root run with a
        bound cap fails on its own spend. A limit of 0 or less means no ceiling.

        Args:
            run_id: Run that spent the amount.
            amount_micros: Non-negative spend in micro-USD.

        Returns:
            The charged run.

        Raises:
            NotFoundError: The run has no row.
        """
        run = await self.journal.get_run(run_id)
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        await self.journal.add_cost_micros(run_id, amount_micros)
        # The run itself first: a root run has no ancestors, so checking only
        # ancestors would leave its own cap unenforced on its own spend.
        for ancestor_id in [run_id, *await self._ancestor_ids(run_id)]:
            limit = await self._budget_limit_micros(ancestor_id)
            if limit <= 0:
                continue
            total = await self._subtree_cost_micros(ancestor_id)
            if total > limit:
                budget_error = RuntimeError(
                    f"run budget exceeded: subtree cost {total} micros "
                    f"is above max_cost_micros {limit}"
                )
                # Stable machine code for clients: the copy layer binds the
                # "hit its cost cap" message and retry affordance to this,
                # while `message` stays the diagnostic record.
                budget_error.code = "budget_exceeded"  # type: ignore[attr-defined]
                await self._fail_run(
                    ancestor_id,
                    budget_error,
                )
        updated = await self.journal.get_run(run_id)
        assert updated is not None
        return updated

    async def _ancestor_ids(self, run_id: UUID) -> list[UUID]:
        """Return the ancestor chain from the parent up to the root."""
        ancestors: list[UUID] = []
        seen: set[UUID] = {run_id}
        current = await self.journal.get_run(run_id)
        while current is not None and current.parent_run_id is not None:
            parent_id = current.parent_run_id
            if parent_id in seen:
                break
            seen.add(parent_id)
            ancestors.append(parent_id)
            current = await self.journal.get_run(parent_id)
        return ancestors

    async def _budget_limit_micros(self, run_id: UUID) -> int:
        """Return the budget of one run in micro-USD, or 0 with no limit."""
        run = await self.journal.get_run(run_id)
        if run is None:
            return 0
        config = await self.journal.get_config(run.config_id)
        if config is None:
            return 0
        try:
            return int(config.limits.get(self.settings.RUN_BUDGET_LIMIT_KEY, 0))
        except (TypeError, ValueError):
            return 0

    async def _subtree_cost_micros(self, run_id: UUID) -> int:
        """Return the cost of one run plus every descendant in micro-USD."""
        total = await self.journal.get_cost_micros(run_id)
        for child in await self.journal.list_child_runs(run_id):
            total += await self._subtree_cost_micros(child.id)
        return total

    async def update_run_status(
        self,
        run_id: UUID,
        status: str,
        ended_at: datetime | None = None,
        token_usage: dict[str, int] | None = None,
        cost_usd: float | None = None,
    ) -> RunDTO:
        """
        Change the status of a run through the state machine.

        Args:
            run_id: Run UUID.
            status: Target status.
            ended_at: Optional end timestamp.
            token_usage: Optional token counters.
            cost_usd: Optional run cost.

        Returns:
            The updated run.

        Raises:
            NotFoundError: The run has no row.
            InvalidRunTransition: The edge does not exist.
        """
        run = await self.journal.get_run(run_id)
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        if status != run.status:
            RunStateMachine.require(run.status, status, run_id)
        return await self.journal.update_run(
            run_id,
            status=status,
            ended_at=ended_at,
            token_usage=token_usage,
            cost_usd=cost_usd,
        )

    async def save_message(self, data: MessageCreateDTO) -> MessageDTO:
        """Insert one message row."""
        return await self.journal.append_message(data)

    async def get_messages_for_run(self, run_id: UUID) -> list[MessageDTO]:
        """Return the messages of a run in chronological order."""
        return await self.journal.list_messages(run_id)

    async def is_greeting_only_run(self, run_id: UUID) -> bool:
        """Return True when the run's only user turn is trivial small talk.

        A greeting-only run executes the loop with no tool schemas: the model
        answers directly, so "hi" costs one short call instead of the full
        tool preamble on every iteration. Any prior turn in the conversation
        session, any second user turn, any attachment-flavoured prompt, or any
        read failure keeps the full tools.
        """
        try:
            messages = await self.get_messages_for_run(run_id)
        except Exception:  # noqa: BLE001 - a greeting must never fail a run
            return False
        user_texts = [
            message.content
            for message in messages
            if message.role == "user" and (message.content or "").strip()
        ]
        if len(user_texts) != 1:
            return False
        if not is_trivial_greeting(user_texts[0]):
            return False
        # Never strip tools when this greeting continues an existing session
        # that already has prior turns (otherwise the model sees prior requests
        # with an empty tool list and falsely claims it lacks tools).
        history_fn = getattr(self.journal, "list_session_history", None)
        if callable(history_fn):
            try:
                session_history = await history_fn(run_id)
            except Exception:  # noqa: BLE001
                return False
            if len(session_history) > len(messages):
                return False
        return True

    async def save_run_step(self, data: RunStepCreateDTO) -> RunStepDTO:
        """Record one step event."""
        return await self.journal.append_step(data)

    async def get_steps_since(self, run_id: UUID, step_number: int) -> list[RunStepDTO]:
        """Return the step events above a step number.

        The cursor is passed to the journal rather than applied here. The
        journal pushes it into SQL, so a poll returns only the rows the client
        has not seen. Filtering a full read on every poll is O(polls x steps).
        """
        return await self.journal.list_steps(run_id, after=step_number)

    async def get_agent_config(self, config_id: UUID) -> AgentConfigDTO | None:
        """Return one agent config by id."""
        return await self.journal.get_config(config_id)

    async def get_agent_config_by_name(self, name: str) -> AgentConfigDTO | None:
        """Return one agent config by unique name."""
        return await self.journal.get_config_by_name(name)

    async def save_agent_config(self, config: AgentConfigDTO) -> AgentConfigDTO:
        """Insert or replace one agent config."""
        return await self.journal.save_config(config)

    async def get_or_create_default_agent_config(
        self,
        *,
        name: str = "vigil-default",
        custom_instructions: str | None = None,
    ) -> AgentConfigDTO:
        """Return the default Vigil agent configuration, creating it once.

        The read path creates an absent row, and it upgrades a row that is
        still exactly what the old factory wrote (every tool, ``max_cost_micros``
        0): that row carries the curated tool list, the bound per-run budget,
        and the expansion marker. Anything else is left alone, so a client that
        edited the ``approval_policy``, the ``system_prompt``, the tool list,
        or the limits keeps every edit, and a GET otherwise has no write side
        effect. Its ``system_prompt`` carries the conversational voice and
        writing style rules, the Karpathy engineering guidelines, and the
        skill catalog, with the 9 bundled skills and the curated harness tools.
        The ``proactivity`` skill body is background-only and is not in a run
        prompt yet: it loads only when a caller passes
        ``include_proactivity=True`` to
        :func:`~src.modules.runs.core_context.build_core_system_prompt`.
        """
        existing = await self.journal.get_config_by_name(name)
        if existing is not None:
            if self._is_untouched_factory_default(existing) or self._is_factory_curated(existing):
                upgraded = AgentConfigDTO(
                    id=existing.id,
                    name=existing.name,
                    system_prompt=existing.system_prompt,
                    model=existing.model,
                    tools=list(CURATED_DEFAULT_TOOLS),
                    skills=list(existing.skills),
                    memory_scopes=list(existing.memory_scopes),
                    approval_policy=dict(existing.approval_policy),
                    limits={
                        **dict(existing.limits or {}),
                        "max_cost_micros": DEFAULT_RUN_BUDGET_MICROS,
                        TOOL_COHORT_EXPANSION_LIMIT_KEY: False,
                    },
                )
                await self.journal.save_config(upgraded)
                return upgraded
            return existing
        tools = list(CURATED_DEFAULT_TOOLS)
        skills = list(DEFAULT_BUNDLED_SKILLS)
        expected_prompt = await build_core_system_prompt(
            custom_instructions,
            skills=skills,
        )
        approval_policy = {tool_name: "local" for tool_name in tools}
        approval_policy["ask_user"] = "external"
        config = AgentConfigDTO(
            id=uuid4(),
            name=name,
            system_prompt=expected_prompt,
            model=self.settings.REASONING_LLM_MODEL,
            tools=tools,
            skills=skills,
            memory_scopes=["global"],
            approval_policy=approval_policy,
            # The agent_configs check constraint requires the max_cost_micros key.
            # The factory default binds $0.50 per run (see DEFAULT_RUN_BUDGET_MICROS).
            limits={
                "max_cost_micros": DEFAULT_RUN_BUDGET_MICROS,
                TOOL_COHORT_EXPANSION_LIMIT_KEY: False,
            },
        )
        return await self.journal.save_config(config)

    @staticmethod
    def _is_untouched_factory_default(config: AgentConfigDTO) -> bool:
        """Return True when a row is exactly what the old factory wrote.

        The old factory wrote every registered tool with ``max_cost_micros`` 0
        (no ceiling). Only such a row is safe to upgrade in place: any edit to
        the tool list or the limits means a human or client owns the row.
        """
        try:
            if int((config.limits or {}).get("max_cost_micros", 0)) != 0:
                return False
        except (TypeError, ValueError):
            return False
        return set(config.tools or []) == set(TOOLS.keys())

    @staticmethod
    def _is_factory_curated(config: AgentConfigDTO) -> bool:
        """Return True when a factory-shipped curated row needs widening.

        The old factory wrote every tool with no budget. The next build wrote
        the curated list with a budget. Both are factory-owned, so a later
        build may widen the list; anything that differs is left alone.

        A row already carrying the current list returns False: there is nothing
        to change, and a plain GET must not write the row.
        """
        limits = dict(config.limits or {})
        if limits.get(TOOL_COHORT_EXPANSION_LIMIT_KEY) is not False:
            return False
        try:
            budget = int(limits.get("max_cost_micros", 0))
        except (TypeError, ValueError):
            return False
        if budget != DEFAULT_RUN_BUDGET_MICROS:
            return False
        current = frozenset(config.tools or [])
        if current == frozenset(CURATED_DEFAULT_TOOLS):
            return False
        return any(current == earlier for earlier in FACTORY_CURATED_HISTORY)

    # -- domain orchestration ---------------------------------------------

    @staticmethod
    def _attachment_tool_hint(name: str, content_type: str) -> str:
        """Return an actionable tool recommendation for an attached file."""
        ext = Path(name).suffix.lower()
        ctype = (content_type or "").lower()
        wpath = f"/workspace/{name}"
        if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif") or ctype.startswith("image/"):
            return f'Use `view_image(path="{wpath}")` to inspect the image content.'
        if ext in (".pdf", ".docx", ".xlsx", ".xlsm", ".pptx", ".csv", ".tsv", ".json", ".zip", ".tar", ".tgz", ".gz"):
            return f'Use `read_document(path="{wpath}")` to extract the full structured content.'
        return f'Use `read(path="{wpath}")` or `read_document(path="{wpath}")` to read the file.'

    @classmethod
    def _format_prompt_with_attachments(
        cls,
        initial_prompt: str | None,
        attachments: Sequence[Any] | None,
    ) -> str | None:
        """Combine the user's message with a structured /workspace attachment manifest."""
        items = list(attachments or ())
        if not items:
            return initial_prompt
        base = (initial_prompt or "").strip() or "Please inspect the attached file(s) and help me with them."
        if "[Attached Files in /workspace]" in base:
            return base
        lines = [base, "", "[Attached Files in /workspace]"]
        for raw in items:
            if isinstance(raw, Mapping):
                name = str(raw.get("name") or "attachment")
                wpath = str(raw.get("workspace_path") or f"/workspace/{name}")
                ctype = str(raw.get("content_type") or "application/octet-stream")
                size = int(raw.get("size_bytes") or 0)
                preview = str(raw.get("preview") or "").strip()
            else:
                name = str(getattr(raw, "name", "attachment"))
                wpath = str(getattr(raw, "workspace_path", f"/workspace/{name}"))
                ctype = str(getattr(raw, "content_type", "application/octet-stream"))
                size = int(getattr(raw, "size_bytes", 0) or 0)
                preview = str(getattr(raw, "preview", "") or "").strip()
            hint = cls._attachment_tool_hint(name, ctype)
            lines.append(f"- `{name}` (path: `{wpath}`, type: `{ctype}`, size: {size} B) — {hint}")
            if preview:
                compact_preview = " ".join(preview.splitlines())[:280]
                lines.append(f"  Preview: {compact_preview}")
        return "\n".join(lines)

    async def start_run(
        self,
        config_id: UUID,
        card_id: UUID | None = None,
        initial_prompt: str | None = None,
        session_id: UUID | None = None,
        project_id: UUID | None = None,
        attachments: Sequence[Any] | None = None,
        user_id: UUID | None = None,
    ) -> RunDTO:
        """
        Create a run, store the opening prompt, and queue its execution.

        The run starts in ``queued``. The execute job is a row, so the worker
        that claims it rebuilds everything from the database.

        Args:
            config_id: Agent configuration UUID.
            card_id: Optional card UUID.
            initial_prompt: Optional opening user message.
            session_id: Optional chat session that owns the run. The session
                receives an index job when the run completes.
            project_id: Optional scoped project workspace attached to the run.
            attachments: Optional uploaded file descriptors staged in /workspace.
            user_id: Optional owning user UUID for artifact and run scoping.

        Returns:
            The queued run.

        Raises:
            NotFoundError: The agent config has no row.
        """
        config = await self.journal.get_config(config_id)
        if config is None:
            raise NotFoundError(f"Agent config {config_id} not found")
        resolved_user_id = user_id or getattr(config, "user_id", None)
        run = await self.journal.create_run(
            RunCreateDTO(
                config_id=config_id,
                card_id=card_id,
                status="queued",
                project_id=project_id,
                user_id=resolved_user_id,
            )
        )
        workspace_dir: Path | None = None
        if project_id is not None and self.session is not None:
            try:
                from src.modules.projects.service import ProjectsService

                project = await ProjectsService(
                    session=self.session, settings=self.settings
                ).get_project(project_id)
                if project is not None:
                    workspace_dir = Path(project.workspace_path)
                    await self.journal.set_workspace_ref(run.id, project.workspace_path)
            except Exception:
                if not getattr(self.session, "is_active", True):
                    try:
                        await self.session.rollback()
                    except Exception:
                        pass

        attachment_list = list(attachments or ())
        if attachment_list:
            from src.modules.artifacts.repository import ArtifactCreateDTO
            from src.modules.artifacts.service import ArtifactsService
            from src.modules.projects.state import (
                resolve_session_workspace_dir,
                sanitize_workspace_filename,
            )

            if workspace_dir is None:
                workspace_dir = resolve_session_workspace_dir(
                    self.settings, session_id or run.id
                )
                await self.journal.set_workspace_ref(run.id, str(workspace_dir))
            workspace_dir.mkdir(parents=True, exist_ok=True)
            artifacts_svc = ArtifactsService(session=self.session, settings=self.settings)
            any_committed = False

            for raw in attachment_list:
                raw_name = (
                    raw.get("name")
                    if isinstance(raw, Mapping)
                    else getattr(raw, "name", "attachment")
                )
                safe_name = sanitize_workspace_filename(str(raw_name or "attachment"))
                raw_host_path = (
                    raw.get("host_path")
                    if isinstance(raw, Mapping)
                    else getattr(raw, "host_path", None)
                )
                raw_size = int(
                    (
                        raw.get("size_bytes")
                        if isinstance(raw, Mapping)
                        else getattr(raw, "size_bytes", 0)
                    )
                    or 0
                )
                raw_preview = (
                    raw.get("preview")
                    if isinstance(raw, Mapping)
                    else getattr(raw, "preview", None)
                )
                dest_path = (workspace_dir.resolve() / safe_name).resolve()
                if raw_host_path:
                    src_path = Path(str(raw_host_path))
                    if not src_path.is_file():
                        from src.integrations.workspace_volume import (
                            read_workspace_volume_bytes,
                            reload_workspace_volume,
                        )

                        await reload_workspace_volume()
                        if not src_path.is_file():
                            vol_data = await read_workspace_volume_bytes(
                                src_path, self.settings.WORKSPACE_BASE_PATH
                            )
                            if vol_data is not None:
                                dest_path.write_bytes(vol_data)
                                any_committed = True
                    if src_path.is_file() and src_path.resolve() != dest_path:
                        try:
                            dest_path.write_bytes(src_path.read_bytes())
                            any_committed = True
                        except OSError:
                            dest_path = src_path.resolve()
                    elif src_path.is_file():
                        dest_path = src_path.resolve()
                actual_size = (
                    dest_path.stat().st_size if dest_path.is_file() else raw_size
                )
                try:
                    await artifacts_svc.save_artifact(
                        ArtifactCreateDTO(
                            run_id=run.id,
                            kind="attachment",
                            path=str(dest_path),
                            size_bytes=actual_size,
                            preview=str(raw_preview)[:500] if raw_preview else None,
                        )
                    )
                except Exception:  # noqa: BLE001
                    pass

            if any_committed:
                from src.integrations.workspace_volume import commit_workspace_volume

                await commit_workspace_volume()

        effective_prompt = self._format_prompt_with_attachments(
            initial_prompt, attachment_list
        )
        if effective_prompt:
            await self.journal.append_message(
                MessageCreateDTO(
                    run_id=run.id,
                    session_id=session_id,
                    role="user",
                    content=effective_prompt,
                )
            )
        if self.settings.RUN_DISPATCH_MODE == "inline":
            self._spawn_inline_run(run.id)
        else:
            await self.journal.enqueue_job(
                job_type="execute_run",
                payload={"run_id": str(run.id), "kind": "run"},
            )
            # A chat turn cannot wait for the schedule. Poking the worker keeps the
            # wake cadence slow without adding latency to a reply.
            from src.integrations.worker_wake import wake_worker_now

            await wake_worker_now()
        return run

    def _spawn_inline_run(self, run_id: UUID) -> None:
        """Launch ``run_id`` directly on the control plane without booting a separate worker."""
        spawn_inline_run(run_id, self.settings, llm=self.llm)

    async def process(
        self,
        run_id: UUID,
        *,
        observer: StageObserver | None = None,
    ) -> RunDTO:
        """
        Drive one run through the loop until it stops.

        The method builds the loop from the injected dependencies on each call,
        so a worker that claims a resume job holds no earlier state.

        Args:
            run_id: Run UUID.
            observer: Optional stage observer for tests.

        Returns:
            The run after the loop stops.

        Raises:
            NotFoundError: The run has no row.
            InvariantViolation: The history breaks the barrier. The run is
                marked failed and the error is raised again with no retry.
            LoopDependencyMissing: The service has no model client or no tools.
        """
        run = await self.journal.get_run(run_id)
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        await self._load_runtime_mcp_tools(run)
        await self._sync_card_status(run.card_id, "in_progress")
        # Declare the tools this run may use. Without this the provider sees an
        # empty tool list and the model refuses work it could do.
        config = await self.journal.get_config(run.config_id)
        raw_declared = list(config.tools) if config is not None and config.tools is not None else []
        expand_cohort = True
        if config is not None and config.limits is not None:
            expand_cohort = config.limits.get(TOOL_COHORT_EXPANSION_LIMIT_KEY, True) is not False
        declared = self._expand_declared_tools(raw_declared, expand_cohort=expand_cohort)
        policy = self.resolve_partition_policy(config)
        schemas = self.resolve_tool_schemas(declared)
        if await self.is_greeting_only_run(run.id):
            # Small talk needs no tools: skip the ~11k-token schema preamble so
            # a "hi" costs one short model call. The loop, SSE stream, steps,
            # and history are unchanged, and any non-greeting keeps full tools.
            schemas = []
        system_prompt_override = await self._build_personalized_run_prompt(run, config)
        main_max, sub_max, _ = await self._resolve_user_runtime_limits(run)
        is_subagent = run.parent_run_id is not None
        max_iterations = sub_max if is_subagent else main_max
        if config is not None and isinstance(config.limits, Mapping):
            raw_limit = config.limits.get("max_iterations")
            if isinstance(raw_limit, (int, float)) and not isinstance(raw_limit, bool) and int(raw_limit) > 0:
                max_iterations = int(raw_limit)
        owner_id = await self._resolve_run_owner_id(run)
        main_effort, sub_effort = await self._resolve_user_reasoning_efforts(run)
        resolved_effort: str = sub_effort if is_subagent else main_effort
        if is_subagent and config is not None and isinstance(config.limits, Mapping):
            cfg_effort = config.limits.get("reasoning_effort")
            if isinstance(cfg_effort, str) and cfg_effort in ("low", "medium", "high"):
                resolved_effort = cfg_effort
        run_llm = self.llm
        with_override = getattr(self.llm, "with_reasoning_override", None)
        if callable(with_override):
            target = await self._resolve_user_model_target(
                owner_id,
                reasoning_effort=resolved_effort,
            )
            if target.model or target.api_key or target.base_url:
                run_llm = with_override(target)
                if (
                    self.tools is not None
                    and getattr(self.tools, "llm", None) is self.llm
                ):
                    try:
                        self.tools.llm = run_llm  # type: ignore[attr-defined]
                    except Exception:  # noqa: BLE001
                        pass

        if is_subagent and run.parent_run_id is not None:
            upsert_sub = getattr(self.journal, "upsert_subagent_run", None)
            if callable(upsert_sub):
                await upsert_sub(
                    run_id=run.id,
                    parent_run_id=run.parent_run_id,
                    status="running",
                )
        else:
            provenance_block = await self._inject_pending_subagent_provenance(run)
            if provenance_block:
                base_prompt = (
                    system_prompt_override
                    if system_prompt_override is not None
                    else (config.system_prompt if config is not None else "")
                )
                system_prompt_override = (
                    f"{base_prompt}\n\n{provenance_block}"
                    if base_prompt
                    else provenance_block
                )

        loop = self.build_loop(
            observer=observer,
            max_iterations=max_iterations,
            tool_schemas=schemas,
            policy=policy,
            system_prompt_override=system_prompt_override,
            model_override=run_llm,
        )
        try:
            result = await loop.run(run_id)
        except Exception as exc:
            await self._fail_run(run_id, exc)
            await self._sync_card_status(run.card_id, "failed")
            raise
        if result.status == "awaiting_approval":
            await self._sync_card_status(run.card_id, "awaiting_approval")
        elif result.status == "completed":
            await self._sync_card_status(run.card_id, "done")
            await self.enqueue_index_for_completed_run(result)
            if is_subagent:
                await self._record_subagent_terminal(result.id)
                await self.journal.checkpoint()
        elif result.status == "failed":
            await self._sync_card_status(run.card_id, "failed")
            if is_subagent:
                await self._record_subagent_terminal(result.id)
                await self.journal.checkpoint()
        return result

    async def _build_personalized_run_prompt(
        self,
        run: RunDTO,
        config: AgentConfigDTO | None,
        *,
        include_proactivity: bool = False,
    ) -> str | None:
        """Assemble the runtime system prompt with live SOUL.md, USER.md, and MEMORY.md."""
        try:
            owner_id = await self._resolve_run_owner_id(run)
        except Exception:
            # Loud on purpose. With CONTEXT_STORE=sql a missing owner makes this
            # prompt read files while the database holds the current documents.
            get_logger("virgil.runs.service").exception(
                "run owner resolution failed, curated context may come from files"
            )
            owner_id = None
        return await self._assemble_system_prompt(
            config,
            project_id=run.project_id,
            include_proactivity=include_proactivity,
            user_id=owner_id,
        )

    async def _assemble_system_prompt(
        self,
        config: AgentConfigDTO | None,
        *,
        project_id: UUID | None = None,
        include_proactivity: bool = False,
        user_id: UUID | None = None,
    ) -> str | None:
        """Build the effective system prompt for a config and optional project."""
        if config is None:
            return None
        try:
            from src.modules.memory.curated import CuratedContextService
            from src.modules.memory.dependencies import build_context_store
            from src.modules.memory.file_context import FileContextStore

            if self.session is not None and user_id is not None:
                context_store = build_context_store(
                    self.settings, session=self.session, user_id=user_id
                )
            else:
                context_store = FileContextStore(settings=self.settings)
            store: Any | None = CuratedContextService(
                context_store, settings=self.settings
            )
        except Exception:
            store = None

        disabled_skills: set[str] = set()
        enabled_registered: list[str] = []
        if self.session is not None:
            try:
                from src.modules.skills.service import SkillsService

                skill_svc = SkillsService(session=self.session, settings=self.settings)
                registered = await skill_svc.list_skills(enabled_only=False)
                disabled_skills = {s.name for s in registered if not s.enabled}
                enabled_registered = [s.name for s in registered if s.enabled]
            except Exception:
                disabled_skills = set()
                enabled_registered = []

        base_skills = list(config.skills or DEFAULT_BUNDLED_SKILLS)
        merged_skills = [s for s in base_skills if s not in disabled_skills]
        for skill_name in enabled_registered:
            if skill_name not in merged_skills:
                merged_skills.append(skill_name)
        if "vigil-agent" not in disabled_skills and "vigil-agent" not in merged_skills:
            merged_skills.append("vigil-agent")

        project_context: dict[str, Any] | None = None
        if project_id is not None and self.session is not None:
            try:
                from src.modules.projects.service import ProjectsService

                project = await ProjectsService(
                    session=self.session, settings=self.settings
                ).get_project(project_id)
                if project is not None:
                    project_context = {
                        "name": project.name,
                        "slug": project.slug,
                        "workspace_path": project.workspace_path,
                        "description": project.description,
                        "instructions": project.instructions,
                    }
            except Exception:
                project_context = None

        return await compose_run_system_prompt(
            config.system_prompt,
            store=store,
            session=self.session,
            user_id=user_id,
            recalled_chunks=None,
            skills=merged_skills,
            project_context=project_context,
            include_proactivity=include_proactivity,
        )

    async def get_session_context_usage(
        self,
        session_id: UUID,
        *,
        user_id: UUID | None = None,
    ) -> ContextUsageResponse:
        """Compute live token sizing for the context sent to the model provider."""
        await self._load_runtime_mcp_tools(owner_id=user_id)
        config = await self.get_or_create_default_agent_config()
        raw_declared = list(config.tools or [])
        declared = self._expand_declared_tools(raw_declared)
        schemas = self.resolve_tool_schemas(declared)

        system_prompt = await self._assemble_system_prompt(config, user_id=user_id)
        system_prompt_tokens = len(system_prompt or "") // 4
        tool_schemas_tokens = len(json.dumps(schemas, default=str)) // 4 if schemas else 0

        compaction_fn = getattr(self.journal, "get_session_compaction_state", None)
        compaction_state = (
            await compaction_fn(session_id) if callable(compaction_fn) else None
        )
        rolling_summary = (
            getattr(compaction_state, "rolling_summary", None)
            if compaction_state is not None
            else None
        )
        rolling_summary_tokens = (
            (4 + len(rolling_summary.strip()) // 4)
            if isinstance(rolling_summary, str) and rolling_summary.strip()
            else 0
        )

        history_fn = getattr(self.journal, "list_session_history", None)
        history = (
            await history_fn(session_id)
            if callable(history_fn)
            else await self.journal.list_messages(session_id)
        )
        history_tokens = estimate_tokens(history)
        uncompacted_turns = len(history)

        latest_run = await self.latest_run_for_session(session_id)
        inflight_tokens = 0
        last_provider_prompt_tokens: int | None = None
        if latest_run is not None:
            if latest_run.status in (
                "queued",
                "running",
                "awaiting_approval",
                "awaiting_background_job",
            ):
                run_msgs = await self.journal.list_messages(latest_run.id)
                inflight_msgs = [
                    m
                    for m in run_msgs
                    if m.role == "tool" or (m.role == "assistant" and bool(m.tool_calls))
                ]
                inflight_tokens = estimate_tokens(inflight_msgs)

            usage_map = dict(latest_run.token_usage or {})
            if "last_prompt" in usage_map and int(usage_map["last_prompt"]) > 0:
                last_provider_prompt_tokens = int(usage_map["last_prompt"])
            else:
                steps = await self.journal.list_steps(latest_run.id)
                for step in reversed(steps):
                    if step.event_type == "thought":
                        raw_pt = step.payload.get("prompt_tokens")
                        if isinstance(raw_pt, (int, float)) and int(raw_pt) > 0:
                            last_provider_prompt_tokens = int(raw_pt)
                            break

        estimated_tokens = (
            system_prompt_tokens
            + tool_schemas_tokens
            + rolling_summary_tokens
            + history_tokens
            + inflight_tokens
        )
        context_limit = int(getattr(self.settings, "CONTEXT_TOKEN_LIMIT", 64_000))
        compaction_threshold = int(context_limit * 0.7)
        target = await self._resolve_user_model_target(user_id)
        configured_model = (
            target.model
            or getattr(self.settings, "REASONING_LLM_MODEL", "")
            or config.model
        )

        return ContextUsageResponse(
            session_id=session_id,
            model=configured_model,
            context_limit_tokens=context_limit,
            compaction_threshold_tokens=compaction_threshold,
            estimated_tokens=estimated_tokens,
            system_prompt_tokens=system_prompt_tokens,
            tool_schemas_tokens=tool_schemas_tokens,
            tool_count=len(schemas),
            history_tokens=history_tokens + inflight_tokens,
            rolling_summary_tokens=rolling_summary_tokens,
            uncompacted_turns=uncompacted_turns,
            last_provider_prompt_tokens=last_provider_prompt_tokens,
            last_run_id=latest_run.id if latest_run is not None else None,
            last_run_status=latest_run.status if latest_run is not None else None,
            last_run_at=latest_run.started_at if latest_run is not None else None,
        )

    async def _sync_card_status(self, card_id: UUID | None, status: str) -> None:
        """Keep the linked action card's lifecycle status synchronized with its run."""
        if card_id is None or self.session is None:
            return
        try:
            from src.modules.cards.repository import CardUpdateDTO
            from src.modules.cards.service import CardsService

            cards = CardsService(session=self.session, settings=self.settings)
            await cards.update_card(card_id, CardUpdateDTO(status=status))
        except Exception:
            pass

    async def enqueue_index_for_completed_run(self, run: RunDTO) -> list[JobDTO]:
        """Enqueue one memory index job for each session of a completed run.

        This is the run completion producer. It writes queue rows and embeds
        nothing, so the request path never loads the model.

        Args:
            run: The run that just reached ``completed``.

        Returns:
            The jobs that this call enqueued.
        """
        if self.jobs is None and self.session is None:
            return []
        session_ids: list[UUID] = []
        for message in await self.journal.list_messages(run.id):
            if message.session_id is not None and message.session_id not in session_ids:
                session_ids.append(message.session_id)
        if not session_ids:
            return []

        from src.modules.memory.service import MemoryService

        memory = MemoryService(session=self.session, settings=self.settings)
        enqueued: list[JobDTO] = []
        for session_id in session_ids:
            try:
                enqueued.append(
                    await memory.enqueue_index_job(session_id, jobs=self.jobs)
                )
            except Exception as exc:  # the run is done, so a queue error is not a run error
                get_logger("virgil.runs.service").error(
                    "Cannot enqueue the index job of a completed run",
                    run_id=str(run.id),
                    session_id=str(session_id),
                    error=str(exc),
                )
        return enqueued

    async def resume_run(
        self,
        run_id: UUID,
        *,
        observer: StageObserver | None = None,
    ) -> RunDTO:
        """Resume a run that waited for an approval or a background job."""
        return await self.process(run_id, observer=observer)

    async def pause_run(self, run_id: UUID) -> RunDTO:
        """Pause a non-terminal run at a barrier-safe checkpoint until resumed."""
        run = await self.journal.get_run(run_id)
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        if run.status == "paused_by_user":
            return run
        RunStateMachine.require(run.status, "paused_by_user", run_id)
        updated = await self.journal.update_run(run_id, status="paused_by_user")
        existing_steps = await self.journal.list_steps(run_id)
        next_step = max((s.step_number for s in existing_steps), default=0) + 1
        await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=next_step,
                event_type="run_paused",
                payload={"reason": "paused_by_user"},
            )
        )
        await self.journal.checkpoint()
        return updated

    async def resume_user_run(self, run_id: UUID) -> RunDTO:
        """Resume a ``paused_by_user`` run back into the execution queue."""
        run = await self.journal.get_run(run_id)
        if run is None:
            raise NotFoundError(f"Run {run_id} not found")
        if run.status != "paused_by_user":
            raise InvalidRunTransition(run.status, "queued", run_id)
        updated = await self.journal.update_run(run_id, status="queued")
        existing_steps = await self.journal.list_steps(run_id)
        next_step = max((s.step_number for s in existing_steps), default=0) + 1
        await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=next_step,
                event_type="run_resumed",
                payload={"reason": "user_resumed"},
            )
        )
        await self.journal.checkpoint()
        if self.settings.RUN_DISPATCH_MODE == "inline":
            self._spawn_inline_run(run_id)
        elif self.jobs is not None:
            await self.jobs.enqueue(
                JobCreateDTO(
                    type="execute_run",
                    payload={"run_id": str(run_id), "kind": "run"},
                )
            )
            await self.journal.checkpoint()
        return updated

    async def cancel_run(self, run_id: UUID) -> RunDTO:
        """Cancel a run and every live descendant under it.

        A child cannot outlive a cancelled parent, so the cancellation
        walks the tree and fails each non-terminal descendant.

        Args:
            run_id: Run UUID.

        Returns:
            The run in ``failed``.

        Raises:
            NotFoundError: The run has no row.
            InvalidRunTransition: The run already stopped.
        """
        updated = await self._cancel_one(run_id)
        for descendant_id in await self._descendant_ids(run_id):
            await self._cancel_one(descendant_id, strict=False)
        return updated

    async def _cancel_one(self, run_id: UUID, strict: bool = True) -> RunDTO:
        """Fail one run, void open approvals, repair barrier tool calls, and record cancellation."""
        now = datetime.now(timezone.utc)
        existing_run = await self.journal.get_run(run_id)
        if existing_run is None:
            if strict:
                raise NotFoundError(f"Run {run_id} not found")
            raise NotFoundError(f"Run {run_id} not found")
        if RunStateMachine.is_terminal(existing_run.status):
            if strict:
                RunStateMachine.require(existing_run.status, "failed", run_id)
            return existing_run

        RunStateMachine.require(existing_run.status, "failed", run_id)
        updated = await self.journal.update_run(
            run_id,
            status="failed",
            ended_at=now,
            cancel_requested_at=now,
        )

        # Void any pending approvals and audit unanswered ask_user prompts.
        approvals = await self.journal.list_approvals(run_id)
        pending_approvals = [a for a in approvals if a.status == "pending"]
        if pending_approvals:
            from src.modules.runs.tools.human import record_unanswered_ask_user

            await record_unanswered_ask_user(
                session=self.session,
                run_id=run_id,
                approvals=pending_approvals,
                reason="cancelled",
            )
            for approval in pending_approvals:
                await self.journal.decide_approval(
                    approval.id,
                    status="voided",
                    note="Voided when run was cancelled by user.",
                    decided_at=now,
                )

        # Satisfy any open assistant tool_calls so assert_run_barrier() remains valid.
        messages = await self.journal.list_messages(run_id)
        answered_ids = {
            str(m.tool_call_id)
            for m in messages
            if m.role == "tool" and m.tool_call_id
        }
        session_id = next((m.session_id for m in messages if m.session_id is not None), None)
        last_assistant = next(
            (m for m in reversed(messages) if m.role == "assistant" and m.tool_calls),
            None,
        )
        if last_assistant is not None:
            for call_wire in last_assistant.tool_calls or []:
                tc = ToolCall.from_wire(call_wire)
                if tc.id not in answered_ids:
                    await self.journal.append_message(
                        MessageCreateDTO(
                            run_id=run_id,
                            session_id=session_id,
                            role="tool",
                            content=json.dumps(
                                {
                                    "ok": False,
                                    "status": "cancelled",
                                    "reason": "USER_INTERRUPTED",
                                    "message": "Tool execution interrupted by user.",
                                }
                            ),
                            tool_call_id=tc.id,
                            tool_name=tc.name,
                            tool_arguments=tc.arguments,
                        )
                    )
                    answered_ids.add(tc.id)

        existing_steps = await self.journal.list_steps(run_id)
        next_step = max((s.step_number for s in existing_steps), default=0) + 1
        await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=next_step,
                event_type="run_failed",
                payload={"reason": "cancelled"},
            )
        )
        if updated.parent_run_id is not None:
            await self._record_subagent_terminal(run_id)
        await self.journal.checkpoint()
        return updated

    async def _descendant_ids(self, run_id: UUID) -> list[UUID]:
        """Return every descendant id under one run, parents before children."""
        ordered: list[UUID] = []
        queue = [child.id for child in await self.journal.list_child_runs(run_id)]
        seen = {run_id}
        while queue:
            current_id = queue.pop(0)
            if current_id in seen:
                continue
            seen.add(current_id)
            ordered.append(current_id)
            queue.extend(
                child.id
                for child in await self.journal.list_child_runs(current_id)
            )
        return ordered

    async def stream_steps(
        self,
        run_id: UUID,
        since_step: int = 0,
    ) -> AsyncIterator[RunStepDTO]:
        """Stream the recorded step events of a run."""
        for step in await self.get_steps_since(run_id, since_step):
            yield step

    # -- helpers ----------------------------------------------------------

    async def _fail_run(self, run_id: UUID, error: Exception) -> None:
        """Mark a run failed and record one failure step."""
        run = await self.journal.get_run(run_id)
        if run is None or RunStateMachine.is_terminal(run.status):
            return
        try:
            RunStateMachine.require(run.status, "failed", run_id)
        except InvalidRunTransition:
            return
        await self.journal.update_run(run_id, status="failed")
        existing_steps = await self.journal.list_steps(run_id)
        next_step = max((s.step_number for s in existing_steps), default=0) + 1
        payload: dict[str, Any] = {
            "error": type(error).__name__,
            "message": str(error),
            "at": datetime.now(timezone.utc).isoformat(),
        }
        for attr in ("code", "status_code", "retryable"):
            val = getattr(error, attr, None)
            if val is not None:
                payload[attr] = val
        await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=next_step,
                event_type="run_failed",
                payload=payload,
            )
        )
        if run.parent_run_id is not None:
            try:
                await self._record_subagent_terminal(run_id)
            except Exception:  # noqa: BLE001 - preserve original failure path
                pass
        # The worker rolls back the job's transaction when the handler raises, so
        # a failure record that only flushed would vanish and the run would stay
        # non-terminal forever. Commit it now, and never let a commit error
        # replace the error that caused the failure.
        try:
            await self.journal.checkpoint()
        except Exception as exc:  # noqa: BLE001 - report the original error
            get_logger("virgil.runs.service").warning(
                "Cannot make the failure record durable",
                run_id=str(run_id),
                error=str(exc),
            )
