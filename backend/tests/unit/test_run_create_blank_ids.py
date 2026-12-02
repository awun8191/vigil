"""A blank id in a run request must mean "no id", not a malformed UUID.

The mobile client sends ``session_id: ""`` on the first message of a new chat,
because it has no session yet. Pydantic rejected the whole request with
"Input should be a valid UUID, invalid length: found 0", so the send failed
before any work started.

These tests go through ``model_validate`` because that is the path a request
body takes, and it accepts raw JSON values rather than typed ones.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from src.modules.runs.data import RunCreateRequest

CONFIG_ID = "b084d68a-e160-48ea-bd5f-4844dcbf5d65"
SESSION_ID = "0f8fad5b-d9cb-469f-a165-70867728950e"


def test_blank_session_id_is_accepted_as_absent() -> None:
    request = RunCreateRequest.model_validate(
        {"config_id": CONFIG_ID, "session_id": "", "initial_prompt": "hello"}
    )
    assert request.session_id is None


def test_blank_project_id_is_accepted_as_absent() -> None:
    request = RunCreateRequest.model_validate(
        {"config_id": CONFIG_ID, "project_id": "   "}
    )
    assert request.project_id is None


def test_blank_card_id_is_accepted_as_absent() -> None:
    request = RunCreateRequest.model_validate({"config_id": CONFIG_ID, "card_id": ""})
    assert request.card_id is None


def test_a_real_session_id_survives() -> None:
    request = RunCreateRequest.model_validate(
        {"config_id": CONFIG_ID, "session_id": SESSION_ID}
    )
    assert str(request.session_id) == SESSION_ID


def test_a_malformed_id_is_still_rejected() -> None:
    # Tolerance stops at blank: a wrong id is still an error, not a no-op.
    with pytest.raises(ValidationError):
        RunCreateRequest.model_validate(
            {"config_id": CONFIG_ID, "session_id": "not-a-uuid"}
        )


def test_a_blank_config_id_is_still_rejected() -> None:
    # config_id is required, so blank cannot mean absent.
    with pytest.raises(ValidationError):
        RunCreateRequest.model_validate({"config_id": "", "session_id": ""})
