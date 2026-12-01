"""Vault existence-check tool: boolean secret lookup without returning plaintext."""
from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.runs.tools import Tool, ToolContext, ToolResult


class CheckSecretExistsArgs(BaseModel):
    """Arguments for the ``check_secret_exists`` tool."""

    model_config = ConfigDict(extra="forbid")

    key_name: str = Field(
        ...,
        min_length=1,
        max_length=128,
        description="API Key Vault entry name to check, e.g. OPENAI_API_KEY or GITHUB_TOKEN.",
    )


async def check_secret_exists(
    args: CheckSecretExistsArgs, context: ToolContext
) -> ToolResult:
    """Return ``True``/``False`` for whether ``key_name`` is stored in the user's Vault.

    Never returns plaintext, lengths, prefixes, or masked substrings.
    """
    target = args.key_name.strip().upper()
    if not target:
        return ToolResult.failure("key_name must not be blank")

    exists = any(
        str(k).strip().upper() == target and bool(str(v).strip())
        for k, v in (context.secrets or {}).items()
    )

    if not exists and isinstance(context.session, AsyncSession) and context.user_id is not None:
        from sqlalchemy import select
        from src.schemas.vault import VaultSecretModel

        row = (
            await context.session.execute(
                select(VaultSecretModel.id)
                .where(
                    VaultSecretModel.user_id == context.user_id,
                    VaultSecretModel.name == target,
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        exists = row is not None

    return ToolResult.success({"key_name": target, "exists": exists})


check_secret_exists_tool = Tool.define(
    name="check_secret_exists",
    description=(
        "Check whether a named secret exists in the API Key Vault without reading "
        "or exposing its plaintext value."
    ),
    args_model=CheckSecretExistsArgs,
    level="local",
    handler=check_secret_exists,
)

VAULT_TOOLS: tuple[Tool, ...] = (check_secret_exists_tool,)
