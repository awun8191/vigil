"""Runs service: the durable run record and the stateless six-stage loop.

The service holds no run state. Every method reads and writes the journal, so a
killed worker resumes from the rows alone. The loop lives in :mod:`loop`, the
state machine and the journal in :mod:`state`, and the barrier invariant in
:mod:`barrier`.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator, Mapping, Sequence
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from src.config.exceptions import NotFoundError
from src.config.logging import get_logger
from src.config.settings import Settings
from src.integrations.repositories import LLMClientProtocol, SandboxRunnerProtocol
from src.modules.jobs.repository import JobDTO, JobsRepository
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
)
from src.modules.runs.state import (
    InMemoryRunJournal,
    InvalidRunTransition,
    MaxDepthExceeded,
    PartitionPolicy,
    RunJournal,
    RunStateMachine,
    SqlRunJournal,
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

    def _expand_declared_tools(self, raw_declared: Sequence[str]) -> list[str]:
        """Expand legacy default browser/memory tool lists and append registered MCP tools."""
        declared = list(raw_declared)
        seen = set(declared)
        if "browser_navigate" in seen:
            from src.modules.runs.tools.browser import BROWSER_TOOLS

            for btool in BROWSER_TOOLS:
                if btool.name not in seen:
                    declared.append(btool.name)
                    seen.add(btool.name)
        if "manage_tasks" in seen or "skill_load" in seen:
            for core_tool in (
                "memory",
                "memory_search",
                "raise_card",
                "create_widget",
                "update_widget",
                "delete_widget",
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
        """Resolve the owning user_id of a run from its card or chat messages."""
        if self.session is None:
            return None
        from sqlalchemy import select
        from src.schemas.runtime import MessageModel, ThreadModel
        from src.schemas.triage import CardModel

        if run.card_id is not None:
            owner = (
                await self.session.execute(
                    select(CardModel.user_id).where(CardModel.id == run.card_id)
                )
            ).scalar_one_or_none()
            if owner is not None:
                return owner
        return (
            await self.session.execute(
                select(ThreadModel.user_id)
                .select_from(ThreadModel)
                .join(MessageModel, MessageModel.session_id == ThreadModel.id)
                .where(MessageModel.run_id == run.id)
                .limit(1)
            )
        ).scalar_one_or_none()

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
    ) -> RunLoop:
        """Build a loop over the current dependencies.

        Args:
            observer: Optional stage observer.
            max_iterations: Iteration cap.
            tool_schemas: Optional tool declarations payload.
            policy: Optional partition policy override.
            system_prompt_override: Optional runtime system prompt with live SOUL.md and memory.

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
            model=self.llm,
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
        )

    async def create_child_run(
        self,
        parent_run_id: UUID,
        config_id: UUID | None = None,
        card_id: UUID | None = None,
        initial_prompt: str | None = None,
    ) -> RunDTO:
        """Create a sub-agent run under an existing parent run.

        The child nests one level deeper than the parent, owns a fresh
        workspace ref that it never shares with the parent, and queues an
        execute job like a top-level run.

        Args:
            parent_run_id: Run that spawns the child. It must exist.
            config_id: Agent config of the child. It defaults to the parent.
            card_id: Optional card of the child. It defaults to the parent.
            initial_prompt: Optional opening user message of the child.

        Returns:
            The queued child run.

        Raises:
            NotFoundError: The parent run has no row.
            MaxDepthExceeded: The child would nest past MAX_RUN_DEPTH.
        """
        parent = await self.journal.get_run(parent_run_id)
        if parent is None:
            raise NotFoundError(f"Parent run {parent_run_id} not found")
        child = await self.create_run(
            RunCreateDTO(
                config_id=config_id or parent.config_id,
                card_id=card_id if card_id is not None else parent.card_id,
                parent_run_id=parent.id,
                status="queued",
            )
        )
        if initial_prompt:
            await self.journal.append_message(
                MessageCreateDTO(
                    run_id=child.id,
                    role="user",
                    content=initial_prompt,
                )
            )
        await self.journal.enqueue_job(
            job_type="execute_run",
            payload={"run_id": str(child.id), "kind": "run"},
        )
        return child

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
        """Charge one run and fail any ancestor whose budget is exceeded.

        A child charges its parent: the cost counts toward every ancestor
        budget up to the root. When the subtree sum of an ancestor exceeds
        its ``limits.max_cost_micros``, that ancestor fails.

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
        for ancestor_id in await self._ancestor_ids(run_id):
            limit = await self._budget_limit_micros(ancestor_id)
            if limit <= 0:
                continue
            total = await self._subtree_cost_micros(ancestor_id)
            if total > limit:
                await self._fail_run(
                    ancestor_id,
                    RuntimeError(
                        f"run budget exceeded: subtree cost {total} micros "
                        f"is above max_cost_micros {limit}"
                    ),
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

    async def save_run_step(self, data: RunStepCreateDTO) -> RunStepDTO:
        """Record one step event."""
        return await self.journal.append_step(data)

    async def get_steps_since(self, run_id: UUID, step_number: int) -> list[RunStepDTO]:
        """Return the step events above a step number."""
        steps = await self.journal.list_steps(run_id)
        return [step for step in steps if step.step_number > step_number]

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

        The read path calls this, so it never rewrites a row that exists: a
        client that edited the ``approval_policy`` or the ``system_prompt`` of
        ``vigil-default`` keeps its edit, and a GET has no write side effect.
        Only an absent row is inserted. Its ``system_prompt`` carries the
        conversational voice and writing style rules, the Karpathy engineering
        guidelines, and the skill catalog, with the 9 bundled skills and all 11
        harness tools. The ``proactivity`` skill body is background-only and is
        not in a run prompt yet: it loads only when a caller passes
        ``include_proactivity=True`` to
        :func:`~src.modules.runs.core_context.build_core_system_prompt`.
        """
        existing = await self.journal.get_config_by_name(name)
        if existing is not None:
            return existing
        tools = list(TOOLS.keys())
        skills = list(DEFAULT_BUNDLED_SKILLS)
        expected_prompt = build_core_system_prompt(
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
            # The agent_configs check constraint requires the max_cost_micros key;
            # 0 means no budget ceiling (see record_cost_micros, limit <= 0 skips).
            limits={"max_cost_micros": 0},
        )
        return await self.journal.save_config(config)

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

        Returns:
            The queued run.

        Raises:
            NotFoundError: The agent config has no row.
        """
        config = await self.journal.get_config(config_id)
        if config is None:
            raise NotFoundError(f"Agent config {config_id} not found")
        run = await self.journal.create_run(
            RunCreateDTO(
                config_id=config_id,
                card_id=card_id,
                status="queued",
                project_id=project_id,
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
                    if src_path.is_file() and src_path.resolve() != dest_path:
                        try:
                            dest_path.write_bytes(src_path.read_bytes())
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
        await self.journal.enqueue_job(
            job_type="execute_run",
            payload={"run_id": str(run.id), "kind": "run"},
        )
        return run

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
        declared = self._expand_declared_tools(raw_declared)
        policy = self.resolve_partition_policy(config)
        schemas = self.resolve_tool_schemas(declared)
        system_prompt_override = await self._build_personalized_run_prompt(run, config)
        loop = self.build_loop(
            observer=observer,
            tool_schemas=schemas,
            policy=policy,
            system_prompt_override=system_prompt_override,
        )
        try:
            result = await loop.run(run_id)
        except (InvariantViolation, LoopDependencyMissing) as exc:
            await self._fail_run(run_id, exc)
            await self._sync_card_status(run.card_id, "failed")
            raise
        if result.status == "awaiting_approval":
            await self._sync_card_status(run.card_id, "awaiting_approval")
        elif result.status == "completed":
            await self._sync_card_status(run.card_id, "done")
            await self.enqueue_index_for_completed_run(result)
        elif result.status == "failed":
            await self._sync_card_status(run.card_id, "failed")
        return result

    async def _build_personalized_run_prompt(
        self,
        run: RunDTO,
        config: AgentConfigDTO | None,
        *,
        include_proactivity: bool = False,
    ) -> str | None:
        """Assemble the runtime system prompt with live SOUL.md, USER.md, and MEMORY.md."""
        return await self._assemble_system_prompt(
            config,
            project_id=run.project_id,
            include_proactivity=include_proactivity,
        )

    async def _assemble_system_prompt(
        self,
        config: AgentConfigDTO | None,
        *,
        project_id: UUID | None = None,
        include_proactivity: bool = False,
    ) -> str | None:
        """Build the effective system prompt for a config and optional project."""
        if config is None:
            return None
        try:
            from src.modules.memory.store import MemoryStore

            store = MemoryStore(settings=self.settings)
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

        return compose_run_system_prompt(
            config.system_prompt,
            store=store,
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

        system_prompt = await self._assemble_system_prompt(config)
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
        configured_model = (
            getattr(self.settings, "REASONING_LLM_MODEL", "") or config.model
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
        """Fail one run and record its cancellation step."""
        try:
            updated = await self.update_run_status(run_id, status="failed")
        except NotFoundError:
            if strict:
                raise
            current = await self.journal.get_run(run_id)
            assert current is not None
            return current
        except InvalidRunTransition:
            current = await self.journal.get_run(run_id)
            if current is not None and RunStateMachine.is_terminal(current.status):
                return current
            if strict:
                raise
            assert current is not None
            return current
        await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=0,
                event_type="run_failed",
                payload={"reason": "cancelled"},
            )
        )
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
        await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=0,
                event_type="run_failed",
                payload={
                    "error": type(error).__name__,
                    "message": str(error),
                    "at": datetime.now(timezone.utc).isoformat(),
                },
            )
        )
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
