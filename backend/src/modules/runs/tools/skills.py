"""The ``skill_load`` tool: copy one installed skill into the sandbox workspace and return its instructions.

The tool is a ``local`` tool. It resolves the skill name against the configured
skills root and rejects any path that escapes that root. It writes each file
below ``/workspace/skills/<name>`` through the sandbox runner and returns both
the written file list and the ``SKILL.md`` body so the agent can follow the
skill immediately without a second ``read`` round-trip.
"""
from __future__ import annotations

import asyncio

from pydantic import BaseModel, ConfigDict, Field

from src.config.exceptions import AppException
from src.config.settings import get_settings
from src.modules.runs.tools import Tool, ToolContext, ToolResult
from src.modules.skills.service import (
    collect_skill_files,
    locate_skill_dir,
    write_skill_files,
)


class SkillLoadArgs(BaseModel):
    """Arguments for the ``skill_load`` tool."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(
        ...,
        min_length=1,
        description="Name of an installed skill. One path segment.",
    )


async def skill_load(args: SkillLoadArgs, context: ToolContext) -> ToolResult:
    """Copy the named skill into ``/workspace/skills/<name>`` and return its ``SKILL.md`` text.

    A missing skill, an unsafe name, or a file that escapes the skill directory
    returns a failed result. The tool does not raise across the tool boundary.
    """
    settings = get_settings()
    if context.session is not None:
        try:
            from src.modules.skills.service import SkillsService

            record = await SkillsService(
                session=context.session, settings=settings
            ).get_by_name(args.name)
            if record is not None and not record.enabled:
                return ToolResult.failure(
                    f"skill '{args.name}' is disabled. Enable it in Settings > Skills before loading."
                )
        except Exception:
            pass

    try:
        skill_dir = locate_skill_dir(settings.SKILLS_ROOT, args.name)
        files = await asyncio.to_thread(collect_skill_files, skill_dir)
        written = await write_skill_files(
            files, args.name, context.runner, context.container_id
        )
    except AppException as exc:
        return ToolResult.failure(exc.message)
    except FileNotFoundError as exc:
        return ToolResult.failure(f"skill not found: {args.name}: {exc}")

    skill_md_bytes = files.get("SKILL.md", b"")
    skill_md = skill_md_bytes.decode("utf-8", errors="replace").strip()
    return ToolResult.success({"files": written, "skill_md": skill_md})


SKILL_TOOLS: tuple[Tool, ...] = (
    Tool.define(
        name="skill_load",
        description=(
            "Load an installed skill into /workspace/skills/<name> and return its SKILL.md instructions "
            "along with the copied file names. Load each skill at most once per active conversation; "
            "never reload a skill that has already been loaded."
        ),
        level="local",
        args_model=SkillLoadArgs,
        handler=skill_load,
    ),
)


__all__ = ["SKILL_TOOLS", "SkillLoadArgs", "skill_load"]
