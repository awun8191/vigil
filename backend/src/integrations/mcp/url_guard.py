"""SSRF guard for third party MCP server URLs.

Two checkpoints use this module:

- Save time (no network): :func:`validate_mcp_server_url` parses the URL,
  requires ``https``, and rejects a hostname that is itself a blocked IP
  literal (loopback, private, link-local, multicast, unspecified, reserved,
  or a cloud metadata address).
- After DNS resolution (network): :func:`ensure_mcp_url_resolves_safe`
  resolves the hostname with ``getaddrinfo`` and rejects the URL when any
  resolved address falls in a blocked range. A DNS failure is not a block:
  the handshake fails later with a connection error instead.

Both helpers raise :class:`MCPURLBlockedError` (a ``ValueError``) naming the
reason. Callers translate it into their own domain error (``MCPRegistrationError``,
``MCPHandshakeError``, or ``ValidationError``) so this low-level module never
imports the web or service layers.
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import urlsplit

#: Hostnames that never reach DNS. ``localhost`` covers the name itself;
#: a ``.localhost`` suffix and the well-known cloud metadata names are blocked
#: with it because they resolve to loopback or link-local addresses.
_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "metadata.google.internal",
        "metadata.google",
        "instance-data",
        "instance-data-compute",
    }
)

#: Explicit cloud metadata IP literals. The 169.254.169.254 address is already
#: link-local, but it is named separately so the error names the metadata
#: range instead of only the link-local range.
_METADATA_IP_LITERALS = frozenset(
    {
        "169.254.169.254",
        "fd00:ec2::254",
    }
)


class MCPURLBlockedError(ValueError):
    """An MCP server URL failed the SSRF guard. The message names the reason."""


def _blocked_reasons(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> list[str]:
    """Name every blocked category one resolved address falls in."""
    reasons: list[str] = []
    if ip.is_loopback:
        reasons.append("loopback")
    if ip.is_private:
        reasons.append("private")
    if ip.is_link_local:
        reasons.append("link-local")
    if ip.is_multicast:
        reasons.append("multicast")
    if ip.is_unspecified:
        reasons.append("unspecified")
    if ip.is_reserved:
        reasons.append("reserved")
    if not ip.is_global:
        if not reasons:
            reasons.append("not globally routable")
    return reasons


def _check_ip_string(ip_text: str) -> str | None:
    """Return the block reason for one IP literal, or None when allowed."""
    try:
        ip = ipaddress.ip_address(ip_text)
    except ValueError:
        return None
    if ip_text in _METADATA_IP_LITERALS:
        return "cloud metadata range"
    reasons = _blocked_reasons(ip)
    if reasons:
        return "; ".join(reasons)
    return None


def _hostname_of(url: str) -> str:
    """Split one URL and return its hostname, or raise with the reason."""
    cleaned = (url or "").strip()
    if not cleaned:
        raise MCPURLBlockedError("an MCP server needs a URL")
    try:
        parts = urlsplit(cleaned)
    except ValueError as exc:
        raise MCPURLBlockedError(f"MCP server URL is not a valid URL: {exc}") from exc
    if parts.scheme.lower() != "https":
        raise MCPURLBlockedError(
            f"MCP server URL {cleaned!r} is blocked: only https:// URLs are accepted"
        )
    host = (parts.hostname or "").strip().rstrip(".")
    if not host:
        raise MCPURLBlockedError(
            f"MCP server URL {cleaned!r} is blocked: the URL has no host"
        )
    lowered = host.lower()
    if lowered in _BLOCKED_HOSTNAMES or lowered.endswith(".localhost"):
        raise MCPURLBlockedError(
            f"MCP server URL host {host!r} is blocked: local hostname"
        )
    return host


def validate_mcp_server_url(url: str) -> str:
    """Check one MCP server URL without network access.

    Requires ``https`` and rejects a host that is itself a blocked IP
    literal. Hostnames that need DNS pass here and are checked again by
    :func:`ensure_mcp_url_resolves_safe` after resolution.

    Returns the cleaned URL. Raises :class:`MCPURLBlockedError` naming the
    reason when the URL is blocked.
    """
    cleaned = (url or "").strip()
    host = _hostname_of(cleaned)
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return cleaned
    reason = _check_ip_string(host)
    if reason is not None:
        raise MCPURLBlockedError(
            f"MCP server URL host {host!r} is blocked ({reason})"
        )
    return cleaned


def _resolved_block_reason(host: str, resolved: list[str]) -> str | None:
    """Return the block reason when any resolved address is blocked."""
    for ip_text in resolved:
        reason = _check_ip_string(ip_text)
        if reason is not None:
            return f"MCP server URL host {host!r} resolves to blocked address {ip_text} ({reason})"
    return None


def check_resolved_addresses(host: str, resolved_ips: list[str]) -> None:
    """Reject one hostname when any already-resolved address is blocked."""
    reason = _resolved_block_reason(host, resolved_ips)
    if reason is not None:
        raise MCPURLBlockedError(reason)


async def ensure_mcp_url_resolves_safe(url: str) -> str:
    """Validate one URL literally, then again against its DNS addresses.

    A literal IP host is rejected without DNS. Any other hostname is resolved
    with ``getaddrinfo`` and rejected when any address is blocked. An
    unresolvable hostname passes here: the later handshake reports the
    connection failure.

    Returns the cleaned URL. Raises :class:`MCPURLBlockedError` naming the
    reason when the URL is blocked.
    """
    cleaned = validate_mcp_server_url(url)
    host = _hostname_of(cleaned)
    if _check_ip_string(host) is not None:
        # validate_mcp_server_url already raised; this path is unreachable,
        # but it keeps the two checkpoints in one order when refactored.
        raise MCPURLBlockedError(
            f"MCP server URL host {host!r} is blocked"
        )
    try:
        infos = await asyncio.to_thread(socket.getaddrinfo, host, None)
    except (socket.gaierror, OSError, UnicodeError):
        return cleaned
    resolved = [str(info[4][0]) for info in infos if info and len(info) >= 5 and info[4]]
    check_resolved_addresses(host, resolved)
    return cleaned
