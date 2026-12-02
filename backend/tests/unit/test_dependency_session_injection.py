"""Every FastAPI route dependency must receive a real database session.

A parameter declared as ``session: AsyncSession`` with no ``Depends`` is
resolved by FastAPI to None, so the service it builds can never query. The
symptom is a container that serves HTTP while every database call fails, which
is how this defect reached a deployment.
"""
from __future__ import annotations

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[2] / "src" / "modules"


def _route_dependencies() -> list[Path]:
    return sorted(SRC.glob("*/dependencies.py"))


@pytest.mark.parametrize("path", _route_dependencies(), ids=lambda p: p.parent.name)
def test_module_dependency_session_is_injected(path: Path) -> None:
    """A session parameter in a module dependency must use Depends."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    offenders: list[str] = []

    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for arg in node.args.args:
            if arg.arg != "session":
                continue
            annotation = ast.unparse(arg.annotation) if arg.annotation else ""
            if "AsyncSession" not in annotation:
                continue
            if arg not in node.args.args[: len(node.args.args) - len(node.args.defaults)]:
                continue
            offenders.append(f"{node.name}(session={annotation}): no Depends")

    assert not offenders, (
        f"{path} builds a service with no database session: {offenders}"
    )


def test_the_guard_finds_at_least_fifteen_providers() -> None:
    """Sanity check that the sweep above reads real files."""
    assert len(_route_dependencies()) >= 15
