"""Unit tests for Phase 5 workspace upload path traversal guard and migration 0027 metadata."""
from __future__ import annotations

from pathlib import Path
import importlib.util

import pytest

from src.modules.artifacts.router import safe_join_workspace_path


def test_safe_join_workspace_path_allows_nested_relative_paths(tmp_path: Path) -> None:
    dest = safe_join_workspace_path(tmp_path, "reports/q4/summary.csv")
    assert dest == (tmp_path / "reports" / "q4" / "summary.csv").resolve()


@pytest.mark.parametrize(
    "bad_path",
    [
        "",
        "../secret.env",
        "reports/../../etc/passwd",
        "/etc/passwd",
        "nested/file\x00.txt",
    ],
)
def test_safe_join_workspace_path_blocks_traversal(tmp_path: Path, bad_path: str) -> None:
    with pytest.raises(ValueError):
        safe_join_workspace_path(tmp_path, bad_path)


def test_migration_0027_revises_0026_and_defines_upgrade_downgrade() -> None:
    mig_path = (
        Path(__file__).resolve().parents[2]
        / "alembic"
        / "versions"
        / "0027_connector_items_envelope.py"
    )
    assert mig_path.is_file()
    spec = importlib.util.spec_from_file_location("mig_0027", mig_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.revision == "0027"
    assert mod.down_revision == "0026"
    assert callable(mod.upgrade)
    assert callable(mod.downgrade)
