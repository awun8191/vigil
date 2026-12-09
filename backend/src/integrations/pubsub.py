"""GCP Pub/Sub publisher protocol, lean escalation envelope, and REST/OIDC client.

Uses lightweight ``httpx`` calls against the Pub/Sub REST API instead of heavy
C++ gRPC wheels so the Cloud Run container stays under 200 MB.
"""
from __future__ import annotations

import base64
from collections.abc import Mapping
from dataclasses import asdict, dataclass
import json
from typing import Any, Protocol, runtime_checkable
from uuid import UUID, uuid4

import httpx


@dataclass(frozen=True)
class EscalationEnvelope:
    """Lean Pub/Sub payload published to ``vigil-escalations`` (never holds message bodies)."""

    event_id: str
    user_id: str
    source: str
    external_id: str
    verdict: str
    relevance_score: float
    urgency: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, raw: Mapping[str, Any]) -> "EscalationEnvelope":
        return cls(
            event_id=str(raw["event_id"]),
            user_id=str(raw["user_id"]),
            source=str(raw["source"]),
            external_id=str(raw["external_id"]),
            verdict=str(raw["verdict"]),
            relevance_score=float(raw["relevance_score"]),
            urgency=str(raw["urgency"]),
        )


@runtime_checkable
class PubSubPublisher(Protocol):
    """Protocol for publishing lean JSON envelopes to a Pub/Sub topic."""

    async def publish(self, topic: str, payload: Mapping[str, Any]) -> str:
        """Publish ``payload`` to ``topic`` and return the broker message ID."""
        ...


class FakePubSubPublisher:
    """Deterministic in-memory publisher for unit tests."""

    def __init__(self) -> None:
        self.published: list[tuple[str, dict[str, Any]]] = []

    async def publish(self, topic: str, payload: Mapping[str, Any]) -> str:
        self.published.append((topic, dict(payload)))
        return f"fake-msg-{len(self.published)}"


class GCPPubSubPublisher:
    """Publishes base64 JSON envelopes to GCP Pub/Sub over HTTPS using Cloud Run metadata auth."""

    _METADATA_TOKEN_URL = (
        "http://metadata.google.internal/computeMetadata/v1/"
        "instance/service-accounts/default/token"
    )

    def __init__(
        self,
        project_id: str,
        *,
        access_token: str | None = None,
        timeout_seconds: float = 10.0,
    ) -> None:
        self.project_id = project_id.strip()
        self._static_token = access_token
        self._timeout = timeout_seconds

    async def _get_token(self, client: httpx.AsyncClient) -> str:
        if self._static_token:
            return self._static_token
        resp = await client.get(
            self._METADATA_TOKEN_URL,
            headers={"Metadata-Flavor": "Google"},
        )
        resp.raise_for_status()
        token = resp.json().get("access_token")
        if not token:
            raise RuntimeError("GCP metadata server returned no access_token")
        return str(token)

    async def publish(self, topic: str, payload: Mapping[str, Any]) -> str:
        if not self.project_id:
            raise RuntimeError("PUBSUB_PROJECT_ID must be configured to publish to GCP Pub/Sub")
        encoded = base64.b64encode(json.dumps(dict(payload)).encode("utf-8")).decode("ascii")
        url = (
            f"https://pubsub.googleapis.com/v1/projects/{self.project_id}"
            f"/topics/{topic}:publish"
        )
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            token = await self._get_token(client)
            resp = await client.post(
                url,
                headers={"Authorization": f"Bearer {token}"},
                json={"messages": [{"data": encoded}]},
            )
            resp.raise_for_status()
            ids = resp.json().get("messageIds") or []
            return str(ids[0]) if ids else str(uuid4())


def decode_pubsub_push_data(envelope: Mapping[str, Any]) -> dict[str, Any]:
    """Decode a standard GCP Pub/Sub HTTPS push wrapper ``{message: {data: base64}}``."""
    message = envelope.get("message")
    if not isinstance(message, Mapping):
        raise ValueError("Pub/Sub push payload missing 'message' object")
    raw_b64 = message.get("data")
    if not isinstance(raw_b64, str) or not raw_b64.strip():
        raise ValueError("Pub/Sub push payload missing base64 'message.data'")
    decoded = base64.b64decode(raw_b64).decode("utf-8")
    parsed = json.loads(decoded)
    if not isinstance(parsed, dict):
        raise ValueError("Decoded Pub/Sub message data must be a JSON object")
    return parsed


__all__ = [
    "EscalationEnvelope",
    "FakePubSubPublisher",
    "GCPPubSubPublisher",
    "PubSubPublisher",
    "decode_pubsub_push_data",
]
