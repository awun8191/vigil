"""Application settings management powered by Pydantic v2 BaseSettings."""
from functools import lru_cache
import json
from typing import Literal, Union
from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Public values that must never protect a deployment. The first value is the
# historical default. The second is the placeholder in deploy/.env.example.
DEFAULT_SECRET_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
ENV_EXAMPLE_SECRET_KEY = "CHANGEME-generate-with-openssl-rand-hex-32"
UNSAFE_SECRET_KEYS = frozenset({DEFAULT_SECRET_KEY, ENV_EXAMPLE_SECRET_KEY})


def is_unsafe_secret_key(value: str) -> bool:
    """Return True when a secret key is empty, public, or an example placeholder."""
    return not value.strip() or value in UNSAFE_SECRET_KEYS


class Settings(BaseSettings):
    """Strongly typed application configuration loaded from environment variables and .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    # --- Application & Server ---
    APP_NAME: str = "Vigil"
    APP_ENV: Literal["development", "staging", "production", "test"] = "development"
    DEBUG: bool = False
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    API_V1_PREFIX: str = "/api/v1"

    # --- Database (PostgreSQL 16 + pgvector) ---
    DATABASE_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/vigil"
    DATABASE_POOL_SIZE: int = 20
    DATABASE_MAX_OVERFLOW: int = 10
    DATABASE_ECHO: bool = False

    # --- Cryptography & Security ---
    SECRET_KEY: str = Field(
        default=DEFAULT_SECRET_KEY,
        description="Master secret key for AES-256-GCM credential encryption (32 bytes or 64 hex characters)",
    )
    PAIRING_CODE_TTL_SECONDS: int = 300
    ARTIFACT_URL_TTL_SECONDS: int = 300
    DEVICE_TOKEN_SECRET: str = "vigil-device-token-secret-change-in-production"
    # --- Authentication Mode (device pairing or Supabase Auth) ---
    # "device" keeps the local pairing-code flow. "supabase" verifies a
    # Supabase Auth JWT per request and maps it to a local user and device.
    AUTH_MODE: Literal["device", "supabase"] = "device"
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    CORS_ORIGINS: Union[list[str], str] = ["*"]

    @field_validator("CORS_ORIGINS", mode="after")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, list[str]]) -> list[str]:
        """Support both JSON-encoded string and comma-separated string for CORS origins."""
        if isinstance(v, str):
            v_stripped = v.strip()
            if v_stripped.startswith("[") and v_stripped.endswith("]"):
                try:
                    parsed = json.loads(v_stripped)
                    if isinstance(parsed, list):
                        return [str(item).strip() for item in parsed if str(item).strip()]
                except Exception:
                    pass
            return [origin.strip() for origin in v_stripped.split(",") if origin.strip()]
        return v

    @model_validator(mode="after")
    def reject_unsafe_secret_key_in_production(self) -> "Settings":
        """Refuse a production configuration that keeps a published secret key.

        The default key and the .env.example placeholder are public. A deployment
        that encrypts credentials with either key protects nothing.
        """
        if self.APP_ENV == "production" and is_unsafe_secret_key(self.SECRET_KEY):
            raise ValueError(
                "SECRET_KEY is the public default or the .env.example placeholder. "
                "Set SECRET_KEY to a unique value before booting in production. "
                "Generate one with: openssl rand -hex 32"
            )
        return self

    # --- Tiered Model Architecture ---
    # Tier 1: Jev Decision Classifier
    JEV_BASE_URL: str = "https://api.typesafe.ai/v1"
    JEV_API_KEY: str = ""
    JEV_MODEL: str = "jev-classifier-v1"

    # Tier 2: Fast LLM (Triage Stage 2 metadata extractor & Compaction summarizer)
    FAST_LLM_BASE_URL: str = "https://api.openai.com/v1"
    FAST_LLM_API_KEY: str = ""
    FAST_LLM_MODEL: str = "gpt-4o-mini"
    FAST_LLM_EFFORT: str = ""

    # Tier 3: Reasoning LLM (Agent event loop execution & complex synthesis)
    REASONING_LLM_BASE_URL: str = "https://api.openai.com/v1"
    REASONING_LLM_API_KEY: str = ""
    REASONING_LLM_MODEL: str = "muse-spark-1.3-contributor"
    REASONING_LLM_EFFORT: str = ""
    META_API_KEY: str = ""
    XIAOMI_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    GOOGLE_API_KEY: str = ""
    OPENROUTER_API_KEY: str = ""
    OPENCODE_API_KEY: str = ""
    CONTEXT_TOKEN_LIMIT: int = 64_000
    COMPACTION_INTERACTION_BARRIER: int = Field(default=8, ge=5, le=20)
    COMPACTION_OVERFLOW_INTERACTIONS: int = Field(default=4, ge=1, le=20)

    # --- Vision Model (view_image) ---
    # The image understanding tier. Every value falls back to the fast tier
    # when it is empty, so a deployment that sets FAST_LLM_API_KEY can view
    # images with no extra configuration.
    VISION_LLM_BASE_URL: str = ""
    VISION_LLM_API_KEY: str = ""
    VISION_LLM_MODEL: str = ""

    # --- Embedding Model (bge-small-en-v1.5, local int8 ONNX or Workers AI) ---
    # The default path is local and offline. Set EMBEDDING_PROVIDER=workers_ai
    # to call Workers AI with EMBEDDING_API_KEY. Both stay at 384 dimensions.
    EMBEDDING_PROVIDER: Literal["local", "workers_ai"] = "local"
    EMBEDDING_WORKERS_AI_ACCOUNT_ID: str = ""
    EMBEDDING_WORKERS_AI_MODEL: str = "@cf/baai/bge-small-en-v1.5"
    EMBEDDING_WORKERS_AI_TIMEOUT_SECONDS: float = 30.0
    EMBEDDING_BASE_URL: str = ""
    EMBEDDING_API_KEY: str = ""
    EMBEDDING_MODEL: str = "bge-small-en-v1.5"
    EMBEDDING_DIMENSIONS: int = 384
    EMBEDDING_ARTIFACT_REPO: str = "Xenova/bge-small-en-v1.5"
    EMBEDDING_ARTIFACT_REVISION: str = "ea104dacec62c0de699686887e3f920caeb4f3e3"
    EMBEDDING_ARTIFACT_FILE: str = "onnx/model_int8.onnx"
    EMBEDDING_ARTIFACT_SHA256: str = (
        "bf64d05457cb391fa88d045faf5927a15ea36d96228ddf23ea970087afdc1197"
    )
    EMBEDDING_TOKENIZER_FILE: str = "tokenizer.json"
    EMBEDDING_MODEL_DIR: str = "~/.cache/virgil/embedding"
    EMBEDDING_MAX_TOKENS: int = 512
    EMBEDDING_DOCUMENT_PREFIX: str = ""
    EMBEDDING_QUERY_PREFIX: str = "Represent this sentence for searching relevant passages: "
    EMBEDDING_IDLE_UNLOAD_SECONDS: int = 300
    EMBEDDING_INTRA_OP_THREADS: int = 2
    # ONNX Runtime keeps the attention buffers of one run. A 200-message index
    # job makes 50 windows, so one run holds at most four windows and at most
    # 1024 tokens. The peak resident set then stays under 350 MB.
    EMBEDDING_MAX_BATCH: int = 4
    EMBEDDING_MAX_BATCH_TOKENS: int = 1024
    # A child process holds the ONNX session and exits after the run, so the
    # pages of the run go back to the operating system and the worker keeps
    # only the tokenizer. The protocol stays the same: LocalEmbeddingModel
    # still satisfies EmbeddingModel.
    EMBEDDING_ENCODE_SUBPROCESS: bool = True

    # --- Memory Retrieval (cosine similarity with exponential time decay) ---
    # The override threshold is measured on the local model: correct answers score
    # 0.679 to 0.801, the best wrong answers 0.561 to 0.615.
    MEMORY_RETRIEVAL_HALF_LIFE_DAYS: float = 30.0
    MEMORY_RETRIEVAL_FLOOR: float = 0.35
    MEMORY_RETRIEVAL_OVERRIDE_THRESHOLD: float = 0.65
    MEMORY_RETRIEVAL_MIN_SIMILARITY: float = 0.25
    MEMORY_RETRIEVAL_CANDIDATE_K: int = 50
    MEMORY_RETRIEVAL_TOP_N: int = 8
    MEMORY_RETRIEVAL_EF_SEARCH: int = 200
    MEMORY_RETRIEVAL_ITERATIVE_SCAN: Literal[
        "off", "relaxed_order", "strict_order"
    ] = "relaxed_order"
    # The measured crossover between the exact scan and the tenant graph. The
    # exact scan answers up to and including this tenant row count. Section 3.5
    # of docs/BENCHMARKS.md records the measurement that set this value: the
    # exact scan is faster at 5,000 and 10,000 rows, and the tenant graph is
    # faster at 20,000 and 50,000 rows.
    MEMORY_RETRIEVAL_EXACT_SCAN_MAX_ROWS: int = 20000
    # The measured width of the tenant graph. At 50,000 rows the graph reaches
    # recall@50 of 0.6216 at 200 and 0.9796 at 1000, which is the maximum that
    # pgvector accepts.
    MEMORY_RETRIEVAL_TENANT_GRAPH_EF_SEARCH: int = 1000

    # --- Sandbox Runner (docker or modal) ---
    # Selects the implementation behind SandboxRunnerProtocol. "docker" is the
    # default and keeps the current behaviour; "modal" opts into running the
    # sandbox on Modal instead of a local Docker daemon.
    SANDBOX_BACKEND: Literal["docker", "modal"] = "docker"
    DOCKER_HOST: str = "unix:///var/run/docker.sock"
    SANDBOX_IMAGE: str = "vigil-sandbox:latest"
    WORKSPACE_BASE_PATH: str = "/var/vigil/workspaces"
    SANDBOX_INTERNET_ENABLED: bool = False

    # --- Modal sandbox runner ---
    # MODAL_SANDBOX_APP is looked up with create_if_missing, so the first run
    # registers it. MODAL_SANDBOX_IMAGE_NAME must name an image that is already
    # published to Modal: the worker resolves it by name, and it never sees a
    # deploy/Dockerfile.sandbox because that file lives in the repo, not in the
    # built container. Sandbox create blocks for a build when the image is
    # missing, so publish once before switching SANDBOX_BACKEND to "modal".
    MODAL_SANDBOX_APP: str = "vigil-sandbox"
    MODAL_SANDBOX_IMAGE_NAME: str = "vigil-sandbox"
    # A sandbox with no client activity for this many seconds is reclaimed.
    # 0 disables idle reclaim and lets timeout_seconds bound the lifetime.
    MODAL_IDLE_TIMEOUT_SECONDS: int = 300

    # --- Hermes-Style Personalization & Curated Memory Store ---
    VIGIL_HOME: str = "~/.vigil"
    SOUL_CHAR_LIMIT: int = 8000
    USER_PROFILE_CHAR_LIMIT: int = 1500
    MEMORY_NOTES_CHAR_LIMIT: int = 2200
    # Where curated SOUL/USER/MEMORY docs live. "sql" needs context_documents (migration 0016).
    CONTEXT_STORE: Literal["file", "sql"] = "file"

    # --- Skills Registry ---
    # An install is extracted below this root. ``skill_load`` resolves a name
    # against this root and copies the directory into the sandbox workspace.
    SKILLS_ROOT: str = "/var/vigil/skills"
    # --- Sub-agent runs (Phase 6) ---
    # A child run nests at most this deep. A run at this depth cannot spawn
    # a child. The value is a setting so a test can lower it.
    MAX_RUN_DEPTH: int = 2
    MAIN_AGENT_MAX_ITERATIONS: int = Field(default=40, ge=1, le=200)
    SUBAGENT_MAX_ITERATIONS: int = Field(default=15, ge=1, le=100)
    MAIN_AGENT_REASONING_EFFORT: Literal["low", "medium", "high"] = "medium"
    SUBAGENT_REASONING_EFFORT: Literal["low", "medium", "high"] = "medium"
    BACKGROUND_TASK_TTL_SECONDS: int = Field(default=1800, ge=30, le=86400)
    SUBAGENT_TTL_SECONDS: int = Field(default=900, ge=30, le=86400)
    WORKER_CONCURRENCY: int = Field(default=4, ge=1, le=16)
    # Key in ``agent_configs.limits`` that holds the budget in micro-USD.
    RUN_BUDGET_LIMIT_KEY: str = "max_cost_micros"
    # --- Logging Configuration ---
    LOG_LEVEL: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    LOG_FORMAT: Literal["json", "console"] = "json"

    # --- Idempotency Configuration ---
    IDEMPOTENCY_TTL_SECONDS: int = 86400
    IDEMPOTENCY_HEADER_NAME: str = "Idempotency-Key"

    # --- Background Jobs & Worker ---
    JOB_POLL_INTERVAL_SECONDS: int = 5
    JOB_LOCK_TIMEOUT_SECONDS: int = 300
    # Start the job poller inside the API process. Off by default: the deploy
    # runs one worker process with the Docker socket, and a second poller in
    # the API cannot create sandbox containers, so every run it claims fails.
    # Set true only for single-process local development.
    EMBED_WORKER: bool = False
    # Control-plane run dispatch strategy:
    # - "worker": enqueue a Postgres job and wake the separate worker process/Modal function.
    # - "inline": execute user runs directly inside the Cloud Run API process (0 worker cold-start)
    #   while keeping Modal strictly for lazy /workspace sandboxes and vigil-browser.
    RUN_DISPATCH_MODE: Literal["worker", "inline"] = "worker"

    # --- Cloudflare Workers AI ---
    CLOUDFLARE_ACCOUNT_ID: str = ""
    CLOUDFLARE_API_TOKEN: str = ""

    # --- Dedicated Modal Browser Build ---
    MODAL_BROWSER_APP_NAME: str = "vigil-browser"

    # --- Event-Driven Triage & GCP Pub/Sub (v2.2) ---
    TRIAGE_ENGINE: Literal["thin", "jev"] = "thin"
    PUBSUB_PROJECT_ID: str = ""
    PUBSUB_ESCALATIONS_TOPIC: str = "vigil-escalations"
    PUBSUB_WEBHOOK_AUDIENCE: str = ""
    PUBSUB_SERVICE_ACCOUNT_EMAIL: str = ""
    MAX_DAILY_AMBIENT_CARDS: int = Field(default=6, ge=1, le=50)

    # --- Scheduled Ambient Proactivity Worker ---
    AMBIENT_PROACTIVITY_ENABLED: bool = True
    AMBIENT_PROACTIVITY_INTERVAL_SECONDS: int = Field(default=900, ge=60)
    AMBIENT_QUIET_HOURS_START: int = Field(default=22, ge=0, le=23)
    AMBIENT_QUIET_HOURS_END: int = Field(default=7, ge=0, le=23)
    AMBIENT_QUIET_HOURS_TIMEZONE: str = "UTC"

    # --- Blocker Escalation & Self-Correction (PR 2) ---
    BLOCKER_ESCALATION_DELAY_SECONDS: int = Field(default=600, ge=30, le=86400)
    BLOCKER_ESCALATION_MODE: Literal["dry-run", "live"] = "dry-run"

    # --- Proactive Task Recommender (PR 3) ---
    RECOMMENDER_ENABLED: bool = True
    RECOMMENDER_INTERVAL_SECONDS: int = Field(default=86400, ge=300)
    RECOMMENDER_LLM_MODEL: str | None = None
    RECOMMENDER_LLM_PROVIDER: str | None = None
    RECOMMENDER_LLM_EFFORT: Literal["low", "medium", "high"] = "low"

    # --- Notifications Subsystem ---
    NTFY_BASE_URL: str = "https://ntfy.sh"
    NTFY_TOPIC: str = "vigil-notifications"
    NTFY_AUTH_TOKEN: str = ""

    # --- Exa Web Search MCP ---
    EXA_MCP_URL: str = "https://mcp.exa.ai/mcp"
    EXA_API_KEY: str = ""

    # --- Firecrawl Web Scraper ---
    FIRECRAWL_API_KEY: str | None = None
    FIRECRAWL_BASE_URL: str = "https://api.firecrawl.dev"

    # --- CUA Browser Driver ---
    BROWSER_DRIVER: Literal["auto", "firecrawl", "cdp", "mcp", "mock"] = "auto"
    BROWSER_HEADLESS: bool = True
    BROWSER_VIEWPORT_WIDTH: int = 1280
    BROWSER_VIEWPORT_HEIGHT: int = 800
    BROWSER_MCP_SERVER: str = ""
    CHROMIUM_BINARY: str = ""

    # --- Groq Whisper STT ---
    GROQ_API_KEY: str | None = None
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"

    # --- Google Workspace / Gmail OAuth2 ---
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/api/v1/connectors/google/callback"
    CONNECTOR_POLL_INTERVAL_SECONDS: int = 900
    # Widget refresh sweeps. Off by default: nothing currently produces widget
    # rows, so a sweep every minute only spends database work on an empty scan.
    # Turn this on when a widget source exists.
    WIDGET_REFRESH_ENABLED: bool = False

    # --- Artifact storage (Cloudflare R2) ---
    # The API and the worker are separate containers, so a file on the worker's
    # disk cannot be downloaded from the API. Artifacts go to R2 instead.
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET: str = "vigil-artifacts"

    # --- Delivered artifacts (immutable, outside the run workspace) ---
    # Host directory for delivered files. It sits inside the workspace mount,
    # because that mount is the only path backed by the persistent Modal
    # Volume. A run only syncs its own project directory, so it cannot see
    # this tree. A delivery lands at
    # ``<root>/users/<user_id>/<artifact_id>/<name>``.
    DELIVERABLES_ROOT: str = "/var/vigil/workspaces/.deliverables"


    @model_validator(mode="after")
    def reject_deliverables_over_workspace(self) -> "Settings":
        """Refuse a deliverables root that contains the workspace.

        The root must be below the workspace base, because the Modal Volume
        is mounted there. A root above the base would put the workspace
        inside the deliverables tree.
        """
        from pathlib import Path

        try:
            ws = Path(str(self.WORKSPACE_BASE_PATH)).resolve(strict=False)
            dl = Path(str(self.DELIVERABLES_ROOT)).resolve(strict=False)
        except Exception:
            return self
        if dl == ws or dl in ws.parents:
            raise ValueError(
                "DELIVERABLES_ROOT must be below WORKSPACE_BASE_PATH, not the base "
                "itself and not one of its parents"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    """Return cached singleton instance of application settings."""
    return Settings()
