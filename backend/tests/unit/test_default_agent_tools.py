"""The default agent can produce and send documents.

A user asked for a PDF and got "I can't make that PDF in this run. I don't have
a file write or document generation tool available here." The tools existed and
were registered; the curated default tool list simply omitted them, so every
factory agent was unable to deliver a file.
"""
from __future__ import annotations

import pytest

from src.modules.runs.service import CURATED_DEFAULT_TOOLS


def test_the_delivery_tools_are_on_the_default_agent() -> None:
    assert "deliver_file" in CURATED_DEFAULT_TOOLS
    assert "generate_document" in CURATED_DEFAULT_TOOLS


def test_the_reading_tools_come_with_them() -> None:
    # A file cannot be checked before it is sent without these.
    for name in ("read", "read_document", "view_image"):
        assert name in CURATED_DEFAULT_TOOLS, name


def test_the_default_set_has_no_duplicates() -> None:
    assert len(CURATED_DEFAULT_TOOLS) == len(set(CURATED_DEFAULT_TOOLS))


def test_every_named_tool_is_a_registered_tool() -> None:
    """A name that nothing registers would silently do nothing."""
    from src.modules.runs.tools.delivery import DELIVERY_TOOLS
    from src.modules.runs.tools.files import FILE_TOOLS

    registered = {tool.name for tool in (*FILE_TOOLS, *DELIVERY_TOOLS)}
    for name in ("read", "read_document", "view_image", "deliver_file", "generate_document"):
        assert name in registered, name


@pytest.mark.parametrize(
    "name",
    ["read", "read_document", "view_image", "deliver_file", "generate_document"],
)
def test_the_tool_list_stays_flat_and_small(name: str) -> None:
    """No cohort expansion: each name is a single tool, not a group."""
    assert isinstance(name, str)
    assert CURATED_DEFAULT_TOOLS.count(name) == 1
