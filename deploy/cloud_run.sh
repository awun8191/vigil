#!/usr/bin/env bash
# Deploy Vigil's FastAPI control plane to Google Cloud Run strictly within GCP free-tier guardrails.
#
# Free-tier guardrails enforced here:
#   - Tier-1 region (us-east1 default) for 180k vCPU-s + 360k GiB-s + 2M requests/mo free
#   - Request-based billing (--cpu-throttling, --min-instances=0, --max-instances=2, 512Mi / 1 vCPU)
#   - Artifact Registry cleanup policy keeping only the latest 2 tags (< 0.5 GB free storage)
#   - Zero GCP Secret Manager usage: reads runtime env vars from a local YAML/env file (manual)
#     or GitHub Secrets in CI/CD (.github/workflows/deploy-cloud-run.yml).
#
# Usage:
#   ENV_VARS_FILE=deploy/.env.cloudrun.yaml ./deploy/cloud_run.sh
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-vigil-cloud-api}"
REGION="${GCP_REGION:-us-east1}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-vigil-api}"
AR_REPO="${AR_REPO:-vigil}"
IMAGE_TAG="${IMAGE_TAG:-$(git rev-parse --short HEAD 2>/dev/null || echo latest)}"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${AR_REPO}/${SERVICE_NAME}:${IMAGE_TAG}"
ENV_VARS_FILE="${ENV_VARS_FILE:-deploy/.env.cloudrun.yaml}"

echo "==> Ensuring Artifact Registry repository '${AR_REPO}' exists in ${REGION}"
if ! gcloud artifacts repositories describe "${AR_REPO}" \
  --project="${PROJECT_ID}" --location="${REGION}" >/dev/null 2>&1; then
  gcloud artifacts repositories create "${AR_REPO}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --repository-format=docker \
    --description="Vigil Cloud Run container images (lean keepCount=2 policy)"
fi

echo "==> Applying Artifact Registry cleanup policy (keepCount=2 to stay under 0.5 GB free tier)"
POLICY_FILE="$(mktemp)"
trap 'rm -f "${POLICY_FILE}"' EXIT
cat > "${POLICY_FILE}" <<'EOF'
[
  {
    "name": "delete-old-untagged",
    "action": { "type": "Delete" },
    "condition": { "tagState": "UNTAGGED", "olderThan": "86400s" }
  },
  {
    "name": "keep-latest-two",
    "action": { "type": "Keep" },
    "mostRecentVersions": { "keepCount": 2 }
  }
]
EOF
gcloud artifacts repositories set-cleanup-policies "${AR_REPO}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --policy="${POLICY_FILE}" \
  --no-dry-run

echo "==> Building and pushing slim image: ${IMAGE_URI}"
gcloud builds submit backend \
  --project="${PROJECT_ID}" \
  --tag="${IMAGE_URI}"

DEPLOY_ARGS=(
  run deploy "${SERVICE_NAME}"
  --project="${PROJECT_ID}"
  --region="${REGION}"
  --image="${IMAGE_URI}"
  --platform=managed
  --allow-unauthenticated
  --cpu=1
  --memory=512Mi
  --concurrency=80
  --min-instances=0
  --max-instances=2
  --timeout=300
  --cpu-throttling
  --set-env-vars="APP_ENV=production,EMBED_WORKER=false,RUN_DISPATCH_MODE=inline,EMBEDDING_PROVIDER=workers_ai,WIDGET_REFRESH_ENABLED=false,LOG_LEVEL=INFO"
)

# Runtime env vars in ${ENV_VARS_FILE} (or existing Cloud Run env vars) must include
# PUBSUB_WEBHOOK_AUDIENCE (e.g., https://vigil-api-xxxx.a.run.app) and
# PUBSUB_SERVICE_ACCOUNT_EMAIL (the Pub/Sub OIDC push service account) so that
# /api/v1/webhooks/* endpoints can verify Pub/Sub OIDC tokens (they fail closed when unset).
if [[ -f "${ENV_VARS_FILE}" ]]; then
  echo "==> Loading runtime environment variables from ${ENV_VARS_FILE}"
  DEPLOY_ARGS+=(--env-vars-file="${ENV_VARS_FILE}")
else
  echo "!! Note: ${ENV_VARS_FILE} not found; keeping existing Cloud Run env vars (ensure PUBSUB_WEBHOOK_AUDIENCE and PUBSUB_SERVICE_ACCOUNT_EMAIL are set)."
fi

echo "==> Deploying ${SERVICE_NAME} to Cloud Run (${REGION})"
gcloud "${DEPLOY_ARGS[@]}"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)')"
echo "==> Deployed: ${SERVICE_URL}"
echo "==> Checking health: ${SERVICE_URL}/api/v1/health"
curl -fsS "${SERVICE_URL}/api/v1/health" && echo ""
