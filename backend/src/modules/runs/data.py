"""Pydantic v2 request/response wire schemas for the runs module."""
from datetime import datetime
from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator


class RunAttachmentItem(BaseModel):
    """Metadata for a file attached to a user message and staged inside /workspace."""

    name: str = Field(..., min_length=1, max_length=255, description="Safe file name.")
    workspace_path: str = Field(
        ...,
        min_length=1,
        description="Container path inside /workspace (for example /workspace/report.pdf).",
    )
    host_path: str | None = Field(
        default=None,
        description="Host workspace file path where the uploaded bytes are stored.",
    )
    content_type: str = Field(
        default="application/octet-stream",
        description="MIME type of the attachment.",
    )
    size_bytes: int = Field(default=0, ge=0, description="File size in bytes.")
    sha256: str | None = Field(default=None, description="SHA-256 hex digest.")
    preview: str | None = Field(
        default=None,
        description="Optional short text preview or extracted metadata.",
    )


class RunUploadResponse(BaseModel):
    """Response from POST /api/v1/runs/uploads containing staged attachment descriptors."""

    files: list[RunAttachmentItem] = Field(default_factory=list)


class RunCreateRequest(BaseModel):
    """Inbound request to trigger a new agent execution run."""
    config_id: UUID = Field(..., description="Target AgentConfig UUID.")
    card_id: UUID | None = Field(default=None, description="Optional initiating Card UUID.")
    initial_prompt: str | None = Field(default=None, description="Optional prompt override.")
    session_id: UUID | None = Field(
        default=None,
        description=(
            "Optional chat session that owns the run. That session receives a memory index "
            "job when the run completes."
        ),
    )
    project_id: UUID | None = Field(
        default=None,
        description="Optional scoped project workspace UUID attached to this run.",
    )
    attachments: list[RunAttachmentItem] = Field(
        default_factory=list,
        description="Optional uploaded file attachments staged in /workspace for this run.",
    )

    @field_validator("card_id", "session_id", "project_id", mode="before")
    @classmethod
    def _blank_id_is_absent(cls, value: object) -> object:
        """Treat a blank id as an absent id.

        A client with no session yet sends ``""`` rather than omitting the
        field, and the UUID check would then reject the whole request with
        "invalid length: found 0". Absent and blank mean the same thing here.
        """
        if isinstance(value, str) and not value.strip():
            return None
        return value


class AgentConfigResponse(BaseModel):
    """Outbound agent configuration, without the system prompt text."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(..., description="Agent config UUID.")
    name: str = Field(..., description="Unique config name.")
    model: str = Field(..., description="Reasoning model name.")
    tools: list[str] = Field(default_factory=list, description="Enabled tool names.")
    skills: list[str] = Field(default_factory=list, description="Enabled skill names.")
    memory_scopes: list[str] = Field(default_factory=list, description="Memory scopes the run indexes.")
    limits: dict[str, Any] = Field(default_factory=dict, description="Config level limits.")


class RunMessageResponse(BaseModel):
    """Wire representation of one message row of a run's transcript."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(..., description="Message UUID.")
    run_id: UUID | None = Field(
        default=None, description="Owning run UUID when this row belongs to a run."
    )
    role: str = Field(..., description="user, assistant, system, or tool.")
    content: str | None = Field(
        default=None, description="Message text; tool rows carry their result here."
    )
    created_at: datetime = Field(..., description="Row creation timestamp.")


class RunSteerRequest(BaseModel):
    """Inbound request to steer an active run (typically a background subagent)."""

    instruction: str = Field(..., min_length=1, max_length=4000, description="Mid-run steering directive.")
    priority: Literal["next_step", "urgent"] = Field(
        default="next_step",
        description="Whether to inject at the next reasoning turn or short-circuit remaining queued local tool calls.",
    )


class RunSteerResponse(BaseModel):
    """Confirmation that a steering instruction has been queued for an active run."""

    id: UUID = Field(..., description="Steering event UUID.")
    run_id: UUID = Field(..., description="Target run UUID.")
    source: Literal["user", "parent_agent"] = Field(..., description="Origin of the steering instruction.")
    priority: Literal["next_step", "urgent"] = Field(..., description="Delivery priority.")
    instruction: str = Field(..., description="Queued instruction text.")
    created_at: datetime = Field(..., description="Timestamp queued.")


