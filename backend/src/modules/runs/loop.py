"""The stateless six-stage event loop.

One iteration runs a fixed pipeline:

1. ``assemble``: read the run, the config and the messages, and build the model
   context with one tool group per assistant turn, in call order.
2. ``compact_check``: estimate the context size and record a compaction request
   when it passes the ratio.
3. ``infer``: assert the barrier, then call the model once.
4. ``partition``: classify each tool call as local, background or external.
5. ``dispatch``: run a local call, enqueue a background job, request an approval.
   The stage is idempotent. It satisfies inherited work from a killed iteration
   before it starts new work.
6. ``record``: write the steps, the token usage and the run status.

Stages one, two, five and six also run when the loop finds an unanswered
assistant turn. That iteration satisfies the turn and returns without a model
call, so the barrier never blocks a bad history into a provider request.
"""
from __future__ import annotations

import asyncio
import json
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Literal, Protocol, runtime_checkable
from uuid import UUID, uuid4

from src.integrations.repositories import (
    LLMClientProtocol,
    LLMResponseDTO,
    LLMToolCallDTO,
)
from src.modules.runs.barrier import assert_run_barrier, tool_call_ids
from src.modules.runs.repository import (
    AgentConfigDTO,
    MessageCreateDTO,
    MessageDTO,
    RunDTO,
    RunStepCreateDTO,
)
from src.modules.runs.stages import (
    STAGE_THINKING,
    STAGE_WORKSPACE_STARTING,
    STAGE_WRITING,
    set_run_stage,
    stage_for_status,
    stage_for_tool,
)
from src.modules.runs.state import (
    AWAITING_RUN_STATUSES,
    TERMINAL_RUN_STATUSES,
    PartitionPolicy,
    RunJournal,
    RunStateMachine,
    ToolCall,
    ToolPartition,
)


__all__ = [
    "BACKGROUND_JOB_TYPE",
    "STAGES",
    "AssembledContext",
    "CompactionProvider",
    "DispatchOutcome",
    "LoopDependencyMissing",
    "LoopLimitExceeded",
    "LoopIteration",
    "NullObserver",
    "RunConfigMissing",
    "RunLoop",
    "RunNotFound",
    "Stage",
    "StageObserver",
    "ToolExecutor",
    "USER_REJECTED_RESULT",
    "build_model_messages",
    "estimate_tokens",
]

Stage = Literal[
    "assemble",
    "compact_check",
    "infer",
    "partition",
    "dispatch",
    "record",
]

STAGES: tuple[Stage, ...] = (
    "assemble",
    "compact_check",
    "infer",
    "partition",
    "dispatch",
    "record",
)
"""The six stages, in pipeline order."""

BACKGROUND_JOB_TYPE = "execute_run"
"""Job type for a background tool call.

The queue in this build has no tool-only job type, and ``execute_run`` is the
run-execution type that a worker already claims. The payload carries the tool
call, so the handler runs the tool and then enqueues ``resume_run``.
"""

USER_REJECTED_RESULT: dict[str, str] = {
    "error": "USER_REJECTED",
    "message": "The user rejected this proposed action.",
}
"""The tool result that a rejected approval writes. The model then adapts."""

_INTERRUPT_POLL_SECONDS = 0.25


class _StreamInterrupted(Exception):
    """Internal signal raised when an in-flight model stream is aborted cleanly."""

    def __init__(self, reason: str, discarded_chars: int = 0) -> None:
        self.reason = reason
        self.discarded_chars = discarded_chars
        super().__init__(reason)

STREAM_DELTA_BATCH_CHARS = 48
"""Characters of streamed text that force a ``message_delta`` step.

Every step costs one journal commit and one run row lock, so a step per model
fragment makes the write path quadratic in the length of the reply. The loop
buffers the text and writes one step per batch instead.
"""

STREAM_DELTA_BATCH_SECONDS = 0.08
"""Seconds a streamed batch may stay open before it is flushed.

The character threshold never fires while the model thinks or answers slowly,
so a second, time based threshold keeps the live view moving. The bound is real:
the consumer waits on the stream queue with this timeout, so a batch is written
when the window elapses even though no fragment arrived to trigger a check.
"""


class LoopDependencyMissing(RuntimeError):
    """Raised when the loop has no model client or no tool executor."""


class LoopLimitExceeded(RuntimeError):
    """Raised when a run does not reach a stop state inside the iteration cap."""


class RunNotFound(LookupError):
    """Raised when the run id has no row."""


class RunConfigMissing(LookupError):
    """Raised when the run names an agent config that has no row."""


@runtime_checkable
class ToolExecutor(Protocol):
    """Run tool calls outside the loop.

    The loop never imports a sandbox, a connector or a container. A test injects
    a fake. V-08 wires the real adapters.
    """

    async def execute(self, name: str, arguments: Mapping[str, Any]) -> Mapping[str, Any]:
        """Run one local tool and return its structured result."""
        ...

    async def execute_external(
        self, name: str, arguments: Mapping[str, Any]
    ) -> Mapping[str, Any]:
        """Run one approved external tool through its connector."""
        ...


@runtime_checkable
class CompactionProvider(Protocol):
    """Replace old messages with a summary when the context is too large."""

    async def compact(self, run_id: UUID, messages: Sequence[MessageDTO]) -> bool:
        """Compact the history. Return True when the history changed."""
        ...


@runtime_checkable
class StageObserver(Protocol):
    """Observe a completed stage. A test uses it to kill the loop."""

    async def on_stage(self, run_id: UUID, stage: Stage) -> None:
        """Handle the end of one stage."""
        ...


class NullObserver:
    """An observer that does nothing. It is the default."""

    async def on_stage(self, run_id: UUID, stage: Stage) -> None:
        """Ignore the stage event."""
        return None


# ---------------------------------------------------------------------------
# Context assembly
# ---------------------------------------------------------------------------


def _wire_call(call: Any) -> dict[str, Any]:
    """Return one tool call in the OpenAI shape."""
    if isinstance(call, Mapping) and "function" in call:
        return dict(call)
    return ToolCall.from_wire(call).to_wire()


