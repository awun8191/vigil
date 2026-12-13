"""Unit tests for Phase 4 ingress OIDC, monotonic cursor, thin gate, Pub/Sub, escalation isolation, and update_plan."""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import json
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest

from src.config.exceptions import UnauthorizedError
from src.config.settings import Settings
from src.integrations.pubsub import (
    EscalationEnvelope,
    FakePubSubPublisher,
    decode_pubsub_push_data,
)
from src.modules.ingress.escalation import (
    build_isolated_escalation_spec,
    filter_escalation_tools,
    is_tool_allowed_for_escalation,
)
from src.modules.ingress.gate import GateInput, evaluate_event_relevance
from src.modules.ingress.oidc import verify_pubsub_oidc_token
from src.modules.ingress.store import _monotonic_cursor_max
from src.modules.runs.tools import ToolContext
from src.modules.runs.tools.tasks import PlanStep, UpdatePlanArgs, update_plan


class _FakeDecisionModel:
    def __init__(self, content: str) -> None:
        self.content = content

    async def complete(self, messages, *, tier: str = "fast", temperature: float = 0.0):  # type: ignore[no-untyped-def]
        return SimpleNamespace(content=self.content)


@pytest.mark.asyncio
async def test_oidc_rejects_missing_or_mismatched_tokens() -> None:
    settings = Settings(
        _env_file=None,
        PUBSUB_WEBHOOK_AUDIENCE="https://vigil-api.run.app",
        PUBSUB_SERVICE_ACCOUNT_EMAIL="pubsub@vigil-cloud-api.iam.gserviceaccount.com",
    )
    with pytest.raises(UnauthorizedError):
        await verify_pubsub_oidc_token(None, settings)

    async def _bad_aud(_token: str):  # type: ignore[no-untyped-def]
        return {
            "iss": "https://accounts.google.com",
            "aud": "https://wrong.example.com",
            "email": "pubsub@vigil-cloud-api.iam.gserviceaccount.com",
            "email_verified": "true",
        }

    with pytest.raises(UnauthorizedError):
        await verify_pubsub_oidc_token("Bearer tok", settings, fetch_claims=_bad_aud)

    async def _valid(_token: str):  # type: ignore[no-untyped-def]
        return {
            "iss": "https://accounts.google.com",
            "aud": "https://vigil-api.run.app",
            "email": "pubsub@vigil-cloud-api.iam.gserviceaccount.com",
            "email_verified": "true",
        }

    claims = await verify_pubsub_oidc_token("Bearer tok", settings, fetch_claims=_valid)
    assert claims["aud"] == "https://vigil-api.run.app"


