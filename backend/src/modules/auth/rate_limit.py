"""In-process rate limiter for the device pairing route.

The limiter caps pairing attempts per key (the client IP) to a small burst
per window so a wrong code still counts as an attempt. It is deliberately
dependency-free: one dict of recent attempt timestamps per key.
"""
from __future__ import annotations

import time

from src.config.exceptions import RateLimitError


class PairingRateLimiter:
    """Allow max_attempts checks per window_seconds for each key."""

    def __init__(self, max_attempts: int = 5, window_seconds: float = 60.0) -> None:
        self._max_attempts = max_attempts
        self._window_seconds = window_seconds
        self._attempts: dict[str, list[float]] = {}

    def check(self, key: str) -> None:
        """Record one attempt for key, or raise RateLimitError when over budget."""
        now = time.monotonic()
        cutoff = now - self._window_seconds
        recent = [stamp for stamp in self._attempts.get(key, []) if stamp > cutoff]
        if len(recent) >= self._max_attempts:
            self._attempts[key] = recent
            raise RateLimitError(
                message="Too many pairing attempts, try again later",
                code="RATE_LIMITED",
                details={"key": key},
            )
        recent.append(now)
        self._attempts[key] = recent


pairing_limiter = PairingRateLimiter()
"""Process-wide limiter instance shared by the pairing route."""