def build_model_messages(
    system_prompt: str | None, messages: Sequence[MessageDTO]
) -> list[dict[str, Any]]:
    """
    Build the model context with one tool group per assistant turn.

    Anthropic requires the tool rows of a turn to follow the assistant message
    in call order. A tool row that no assistant turn claims is left out, so the
    provider never sees an orphan.

    Args:
        system_prompt: The system prompt of the agent config, or None.
        messages: The stored messages, in chronological order.

    Returns:
        Provider neutral message dictionaries.
    """
    out: list[dict[str, Any]] = []
    if system_prompt:
        out.append({"role": "system", "content": system_prompt})

    rows_by_call: dict[str, MessageDTO] = {}
    for row in messages:
        if row.role == "tool" and row.tool_call_id:
            rows_by_call.setdefault(str(row.tool_call_id), row)

    for row in messages:
        if row.role == "tool":
            continue
        if row.role == "assistant" and row.tool_calls:
            out.append(
                {
                    "role": "assistant",
                    "content": row.content or "",
                    "tool_calls": [_wire_call(call) for call in row.tool_calls],
                }
            )
            for call_id in tool_call_ids(row):
                match = rows_by_call.get(call_id)
                if match is not None:
                    out.append(
                        {
                            "role": "tool",
                            "tool_call_id": call_id,
                            "name": match.tool_name or "",
                            "content": match.content or "",
                        }
                    )
            continue
        content_text = row.content or ""
        if (
            row.role == "assistant"
            and not row.tool_calls
            and content_text.startswith("[TASK RUN SUMMARY |")
            and (not out or out[-1]["role"] != "user")
        ):
            out.append(
                {
                    "role": "user",
                    "content": "[User shared this Task Run Summary from Tasks into chat]",
                }
            )
        out.append({"role": row.role, "content": content_text})
    return out


def estimate_tokens(messages: Sequence[MessageDTO]) -> int:
    """
    Estimate the context size in tokens.

    The estimate is cheap and stable: four characters per token, plus a small
    constant per message. It is a gate for the compaction stage, not a bill.

    Args:
        messages: The stored messages.

    Returns:
        The estimated token count.
    """
    total = 0
    for row in messages:
        total += 4 + len(row.content or "") // 4
        for call in row.tool_calls or []:
            total += len(json.dumps(call, default=str)) // 4
    return total


@dataclass(frozen=True)
class AssembledContext:
    """The result of stage one."""

    model_messages: list[dict[str, Any]]
    assistant: MessageDTO | None
    tool_rows: list[MessageDTO]
    tokens: int
    terminal_turn: bool = False
    """True when the last row is an assistant message with no tool call.

    The run hid a kill between the infer stage and the record stage, so the
    final answer is already stored and the loop must not call the model again.
    """

    def outstanding_ids(self) -> list[str]:
        """Return the ids of the last assistant turn that have no tool row."""
        if self.assistant is None or not self.assistant.tool_calls:
            return []
        answered = {str(row.tool_call_id) for row in self.tool_rows}
        return [cid for cid in tool_call_ids(self.assistant) if cid not in answered]


@dataclass
class DispatchOutcome:
    """The result of stage five."""

    executed: list[str] = field(default_factory=list)
    reused: list[str] = field(default_factory=list)
    enqueued: list[str] = field(default_factory=list)
    resolved: list[str] = field(default_factory=list)
    refused: list[str] = field(default_factory=list)
    written: list[str] = field(default_factory=list)
    awaiting: list[str] = field(default_factory=list)
    jobs: list[UUID] = field(default_factory=list)
    approvals: list[UUID] = field(default_factory=list)

    def merge(self, other: "DispatchOutcome") -> None:
        """Add the counts of another outcome to this one."""
        for name in (
            "executed",
            "reused",
            "enqueued",
            "resolved",
            "refused",
            "written",
            "awaiting",
            "jobs",
            "approvals",
        ):
            getattr(self, name).extend(getattr(other, name))


@dataclass(frozen=True)
class LoopIteration:
    """One pass of the pipeline. A test reads this to check the stage order."""

    run: RunDTO
    stages: tuple[str, ...]
    model_called: bool = False
    executed: tuple[str, ...] = ()
    written: tuple[str, ...] = ()
    jobs: tuple[str, ...] = ()
    approvals: tuple[str, ...] = ()
    awaiting: tuple[str, ...] = ()


# ---------------------------------------------------------------------------
# The loop
# ---------------------------------------------------------------------------