@pytest.mark.asyncio
async def test_oidc_fails_closed_when_unconfigured_or_claims_invalid() -> None:
    valid_claims = {
        "iss": "https://accounts.google.com",
        "aud": "https://vigil-api.run.app",
        "email": "pubsub@vigil-cloud-api.iam.gserviceaccount.com",
        "email_verified": True,
    }

    async def _return_valid(_token: str):  # type: ignore[no-untyped-def]
        return valid_claims

    # Empty PUBSUB_WEBHOOK_AUDIENCE must fail closed before accepting any token
    no_aud_settings = Settings(
        _env_file=None,
        PUBSUB_WEBHOOK_AUDIENCE="",
        PUBSUB_SERVICE_ACCOUNT_EMAIL="pubsub@vigil-cloud-api.iam.gserviceaccount.com",
    )
    with pytest.raises(UnauthorizedError):
        await verify_pubsub_oidc_token("Bearer tok", no_aud_settings, fetch_claims=_return_valid)

    # Empty PUBSUB_SERVICE_ACCOUNT_EMAIL must fail closed before accepting any token
    no_email_settings = Settings(
        _env_file=None,
        PUBSUB_WEBHOOK_AUDIENCE="https://vigil-api.run.app",
        PUBSUB_SERVICE_ACCOUNT_EMAIL="",
    )
    with pytest.raises(UnauthorizedError):
        await verify_pubsub_oidc_token("Bearer tok", no_email_settings, fetch_claims=_return_valid)

    configured = Settings(
        _env_file=None,
        PUBSUB_WEBHOOK_AUDIENCE="https://vigil-api.run.app",
        PUBSUB_SERVICE_ACCOUNT_EMAIL="pubsub@vigil-cloud-api.iam.gserviceaccount.com",
    )

    # Boolean True for email_verified must be accepted
    accepted = await verify_pubsub_oidc_token("Bearer tok", configured, fetch_claims=_return_valid)
    assert accepted["email"] == "pubsub@vigil-cloud-api.iam.gserviceaccount.com"

    # Missing iss claim must be rejected
    async def _missing_iss(_token: str):  # type: ignore[no-untyped-def]
        return {
            "aud": "https://vigil-api.run.app",
            "email": "pubsub@vigil-cloud-api.iam.gserviceaccount.com",
            "email_verified": "true",
        }

    with pytest.raises(UnauthorizedError):
        await verify_pubsub_oidc_token("Bearer tok", configured, fetch_claims=_missing_iss)

    # email_verified=false (string or boolean) must be rejected
    for unverified_value in ("false", False, "0", "", None):

        async def _unverified(_token: str, val=unverified_value):  # type: ignore[no-untyped-def]
            return {
                "iss": "https://accounts.google.com",
                "aud": "https://vigil-api.run.app",
                "email": "pubsub@vigil-cloud-api.iam.gserviceaccount.com",
                "email_verified": val,
            }

        with pytest.raises(UnauthorizedError):
            await verify_pubsub_oidc_token("Bearer tok", configured, fetch_claims=_unverified)

    # Mismatched service account email must be rejected
    async def _wrong_email(_token: str):  # type: ignore[no-untyped-def]
        return {
            "iss": "https://accounts.google.com",
            "aud": "https://vigil-api.run.app",
            "email": "attacker@example.com",
            "email_verified": "true",
        }

    with pytest.raises(UnauthorizedError):
        await verify_pubsub_oidc_token("Bearer tok", configured, fetch_claims=_wrong_email)


