"""Unit tests for the skill manifest, the path guard, and the commit pin.

No test needs Postgres, Docker, or the network. The install tests stop at the
validation step, before any Git command runs.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from src.config.exceptions import NotFoundError, ValidationError
from src.config.settings import Settings
from src.modules.skills.service import (
    SkillManifest,
    SkillsService,
    collect_skill_files,
    parse_frontmatter,
    parse_manifest,
    resolve_skill_dir,
    validate_commit_pin,
    validate_repo_url,
    validate_skill_name,
)

VALID_MANIFEST = """---
name: web-search
description: Search the web and return the top results.
version: 1.2.0
---

Use this skill to search.
"""


def test_manifest_parses_required_fields() -> None:
    """A manifest with all three fields becomes a SkillManifest."""
    manifest = parse_manifest(VALID_MANIFEST)

    assert manifest == SkillManifest(
        name="web-search",
        description="Search the web and return the top results.",
        version="1.2.0",
    )


def test_manifest_requires_version() -> None:
    """A manifest without a version field is rejected."""
    text = """---
name: web-search
description: Search the web.
---

Body text.
"""

    with pytest.raises(ValidationError) as caught:
        parse_manifest(text)

    assert "version" in caught.value.message


def test_manifest_requires_name_and_description() -> None:
    """A manifest without a name or a description is rejected."""
    text = """---
version: 0.1.0
---
"""
    with pytest.raises(ValidationError) as caught:
        parse_manifest(text)

    assert "name" in caught.value.message
    assert "description" in caught.value.message


def test_manifest_requires_frontmatter() -> None:
    """A file without a frontmatter block is rejected."""
    with pytest.raises(ValidationError):
        parse_manifest("# web-search\n\nNo frontmatter here.\n")


def test_manifest_rejects_unclosed_frontmatter() -> None:
    """A frontmatter block without a closing marker is rejected."""
    with pytest.raises(ValidationError):
        parse_frontmatter("---\nname: web-search\n")


def test_manifest_rejects_a_name_with_a_slash() -> None:
    """The manifest name is one path segment."""
    text = """---
