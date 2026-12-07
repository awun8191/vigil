"""Unit tests for the MCP server URL SSRF guard (save time and DNS checkpoints)."""
from __future__ import annotations

import pytest

from src.integrations.mcp.url_guard import (
    MCPURLBlockedError,
    ensure_mcp_url_resolves_safe,
    validate_mcp_server_url,
)


@pytest.mark.parametrize(
    "url",
    [
        "https://127.0.0.1/mcp",
        "https://10.0.0.5/mcp",
        "https://169.254.169.254/mcp",
        "https://[::1]/mcp",
        "https://192.168.1.10/mcp",
        "https://172.16.4.4/mcp",
        "https://0.0.0.0/mcp",
        "https://localhost/mcp",
        "https://LOCALHOST/mcp",
        "https://metadata.google.internal/mcp",
    ],
)
def test_blocked_hosts_rejected_at_save_time(url: str) -> None:
    """Loopback, private, link-local and local-host URLs are rejected."""
    with pytest.raises(MCPURLBlockedError):
        validate_mcp_server_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://mcp.example.com/mcp",
        "http://8.8.8.8/mcp",
        "ws://mcp.example.com/mcp",
        "ftp://mcp.example.com/mcp",
        "mcp.example.com/mcp",
        "",
        "https://",
    ],
)
def test_non_https_urls_rejected_at_save_time(url: str) -> None:
    """Only https:// URLs are accepted."""
    with pytest.raises(MCPURLBlockedError):
        validate_mcp_server_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "https://mcp.example.com/mcp",
        "https://8.8.8.8/mcp",
        "https://1.1.1.1:443/mcp",
        "https://[2606:4700:4700::1111]/mcp",
    ],
)
def test_public_https_urls_pass_save_time(url: str) -> None:
    """A public https:// URL passes the save-time checkpoint."""
    assert validate_mcp_server_url(url) == url.strip()


async def test_dns_resolution_blocks_rebound_address(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A hostname that resolves to loopback is rejected after DNS resolution."""

    def fake_getaddrinfo(host: str, port: object, *args: object, **kwargs: object) -> list:
        assert host == "mcp.example.com"
        return [
            (2, 1, 6, "", ("127.0.0.1", 0)),
        ]

    monkeypatch.setattr("socket.getaddrinfo", fake_getaddrinfo)
    with pytest.raises(MCPURLBlockedError, match="127.0.0.1"):
        await ensure_mcp_url_resolves_safe("https://mcp.example.com/mcp")


async def test_dns_resolution_allows_public_address(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A hostname that resolves to a public address passes DNS resolution."""

    def fake_getaddrinfo(host: str, port: object, *args: object, **kwargs: object) -> list:
        assert host == "mcp.example.com"
        return [
            (2, 1, 6, "", ("93.184.216.34", 0)),
        ]

    monkeypatch.setattr("socket.getaddrinfo", fake_getaddrinfo)
    assert (
        await ensure_mcp_url_resolves_safe("https://mcp.example.com/mcp")
        == "https://mcp.example.com/mcp"
    )


async def test_dns_failure_is_not_a_block(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An unresolvable hostname passes validation; the handshake reports it."""
    import socket

    def fake_getaddrinfo(host: str, port: object, *args: object, **kwargs: object) -> list:
        raise socket.gaierror("Name or service not known")

    monkeypatch.setattr("socket.getaddrinfo", fake_getaddrinfo)
    assert (
        await ensure_mcp_url_resolves_safe("https://mcp.example.com/mcp")
        == "https://mcp.example.com/mcp"
    )