def test_webhook_endpoints_fail_closed_with_tokeninfo_stub(monkeypatch: pytest.MonkeyPatch) -> None:
    from http.server import BaseHTTPRequestHandler, HTTPServer
    import threading
    from fastapi.testclient import TestClient
    from src.main import create_app
    from src.modules.ingress import oidc

    current_claims: dict[str, object] = {}

    class _TokenInfoHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            body = json.dumps(current_claims).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            return

    server = HTTPServer(("127.0.0.1", 0), _TokenInfoHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setattr(oidc, "_TOKENINFO_URL", f"http://127.0.0.1:{port}/tokeninfo")

    try:
        app = create_app(Settings(_env_file=None, APP_ENV="test"))
        client = TestClient(app)

        gmail_payload = {
            "message": {
                "data": base64.b64encode(
                    json.dumps({"emailAddress": "victim@example.com", "historyId": "12345"}).encode()
                ).decode()
            }
        }

        current_claims.clear()
        current_claims.update(
            {
                "iss": "https://accounts.google.com",
                "aud": "https://other-service.example.com",
                "email": "unrelated@example.com",
                "email_verified": "false",
            }
        )
        res_gmail = client.post(
            "/api/v1/webhooks/gmail",
            headers={"Authorization": "Bearer inert-unrelated-google-id-token"},
            json=gmail_payload,
        )
        assert res_gmail.status_code in (401, 403, 503)

        current_claims.clear()
        current_claims.update(
            {
                "aud": "other-audience",
                "email": "unrelated@example.com",
                "email_verified": "false",
            }
        )
        res_renew = client.post(
            "/api/v1/webhooks/maintenance/renew-watches",
            headers={"Authorization": "Bearer inert-unrelated-google-id-token"},
        )
        assert res_renew.status_code in (401, 403, 503)
    finally:
        server.shutdown()
        server.server_close()


def test_monotonic_cursor_never_regresses() -> None:
    assert _monotonic_cursor_max(None, "984721") == "984721"
    assert _monotonic_cursor_max("984721", "984700") == "984721"
    assert _monotonic_cursor_max("984721", "1000000") == "1000000"


def test_decode_pubsub_push_data() -> None:
    raw = base64.b64encode(
        json.dumps({"emailAddress": "nasir@example.com", "historyId": "984721"}).encode()
    ).decode()
    parsed = decode_pubsub_push_data({"message": {"data": raw}})
    assert parsed == {"emailAddress": "nasir@example.com", "historyId": "984721"}


@pytest.mark.asyncio
async def test_thin_gate_verdicts_and_lean_escalation_publish() -> None:
    sample = GateInput(
        event_id=str(uuid4()),
        user_id=str(uuid4()),
        source="gmail",
        external_id="msg-42",
        sender="billing@northstar.io",
        subject="Overdue Invoice #4082",
        snippet="Please review the $4,200 invoice attached.",
    )

    pub_ignore = FakePubSubPublisher()
    dec_ignore, msg_id = await evaluate_event_relevance(
        sample,
        _FakeDecisionModel('{"verdict": "ignore", "relevance": 0.08, "urgency": "low"}'),
        publisher=pub_ignore,
    )
    assert dec_ignore.verdict == "ignore"
    assert msg_id is None
    assert pub_ignore.published == []

    pub_esc = FakePubSubPublisher()
    dec_esc, esc_id = await evaluate_event_relevance(
        sample,
        _FakeDecisionModel('{"verdict": "escalate_subagent", "relevance": 0.94, "urgency": "high"}'),
        publisher=pub_esc,
        escalation_topic="vigil-escalations",
    )
    assert dec_esc.verdict == "escalate_subagent"
    assert esc_id == "fake-msg-1"
    assert len(pub_esc.published) == 1
    topic, payload = pub_esc.published[0]
    assert topic == "vigil-escalations"
    assert payload["external_id"] == "msg-42"
    # Lean envelope must never carry message bodies or snippets.
    assert "snippet" not in payload
    assert "body" not in payload


def test_escalation_isolation_and_tool_hard_blocks() -> None:
    env = EscalationEnvelope(
        event_id=str(uuid4()),
        user_id=str(uuid4()),
        source="gmail",
        external_id="msg-99",
        verdict="escalate_subagent",
        relevance_score=0.92,
        urgency="high",
    )
    quiet_time = datetime(2026, 12, 9, 23, 30, tzinfo=timezone.utc)
    spec = build_isolated_escalation_spec(
        env,
        daily_ambient_cards_sent=1,
        max_daily_ambient_cards=6,
        quiet_start=22,
        quiet_end=7,
        now_utc=quiet_time,
    )
    assert spec.origin == "escalation_subagent"
    assert spec.thread_id is None
    assert spec.suppressed_by_quiet_hours is True
    assert spec.suppressed_by_daily_cap is False

    filtered = filter_escalation_tools(
        ["memory_search", "gmail_send", "bash", "raise_card", "ask_user", "read_document"]
    )
    assert set(filtered) == {"memory_search", "raise_card", "read_document"}
    assert is_tool_allowed_for_escalation("gmail_send") is False
    assert is_tool_allowed_for_escalation("bash") is False


@pytest.mark.asyncio
async def test_update_plan_tool_returns_live_checklist_summary() -> None:
    ctx = ToolContext(runner=None, container_id="local", delivery_dir=Path("/tmp"))  # type: ignore[arg-type]
    result = await update_plan(
        UpdatePlanArgs(
            summary="Executing backend upgrade",
            steps=[
                PlanStep(step="Audit streaming filter", status="completed"),
                PlanStep(step="Wire RunEventBus", status="in_progress"),
                PlanStep(step="Run unit tests", status="pending"),
            ],
        ),
        ctx,
    )
    assert result.ok is True
    assert result.content["completed_count"] == 1
    assert result.content["total_count"] == 3
    assert result.content["active_step"] == "Wire RunEventBus"
