"""Webhook ingress router: Gmail Pub/Sub push, isolated escalations, and watch renewal."""
from __future__ import annotations

from typing import Any
from fastapi import APIRouter, Header, HTTPException, Request, status

from src.config.router import resolve_router
from src.config.settings import Settings
from src.integrations.pubsub import EscalationEnvelope, decode_pubsub_push_data
from src.modules.ingress.escalation import build_isolated_escalation_spec
from src.modules.ingress.oidc import verify_pubsub_oidc_token

MAX_WEBHOOK_BODY_BYTES = 256 * 1024


def build_ingress_router(settings: Settings, target: Any | None = None) -> APIRouter:
    """Build webhook endpoints for GCP Pub/Sub push subscriptions and watch maintenance."""
    router = resolve_router(target, prefix="/webhooks", tags=["Webhooks"])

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

    @router.post(
        "/maintenance/proactivity",
        status_code=status.HTTP_200_OK,
        summary="Run Scheduled Proactivity Sweep and Due For-Vigil Tasks",
    )
    async def run_scheduled_proactivity(
        authorization: str | None = Header(default=None, alias="Authorization"),
    ) -> dict[str, Any]:
        await verify_pubsub_oidc_token(authorization, settings)
        from sqlalchemy import select
        from src.dependencies import _get_sessionmaker, get_llm_client
        from src.modules.jobs.inline_runner import (
            should_dispatch_inline,
            spawn_inline_job,
        )
        from src.modules.jobs.proactivity import run_ambient_proactivity_pass
        from src.modules.tasks.recommender import TaskRecommenderService
        from src.schemas.identity import UserModel
        from src.schemas.system import JobModel
        from src.worker import sweep_due_vigil_tasks

        factory = _get_sessionmaker(settings)
        llm = get_llm_client(settings)
        due_enqueued = 0
        users_checked = 0
        cards_created = 0
        recs_created = 0
        async with factory() as session:
            due_enqueued = await sweep_due_vigil_tasks(session=session, settings=settings)
            if due_enqueued and should_dispatch_inline(settings):
                pending_jobs = (
                    await session.execute(
                        select(JobModel.id).where(
                            JobModel.type == "execute_vigil_task",
                            JobModel.status == "pending",
                        )
                    )
                ).scalars().all()
                await session.commit()
                for jid in pending_jobs:
                    spawn_inline_job(jid, settings)

            users = (await session.execute(select(UserModel).limit(20))).scalars().all()
            recommender = TaskRecommenderService(
                session=session, settings=settings, llm_client=llm
            )
            for user in users:
                users_checked += 1
                res = await run_ambient_proactivity_pass(
                    user_id=user.id,
                    session=session,
                    settings=settings,
                    llm=llm,
                    user_settings=getattr(user, "settings", None),
                )
                cards_created += int(res.get("cards_created", 0) or 0)
                rec_res = await recommender.generate_recommendations(user.id)
                recs_created += rec_res.generated_count
            await session.commit()

        return {
            "status": "ok",
            "users_checked": users_checked,
            "due_tasks_enqueued": due_enqueued,
            "cards_created": cards_created,
            "recommendations_created": recs_created,
        }

    return router
