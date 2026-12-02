"""The live stream carries results, not play-by-play.

A measured turn recorded 37 steps: 10 thoughts, 9 tool calls, 9 tool results,
8 message deltas and one completion. The phone received every one of them,
which is expensive and is not what the screen shows. Only content frames are
streamed now; the rest stay recorded for history.
"""
from __future__ import annotations

import pytest

from src.modules.runs.stream import (
    STREAMED_EVENT_TYPES,
    format_sse_event,
    should_stream,
)

MEASURED_TURN = (
    ["thought"] * 10 + ["tool_call"] * 9 + ["tool_result"] * 9
    + ["message_delta"] * 8 + ["run_completed"]
)


def test_a_measured_turn_collapses_to_a_handful_of_frames() -> None:
    streamed = [t for t in MEASURED_TURN if should_stream(t)]
    assert len(MEASURED_TURN) == 37
    # Ten thoughts become progress markers; the rest is the single completion.
    assert streamed.count("run_completed") == 1
    assert "tool_call" not in streamed
    assert "tool_result" not in streamed
    assert "message_delta" not in streamed


def test_content_frames_are_streamed() -> None:
    for name in ("run_completed", "approval_required", "run_failed"):
        assert should_stream(name), name


def test_the_final_message_payload_is_preserved() -> None:
    """The completion frame carries the text and any attachments."""
    frame = {
        "run_id": "r",
        "step_number": 37,
        "event_type": "run_completed",
        "payload": {
            "content": "Here is your report.",
            "attachments": [{"artifact_id": "a1", "kind": "document"}],
            "widgets": [{"type": "card"}],
        },
        "created_at": "2026-12-02T10:00:00+00:00",
    }

    class Step:
        run_id = "r"
        step_number = 37
        event_type = "run_completed"
        payload = frame["payload"]

        class created_at:  # noqa: N801
            @staticmethod
            def isoformat() -> str:
                return "2026-12-02T10:00:00+00:00"

    text = format_sse_event(Step())  # type: ignore[arg-type]
    assert "event: run_completed" in text
    assert "Here is your report." in text
    assert "artifact_id" in text
    assert "widgets" in text


def test_progress_detail_is_not_a_streamed_type() -> None:
    for name in ("tool_call", "tool_result", "message_delta", "steering_applied"):
        assert not should_stream(name), name


def test_the_allowlist_stays_small() -> None:
    # A guard against re-adding play-by-play by accident.
    assert len(STREAMED_EVENT_TYPES) <= 6


@pytest.mark.parametrize("event_type", ["", "unknown_type", "TOOL_CALL"])
def test_unknown_types_are_not_streamed(event_type: str) -> None:
    assert should_stream(event_type) is False
