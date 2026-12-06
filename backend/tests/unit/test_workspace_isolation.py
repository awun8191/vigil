"""Paths stay inside one agent's workspace.

Scoping by user was not enough: two agents can belong to one user, and a
session directory named only by its session id had no owner at all. Every
workspace is now rooted at ``agents/<agent_id>/``, and ``safe_join`` is the only
way to build a path below it.
"""
from __future__ import annotations

import os
import uuid

import pytest

from src.config.settings import Settings
from src.modules.projects.paths import (
    WorkspaceEscape,
    agent_root,
    ensure_agent_dir,
    safe_join,
    slugify_project_name,
)

AGENT_A = uuid.UUID("aaaaaaaa-0000-0000-0000-000000000001")
AGENT_B = uuid.UUID("bbbbbbbb-0000-0000-0000-000000000002")


def _settings(tmp_path) -> Settings:
    return Settings(APP_ENV="test", WORKSPACE_BASE_PATH=str(tmp_path))  # type: ignore[arg-type]


def test_an_agent_root_is_scoped_by_agent_not_user(tmp_path) -> None:
    root_a = agent_root(_settings(tmp_path), AGENT_A)
    root_b = agent_root(_settings(tmp_path), AGENT_B)
    assert root_a != root_b
    assert root_a.name == str(AGENT_A)
    assert "agents" in root_a.parts


def test_a_project_lives_under_its_own_agent(tmp_path) -> None:
    settings = _settings(tmp_path)
    path = ensure_agent_dir(settings, AGENT_A, "projects", "vigit")
    assert path == (tmp_path / "agents" / str(AGENT_A) / "projects" / "vigit").resolve()


def test_two_agents_cannot_share_a_session_directory(tmp_path) -> None:
    settings = _settings(tmp_path)
    sid = str(uuid.uuid4())
    dir_a = ensure_agent_dir(settings, AGENT_A, "sessions", sid)
    dir_b = ensure_agent_dir(settings, AGENT_B, "sessions", sid)
    assert dir_a != dir_b
    assert str(AGENT_A) in dir_a.parts and str(AGENT_B) in dir_b.parts


def test_traversal_is_rejected(tmp_path) -> None:
    root = tmp_path / "agents" / str(AGENT_A)
    with pytest.raises(WorkspaceEscape):
        safe_join(root, "..", "..", "other-agent", "secret.txt")


def test_a_traversal_hidden_inside_one_part_is_rejected(tmp_path) -> None:
    root = tmp_path / "agents" / str(AGENT_A)
    with pytest.raises(WorkspaceEscape):
        safe_join(root, "projects/../../bbbbbbbb-0000-0000-0000-000000000002/x.txt")


def test_an_absolute_path_is_rejected(tmp_path) -> None:
    root = tmp_path / "agents" / str(AGENT_A)
    with pytest.raises(WorkspaceEscape):
        safe_join(root, "/etc/passwd")
    with pytest.raises(WorkspaceEscape):
        safe_join(root, os.sep + "etc")


def test_a_bad_segment_is_rejected(tmp_path) -> None:
    root = tmp_path / "agents" / str(AGENT_A)
    for bad in ("a b", "x\x00y", "", "..", "."):
        with pytest.raises(WorkspaceEscape):
            safe_join(root, bad)


def test_a_normal_nested_path_is_accepted(tmp_path) -> None:
    root = tmp_path / "agents" / str(AGENT_A)
    target = safe_join(root, "delivery", str(uuid.uuid4()), "report.pdf")
    assert target.name == "report.pdf"
    assert root.resolve() in target.parents


def test_a_symlink_out_of_the_root_is_refused(tmp_path) -> None:
    root = tmp_path / "agents" / str(AGENT_A)
    outside = tmp_path / "agents" / str(AGENT_B)
    outside.mkdir(parents=True)
    root.mkdir(parents=True)
    link = root / "escape"
    link.symlink_to(outside)
    with pytest.raises(WorkspaceEscape):
        safe_join(root, "escape", "secret.txt")


def test_a_project_slug_is_clean() -> None:
    assert slugify_project_name("My Project!/../etc") == "my-project-etc"
    assert slugify_project_name("   ") == "project"
