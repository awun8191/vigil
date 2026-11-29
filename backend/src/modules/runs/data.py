"""Pydantic v2 request/response wire schemas for the runs module."""
from datetime import datetime
from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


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
        "completed",
        "failed",
    ] = Field(..., description="Current execution state.")
    started_at: datetime = Field(..., description="Execution start timestamp.")
    ended_at: datetime | None = Field(default=None, description="Completion timestamp.")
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
