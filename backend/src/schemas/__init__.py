"""Central re-export of SQLAlchemy Declarative Base and all domain models."""
from __future__ import annotations

from src.schemas.base import Base
from src.schemas.connectors import (
    ConnectedAccountModel,
    ConnectorItemModel,
    ConnectorSyncStateModel,
    ConnectorToolModel,
    MCPServerModel,
)
from src.schemas.errata import ErrataEntryModel, TaskRecommendationModel
from src.schemas.identity import DeviceModel, PairingCodeModel, UserModel
from src.schemas.memory import ContextDocumentModel, MemoryChunkModel
from src.schemas.projects import ProjectModel
from src.schemas.providers import (
    ConfiguredProviderModel,
    LLMModel,
    ProviderModel,
)
from src.schemas.runtime import (
    AgentConfigModel,
    ApprovalModel,
    ArtifactModel,
    MessageModel,
    RunModel,
    RunSteeringEventModel,
    RunStepModel,
    RunWorkspaceModel,
    SubagentRunModel,
    ThreadModel,
)
from src.schemas.skills import SkillModel, UserSkillModel
from src.schemas.system import (
    AuditLogModel,
    IdempotencyRecordModel,
    JobModel,
    ModelPriceModel,
)
from src.schemas.tasks import SystemHeartbeatModel, TaskModel
from src.schemas.triage import CardActionModel, CardModel, TriageDecisionModel, TriagedEventModel
from src.schemas.vault import VaultSecretModel
from src.schemas.widgets import WidgetModel

__all__ = [
    "Base",
    # identity.py
    "UserModel",
    "DeviceModel",
    "PairingCodeModel",
    # connectors.py
    "ConnectedAccountModel",
    "ConnectorToolModel",
    "ConnectorItemModel",
    "ConnectorSyncStateModel",
    "MCPServerModel",
    # triage.py
    "TriageDecisionModel",
    "TriagedEventModel",
    "CardModel",
    "CardActionModel",
    # runtime.py
    "AgentConfigModel",
    "ThreadModel",
    "RunModel",
    "RunSteeringEventModel",
    "RunStepModel",
    "RunWorkspaceModel",
    "SubagentRunModel",
    "MessageModel",
    "ApprovalModel",
    "ArtifactModel",
    # memory.py
    "MemoryChunkModel",
    "ContextDocumentModel",
    # projects.py
    "ProjectModel",
    # providers.py
    "ProviderModel",
    "ConfiguredProviderModel",
    "LLMModel",
    # skills.py
    "SkillModel",
    "UserSkillModel",
    # system.py
    "JobModel",
    "IdempotencyRecordModel",
    "AuditLogModel",
    "ModelPriceModel",
    # tasks.py
    "TaskModel",
    "SystemHeartbeatModel",
    # errata.py
    "ErrataEntryModel",
    "TaskRecommendationModel",
    # vault.py
    "VaultSecretModel",
    # widgets.py
    "WidgetModel",
]
