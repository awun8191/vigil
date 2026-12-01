"""Create-time task policy validator enforcing approval gates for autonomous external side-effects."""
from __future__ import annotations

import re

from src.config.exceptions import ValidationError

#: External side-effect tool names and action keywords requiring approval on For Vigil tasks.
_SIDE_EFFECT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:gmail_send|gmail_reply|send_email|email_send)\b", re.IGNORECASE),
    re.compile(r"\b(?:calendar_create|calendar_update|calendar_delete|create_event|delete_event)\b", re.IGNORECASE),
    re.compile(r"\b(?:webhook|http_post|curl\s+-X\s+(?:POST|PUT|DELETE|PATCH))\b", re.IGNORECASE),
    re.compile(r"\b(?:publish_|post_tweet|send_slack|send_message|delete_file|browser_submit)\b", re.IGNORECASE),
    re.compile(r"\b(?:send\s+(?:an?\s+)?email|reply\s+to\s+email|send\s+(?:a\s+)?message|post\s+publicly|delete\s+external)\b", re.IGNORECASE),
)

_ALLOWED_EXTERNAL_POLICIES = frozenset({"require_approval", "pre_approved"})


def task_references_external_side_effect(text: str | None) -> bool:
    """Return True when task instruction/title references external side-effect capabilities."""
    if not text or not text.strip():
        return False
    return any(pattern.search(text) for pattern in _SIDE_EFFECT_PATTERNS)


def validate_task_policy(
    *,
    assignee: str,
    title: str | None = None,
    instruction: str | None = None,
    approval_policy: str | None = None,
) -> str:
    """Validate and return the effective approval_policy for a task.

    When a ``vigil`` autonomous task references external side-effect tools or
    actions, ``approval_policy='none'`` is rejected with ``ValidationError``.
    Callers must use ``require_approval`` or ``pre_approved``.
    """
    policy = (approval_policy or "require_approval").strip()
    if assignee != "vigil":
        return policy

    combined = "\n".join(part for part in (title, instruction) if part)
    if task_references_external_side_effect(combined) and policy not in _ALLOWED_EXTERNAL_POLICIES:
        raise ValidationError(
            "For Vigil tasks that invoke external side-effect tools require "
            "approval_policy='require_approval' or explicit 'pre_approved'."
        )
    return policy