class RunLoop:
    """Run the six stages over one run until it stops or waits."""

    def __init__(
        self,
        *,
        journal: RunJournal,
        model: LLMClientProtocol | None = None,
        tools: ToolExecutor | None = None,
        policy: PartitionPolicy | None = None,
        compactor: CompactionProvider | None = None,
        observer: StageObserver | None = None,
        tool_schemas: Sequence[Mapping[str, Any]] | None = None,
        cost: Any | None = None,
        max_iterations: int = 40,
        context_token_limit: int = 64_000,
        compact_ratio: float = 0.7,
        system_prompt_override: str | None = None,
    ) -> None:
        self.journal = journal
        self.model = model
        self.tools = tools
        self.policy = policy
        self.compactor = compactor
        self.observer = observer or NullObserver()
        self.cost = cost
        self.tool_schemas: list[dict[str, Any]] | None = (
            [dict(schema) for schema in tool_schemas] if tool_schemas else None
        )
        self.max_iterations = max_iterations
        self.context_token_limit = context_token_limit
        self.compact_ratio = compact_ratio
        self.system_prompt_override = system_prompt_override
        # The chat session of the run under work. Every row that the loop
        # writes carries it, so the memory indexer sees the whole session.
        self._session_id: UUID | None = None
        self._last_noop_compact_len: int | None = None
        self._local_step_seq: dict[UUID, int] = {}
        self._session_history_cache: dict[
            tuple[UUID, UUID], tuple[str | None, tuple[MessageDTO, ...]]
        ] = {}

    # -- public API -------------------------------------------------------

    async def run(self, run_id: UUID) -> RunDTO:
        """
        Drive the run until it completes, fails, or waits for another actor.

        Args:
            run_id: The run to drive.

        Returns:
            The final run row of this call.

        Raises:
            LoopLimitExceeded: The run did not stop inside ``max_iterations``.
            InvariantViolation: The history breaks the barrier.
        """
        from src.modules.runs.stream import RUN_EVENT_BUS

        last: RunDTO | None = None
        RUN_EVENT_BUS.mark_active(run_id)
        try:
            for _ in range(self.max_iterations):
                iteration = await self.iterate(run_id)
                last = iteration.run
                if last.status in TERMINAL_RUN_STATUSES or last.status in AWAITING_RUN_STATUSES:
                    return last
            if last is None:
                raise RunNotFound(f"run {run_id} is absent from the journal")
            raise LoopLimitExceeded(
                f"run {run_id} is still {last.status!r} after {self.max_iterations} iterations"
            )
        finally:
            for key in [k for k in self._session_history_cache if k[0] == run_id]:
                self._session_history_cache.pop(key, None)
            RUN_EVENT_BUS.mark_inactive(
                run_id,
                terminal_status=last.status if last is not None else None,
            )

    async def iterate(self, run_id: UUID) -> LoopIteration:
        """
        Run one pass of the pipeline.

        Args:
            run_id: The run to advance by one step.

        Returns:
            The iteration summary.
        """
        stages: list[str] = []

        run = await self.journal.get_run(run_id)
        if run is None:
            raise RunNotFound(f"run {run_id} is absent from the journal")
        if RunStateMachine.is_terminal(run.status) or run.status == "paused_by_user":
            return LoopIteration(run=run, stages=())
        if getattr(run, "cancel_requested_at", None) is not None:
            run = await self.journal.update_run(run.id, status="failed")
            return LoopIteration(run=run, stages=())

        config = await self._config_for(run)
        run = await self._enter_running(run)

        messages = await self.journal.list_messages(run_id)
        self._session_id = next(
            (row.session_id for row in messages if row.session_id is not None), None
        )
        rolling_summary: str | None = None
        prior_history: Sequence[MessageDTO] = ()
        if self._session_id is not None:
            cache_key = (run_id, self._session_id)
            cached = self._session_history_cache.get(cache_key)
            if cached is not None:
                rolling_summary, prior_history = cached
            else:
                loaded_prior: list[MessageDTO] = []
                get_state_fn = getattr(self.journal, "get_session_compaction_state", None)
                if callable(get_state_fn):
                    session_state = await get_state_fn(self._session_id)
                    if session_state is not None:
                        rolling_summary = getattr(session_state, "rolling_summary", None)
                list_session_fn = getattr(self.journal, "list_session_history", None)
                if callable(list_session_fn):
                    loaded_prior = list(
                        await list_session_fn(
                            self._session_id, exclude_run_id=run_id
                        )
                    )
                compact_session_fn = getattr(self.compactor, "compact_session_history", None)
                if callable(compact_session_fn) and loaded_prior:
                    try:
                        outcome = await compact_session_fn(
                            self._session_id,
                            rolling_summary=rolling_summary,
                            uncompacted_messages=loaded_prior,
                            max_tokens=self.context_token_limit,
                            trigger_ratio=self.compact_ratio,
                        )
                    except Exception:
                        outcome = None
                    if outcome is not None:
                        rolling_summary = outcome.rolling_summary
                        loaded_prior = list(outcome.kept_messages)
                        save_state_fn = getattr(
                            self.journal, "save_session_compaction_state", None
                        )
                        if callable(save_state_fn):
                            await save_state_fn(
                                self._session_id,
                                rolling_summary=outcome.rolling_summary,
                                compacted_through_message_id=outcome.compacted_through_message_id,
                                compacted_through_at=outcome.compacted_through_at,
                            )
                cached_prior = tuple(loaded_prior)
                self._session_history_cache[cache_key] = (rolling_summary, cached_prior)
                prior_history = cached_prior

        # Stage 1: assemble.
        assembled = self._assemble(
            config,
            messages,
            prior_history=prior_history,
            rolling_summary=rolling_summary,
        )
        stages.append("assemble")
        await self.observer.on_stage(run_id, "assemble")

        # Stage 2: compact check.
        compacted_messages = await self._compact_check(run, assembled, messages)
        if list(compacted_messages) != list(messages):
            messages = compacted_messages
            assembled = self._assemble(
                config,
                messages,
                prior_history=prior_history,
                rolling_summary=rolling_summary,
            )
        stages.append("compact_check")
        await self.observer.on_stage(run_id, "compact_check")

        outstanding = assembled.outstanding_ids()
        if assembled.terminal_turn:
            # A kill between stage three and stage six leaves the final answer as
            # the last row. Complete the run and do not spend a second call.
            run = await self._record_completion(
                run, content=(assembled.assistant.content if assembled.assistant else "")
            )
            stages.append("record")
            await self.observer.on_stage(run_id, "record")
            return LoopIteration(run=run, stages=tuple(stages))

        if outstanding:
            outcome = await self._dispatch_calls(run, assembled, outstanding)
            stages.append("dispatch")
            await self.observer.on_stage(run_id, "dispatch")
            run = await self._record_dispatch(run, config, outcome)
            stages.append("record")
            await self.observer.on_stage(run_id, "record")
            return self._iteration(run, stages, outcome)

        if self.model is None:
            raise LoopDependencyMissing("the loop has no model client")

        response: LLMResponseDTO | None = None
        consume_steering = getattr(self.journal, "consume_pending_steering_events", None)
        for _steer_cycle in range(3):
            if callable(consume_steering):
                pending_steering = await consume_steering(run_id)
                if pending_steering:
                    for event in pending_steering:
                        prefix = (
                            "[PARENT AGENT STEERING]"
                            if event.source == "parent_agent"
                            else "[USER STEERING]"
                        )
                        await self.journal.append_message(
                            MessageCreateDTO(
                                run_id=run_id,
                                session_id=self._session_id,
                                role="user",
                                content=f"{prefix}: {event.instruction}",
                            )
                        )
                        await self._record_step(
                            run.id,
                            "steering_applied",
                            {
                                "steering_id": str(event.id),
                                "source": event.source,
                                "priority": event.priority,
                                "instruction": event.instruction,
                            },
                        )
                    messages = await self.journal.list_messages(run_id)
                    assembled = self._assemble(
                        config,
                        messages,
                        prior_history=prior_history,
                        rolling_summary=rolling_summary,
                    )

            # Stage 3: infer. The barrier is the hard assertion before the call.
            # The stage ends only after the assistant message is a row, so a kill
            # after this stage never loses a paid model response.
            assert_run_barrier(messages)
            run = await self._set_stage(run, STAGE_THINKING)
            try:
                response = await self._infer_streaming(run, assembled.model_messages)
                break
            except _StreamInterrupted as exc:
                await self._record_step(
                    run.id,
                    "turn_interrupted",
                    {
                        "reason": exc.reason,
                        "discarded_chars": exc.discarded_chars,
                    },
                )
                latest = await self.journal.get_run(run.id)
                if latest is not None:
                    run = latest
                if exc.reason == "paused_by_user" or run.status == "paused_by_user":
                    return LoopIteration(run=run, stages=tuple(stages))
                if (
                    "cancel" in exc.reason
                    or getattr(run, "cancel_requested_at", None) is not None
                    or run.status == "failed"
                ):
                    if not RunStateMachine.is_terminal(run.status):
                        run = await self.journal.update_run(run.id, status="failed")
                    return LoopIteration(run=run, stages=tuple(stages))
                messages = await self.journal.list_messages(run_id)
                assembled = self._assemble(
                    config,
                    messages,
                    prior_history=prior_history,
                    rolling_summary=rolling_summary,
                )

        if response is None:
            latest = await self.journal.get_run(run.id)
            return LoopIteration(run=latest or run, stages=tuple(stages))

        latest_after_infer = await self.journal.get_run(run.id)
        if latest_after_infer is not None and (
            RunStateMachine.is_terminal(latest_after_infer.status)
            or getattr(latest_after_infer, "cancel_requested_at", None) is not None
        ):
            if not RunStateMachine.is_terminal(latest_after_infer.status):
                latest_after_infer = await self.journal.update_run(run.id, status="failed")
            return LoopIteration(run=latest_after_infer, stages=tuple(stages))

        assistant = await self._record_assistant(run, response)
        stages.append("infer")
        await self.observer.on_stage(run_id, "infer")

        # Charge the call. The rate lives in the price table, so a model with no
        # row costs nothing and the run keeps its token counts.
        if self.cost is not None:
            await self.cost.charge(
                run.id,
                config.model,
                int(response.prompt_tokens),
                int(response.completion_tokens),
            )

        calls = [ToolCall.from_wire(call) for call in assistant.tool_calls or []]

        if not calls:
            run = await self._record_completion(run, response)
            stages.append("record")
            await self.observer.on_stage(run_id, "record")
            return LoopIteration(
                run=run,
                stages=tuple(stages),
                model_called=True,
            )

        # Stage 4: partition.
        policy = self.policy or PartitionPolicy.from_config(config)
        partitions: dict[str, ToolPartition] = {
            call.id: policy.partition_for(call.name) for call in calls
        }
        for call in calls:
            await self._record_step(
                run.id,
                "tool_call",
                {
                    "tool_call_id": call.id,
                    "tool_name": call.name,
                    "arguments": call.arguments,
                    "partition": partitions[call.id],
                },
            )
        run = await self._set_stage(
            run, stage_for_tool(calls[0].name, calls[0].arguments)
        )
        stages.append("partition")
        await self.observer.on_stage(run_id, "partition")

        # Stage 5: dispatch the fresh calls.
        messages = await self.journal.list_messages(run_id)
        assembled = self._assemble(config, messages)
        outcome = await self._dispatch_calls(
            run, assembled, [call.id for call in calls], partitions=partitions
        )
        stages.append("dispatch")
        await self.observer.on_stage(run_id, "dispatch")

        # Stage 6: record.
        run = await self._record_dispatch(run, config, outcome, response=response)
        stages.append("record")
        await self.observer.on_stage(run_id, "record")

        return self._iteration(run, stages, outcome, model_called=True)

    # -- stages -----------------------------------------------------------

    async def _config_for(self, run: RunDTO) -> AgentConfigDTO:
        """Return the agent config of a run. A missing config stops the run."""
        config = await self.journal.get_config(run.config_id)
        if config is None:
            raise RunConfigMissing(
                f"run {run.id} names agent config {run.config_id}, which has no row"
            )
        return config

    async def _enter_running(self, run: RunDTO) -> RunDTO:
        """Move the run to ``running`` through the state machine."""
        if run.status == "running":
            return run
        first_entry = run.status == "queued"
        RunStateMachine.require(run.status, "running", run.id)
        updated = await self.journal.update_run(run.id, status="running")
        return await self._set_stage(
            updated,
            STAGE_WORKSPACE_STARTING if first_entry else STAGE_THINKING,
        )

    def _assemble(
        self,
        config: AgentConfigDTO,
        messages: Sequence[MessageDTO],
        *,
        prior_history: Sequence[MessageDTO] = (),
        rolling_summary: str | None = None,
    ) -> AssembledContext:
        """Stage one: build the context and locate the last assistant turn."""
        assistant: MessageDTO | None = None
        for row in reversed(messages):
            if row.role == "assistant":
                assistant = row
                break
        tool_rows: list[MessageDTO] = []
        if assistant is not None:
            tool_rows = [
                row for row in messages if row.role == "tool" and row.tool_call_id
            ]
        summary_rows: list[MessageDTO] = []
        if rolling_summary and rolling_summary.strip():
            summary_rows.append(
                MessageDTO(
                    id=UUID(int=0),
                    run_id=None,
                    session_id=self._session_id,
                    role="system",
                    content=f"== Session Context Summary ==\n{rolling_summary.strip()}",
                    tool_calls=None,
                    tool_call_id=None,
                    tool_name=None,
                    tool_arguments=None,
                    tool_result_reference=None,
                    created_at=datetime.min.replace(tzinfo=timezone.utc),
                )
            )
        combined = [*summary_rows, *prior_history, *messages]
        effective_prompt = (
            self.system_prompt_override
            if self.system_prompt_override is not None
            else config.system_prompt
        )
        return AssembledContext(
            model_messages=build_model_messages(effective_prompt, combined),
            assistant=assistant,
            tool_rows=tool_rows,
            tokens=estimate_tokens(combined),
            terminal_turn=bool(messages)
            and messages[-1].role == "assistant"
            and not messages[-1].tool_calls,
        )

    async def _compact_check(
        self,
        run: RunDTO,
        assembled: AssembledContext,
        messages: Sequence[MessageDTO],
    ) -> list[MessageDTO]:
        """Stage two: record a compaction request when the context is too large."""
        limit = int(self.context_token_limit * self.compact_ratio)
        if assembled.tokens <= limit:
            return list(messages)
        if self.compactor is not None:
            if self._last_noop_compact_len == len(messages):
                return list(messages)
            # Only invoke intra-run compaction when the current run itself has
            # grown beyond recent turns or owns the token overflow.
            run_tokens = estimate_tokens(messages)
            if len(messages) <= 6 and run_tokens <= limit:
                return list(messages)
            class _HybridMessage(dict[str, Any]):
                """Mapping + attribute wrapper so both CompactionService and MessageDTO consumers work."""

                def __init__(self, dto: MessageDTO) -> None:
                    data: dict[str, Any] = {
                        "id": str(dto.id),
                        "run_id": dto.run_id,
                        "session_id": dto.session_id,
                        "role": dto.role,
                        "content": dto.content,
                        "tool_calls": dto.tool_calls,
                        "tool_call_id": dto.tool_call_id,
                        "tool_name": dto.tool_name,
                        "tool_arguments": dto.tool_arguments,
                        "tool_result_reference": dto.tool_result_reference,
                        "created_at": dto.created_at,
                    }
                    super().__init__({k: v for k, v in data.items() if v is not None or k in ("role", "content")})
                    self._dto = dto

                def __getattr__(self, item: str) -> Any:
                    return getattr(self._dto, item)

            originals_by_id = {str(m.id): m for m in messages}
            hybrid_messages = [_HybridMessage(m) for m in messages]
            result: Any = await self.compactor.compact(run.id, hybrid_messages)  # type: ignore[arg-type]
            if hasattr(result, "messages") and isinstance(result.messages, Sequence):
                units_changed = getattr(result, "units_dropped", 1) + getattr(
                    result, "units_stubbed", 0
                )
                if units_changed == 0:
                    self._last_noop_compact_len = len(messages)
                    return list(messages)
                self._last_noop_compact_len = None
                from datetime import datetime, timezone
                from uuid import uuid4

                compacted_dtos: list[MessageDTO] = []
                now = datetime.now(timezone.utc)
                for item in result.messages:
                    if isinstance(item, MessageDTO):
                        compacted_dtos.append(item)
                        continue
                    raw_id = str(item.get("id") or "")
                    orig = originals_by_id.get(raw_id)
                    msg_id = orig.id if orig is not None else uuid4()
                    compacted_dtos.append(
                        MessageDTO(
                            id=msg_id,
                            run_id=run.id,
                            session_id=orig.session_id if orig is not None else self._session_id,
                            role=str(item.get("role", "assistant")),
                            content=item.get("content"),
                            tool_calls=item.get("tool_calls") if "tool_calls" in item else (orig.tool_calls if orig else None),
                            tool_call_id=item.get("tool_call_id") if "tool_call_id" in item else (orig.tool_call_id if orig else None),
                            tool_name=item.get("tool_name") if "tool_name" in item else (orig.tool_name if orig else None),
                            tool_arguments=item.get("tool_arguments") if "tool_arguments" in item else (orig.tool_arguments if orig else None),
                            tool_result_reference=item.get("tool_result_reference") if "tool_result_reference" in item else (orig.tool_result_reference if orig else None),
                            created_at=orig.created_at if orig is not None else now,
                        )
                    )
                replace_fn = getattr(self.journal, "replace_messages", None)
                if callable(replace_fn):
                    await replace_fn(run.id, compacted_dtos)
                return compacted_dtos
            if result:
                return await self.journal.list_messages(run.id)
        await self._record_step(
            run.id,
            "thought",
            {
                "stage": "compact_check",
                "estimated_tokens": assembled.tokens,
                "limit": limit,
                "compaction_required": self.compactor is None,
            },
        )
        return list(messages)

    async def _dispatch_calls(
        self,
        run: RunDTO,
        assembled: AssembledContext,
        call_ids: Sequence[str],
        partitions: Mapping[str, ToolPartition] | None = None,
    ) -> DispatchOutcome:
        """
        Stage five: satisfy the given tool call ids, or report what is missing.

        The stage is idempotent. A call that already has a tool row is reused and
        never runs again. A background call with a completed job gets its row. An
        approved external call runs. A rejected external call gets the structured
        rejection result. A pending approval or a pending job leaves the id
        outstanding.
        """
        outcome = DispatchOutcome()
        if assembled.assistant is None:
            return outcome
        policy = self.policy or PartitionPolicy.from_config(await self._config_for(run))

        rows = {str(row.tool_call_id): row for row in assembled.tool_rows}
        approvals = {row.tool_call_id: row for row in await self.journal.list_approvals(run.id)}
        jobs: dict[str, Any] | None = None

        for call in self._calls_by_id(assembled.assistant):
            if call.id not in call_ids:
                continue
            if call.id in rows:
                outcome.reused.append(call.id)
                continue

            partition = (partitions or {}).get(call.id) or policy.partition_for(call.name)

            if partition == "local":
                has_urgent = getattr(self.journal, "has_urgent_steering_event", None)
                if callable(has_urgent) and await has_urgent(run.id):
                    await self._write_tool_row(
                        run,
                        call,
                        {
                            "ok": False,
                            "status": "skipped",
                            "reason": "STEERED",
                            "message": "Skipped remaining tool call due to urgent steering directive.",
                        },
                    )
                    outcome.executed.append(call.id)
                    outcome.written.append(call.id)
                    continue
                await self._write_tool_row(run, call, await self._run_local(call))
                outcome.executed.append(call.id)
                outcome.written.append(call.id)
                continue

            if partition == "background":
                if jobs is None:
                    jobs = {
                        str(job.payload.get("tool_call_id")): job
                        for job in await self.journal.list_jobs(run.id)
                    }
                job = jobs.get(call.id)
                if job is None:
                    job = await self.journal.enqueue_job(
                        job_type=BACKGROUND_JOB_TYPE,
                        payload={
                            "run_id": str(run.id),
                            "kind": "tool_call",
                            "tool_call_id": call.id,
                            "tool_name": call.name,
                            "arguments": call.arguments,
                        },
                    )
                    outcome.jobs.append(job.id)
                    outcome.enqueued.append(call.id)
                elif job.status == "completed":
                    result = job.payload.get("result")
                    await self._write_tool_row(
                        run, call, result if isinstance(result, Mapping) else {}
                    )
                    outcome.resolved.append(call.id)
                    outcome.written.append(call.id)
                    continue
                elif job.status == "failed":
                    await self._write_tool_row(
                        run,
                        call,
                        {
                            "ok": False,
                            "error": job.last_error or "Background job failed",
                        },
                    )
                    outcome.resolved.append(call.id)
                    outcome.written.append(call.id)
                    continue
                outcome.awaiting.append(call.id)
                continue

            approval = approvals.get(call.id)
            if approval is None:
                approval = await self.journal.request_approval(
                    run_id=run.id,
                    tool_call_id=call.id,
                    tool_name=call.name,
                    arguments=call.arguments,
                )
                outcome.approvals.append(approval.id)
            if approval.status == "pending":
                outcome.awaiting.append(call.id)
                continue
            if approval.status == "approved":
                if call.name == "ask_user":
                    raw_note = approval.decision_note or ""
                    parsed_answers: Any = raw_note
                    if raw_note:
                        try:
                            decoded = json.loads(raw_note)
                            if isinstance(decoded, dict) and "answers" in decoded:
                                parsed_answers = decoded["answers"]
                            else:
                                parsed_answers = decoded
                        except (ValueError, TypeError):
                            parsed_answers = raw_note
                    await self._write_tool_row(
                        run,
                        call,
                        {
                            "ok": True,
                            "content": {
                                "status": "answered",
                                "answers": parsed_answers,
                            },
                            "artifact_ref": None,
                            "error": None,
                        },
                    )
                else:
                    import hashlib

                    effective_args = (
                        dict(approval.arguments)
                        if isinstance(approval.arguments, Mapping) and approval.arguments
                        else dict(call.arguments)
                    )
                    canonical = json.dumps(
                        {"tool_name": call.name, "arguments": effective_args},
                        sort_keys=True,
                        separators=(",", ":"),
                        default=str,
                        ensure_ascii=False,
                    )
                    expected_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
                    recorded_hash = getattr(approval, "payload_sha256", None)
                    if recorded_hash is not None and recorded_hash != expected_hash:
                        await self.journal.decide_approval(
                            approval.id,
                            status="blocked_by_guard",
                            note="Approval payload SHA-256 mismatch detected on worker resume.",
                        )
                        await self._write_tool_row(
                            run,
                            call,
                            {
                                "ok": False,
                                "status": "blocked_by_guard",
                                "error": "Approval payload hash mismatch; execution blocked.",
                            },
                        )
                        outcome.refused.append(call.id)
                        outcome.written.append(call.id)
                        continue
                    effective_call = ToolCall(
                        id=call.id, name=call.name, arguments=effective_args
                    )
                    ext_result = await self._run_external(effective_call)
                    if isinstance(ext_result, Mapping) and ext_result.get("status") == "blocked_by_guard":
                        await self.journal.decide_approval(
                            approval.id,
                            status="blocked_by_guard",
                            note=str(ext_result.get("error") or "Blocked by outbound egress guard."),
                        )
                    await self._write_tool_row(run, call, ext_result)
                outcome.resolved.append(call.id)
                outcome.written.append(call.id)
                continue
            if approval.status == "blocked_by_guard":
                await self._write_tool_row(
                    run,
                    call,
                    {
                        "ok": False,
                        "status": "blocked_by_guard",
                        "error": approval.decision_note or "Blocked by guard.",
                    },
                )
                outcome.refused.append(call.id)
                outcome.written.append(call.id)
                continue
            if approval.status in ("voided", "stale"):
                await self._write_tool_row(
                    run,
                    call,
                    {
                        "ok": False,
                        "status": "cancelled" if approval.status == "voided" else "stale",
                        "error": "USER_INTERRUPTED" if approval.status == "voided" else "STALE_APPROVAL",
                        "message": approval.decision_note or "Approval is no longer active.",
                    },
                )
                outcome.refused.append(call.id)
                outcome.written.append(call.id)
                continue
            await self._write_tool_row(
                run,
                call,
                {
                    **USER_REJECTED_RESULT,
                    "decision_note": approval.decision_note or "",
                },
            )
            outcome.refused.append(call.id)
            outcome.written.append(call.id)

        return outcome

    async def _run_local(self, call: ToolCall) -> Mapping[str, Any]:
        """Run one local tool. A broken executor becomes a failed tool result."""
        if self.tools is None:
            raise LoopDependencyMissing("the loop has no tool executor")
        try:
            result = await self.tools.execute(call.name, call.arguments)
        except Exception as exc:  # noqa: BLE001 - the barrier must stay satisfied
            return {"error": type(exc).__name__, "message": str(exc)}
        return result if isinstance(result, Mapping) else {"content": result}

    async def _run_external(self, call: ToolCall) -> Mapping[str, Any]:
        """Run one approved external tool. A broken executor becomes a result."""
        if self.tools is None:
            raise LoopDependencyMissing("the loop has no tool executor")
        try:
            result = await self.tools.execute_external(call.name, call.arguments)
        except Exception as exc:  # noqa: BLE001 - the barrier must stay satisfied
            return {"error": type(exc).__name__, "message": str(exc)}
        return result if isinstance(result, Mapping) else {"content": result}

    async def _write_tool_row(
        self, run: RunDTO, call: ToolCall, result: Mapping[str, Any]
    ) -> MessageDTO:
        """Write the one tool row that answers a tool call id."""
        row = await self.journal.append_message(
            MessageCreateDTO(
                role="tool",
                run_id=run.id,
                session_id=self._session_id,
                content=json.dumps(dict(result), default=str, sort_keys=True),
                tool_call_id=call.id,
                tool_name=call.name,
                tool_arguments=call.arguments,
            )
        )
        result_payload: dict[str, Any] = {
            "tool_call_id": call.id,
            "tool_name": call.name,
        }
        if isinstance(result, Mapping):
            res_dict = dict(result)
            clean_res: dict[str, Any] = {}
            for k, v in res_dict.items():
                if isinstance(v, str) and len(v) > 2000:
                    clean_res[k] = v[:2000] + "... [truncated]"
                else:
                    clean_res[k] = v
            result_payload["result"] = clean_res
        else:
            res_str = str(result)
            result_payload["result"] = res_str[:2000] + "... [truncated]" if len(res_str) > 2000 else res_str

        await self._record_step(
            run.id,
            "tool_result",
            result_payload,
        )
        await self._set_stage(run, stage_for_tool(call.name, call.arguments))
        return row

    async def _infer_streaming(
        self, run: RunDTO, model_messages: list[dict[str, Any]]
    ) -> LLMResponseDTO:
        """Stage three through the model's stream, recording deltas as they land.

        The streamed text is buffered and written as one ``message_delta`` step
        per batch, so a subscribed client keeps rendering the reply while the
        model is still generating without paying one journal commit per
        fragment. A batch closes when it reaches ``STREAM_DELTA_BATCH_CHARS``
        characters or ``STREAM_DELTA_BATCH_SECONDS`` seconds, whichever comes
        first, and the remainder always flushes before the stage ends. The
        steps carry the concatenated text in ``payload["delta"]``, in order, so
        the SSE reader still rebuilds the reply exactly.

        A producer task pumps the provider stream into a queue and the consumer
        waits on that queue with the remaining window as its timeout. The time
        bound therefore holds while the provider sends nothing: a timeout means
        the open batch is written, not that the stream stalled. The producer is
        cancelled and awaited on every exit path, and the remainder is flushed
        from a ``finally`` block so text that arrived before a provider failure
        still reaches the journal. ``anext`` is never wrapped in ``wait_for``,
        because cancelling that call throws into the async generator and closes
        the stream.

        Tool call fragments accumulate to one complete set and are emitted on
        their own steps only inside the summarised ``thought`` payload (the
        assistant row keeps them as ``tool_calls``). Falls back to a
        non-streaming ``complete`` for model clients without a stream.
        """
        if self.model is None:
            raise LoopDependencyMissing("the loop has no model client")
        stream_method = getattr(self.model, "stream_complete", None)
        if stream_method is None:
            return await self.model.complete(
                model_messages,
                tools=self.tool_schemas,
                temperature=0.0,
                tier="reasoning",
            )

        parts: list[str] = []
        pending: list[str] = []
        pending_chars = 0
        pending_since: float | None = None
        writing_announced = False
        tool_calls: list[LLMToolCallDTO] = []
        usage: dict[str, Any] = {}
        finish_reason = "stop"

        async def flush() -> None:
            """Write the buffered content fragments as one step event.

            The helper is idempotent: an empty batch is a no-op, so every exit
            path may call it without checking. The first write of a stream
            also moves the run stage to writing, once per stream.
            """
            nonlocal pending, pending_chars, pending_since, writing_announced
            if not pending:
                return
            if pending:
                delta = "".join(pending)
                pending = []
                pending_chars = 0
                await self._record_step(run.id, "message_delta", {"delta": delta})
                if not writing_announced:
                    writing_announced = True
                    await self._set_stage(run, STAGE_WRITING)
            pending_since = None

        def batch_timeout() -> float:
            """Return the seconds left before the open batch must be flushed."""
            if pending_since is None:
                return STREAM_DELTA_BATCH_SECONDS
            elapsed = time.monotonic() - pending_since
            return max(0.0, STREAM_DELTA_BATCH_SECONDS - elapsed)

        # The queue decouples the provider read from the flush clock: the
        # consumer can time out on an idle stream without cancelling the read.
        queue: asyncio.Queue[Any] = asyncio.Queue()
        end_of_stream = object()

        async def produce() -> None:
            """Pump the provider stream into the queue and always signal the end."""
            try:
                async for chunk in stream_method(
                    model_messages,
                    tools=self.tool_schemas,
                    temperature=0.0,
                    tier="reasoning",
                ):
                    # The queue is unbounded, so this never blocks and never
                    # needs cancellation handling of its own.
                    queue.put_nowait(chunk)
            finally:
                queue.put_nowait(end_of_stream)

        producer = asyncio.create_task(produce())
        interrupted_reason: str | None = None
        last_interrupt_check = time.monotonic()

        async def _check_interrupt() -> str | None:
            latest_run = await self.journal.get_run(run.id)
            if latest_run is not None:
                if (
                    getattr(latest_run, "cancel_requested_at", None) is not None
                    or latest_run.status == "failed"
                ):
                    return "cancelled"
                if latest_run.status == "paused_by_user":
                    return "paused_by_user"
            has_urgent = getattr(self.journal, "has_urgent_steering_event", None)
            if callable(has_urgent) and await has_urgent(run.id):
                return "urgent_steering"
            return None

        try:
            while True:
                now_mono = time.monotonic()
                if (now_mono - last_interrupt_check) >= _INTERRUPT_POLL_SECONDS:
                    last_interrupt_check = now_mono
                    reason = await _check_interrupt()
                    if reason is not None:
                        interrupted_reason = reason
                        break
                try:
                    wait_for_seconds = min(batch_timeout(), _INTERRUPT_POLL_SECONDS)
                    item = await asyncio.wait_for(
                        queue.get(), timeout=wait_for_seconds
                    )
                except TimeoutError:
                    # No fragment arrived inside the window; check interrupts and close due batches.
                    last_interrupt_check = time.monotonic()
                    reason = await _check_interrupt()
                    if reason is not None:
                        interrupted_reason = reason
                        break
                    await flush()
                    continue
                if item is end_of_stream:
                    break
                chunk = item
                if chunk.delta_content:
                    parts.append(chunk.delta_content)
                    pending.append(chunk.delta_content)
                    pending_chars += len(chunk.delta_content)
                    if pending_since is None:
                        pending_since = time.monotonic()
                    if pending_chars >= STREAM_DELTA_BATCH_CHARS:
                        await flush()
                for fragment in chunk.tool_call_chunks or []:
                    call = LLMToolCallDTO(
                        id=str(fragment.get("id") or f"call_{len(tool_calls) + 1}"),
                        name=str(fragment.get("name") or ""),
                        arguments=fragment.get("arguments") or {},
                    )
                    tool_calls.append(call)
                if chunk.usage:
                    usage = chunk.usage
                    finish_reason = chunk.finish_reason or finish_reason
                if chunk.finish_reason:
                    finish_reason = chunk.finish_reason
        finally:
            # Every exit path stops the producer: normal end, interrupt, provider failure
            # and outer cancellation all leave the task cancelled and awaited.
            producer.cancel()
            producer_error: BaseException | None = None
            try:
                await producer
            except asyncio.CancelledError:
                pass
            except BaseException as exc:  # noqa: BLE001 - re-raised after the flush
                producer_error = exc
            if interrupted_reason is None:
                # The text produced before completion/failure is kept only when not aborted.
                await flush()
            if producer_error is not None and interrupted_reason is None:
                raise producer_error

        if interrupted_reason is not None:
            discarded = sum(len(p) for p in parts) + pending_chars
            raise _StreamInterrupted(interrupted_reason, discarded_chars=discarded)

        content = "".join(parts) or None
        prompt_tokens = int(usage.get("prompt_tokens", 0))
        completion_tokens = int(usage.get("completion_tokens", 0))
        return LLMResponseDTO(
            content=content,
            tool_calls=tool_calls,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            finish_reason=finish_reason,
            model="",
        )

    async def _record_assistant(
        self, run: RunDTO, response: LLMResponseDTO
    ) -> MessageDTO:
        """Persist the assistant message of one model call."""
        calls = [
            ToolCall(id=call.id, name=call.name, arguments=dict(call.arguments)).to_wire()
            for call in response.tool_calls
        ]
        assistant = await self.journal.append_message(
            MessageCreateDTO(
                role="assistant",
                run_id=run.id,
                session_id=self._session_id,
                content=response.content,
                tool_calls=calls or None,
            )
        )
        await self._record_step(
            run.id,
            "thought",
            {
                "content": response.content,
                "tool_call_ids": [call["id"] for call in calls],
                "prompt_tokens": response.prompt_tokens,
                "total_tokens": response.total_tokens,
            },
        )
        return assistant

    async def _record_dispatch(
        self,
        run: RunDTO,
        config: AgentConfigDTO,
        outcome: DispatchOutcome,
        response: LLMResponseDTO | None = None,
    ) -> RunDTO:
        """Stage six: write the steps, the usage and the next run status."""
        if outcome.approvals:
            approval_rows = {
                row.id: row for row in await self.journal.list_approvals(run.id)
            }
            for approval_id in outcome.approvals:
                row = approval_rows.get(approval_id)
                step_payload: dict[str, Any] = {"approval_id": str(approval_id)}
                if row is not None:
                    step_payload["tool_name"] = row.tool_name
                    step_payload["tool_call_id"] = row.tool_call_id
                    step_payload["arguments"] = dict(row.arguments or {})
                await self._record_step(
                    run.id, "approval_required", step_payload
                )

        latest_run = await self.journal.get_run(run.id)
        if latest_run is not None and (
            RunStateMachine.is_terminal(latest_run.status)
            or latest_run.status == "paused_by_user"
            or getattr(latest_run, "cancel_requested_at", None) is not None
        ):
            token_usage = self._usage(run, response) if response is not None else None
            if getattr(latest_run, "cancel_requested_at", None) is not None and not RunStateMachine.is_terminal(latest_run.status):
                return await self.journal.update_run(run.id, status="failed", token_usage=token_usage)
            if token_usage is not None:
                return await self.journal.update_run(run.id, token_usage=token_usage)
            return latest_run

        status = await self._next_status(run, outcome)
        token_usage = None
        if response is not None:
            token_usage = self._usage(run, response)
        RunStateMachine.require(run.status, status, run.id)
        run = await self.journal.update_run(
            run.id, status=status, token_usage=token_usage
        )
        if run.status in ("awaiting_approval", "awaiting_background_job"):
            run = await self._set_stage(run, stage_for_status(run.status))
        return run

    async def _next_status(self, run: RunDTO, outcome: DispatchOutcome) -> str:
        """Return the status that the run must hold after a dispatch."""
        if not outcome.awaiting:
            return "running"
        approvals = await self.journal.list_approvals(run.id)
        pending = [
            row.tool_call_id for row in approvals if row.status == "pending"
        ]
        if any(call_id in pending for call_id in outcome.awaiting):
            return "awaiting_approval"
        return "awaiting_background_job"

    async def _record_completion(
        self,
        run: RunDTO,
        response: LLMResponseDTO | None = None,
        content: str | None = None,
    ) -> RunDTO:
        """Record a final answer and complete the run.

        Args:
            run: The current run row.
            response: The model response of this turn, or None after a restart.
            content: The final text, when it already sits in a message row.

        Returns:
            The completed run.
        """
        RunStateMachine.require(run.status, "completed", run.id)
        token_usage = self._usage(run, response) if response is not None else None
        run = await self.journal.update_run(
            run.id, status="completed", token_usage=token_usage
        )
        final = content if content is not None else ""
        if response is not None and response.content:
            final = final or response.content
        await self._record_step(run.id, "run_completed", {"content": final})
        return run

    # -- helpers ----------------------------------------------------------

    async def _set_stage(self, run: RunDTO, label: str | None) -> RunDTO:
        """Write a stage label, but only when the label changes.

        Returns the fresh run row so callers never keep a stale stage.
        """
        if label is None:
            return run
        updated = await set_run_stage(self.journal, run.id, label)
        return updated if updated is not None else run

    @staticmethod
    def _calls_by_id(assistant: MessageDTO) -> list[ToolCall]:
        """Return the tool calls of an assistant row in call order."""
        return [ToolCall.from_wire(call) for call in assistant.tool_calls or []]

    @staticmethod
    def _usage(run: RunDTO, response: LLMResponseDTO) -> dict[str, int]:
        """Add the usage of one model call to the stored usage."""
        previous = dict(run.token_usage or {})
        prompt = int(previous.get("prompt", 0)) + int(response.prompt_tokens)
        completion = int(previous.get("completion", 0)) + int(
            response.completion_tokens
        )
        # Some providers leave total_tokens at zero. The total is the sum of the
        # two counters, so derive it instead of trusting a missing field.
        return {
            "prompt": prompt,
            "completion": completion,
            "total": prompt + completion,
            "last_prompt": int(response.prompt_tokens),
        }

    async def _record_step(
        self, run_id: UUID, event_type: str, payload: dict[str, Any]
    ) -> None:
        """Append one step event to the journal (or stream ephemeral deltas in memory).

        In inline Cloud Run mode, ``message_delta`` chunks publish straight onto
        :data:`RUN_EVENT_BUS` without paying a remote Postgres row-lock + INSERT +
        COMMIT per 48-char fragment. Durable steps still advance past the local
        sequence floor so client step ordering remains strictly monotonic.
        """
        from src.config.settings import get_settings
        from src.modules.runs.repository import RunStepDTO
        from src.modules.runs.stream import RUN_EVENT_BUS

        if (
            event_type == "message_delta"
            and getattr(get_settings(), "RUN_DISPATCH_MODE", "worker") == "inline"
            and RUN_EVENT_BUS.is_locally_active(run_id)
        ):
            seq = self._local_step_seq.get(run_id, 0) + 1
            self._local_step_seq[run_id] = seq
            RUN_EVENT_BUS.publish_step(
                RunStepDTO(
                    id=uuid4(),
                    run_id=run_id,
                    step_number=seq,
                    event_type=event_type,
                    payload=dict(payload),
                    created_at=datetime.now(timezone.utc),
                )
            )
            return

        next_floor = self._local_step_seq.get(run_id, 0) + 1
        step = await self.journal.append_step(
            RunStepCreateDTO(
                run_id=run_id,
                step_number=next_floor,
                event_type=event_type,
                payload=payload,
            )
        )
        self._local_step_seq[run_id] = step.step_number
        # The step journal is a live feed and the SSE reader has its own session,
        # so each step must leave the transaction before subscribers wake.
        await self.journal.checkpoint()
        RUN_EVENT_BUS.publish_step(step)

    @staticmethod
    def _iteration(
        run: RunDTO,
        stages: Sequence[str],
        outcome: DispatchOutcome,
        model_called: bool = False,
    ) -> LoopIteration:
        """Build the iteration summary."""
        return LoopIteration(
            run=run,
            stages=tuple(stages),
            model_called=model_called,
            executed=tuple(outcome.executed),
            written=tuple(outcome.written),
            jobs=tuple(str(job_id) for job_id in outcome.jobs),
            approvals=tuple(str(approval_id) for approval_id in outcome.approvals),
            awaiting=tuple(outcome.awaiting),
        )
