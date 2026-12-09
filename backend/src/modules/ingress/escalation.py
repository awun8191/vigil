"""Isolated escalation sub-agent runner (zero primary-chat interruption)."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from src.integrations.pubsub import EscalationEnvelope

#: Strict read-only + card-raising tool allowlist for untrusted webhook escalations.
ESCALATION_ALLOWED_TOOLS: frozenset[str] = frozenset(
    {
        "memory_search",
        "read_document",
        "manage_tasks",
        "raise_card",
    }
)

#: External side-effect tools hard-blocked inside escalation sub-agents.
ESCALATION_BLOCKED_TOOLS: frozenset[str] = frozenset(
    {
        "gmail_send",
        "bash",
        "ask_user",
        "write",
        "edit",
        "deliver_file",
    }
)


def is_tool_allowed_for_escalation(tool_name: str) -> bool:
    """Return True only when ``tool_name`` is safe inside an untrusted webhook escalation."""
    cleaned = tool_name.strip()
    if cleaned in ESCALATION_BLOCKED_TOOLS:
        return False
    return cleaned in ESCALATION_ALLOWED_TOOLS


def is_within_quiet_hours(
    *,
    now_hour: int,
    quiet_start: int,
    quiet_end: int,
) -> bool:
    """Return True when ``now_hour`` (0–23) falls inside the user's quiet-hours window."""
    if quiet_start == quiet_end:
        return False
    if quiet_start < quiet_end:
        return quiet_start <= now_hour < quiet_end
    return now_hour >= quiet_start or now_hour < quiet_end


@dataclass(frozen=True)
class EscalationRunSpec:
    """Detached run parameters guaranteeing primary chat thread isolation."""

    origin: str = "escalation_subagent"
    thread_id: None = None
    allowed_tools: tuple[str, ...] = tuple(sorted(ESCALATION_ALLOWED_TOOLS))
    event_id: str = ""
    user_id: str = ""
    source: str = ""
    external_id: str = ""
    urgency: str = "medium"
    suppressed_by_quiet_hours: bool = False
    suppressed_by_daily_cap: bool = False


def build_isolated_escalation_spec(
    envelope: EscalationEnvelope,
    *,
    daily_ambient_cards_sent: int = 0,
    max_daily_ambient_cards: int = 6,
    quiet_start: int = 22,
    quiet_end: int = 7,
    now_utc: datetime | None = None,
) -> EscalationRunSpec:
    """Construct an isolated escalation specification with quiet-hours & daily-cap guards."""
    moment = now_utc or datetime.now(timezone.utc)
    quiet = is_within_quiet_hours(
        now_hour=moment.hour,
        quiet_start=quiet_start,
        quiet_end=quiet_end,
    )
    capped = daily_ambient_cards_sent >= max_daily_ambient_cards
    return EscalationRunSpec(
        origin="escalation_subagent",
        thread_id=None,
        allowed_tools=tuple(sorted(ESCALATION_ALLOWED_TOOLS)),
        event_id=envelope.event_id,
        user_id=envelope.user_id,
        source=envelope.source,
        external_id=envelope.external_id,
        urgency=envelope.urgency,
        suppressed_by_quiet_hours=quiet and envelope.urgency != "critical",
        suppressed_by_daily_cap=capped and envelope.urgency != "critical",
    )


def filter_escalation_tools(tool_names: list[str]) -> list[str]:
    """Strip every blocked or non-allowlisted tool before creating an escalation run."""
    return [name for name in tool_names if is_tool_allowed_for_escalation(name)]