name: ../etc
description: Escape attempt.
version: 1.0.0
---
"""
    with pytest.raises(ValidationError):
        parse_manifest(text)


def test_skill_path_traversal_rejected(tmp_path: Path) -> None:
    """A skill name of ../../etc is rejected and never leaves the root."""
    root = tmp_path / "skills"
    root.mkdir()

    with pytest.raises(ValidationError):
        resolve_skill_dir(root, "../../etc")

    with pytest.raises(ValidationError):
        resolve_skill_dir(root, "../etc")

    with pytest.raises(ValidationError):
        resolve_skill_dir(root, "/etc")


def test_skill_name_accepts_one_safe_segment(tmp_path: Path) -> None:
    """A lowercase name with dots and hyphens resolves below the root."""
    root = tmp_path / "skills"
    root.mkdir()

    target = resolve_skill_dir(root, "web-search.v2")

    assert target == (root / "web-search.v2").resolve()


def test_skill_name_rejects_a_dot_dot_segment() -> None:
    """A name that holds .. is rejected even without a slash."""
    with pytest.raises(ValidationError):
        validate_skill_name("..")
    with pytest.raises(ValidationError):
        validate_skill_name("a..b")


@pytest.mark.asyncio
async def test_install_requires_sha(tmp_path: Path) -> None:
    """An install with a branch name instead of a SHA is rejected."""
    settings = Settings(APP_ENV="test", SKILLS_ROOT=str(tmp_path / "skills"))
    service = SkillsService(session=None, settings=settings)

    with pytest.raises(ValidationError) as caught:
        await service.install_from_git(
            "https://example.invalid/web-search.git", "main"
        )

    assert "commit SHA" in caught.value.message

    with pytest.raises(ValidationError):
        await service.install_from_git("https://example.invalid/web-search.git", None)

    with pytest.raises(ValidationError):
        await service.install_from_git(
            "https://example.invalid/web-search.git", "v1.2.0"
        )

    # Nothing was cloned and nothing was registered.
    assert await service.list_skills() == []
    assert not (tmp_path / "skills").exists()


def test_commit_pin_accepts_a_full_sha() -> None:
    """A 40-character hexadecimal SHA is a valid pin."""
    sha = "0123456789abcdef0123456789abcdef01234567"

    assert validate_commit_pin(sha) == sha
    assert validate_commit_pin(sha.upper()) == sha


def test_repo_url_rejects_a_local_path_and_an_option() -> None:
    """A local path, a file URL, and a leading option are rejected."""
    for value in ("/tmp/repo", "file:///tmp/repo", "--upload-pack=/bin/sh", ""):
        with pytest.raises(ValidationError):
            validate_repo_url(value)

    assert validate_repo_url("https://github.com/example/skill.git").startswith(
        "https://"
    )


def test_collect_skill_files_rejects_an_escape(tmp_path: Path) -> None:
    """A symlink inside a skill is rejected instead of followed."""
    skill_dir = tmp_path / "skill"
    (skill_dir / "scripts").mkdir(parents=True)
    (skill_dir / "SKILL.md").write_text(VALID_MANIFEST, encoding="utf-8")
    (skill_dir / "scripts" / "run.py").write_text("print('ok')\n", encoding="utf-8")
    (skill_dir / "escape").symlink_to("/etc/passwd")

    with pytest.raises(ValidationError) as caught:
        collect_skill_files(skill_dir)

    assert "symlink" in caught.value.message


def test_collect_skill_files_requires_a_manifest(tmp_path: Path) -> None:
    """A directory without SKILL.md is not a skill."""
    skill_dir = tmp_path / "empty"
    skill_dir.mkdir()

    with pytest.raises(ValidationError):
        collect_skill_files(skill_dir)


def test_collect_skill_files_rejects_a_missing_directory(tmp_path: Path) -> None:
    """A missing skill directory is a not-found error."""
    with pytest.raises(NotFoundError):
        collect_skill_files(tmp_path / "absent")


async def test_bundled_skills_have_valid_manifests_and_core_context_embeds_philosophy(tmp_path: Path) -> None:
    """Every bundled skill has a valid manifest, conversational voice is active, and ambient proactivity is background-only."""
    from src.modules.memory.store import MemoryStore
    from src.modules.runs.core_context import (
        DEFAULT_BUNDLED_SKILLS,
        build_core_system_prompt,
    )
    from src.modules.skills.service import (
        BUNDLED_SKILLS_ROOT,
        locate_skill_dir,
        read_manifest,
    )

    assert BUNDLED_SKILLS_ROOT.is_dir()
    bundled_names = sorted(p.name for p in BUNDLED_SKILLS_ROOT.iterdir() if p.is_dir())
    assert set(bundled_names) == set(DEFAULT_BUNDLED_SKILLS)
    assert "karpathy-guidelines" not in bundled_names
    assert "brainstorming" in bundled_names

    for name in DEFAULT_BUNDLED_SKILLS:
        located = locate_skill_dir("/nonexistent/skills/root", name)
        assert located.is_dir()
        manifest = read_manifest(located)
        assert manifest.name == name
        assert manifest.version
        files = collect_skill_files(located)
        assert "SKILL.md" in files

    store = MemoryStore(home_dir=tmp_path)
    prompt = await build_core_system_prompt(skills=DEFAULT_BUNDLED_SKILLS, store=store)
    assert "Verify before asserting" in prompt
    assert "Read primary sources, not just previews" in prompt
    assert "Be inquisitive and ask well" in prompt
    assert "Track multi-step work and follow-through with tasks" in prompt
    assert "Current conversation always overrides stored memory" in prompt
    assert "Talk like a capable peer, not a template" in prompt
    assert "Audit before replying" in prompt
    assert "Conversational Voice" in prompt
    assert "Never use em dashes" in prompt
    assert "\u2014" not in prompt
    assert "ASD-STE100" not in prompt
    assert "brainstorming" in prompt
    assert "design-taste-frontend" in prompt
    assert "emil-design-eng" in prompt
    # Ambient proactivity must NOT be injected into live conversational runs by default
    assert "## Ambient Proactivity" not in prompt

    # Scheduled background jobs can opt in explicitly
    bg_prompt = await build_core_system_prompt(
        skills=DEFAULT_BUNDLED_SKILLS,
        store=store,
        include_proactivity=True,
    )
    assert "## Ambient Proactivity (Background Job)" in bg_prompt


@pytest.mark.asyncio
async def test_sync_bundled_skills_seeds_and_preserves_disabled_state(tmp_path: Path) -> None:
    """Bundled skills seed into the registry and keep disabled toggles across re-syncs."""
    from src.modules.runs.core_context import DEFAULT_BUNDLED_SKILLS

    settings = Settings(APP_ENV="test", SKILLS_ROOT=str(tmp_path / "skills"))
    service = SkillsService(session=None, settings=settings)

    seeded = await service.sync_bundled_skills()
    assert {s.name for s in seeded} == set(DEFAULT_BUNDLED_SKILLS)
    assert all(s.source == "builtin" and s.enabled for s in seeded)

    brainstorming = await service.get_by_name("brainstorming")
    assert brainstorming is not None
    updated = await service.update_status(brainstorming.id, False)
    assert updated is not None and updated.enabled is False

    # Re-syncing must NOT re-enable a skill the user turned off
    await service.sync_bundled_skills()
    after = await service.get_by_name("brainstorming")
    assert after is not None and after.enabled is False
    enabled_names = {s.name for s in await service.list_skills(enabled_only=True)}
    assert "brainstorming" not in enabled_names


@pytest.mark.asyncio
async def test_sync_bundled_skills_survives_a_lost_insert_race(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A name another client inserts between the read and the write must not fail the sync.

    The list endpoint seeds before it reads, so two clients can both find one name
    absent and both insert it. This test plays the side that loses: ``save_skill``
    raises the unique-name ``IntegrityError`` the database would raise, while the
    winning row stays visible to a later read. The sync must adopt that row, raise
    nothing, and report the name once.
    """
    from sqlalchemy.exc import IntegrityError

    from src.modules.runs.core_context import DEFAULT_BUNDLED_SKILLS

    settings = Settings(APP_ENV="test", SKILLS_ROOT=str(tmp_path / "skills"))
    service = SkillsService(session=None, settings=settings)
    await service.sync_bundled_skills()

    winner = await service.get_by_name("brainstorming")
    assert winner is not None

    # The registry starts empty, so the sync must try to insert every name. The stub
    # below publishes the winner's row at the moment the losing insert fails, exactly
    # as a concurrent client would leave it.
    service._memory = {}
    real_save = SkillsService.save_skill

    async def losing_save(self, data):  # type: ignore[no-untyped-def]
        if data.name == "brainstorming":
            self._memory[winner.id] = winner
            raise IntegrityError("insert into skills", {}, Exception("duplicate key"))
        return await real_save(self, data)

    monkeypatch.setattr(SkillsService, "save_skill", losing_save)

    seeded = await service.sync_bundled_skills()
    names = [s.name for s in seeded]
    assert set(names) == set(DEFAULT_BUNDLED_SKILLS)
    assert names.count("brainstorming") == 1
    assert {s.name for s in await service.list_skills()} == set(DEFAULT_BUNDLED_SKILLS)