class RunStepResponse(BaseModel):
    """Wire representation of an execution step event."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(..., description="Step UUID.")
    run_id: UUID = Field(..., description="Parent run UUID.")
    step_number: int = Field(..., description="Monotonically increasing step counter.")
    event_type: Literal[
        "thought",
        "tool_call",
        "tool_result",
        "message_delta",
        "approval_required",
        "steering_applied",
        "turn_interrupted",
        "run_paused",
        "run_resumed",
        "subagent.completed",
        "run_completed",
        "run_failed",
        "compaction",
    ] = Field(
        ..., description="Step event category."
    )
    payload: dict[str, Any] = Field(..., description="Event specific payload.")
    created_at: datetime = Field(..., description="Event emission timestamp.")


class RunResponse(BaseModel):
    """Wire representation of an agent execution run."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID = Field(..., description="Unique run UUID.")
    config_id: UUID = Field(..., description="Associated AgentConfig UUID.")
    card_id: UUID | None = Field(default=None, description="Triggering Card UUID.")
    project_id: UUID | None = Field(default=None, description="Optional scoped Project UUID.")
    parent_run_id: UUID | None = Field(default=None, description="Parent run if sub-agent run.")
    depth: int = Field(default=0, description="Nesting depth of the run.")
    status: Literal[
        "queued",
        "running",
        "awaiting_approval",
        "awaiting_background_job",
        "paused_by_user",
        "completed",
        "failed",
    ] = Field(..., description="Current execution state.")
    started_at: datetime = Field(..., description="Execution start timestamp.")
    ended_at: datetime | None = Field(default=None, description="Completion timestamp.")
    current_stage: str | None = Field(
        default=None, description="Latest fixed stage label of the run."
    )
    cancel_requested_at: datetime | None = Field(
        default=None, description="Timestamp when hard interrupt/cancellation was requested."
    )
    token_usage: dict[str, int] = Field(default_factory=dict, description="Token consumption metrics.")
    cost_micros: int = Field(
        default=0, description="Total run cost in integer micros. This is the source of truth."
    )
    cost_usd: float = Field(
        default=0.0, description="The same cost in major units, for display only."
    )


class RunCancelResponse(BaseModel):
    """Confirmation of run cancellation."""
    run_id: UUID
    status: str
    cancelled_at: datetime


class ContextUsageResponse(BaseModel):
    """Live estimate and last reported size of the context sent to the model provider."""

    session_id: UUID
    model: str
    context_limit_tokens: int
    compaction_threshold_tokens: int
    estimated_tokens: int
    system_prompt_tokens: int
    tool_schemas_tokens: int
    tool_count: int
    history_tokens: int
    rolling_summary_tokens: int
    uncompacted_turns: int
    last_provider_prompt_tokens: int | None = None
    last_run_id: UUID | None = None
    last_run_status: str | None = None
    last_run_at: datetime | None = None


class SubagentDocumentRef(BaseModel):
    """Document/artifact generated or referenced by a subagent run."""

    name: str
    path: str | None = None
    artifact_id: UUID | None = None
    kind: str | None = None
    relation: Literal["generated", "referenced"] = "referenced"


class SubagentRunResponse(BaseModel):
    """Durable subagent metadata, compressed provenance summary, and optional full archived output."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    run_id: UUID
    parent_run_id: UUID
    session_id: UUID | None = None
    role: str
    task_prompt: str | None = None
    reasoning_effort: str | None = None
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    full_output: str | None = None
    compressed_summary: str | None = None
    error: str | None = None
    step_count: int = 0
    token_usage: dict[str, int] = Field(default_factory=dict)
    cost_micros: int = 0
    cost_usd: float = 0.0
    documents: list[SubagentDocumentRef] = Field(default_factory=list)
    viewed_at: datetime | None = None
    injected_at: datetime | None = None
    created_at: datetime
    completed_at: datetime | None = None
