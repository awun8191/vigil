"""Human tool: ``ask_user`` plus unanswered prompt audit helpers.

Supports a single question or up to 3 stacked multiple-choice clarifications.
Never treats ``recommended_default`` as implicit user consent: if a run times out,
cancels, or is rejected while pending, ``record_unanswered_ask_user`` logs
``resolution="unanswered"`` to ``audit_log``.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Sequence, Union
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.modules.runs.tools import Tool, ToolContext, ToolResult

#: Status value of an unanswered question.
PENDING_STATUS = "pending_user_input"
ACTION_ASK_USER_UNANSWERED = "ask_user_resolution"
MAX_STACKED_QUESTIONS = 3


class QuestionOption(BaseModel):
    """One selectable choice for a question."""

    model_config = ConfigDict(extra="forbid")

    label: str = Field(..., min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=500)


class QuestionItem(BaseModel):
    """One question in a multi-question stacked prompt."""

    model_config = ConfigDict(extra="forbid")

    id: str | None = Field(default=None, max_length=64)
    header: str | None = Field(
        default=None,
        max_length=64,
        description="Short section header, e.g. 'Tone', 'Recipients', 'Scope'.",
    )
    question: str = Field(..., min_length=1, max_length=1000)
    options: list[Union[str, QuestionOption]] = Field(
        default_factory=list,
        max_length=10,
        description="Preset options. Empty list means free-text input.",
    )
    multi_select: bool = Field(
        default=False,
        description="True to allow selecting multiple options.",
    )
    allow_other: bool = Field(
        default=True,
        description="True to include an inline 'Other' custom text input.",
    )
    recommended_default: str | None = Field(
        default=None,
        max_length=255,
        description="Optional highlighted default shown in the UI; never auto-executed without user submission.",
    )


class AskUserArgs(BaseModel):
    """Arguments for the ``ask_user`` tool."""

    model_config = ConfigDict(extra="forbid")

    question: str | None = Field(
        default=None,
        min_length=1,
        description="Single question to show to the user (or use 'questions' for multiple).",
    )
    options: list[Union[str, QuestionOption]] = Field(
        default_factory=list,
        max_length=10,
        description="Optional preset answers for a single question.",
    )
    multi_select: bool = Field(
        default=False,
        description="Allow selecting multiple options for a single question.",
    )
    allow_other: bool = Field(
        default=True,
        description="Allow a custom free-text response alongside preset options.",
    )
    recommended_default: str | None = Field(
        default=None,
        max_length=255,
        description="Optional UI highlight hint for the default answer; never treated as consent.",
    )
    context: str | None = Field(
        default=None,
        max_length=2000,
        description="Optional background or rationale for the question(s).",
    )
    questions: list[QuestionItem] = Field(
        default_factory=list,
        max_length=MAX_STACKED_QUESTIONS,
        description="Stacked list of 1 to 3 multiple-choice or free-text questions.",
    )

    @model_validator(mode="after")
    def _ensure_at_least_one_question(self) -> "AskUserArgs":
        if not self.question and not self.questions:
            raise ValueError("Provide either 'question' or a non-empty 'questions' list.")
        return self


async def ask_user(args: AskUserArgs, context: ToolContext) -> ToolResult:
    """Return a pending marker for one or up to 3 structured questions."""
    normalized_questions: list[dict[str, object]] = []
    if args.questions:
        for idx, q in enumerate(args.questions):
            normalized_questions.append(
                {
                    "id": q.id or f"q_{idx + 1}",
                    "header": q.header,
                    "question": q.question,
                    "options": [
                        opt.model_dump() if isinstance(opt, QuestionOption) else {"label": str(opt)}
                        for opt in q.options
                    ],
                    "multi_select": q.multi_select,
                    "allow_other": q.allow_other,
                    "recommended_default": q.recommended_default,
                }
            )
    elif args.question:
        normalized_questions.append(
            {
                "id": "q_1",
                "header": None,
                "question": args.question,
                "options": [
                    opt.model_dump() if isinstance(opt, QuestionOption) else {"label": str(opt)}
                    for opt in args.options
                ],
                "multi_select": args.multi_select,
                "allow_other": args.allow_other,
                "recommended_default": args.recommended_default,
            }
        )

    primary = args.question or (normalized_questions[0]["question"] if normalized_questions else "")
    return ToolResult.success(
        {
            "status": PENDING_STATUS,
            "question": primary,
            "options": [
                opt.model_dump() if isinstance(opt, QuestionOption) else opt
                for opt in args.options
            ],
            "recommended_default": args.recommended_default,
            "context": args.context,
            "questions": normalized_questions,
        }
    )


async def record_unanswered_ask_user(
    *,
    session: Any | None = None,
    audit_service: Any | None = None,
    run_id: UUID,
    approvals: Sequence[Any],
    reason: str = "cancelled",
) -> int:
    """Write ``resolution='unanswered'`` audit entries for any open ask_user approvals."""
    count = 0
    for approval in approvals:
        if getattr(approval, "tool_name", None) != "ask_user":
            continue
        status = getattr(approval, "status", None)
        if status not in ("pending", "stale", "voided"):
            continue
        approval_id = getattr(approval, "id", None)
        details = {
            "run_id": str(run_id),
            "approval_id": str(approval_id) if approval_id else None,
            "tool_call_id": getattr(approval, "tool_call_id", None),
            "resolution": "unanswered",
            "reason": reason,
        }
        if audit_service is not None:
            from src.modules.audit.service import record_event

            await record_event(
                audit_service,
                actor="system",
                action=ACTION_ASK_USER_UNANSWERED,
                subject=str(approval_id or run_id),
                details=details,
            )
            count += 1
        elif session is not None and hasattr(session, "add"):
            from src.schemas.system import AuditLogModel

            session.add(
                AuditLogModel(
                    id=uuid4(),
                    actor="system",
                    action=ACTION_ASK_USER_UNANSWERED,
                    subject=str(approval_id or run_id),
                    details=details,
                    created_at=datetime.now(timezone.utc),
                )
            )
            count += 1
    return count


ask_user_tool = Tool.define(
    name="ask_user",
    description=(
        "Present 1 to 3 crisp, structured multiple-choice questions (`questions` with `options`, "
        "`multi_select`, `allow_other=True`, and optional non-binding `recommended_default`) when "
        "concrete branching choices save typing. Invoke at most once per topic; for a single "
        "conversational or curious follow-up question, ask naturally in plain chat prose instead. "
        "Never re-ask answered questions or treat recommended defaults as consent."
    ),
    args_model=AskUserArgs,
    level="external",
    handler=ask_user,
)

HUMAN_TOOLS: tuple[Tool, ...] = (ask_user_tool,)

