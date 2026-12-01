"""Outbound egress guard scanning serialized payloads before external tool dispatch.

Checks final JSON-serialized arguments for Vault secret values, credential
prefixes (``sk-``, ``ghp_``, ``AKIA``, PEM private keys), and local host paths
before any external HTTP/MCP/sandbox action leaves the system. Fails closed on
detection and writes a ``blocked_by_guard`` audit log entry.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from typing import Any, Mapping
from uuid import UUID, uuid4

#: Audit log action emitted when the egress guard blocks an outbound call.
ACTION_BLOCKED_BY_GUARD = "blocked_by_guard"

#: High-confidence credential token/header patterns that must never leak outbound.
_KEY_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("openai_or_api_key", re.compile(r"\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_\-]{12,}")),
    ("github_pat", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}")),
    ("github_fine_grained_pat", re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}")),
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("slack_token", re.compile(r"\bxox[baprs]-[A-Za-z0-9\-]{10,}")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z\-_]{20,}")),
    ("pem_private_key", re.compile(r"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----")),
)

#: Host filesystem prefixes that identify internal operator environment paths.
_HOST_PATH_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("home_directory_path", re.compile(r"/home/[A-Za-z0-9._\-]+/")),
    ("users_directory_path", re.compile(r"/Users/[A-Za-z0-9._\-]+/")),
    ("vigil_home_tilde", re.compile(r"~/\.vigil\b")),
)


@dataclass(frozen=True)
class EgressFinding:
    """One leaked secret or internal host path detected in outbound payload text."""

    rule: str
    detail: str


class EgressGuardBlockedError(RuntimeError):
    """Raised when the egress guard blocks an outbound payload."""

    def __init__(self, findings: list[EgressFinding]) -> None:
        self.findings = findings
        rules = ", ".join(sorted({f.rule for f in findings}))
        super().__init__(f"blocked_by_guard: outbound payload matched [{rules}]")


def scan_outbound_payload(
    payload: Any,
    *,
    vault_secrets: Mapping[str, str] | None = None,
    vigil_home: str | None = None,
) -> list[EgressFinding]:
    """Return every egress policy violation found in ``payload``."""
    try:
        serialized = json.dumps(payload, default=str, ensure_ascii=False)
    except TypeError:
        serialized = str(payload)

    findings: list[EgressFinding] = []
    seen_rules: set[str] = set()

    if vault_secrets:
        for secret_name, secret_val in vault_secrets.items():
            if not isinstance(secret_val, str):
                continue
            cleaned = secret_val.strip()
            if len(cleaned) < 6:
                continue
            if cleaned in serialized:
                key = f"vault_secret:{secret_name}"
                if key not in seen_rules:
                    seen_rules.add(key)
                    findings.append(
                        EgressFinding(
                            rule="vault_secret_leak",
                            detail=f"Vault secret '{secret_name}' appeared in outbound payload",
                        )
                    )

    for rule_name, pattern in _KEY_PATTERNS:
        if pattern.search(serialized) and rule_name not in seen_rules:
            seen_rules.add(rule_name)
            findings.append(
                EgressFinding(
                    rule=rule_name,
                    detail=f"Credential pattern '{rule_name}' detected in outbound payload",
                )
            )

    for rule_name, pattern in _HOST_PATH_PATTERNS:
        if pattern.search(serialized) and rule_name not in seen_rules:
            seen_rules.add(rule_name)
            findings.append(
                EgressFinding(
                    rule=rule_name,
                    detail=f"Host path '{rule_name}' detected in outbound payload",
                )
            )

    if vigil_home:
        expanded = str(Path(vigil_home).expanduser())
        for candidate in (vigil_home, expanded):
            if candidate and candidate in serialized and "vigil_home_path" not in seen_rules:
                seen_rules.add("vigil_home_path")
                findings.append(
                    EgressFinding(
                        rule="vigil_home_path",
                        detail="Configured VIGIL_HOME host path detected in outbound payload",
                    )
                )

    return findings


async def enforce_egress_guard(
    *,
    tool_name: str,
    arguments: Mapping[str, Any],
    vault_secrets: Mapping[str, str] | None = None,
    vigil_home: str | None = None,
    run_id: UUID | None = None,
    approval_id: UUID | None = None,
    session: Any | None = None,
    audit_service: Any | None = None,
) -> None:
    """Scan outbound tool arguments and raise :class:`EgressGuardBlockedError` on match."""
    findings = scan_outbound_payload(
        dict(arguments or {}),
        vault_secrets=vault_secrets,
        vigil_home=vigil_home,
    )
    if not findings:
        return

    details = {
        "status": "blocked_by_guard",
        "tool_name": tool_name,
        "run_id": str(run_id) if run_id else None,
        "approval_id": str(approval_id) if approval_id else None,
        "rules": [f.rule for f in findings],
        "reasons": [f.detail for f in findings],
    }
    if audit_service is not None:
        from src.modules.audit.service import record_event

        await record_event(
            audit_service,
            actor="system",
            action=ACTION_BLOCKED_BY_GUARD,
            subject=str(approval_id or run_id or tool_name),
            details=details,
        )
    elif session is not None and hasattr(session, "add"):
        from src.schemas.system import AuditLogModel

        session.add(
            AuditLogModel(
                id=uuid4(),
                actor="system",
                action=ACTION_BLOCKED_BY_GUARD,
                subject=str(approval_id or run_id or tool_name),
                details=details,
                created_at=datetime.now(timezone.utc),
            )
        )

    raise EgressGuardBlockedError(findings)
