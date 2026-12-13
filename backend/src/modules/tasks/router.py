"""Tasks router exposing CRUD, run-now, and the honest Today View endpoint."""
from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response, status

from src.config.router import resolve_router
from src.config.settings import Settings
from src.dependencies import get_current_user, get_tasks_service
from src.modules.auth.repository import UserDTO
from src.modules.tasks.data import (
    AcceptRecommendationRequest,
    RecommenderRunResponse,
    TaskCreateRequest,
    TaskRecommendationResponse,
    TaskResponse,
    TaskSendToChatResponse,
    TaskUpdateRequest,
    TodayResponse,
)
from src.modules.tasks.repository import TaskCreateDTO, TaskUpdateDTO
from src.modules.tasks.service import TasksService


def build_tasks_router(settings: Settings, target: Any | None = None) -> APIRouter:
    """Build and configure tasks APIRouter instance."""
    router = resolve_router(target, prefix="/tasks", tags=["Tasks"])

    @router.get(
        "/today",
        response_model=TodayResponse,
        status_code=status.HTTP_200_OK,
        summary="Honest Today View Aggregator",
    )
    async def get_today(
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TodayResponse:
        payload = await service.build_today_payload(user.id)
        return TodayResponse.model_validate(payload)

    @router.get(
        "/recommendations",
        response_model=list[TaskRecommendationResponse],
        status_code=status.HTTP_200_OK,
        summary="List Task Recommendations",
    )
    async def list_recommendations(
        rec_status: str | None = Query(default="pending", alias="status"),
        limit: int = Query(default=20, ge=1, le=50),
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> list[TaskRecommendationResponse]:
        items = await service.list_recommendations(
            user.id, status=rec_status, limit=limit
        )
        return [TaskRecommendationResponse.model_validate(item) for item in items]

    @router.post(
        "/recommendations/run",
        response_model=RecommenderRunResponse,
        status_code=status.HTTP_200_OK,
        summary="Generate Task Recommendations",
    )
    async def run_recommender(
        force: bool = Query(default=False),
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> RecommenderRunResponse:
        result = await service.generate_recommendations(user.id, force=force)
        return RecommenderRunResponse(
            generated_count=result.generated_count,
            skipped_unchanged=result.skipped_unchanged,
            disabled=result.disabled,
            input_hash=result.input_hash,
            cost_micros=result.cost_micros,
            model_used=result.model_used,
            recommendations=[
                TaskRecommendationResponse.model_validate(r)
                for r in result.recommendations
            ],
        )

    @router.post(
        "/proactivity/run",
        status_code=status.HTTP_200_OK,
        summary="Run Ambient Proactivity Pass Immediately",
    )
    async def run_proactivity_now(
        force: bool = Query(default=True),
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> dict[str, Any]:
        from src.dependencies import get_llm_client
        from src.modules.jobs.proactivity import run_ambient_proactivity_pass

        llm = get_llm_client(service.settings)
        ambient = await run_ambient_proactivity_pass(
            user_id=user.id,
            session=service.session,
            settings=service.settings,
            llm=llm,
            force=force,
        )
        recs = await service.generate_recommendations(user.id, llm_client=llm, force=force)
        if service._is_db_session_active() and service.session is not None:
            await service.session.commit()
        return {
            "ambient": ambient,
            "recommendations_generated": recs.generated_count,
            "recommendations_skipped": recs.skipped_unchanged,
        }

    @router.post(
        "/recommendations/{rec_id}/accept",
        response_model=TaskResponse,
        status_code=status.HTTP_200_OK,
        summary="Accept Task Recommendation",
    )
    async def accept_recommendation(
        rec_id: UUID,
        payload: AcceptRecommendationRequest | None = None,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TaskResponse:
        task = await service.accept_recommendation(
            rec_id,
            user.id,
            assignee_override=payload.assignee if payload else None,
            run_now=bool(payload.run_now) if payload else False,
        )
        if task is None:
            from src.config.exceptions import NotFoundError

            raise NotFoundError(f"Recommendation {rec_id} not found")
        return TaskResponse.model_validate(task)

    @router.post(
        "/recommendations/{rec_id}/dismiss",
        response_model=TaskRecommendationResponse,
        status_code=status.HTTP_200_OK,
        summary="Dismiss Task Recommendation",
    )
    async def dismiss_recommendation(
        rec_id: UUID,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TaskRecommendationResponse:
        rec = await service.dismiss_recommendation(rec_id, user.id)
        if rec is None:
            from src.config.exceptions import NotFoundError

            raise NotFoundError(f"Recommendation {rec_id} not found")
        return TaskRecommendationResponse.model_validate(rec)

    @router.get(
        "",
        response_model=list[TaskResponse],
        status_code=status.HTTP_200_OK,
        summary="List Tasks",
    )
    async def list_tasks(
        assignee: str | None = Query(default=None, pattern="^(user|vigil)$"),
        task_status: str | None = Query(default=None, alias="status"),
        limit: int = Query(default=100, ge=1, le=250),
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> list[TaskResponse]:
        items = await service.list_tasks(
            user.id, assignee=assignee, status=task_status, limit=limit
        )
        return [TaskResponse.model_validate(item) for item in items]

    @router.post(
        "",
        response_model=TaskResponse,
        status_code=status.HTTP_201_CREATED,
        summary="Create Task",
    )
    async def create_task(
        payload: TaskCreateRequest,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TaskResponse:
        task = await service.create_task(
            TaskCreateDTO(
                user_id=user.id,
                assignee=payload.assignee,
                title=payload.title,
                notes=payload.notes,
                status=payload.status,
                due_at=payload.due_at,
                scheduled_at=payload.scheduled_at,
                recurrence_rule=payload.recurrence_rule,
                instruction=payload.instruction,
                done_criteria=payload.done_criteria,
                approval_policy=payload.approval_policy,
            )
        )
        return TaskResponse.model_validate(task)

    @router.patch(
        "/{task_id}",
        response_model=TaskResponse,
        status_code=status.HTTP_200_OK,
        summary="Update Task",
    )
    async def update_task(
        task_id: UUID,
        payload: TaskUpdateRequest,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TaskResponse:
        fields = payload.model_fields_set
        updated = await service.update_task(
            task_id,
            user.id,
            TaskUpdateDTO(
                title=payload.title,
                notes=payload.notes,
                assignee=payload.assignee,
                status=payload.status,
                due_at=payload.due_at,
                scheduled_at=payload.scheduled_at,
                recurrence_rule=payload.recurrence_rule,
                instruction=payload.instruction,
                done_criteria=payload.done_criteria,
                approval_policy=payload.approval_policy,
                clear_due_at="due_at" in fields and payload.due_at is None,
                clear_scheduled_at="scheduled_at" in fields
                and payload.scheduled_at is None,
                clear_recurrence_rule="recurrence_rule" in fields
                and payload.recurrence_rule is None,
            ),
        )
        if updated is None:
            from src.config.exceptions import NotFoundError

            raise NotFoundError(f"Task {task_id} not found")
        return TaskResponse.model_validate(updated)

    @router.delete(
        "/{task_id}",
        status_code=status.HTTP_204_NO_CONTENT,
        summary="Delete Task",
    )
    async def delete_task(
        task_id: UUID,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> Response:
        deleted = await service.delete_task(task_id, user.id)
        if not deleted:
            from src.config.exceptions import NotFoundError

            raise NotFoundError(f"Task {task_id} not found")
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.post(
        "/{task_id}/run-now",
        response_model=TaskResponse,
        status_code=status.HTTP_200_OK,
        summary="Trigger For Vigil Task Immediately",
    )
    async def run_task_now(
        task_id: UUID,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TaskResponse:
        task = await service.run_now(task_id, user.id)
        return TaskResponse.model_validate(task)

    @router.post(
        "/{task_id}/send-to-chat",
        response_model=TaskSendToChatResponse,
        status_code=status.HTTP_200_OK,
        summary="Add Compressed Task Run Summary to Primary Chat",
    )
    async def send_task_to_chat(
        task_id: UUID,
        service: TasksService = Depends(get_tasks_service),
        user: UserDTO = Depends(get_current_user),
    ) -> TaskSendToChatResponse:
        result = await service.send_task_to_chat(task_id, user.id)
        return TaskSendToChatResponse.model_validate(result)

    return router
