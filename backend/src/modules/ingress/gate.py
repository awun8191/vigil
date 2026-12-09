"""Thin decision-model relevance gate replacing multi-stage Jev triage."""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
import json
from typing import Any, Literal, Protocol

from src.integrations.pubsub import EscalationEnvelope, PubSubPublisher

TriageVerdict = Literal["ignore", "surface_card", "escalate_subagent"]
TriageUrgency = Literal["low", "medium", "high", "critical"]

_ALLOWED_VERDICTS = frozenset({"ignore", "surface_card", "escalate_subagent"})
_ALLOWED_URGENCIES = frozenset({"low", "medium", "high", "critical"})


@dataclass(frozen=True)
class GateInput:
    """Compact event metadata scored by the thin decision gate (never raw full bodies)."""

    event_id: str
    user_id: str
    source: str
    external_id: str
    sender: str
    subject: str
    snippet: str
    user_context: str = ""


@dataclass(frozen=True)
class GateDecision:
    """Structured output from the single-call decision gate."""

    verdict: TriageVerdict
    relevance: float
    urgency: TriageUrgency


class DecisionModelClient(Protocol):
    """Minimal protocol for a fast classifier model returning JSON text."""

    async def complete(
        self,
        messages: list[dict[str, Any]],
        *,
        tier: str = "fast",
        temperature: float = 0.0,
    ) -> Any:
        ...


def _parse_gate_json(raw_text: str) -> GateDecision:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:].strip()
    try:
        parsed = json.loads(cleaned)
    except ValueError:
        return GateDecision(verdict="ignore", relevance=0.0, urgency="low")
    if not isinstance(parsed, Mapping):
        return GateDecision(verdict="ignore", relevance=0.0, urgency="low")

    verdict_raw = str(parsed.get("verdict") or "ignore").strip().lower()
    verdict: TriageVerdict = verdict_raw if verdict_raw in _ALLOWED_VERDICTS else "ignore"  # type: ignore[assignment]

    urgency_raw = str(parsed.get("urgency") or "low").strip().lower()
    urgency: TriageUrgency = urgency_raw if urgency_raw in _ALLOWED_URGENCIES else "low"  # type: ignore[assignment]

    try:
        relevance = max(0.0, min(1.0, float(parsed.get("relevance", 0.0))))
    except (TypeError, ValueError):
        relevance = 0.0

    return GateDecision(verdict=verdict, relevance=relevance, urgency=urgency)


async def evaluate_event_relevance(
    event: GateInput,
    model: DecisionModelClient,
    *,
    publisher: PubSubPublisher | None = None,
    escalation_topic: str = "vigil-escalations",
) -> tuple[GateDecision, str | None]:
    """Run one lightweight JSON relevance check and publish lean envelope on escalation."""
    system_prompt = (
        "You are Vigil's thin relevance gate. Respond ONLY with valid JSON matching "
        '{"verdict": "ignore"|"surface_card"|"escalate_subagent", "relevance": 0.0-1.0, '
        '"urgency": "low"|"medium"|"high"|"critical"}. '
        "Ignore newsletters, receipts, promotions, and automated noise."
    )
    user_payload = (
        f"Source: {event.source}\n"
        f"Sender: {event.sender[:200]}\n"
        f"Subject: {event.subject[:240]}\n"
        f"Snippet: {event.snippet[:500]}\n"
        f"User Context: {event.user_context[:400]}"
    )
    response = await model.complete(
        [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_payload},
        ],
        tier="fast",
        temperature=0.0,
    )
    text_out = (
        response
        if isinstance(response, str)
        else str(getattr(response, "content", "") or "")
    )
    decision = _parse_gate_json(text_out)

    published_id: str | None = None
    if decision.verdict == "escalate_subagent" and publisher is not None:
        envelope = EscalationEnvelope(
            event_id=event.event_id,
            user_id=event.user_id,
            source=event.source,
            external_id=event.external_id,
            verdict=decision.verdict,
            relevance_score=decision.relevance,
            urgency=decision.urgency,
        )
        published_id = await publisher.publish(escalation_topic, envelope.to_dict())

    return decision, published_id
