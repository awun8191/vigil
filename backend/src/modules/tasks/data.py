"""Pydantic v2 request and response wire schemas for tasks and Today View."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TaskCreateRequest(BaseModel):
    """Inbound payload to create a For You or For Vigil task."""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(..., min_length=1, max_length=500)
    assignee: Literal["user", "vigil"] = "user"
    notes: str | None = Field(default=None, max_length=10000)
    status: Literal[
        "pending",
        "in_progress",
        "awaiting_approval",
        "completed",
        "paused",
        "failed",
    ] = "pending"
    due_at: datetime | None = None
    scheduled_at: datetime | None = None
    recurrence_rule: str | None = Field(default=None, max_length=128)
    instruction: str | None = Field(default=None, max_length=12000)
    done_criteria: str | None = Field(default=None, max_length=2000)
    approval_policy: Literal["require_approval", "pre_approved", "none"] = (
        "require_approval"
    )


class TaskUpdateRequest(BaseModel):
    """Partial update payload for an existing task."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=500)
    notes: str | None = Field(default=None, max_length=10000)
    assignee: Literal["user", "vigil"] | None = None
    status: Literal[
        "pending",
        "in_progress",
        "awaiting_approval",
        "completed",
        "paused",
        "failed",
    ] | None = None
    due_at: datetime | None = None
    scheduled_at: datetime | None = None
    recurrence_rule: str | None = Field(default=None, max_length=128)
    instruction: str | None = Field(default=None, max_length=12000)
    done_criteria: str | None = Field(default=None, max_length=2000)
    approval_policy: Literal["require_approval", "pre_approved", "none"] | None = None


class TaskResponse(BaseModel):
    """Outbound wire schema for one persistent task."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    assignee: str
    title: str
    notes: str | None = None
    status: str
    due_at: datetime | None = None
    scheduled_at: datetime | None = None
    recurrence_rule: str | None = None
    instruction: str | None = None
    done_criteria: str | None = None
    approval_policy: str
    last_run_id: UUID | None = None
    next_run_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ProbeStateResponse(BaseModel):
    """Honest fail-soft probe result for one Today View section."""

    model_config = ConfigDict(from_attributes=True)

    status: Literal["ok", "unconfigured", "error"]
    items: list[dict[str, Any]] = Field(default_factory=list)
    meta: dict[str, Any] = Field(default_factory=dict)
    error: str | None = None


class TodayResponse(BaseModel):
    """Aggregated Today View payload across all four honest probes."""

    model_config = ConfigDict(from_attributes=True)

    generated_at: datetime
    for_you: ProbeStateResponse
    for_vigil: ProbeStateResponse
    blockers: ProbeStateResponse
    recommended_move: dict[str, Any] | None = None
    recommended_move_status: Literal["ok", "unconfigured", "error"] = "unconfigured"


class TaskRecommendationResponse(BaseModel):
    """Outbound wire schema for one evidence-backed task recommendation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    assignee: Literal["user", "vigil"]
    title: str
    rationale: str
    evidence_quote: str
    source_kind: str
    proposed_instruction: str | None = None
    proposed_recurrence_rule: str | None = None
    proposed_due_at: datetime | None = None
    status: Literal["pending", "accepted", "dismissed"]
    accepted_task_id: UUID | None = None
    cost_micros: int = 0
    created_at: datetime
    decided_at: datetime | None = None
    expires_at: datetime | None = None


class RecommenderRunResponse(BaseModel):
    """Summary returned when triggering a task recommender pass."""

    generated_count: int = 0
    skipped_unchanged: bool = False
    disabled: bool = False
    input_hash: str = ""
    cost_micros: int = 0
    model_used: str = ""
    recommendations: list[TaskRecommendationResponse] = Field(default_factory=list)


class AcceptRecommendationRequest(BaseModel):
    """Optional override when accepting a recommendation into For You or For Vigil."""

    model_config = ConfigDict(extra="forbid")

    assignee: Literal["user", "vigil"] | None = None
    run_now: bool = False


class TaskSendToChatResponse(BaseModel):
    """Confirmation returned when a compressed For Vigil task summary is added to Chat."""

    session_id: UUID
    message_id: UUID
    run_id: UUID | None = None
    summary: str
