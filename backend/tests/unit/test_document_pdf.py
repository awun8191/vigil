"""PDF documents are a real format, not a text file with a .pdf name.

``generate_document`` offered markdown, text, html, csv, docx and xlsx. A user
who asked for a PDF received ``volume_probe.pdf.txt``, because the format did
not exist. These tests hold the PDF path and the naming rule.
"""
from __future__ import annotations

import pytest

from src.modules.runs.tools.delivery import (
    FORMAT_EXTENSIONS,
    GenerateDocumentArgs,
    _render_bytes,
)


def _args(**overrides: object) -> GenerateDocumentArgs:
    base: dict[str, object] = {
        "filename": "report",
        "format": "pdf",
        "content": "# Title\n\nA short paragraph of body text.\n\n- first point\n- second point\n",
    }
    base.update(overrides)
    return GenerateDocumentArgs(**base)  # type: ignore[arg-type]


def test_pdf_is_a_supported_format() -> None:
    assert FORMAT_EXTENSIONS["pdf"] == ".pdf"


def test_pdf_bytes_start_with_the_pdf_header() -> None:
    data = _render_bytes(_args())
    assert data[:5] == b"%PDF-"
    assert data.rstrip().endswith(b"%%EOF")


def test_a_pdf_is_not_empty() -> None:
    data = _render_bytes(_args())
    # A one-page report with a heading and two bullets is comfortably above 1 kB.
    assert len(data) > 1000


def test_headings_and_bullets_do_not_crash_the_layout() -> None:
    data = _render_bytes(
        _args(content="# A\n## B\n- x\n* y\n\nplain <text> & ampersand\n")
    )
    assert data[:5] == b"%PDF-"


def test_an_empty_document_still_produces_a_valid_pdf() -> None:
    data = _render_bytes(_args(content=""))
    assert data[:5] == b"%PDF-"


def test_text_format_still_works() -> None:
    data = _render_bytes(_args(format="text", content="hello"))
    assert data.strip() == b"hello"


@pytest.mark.parametrize("fmt,ext", [("markdown", ".md"), ("csv", ".csv"), ("html", ".html")])
def test_the_other_formats_keep_their_extension(fmt: str, ext: str) -> None:
    assert FORMAT_EXTENSIONS[fmt] == ext
