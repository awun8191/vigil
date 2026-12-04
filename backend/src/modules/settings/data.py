"""Pydantic v2 request/response wire schemas for the settings module."""
from datetime import datetime
from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


BrowserDriverChoice = Literal["auto", "cdp", "firecrawl", "mcp", "disabled"]
ReasoningEffortChoice = Literal["low", "medium", "high"]


class UserSettingsResponse(BaseModel):
    """Outbound representation of user preferences and caps."""
    model_config = ConfigDict(from_attributes=True)

    user_id: UUID
    spending_cap_usd_monthly: float = Field(..., description="Monthly LLM spend cap in USD.")
    polling_interval_seconds: int = Field(..., description="Connector background poll cadence.")
    approval_defaults: dict[str, str] = Field(..., description="Default approval policy mapping.")
    preferred_model_tier: str = Field(..., description="Preferred inference tier.")
    default_browser_driver: str = Field(default="auto", description="Default CUA browser driver.")
    disabled_browser_drivers: list[str] = Field(
        default_factory=list,
        description="Browser drivers explicitly disabled by the user.",
    )
    sandbox_internet_enabled: bool = Field(
        default=False,
        description="Whether sandbox containers allow outbound internet access.",
    )
    main_agent_max_iterations: int = Field(
        default=40,
        ge=1,
        le=200,
        description="Maximum loop iterations allowed for the primary agent.",
    )
    subagent_max_iterations: int = Field(
        default=15,
        ge=1,
        le=100,
        description="Maximum loop iterations allowed per delegated subagent.",
    )
    main_agent_reasoning_effort: ReasoningEffortChoice = Field(
        default="medium",
        description="Default reasoning effort level (low, medium, high) for the main agent.",
    )
    subagent_reasoning_effort: ReasoningEffortChoice = Field(
        default="medium",
        description="Default reasoning effort level (low, medium, high) for delegated subagents.",
    )
    background_task_ttl_seconds: int = Field(
        default=1800,
        ge=30,
        le=86400,
        description="Default expiration TTL in seconds for background tasks.",
    )
    subagent_ttl_seconds: int = Field(
        default=900,
        ge=30,
        le=86400,
        description="Default expiration TTL in seconds for delegated subagents.",
    )
    preferred_model_provider: str = Field(
        default="",
        description="Selected LLM provider slug (e.g. meta, xiaomi, google, openrouter, opencode).",
    )
    preferred_model_id: str = Field(
        default="",
        description="Selected LLM model identifier within the chosen provider.",
    )
    recommender_enabled: bool = Field(
        default=True,
        description="Whether periodic proactive task recommendations run in background.",
    )
    recommender_model: str = Field(
        default="",
        description="Optional override model identifier for the task recommender.",
    )
    recommender_effort: ReasoningEffortChoice = Field(
        default="low",
        description="Reasoning effort level (low, medium, high) for the task recommender.",
    )
    blocker_escalation_mode: Literal["dry-run", "live"] = Field(
        default="dry-run",
        description="Blocker escalation delivery mode: dry-run (audit log only) or live (push notifications).",
    )


class UserSettingsUpdateRequest(BaseModel):
    """Inbound request to update user preferences."""
    spending_cap_usd_monthly: float | None = Field(default=None, ge=0.0)
    polling_interval_seconds: int | None = Field(default=None, ge=30)
    approval_defaults: dict[str, str] | None = None
    preferred_model_tier: str | None = None
    default_browser_driver: BrowserDriverChoice | None = None
    disabled_browser_drivers: list[Literal["firecrawl", "cdp", "mcp"]] | None = None
    sandbox_internet_enabled: bool | None = None
    main_agent_max_iterations: int | None = Field(default=None, ge=1, le=200)
    subagent_max_iterations: int | None = Field(default=None, ge=1, le=100)
    main_agent_reasoning_effort: ReasoningEffortChoice | None = None
    subagent_reasoning_effort: ReasoningEffortChoice | None = None
    background_task_ttl_seconds: int | None = Field(default=None, ge=30, le=86400)
    subagent_ttl_seconds: int | None = Field(default=None, ge=30, le=86400)
    preferred_model_provider: str | None = Field(default=None, max_length=64)
    preferred_model_id: str | None = Field(default=None, max_length=255)
    recommender_enabled: bool | None = None
    recommender_model: str | None = Field(default=None, max_length=255)
    recommender_effort: ReasoningEffortChoice | None = None
    blocker_escalation_mode: Literal["dry-run", "live"] | None = None


class CatalogModelItem(BaseModel):
    """One selectable LLM entry within a provider catalog."""

    id: str
    display_name: str
    tier: str = "reasoning"
    vision: bool = False
    free: bool = False
    context_window: int | None = None
    prompt_micros_per_mtok: int | None = None
    completion_micros_per_mtok: int | None = None
    notes: str = ""
    source: str = "catalog"


class ProviderCatalogItem(BaseModel):
    """Provider entry with credential status and available models."""

    slug: str
    display_name: str
    default_base_url: str
    vault_key: str
    key_aliases: list[str] = Field(default_factory=list)
    hint: str = ""
    supports_public_access: bool = False
    has_key: bool = False
    key_source: str = "missing"
    default_model_id: str
    models: list[CatalogModelItem] = Field(default_factory=list)


class ModelCatalogResponse(BaseModel):
    """Complete platform provider and model catalog for the model picker."""

    active_provider: str
    active_model_id: str
    providers: list[ProviderCatalogItem]
    seeded_from_db: bool = True


class AuditLogResponse(BaseModel):
    """Outbound representation of a security or operational audit entry."""
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    actor: str
    action: str
    subject: str
    details: dict[str, Any]
    created_at: datetime


class SystemLimitsResponse(BaseModel):
    """Outbound system-wide resource limits and timeouts."""
    max_steps_per_run: int = 40
    max_cost_usd_per_run: float = 0.50
    run_timeout_seconds: int = 900
    docker_memory_limit: str = "1024m"


class MonthlySpendResponse(BaseModel):
    """Accumulated LLM spend for the current UTC month, plus the caps it reads against."""

    spent_usd_monthly: float = Field(..., description="Summed run cost_micros since month start, in USD.")
    monthly_cap_usd: float = Field(..., description="User monthly LLM spend cap in USD.")
    per_run_cap_usd: float = Field(..., description="System per-run cost cap in USD.")
    month_start: datetime = Field(..., description="UTC start of the month the sum covers.")
