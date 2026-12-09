"""The live stream carries content frames plus incremental text deltas.

A measured turn recorded 37 steps: 10 thoughts, 9 tool calls, 9 tool results,
8 message deltas and one completion. Tool calls and results stay recorded
for history; thoughts, deltas and the completion stream so the phone renders
incrementally without replaying play-by-play.
"""
from __future__ import annotations

import pytest

from src.modules.runs.stream import (
    STREAMED_EVENT_TYPES,
    STREAMED_UI_TOOL_NAMES,
    compact_sse_payload,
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
    # Ten thoughts become progress markers, deltas render incrementally,
    # the rest is the single completion.
    assert streamed.count("run_completed") == 1
    assert streamed.count("message_delta") == 8
    assert "tool_call" not in streamed
    assert "tool_result" not in streamed


def test_content_frames_are_streamed() -> None:
    for name in ("run_completed", "approval_required", "run_failed", "message_delta"):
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
    for name in ("tool_call", "tool_result", "steering_applied"):
        assert not should_stream(name), name


def test_the_allowlist_stays_small() -> None:
    # A guard against re-adding play-by-play by accident.
    assert len(STREAMED_EVENT_TYPES) <= 7


def test_reasoning_thoughts_are_not_streamed() -> None:
    """Old rows with the retired reasoning stage stay out of the stream."""
    assert should_stream("thought", {"stage": "reasoning"}) is False
    assert should_stream("thought", {"stage": "compact_check"}) is True
    assert should_stream("thought", {"content": "summary"}) is True
    assert should_stream("thought") is True


@pytest.mark.parametrize("event_type", ["", "unknown_type", "TOOL_CALL"])
def test_unknown_types_are_not_streamed(event_type: str) -> None:
    assert should_stream(event_type) is False


@pytest.mark.parametrize(
    "tool_name",
    [
        "browser_navigate",
        "browser_snapshot",
        "browser_click",
        "deliver_file",
        "generate_document",
        "create_widget",
        "update_widget",
        "update_plan",
    ],
)
def test_visual_ui_tools_stream_live_without_page_refresh(tool_name: str) -> None:
    """Visual UI tools stream tool_call and tool_result so LiveBrowserCard and deliverables render live."""
    assert tool_name in STREAMED_UI_TOOL_NAMES
    assert should_stream("tool_call", {"tool_name": tool_name, "arguments": {}}) is True
    assert should_stream("tool_result", {"tool_name": tool_name, "result": {"ok": True}}) is True


@pytest.mark.parametrize("tool_name", ["memory_search", "read", "bash", "web_fetch", ""])
def test_internal_tools_stay_hidden_from_live_sse(tool_name: str) -> None:
    assert should_stream("tool_call", {"tool_name": tool_name}) is False
    assert should_stream("tool_result", {"tool_name": tool_name}) is False


def test_browser_tool_result_compacts_bulky_dom_while_preserving_ui_fields() -> None:
    payload = {
        "tool_name": "browser_navigate",
        "tool_call_id": "call-1",
        "result": {
            "ok": True,
            "artifact_id": "art-123",
            "content": {
                "url": "https://example.com/dashboard",
                "title": "Dashboard",
                "driver": "cdp",
                "live_view_url": "https://live.example.com/v",
                "interactive_live_view_url": "https://live.example.com/i",
                "path": "/deliverables/shot.png",
                "elements": [{"ref": "@e1"}, {"ref": "@e2"}, {"ref": "@e3"}],
                "page_text": "x" * 20_000,
                "html": "<html>" + ("y" * 40_000) + "</html>",
            },
        },
    }
    compacted = compact_sse_payload("tool_result", payload)
    content = compacted["result"]["content"]
    assert content["url"] == "https://example.com/dashboard"
    assert content["title"] == "Dashboard"
    assert content["driver"] == "cdp"
    assert content["element_count"] == 3
    assert content["live_view_url"] == "https://live.example.com/v"
    assert "elements" not in content
    assert "page_text" not in content
    assert "html" not in content
    # Original DB payload must never be mutated in place.
    assert "elements" in payload["result"]["content"]
