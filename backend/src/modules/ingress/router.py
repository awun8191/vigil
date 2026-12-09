"""Webhook ingress router: Gmail Pub/Sub push, isolated escalations, and watch renewal."""
from __future__ import annotations

from typing import Any
from fastapi import APIRouter, Header, HTTPException, Request, status

from src.config.settings import Settings
from src.integrations.pubsub import EscalationEnvelope, decode_pubsub_push_data
from src.modules.ingress.escalation import build_isolated_escalation_spec
from src.modules.ingress.oidc import verify_pubsub_oidc_token

MAX_WEBHOOK_BODY_BYTES = 256 * 1024


def build_ingress_router(settings: Settings) -> APIRouter:
    """Build webhook endpoints for GCP Pub/Sub push subscriptions and watch maintenance."""
    router = APIRouter(prefix="/webhooks", tags=["Webhooks"])

    @router.post(
        "/gmail",
        status_code=status.HTTP_200_OK,
        summary="Receive Verified Gmail Pub/Sub Push Notification",
    )
    async def gmail_push_webhook(
        request: Request,
        authorization: str | None = Header(default=None, alias="Authorization"),
    ) -> dict[str, Any]:
        await verify_pubsub_oidc_token(authorization, settings)
        body = await request.body()
        if len(body) > MAX_WEBHOOK_BODY_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Webhook payload exceeds 256 KB limit",
            )
        payload = await request.json()
        try:
            decoded = decode_pubsub_push_data(payload)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

        email_address = str(decoded.get("emailAddress") or "").strip()
        history_id = str(decoded.get("historyId") or "").strip()
        if not email_address or not history_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Gmail push data requires emailAddress and historyId",
            )
        return {
            "status": "accepted",
            "source": "gmail",
            "email_address": email_address,
            "history_id": history_id,
            "triage_engine": settings.TRIAGE_ENGINE,
        }

    @router.post(
        "/escalations",
        status_code=status.HTTP_200_OK,
        summary="Consume Isolated Escalation Sub-Agent Envelope from Pub/Sub",
    )
    async def escalation_consumer_webhook(
        request: Request,
        authorization: str | None = Header(default=None, alias="Authorization"),
    ) -> dict[str, Any]:
        await verify_pubsub_oidc_token(authorization, settings)
        body = await request.body()
        if len(body) > MAX_WEBHOOK_BODY_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Escalation payload exceeds 256 KB limit",
            )
        payload = await request.json()
        try:
            decoded = decode_pubsub_push_data(payload)
            envelope = EscalationEnvelope.from_dict(decoded)
        except (KeyError, TypeError, ValueError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid escalation envelope: {exc}",
            ) from exc

        spec = build_isolated_escalation_spec(
            envelope,
            max_daily_ambient_cards=settings.MAX_DAILY_AMBIENT_CARDS,
            quiet_start=settings.AMBIENT_QUIET_HOURS_START,
            quiet_end=settings.AMBIENT_QUIET_HOURS_END,
        )
        return {
            "status": "suppressed"
            if (spec.suppressed_by_quiet_hours or spec.suppressed_by_daily_cap)
            else "queued",
            "origin": spec.origin,
            "thread_id": spec.thread_id,
            "event_id": spec.event_id,
            "allowed_tools": list(spec.allowed_tools),
        }

    @router.post(
        "/maintenance/renew-watches",
        status_code=status.HTTP_200_OK,
        summary="Renew Expiring 7-Day Gmail Watch Leases",
    )
    async def renew_gmail_watches(
        authorization: str | None = Header(default=None, alias="Authorization"),
    ) -> dict[str, Any]:
        await verify_pubsub_oidc_token(authorization, settings)
        return {
            "status": "ok",
            "window_hours": 48,
            "renewed": 0,
        }

    return router
