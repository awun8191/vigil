# syntax=docker/dockerfile:1
FROM python:3.12-slim-bookworm

# Minimal runtime system dependencies for Cloud Run (no Chromium, no Node).
# Heavy browser and shell workloads run lazily in Modal Sandboxes / vigil-browser.
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

# Install uv binary from official distribution
COPY --from=ghcr.io/astral-sh/uv:0.4.29 /uv /uvx /bin/

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8080 \
    PATH="/app/.venv/bin:$PATH"

# Cache Python dependencies
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

# Copy application source and Alembic migrations
COPY src ./src
COPY alembic ./alembic
COPY alembic.ini ./alembic.ini

RUN uv sync --frozen --no-dev

EXPOSE 8080

# Cloud Run injects $PORT (default 8080); run single async uvicorn worker with high concurrency.
CMD ["sh", "-c", "uvicorn --factory src.main:create_app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --forwarded-allow-ips='*'"]
