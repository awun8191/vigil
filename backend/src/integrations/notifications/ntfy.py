"""ntfy push notification dispatcher supporting optional bearer auth and action callbacks."""
from __future__ import annotations

from typing import Any
from urllib.parse import quote

import httpx

from src.config.settings import Settings
from src.integrations.repositories import (
    NotificationDispatcherProtocol,
    NotificationPayloadDTO,
    NotificationResultDTO,
)


class NtfyNotificationDispatcher(NotificationDispatcherProtocol):
    """Dispatches concise notifications to a configured ntfy server/topic."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        base_url: str | None = None,
        topic: str | None = None,
        auth_token: str | None = None,
        timeout_seconds: float = 10.0,
    ) -> None:
        cfg = settings
        self.base_url = (
            base_url
            if base_url is not None
            else (cfg.NTFY_BASE_URL if cfg is not None else "https://ntfy.sh")
        ).rstrip("/")
        self.default_topic = (
            topic
            if topic is not None
            else (cfg.NTFY_TOPIC if cfg is not None else "vigil-notifications")
        ).strip()
        self.auth_token = (
            auth_token
            if auth_token is not None
            else (cfg.NTFY_AUTH_TOKEN if cfg is not None else "")
        ).strip()
        self.timeout_seconds = timeout_seconds

    def _build_headers(self, payload: NotificationPayloadDTO) -> dict[str, str]:
        headers: dict[str, str] = {
            "Title": payload.title[:200],
            "Content-Type": "text/plain; charset=utf-8",
        }
        if self.auth_token:
            headers["Authorization"] = f"Bearer {self.auth_token}"
        if payload.click_action:
            headers["Click"] = payload.click_action
        data = payload.data or {}
        if data.get("priority"):
            headers["Priority"] = str(data["priority"])
        if data.get("actions") and isinstance(data["actions"], str):
            headers["Actions"] = data["actions"]
        return headers

    async def send_push_notification(
        self,
        target: str,
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
    ) -> bool:
        """Send a push notification to ``target`` (falls back to default topic when empty)."""
        result = await self.dispatch(
            NotificationPayloadDTO(
                target=target or self.default_topic,
                title=title,
                body=body,
                data=data,
            )
        )
        return result.success

    async def dispatch(self, payload: NotificationPayloadDTO) -> NotificationResultDTO:
        """Dispatch a NotificationPayloadDTO over HTTP POST to ntfy."""
        topic = (payload.target or self.default_topic).strip().lstrip("/")
        if not topic or not self.base_url:
            return NotificationResultDTO(
                success=False, error="ntfy base URL or topic is empty"
            )
        url = f"{self.base_url}/{quote(topic, safe='')}"
        headers = self._build_headers(payload)
        try:
            async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
                response = await client.post(
                    url,
                    content=payload.body.encode("utf-8"),
                    headers=headers,
                )
            if response.is_success:
                msg_id: str | None = None
                try:
                    decoded = response.json()
                    if isinstance(decoded, dict) and decoded.get("id"):
                        msg_id = str(decoded["id"])
                except Exception:
                    msg_id = None
                return NotificationResultDTO(success=True, message_id=msg_id)
            return NotificationResultDTO(
                success=False,
                error=f"ntfy HTTP {response.status_code}",
            )
        except Exception as exc:  # noqa: BLE001 - fail safely in background dispatch
            return NotificationResultDTO(success=False, error=str(exc))

    async def is_healthy(self) -> bool:
        """Check whether the configured ntfy server responds to health check."""
        if not self.base_url:
            return False
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                res = await client.get(f"{self.base_url}/v1/health")
                return res.status_code < 500
        except Exception:
            return False
