#!/usr/bin/env bash
# Provision Vigil's GCP Pub/Sub topics and OIDC push subscriptions within the $0 free tier.
#
# Free-tier rules enforced:
#   - Topic retention disabled (zero topic storage charges)
#   - Subscription unacked retention capped at 24h (free)
#   - Exponential backoff 10s -> 600s + Dead Letter Topic (prevents retry storms)
#   - Authenticated OIDC push directly to Cloud Run
#
# Usage:
#   CLOUD_RUN_URL="https://vigil-api-xxxx.a.run.app" \
#   PUSH_SA_EMAIL="vigil-pubsub@vigil-cloud-api.iam.gserviceaccount.com" \
#   ./deploy/setup_pubsub.sh
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:-vigil-cloud-api}"
CLOUD_RUN_URL="${CLOUD_RUN_URL:?Set CLOUD_RUN_URL to your deployed Cloud Run URL}"
PUSH_SA_EMAIL="${PUSH_SA_EMAIL:?Set PUSH_SA_EMAIL to the Pub/Sub OIDC push service account}"

for topic in vigil-ingress vigil-escalations vigil-dlq; do
  if ! gcloud pubsub topics describe "${topic}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud pubsub topics create "${topic}" --project="${PROJECT_ID}"
  fi
done

ensure_push_sub() {
  local sub="$1"
  local topic="$2"
  local endpoint="$3"
  if ! gcloud pubsub subscriptions describe "${sub}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    gcloud pubsub subscriptions create "${sub}" \
      --project="${PROJECT_ID}" \
      --topic="${topic}" \
      --push-endpoint="${endpoint}" \
      --push-auth-service-account="${PUSH_SA_EMAIL}" \
      --push-auth-token-audience="${CLOUD_RUN_URL}" \
      --ack-deadline=10 \
      --message-retention-duration=24h \
      --min-retry-delay=10s \
      --max-retry-delay=600s \
      --dead-letter-topic="vigil-dlq" \
      --max-delivery-attempts=5
  fi
}

ensure_push_sub "vigil-ingress-push" "vigil-ingress" "${CLOUD_RUN_URL}/api/v1/webhooks/gmail"
ensure_push_sub "vigil-escalations-push" "vigil-escalations" "${CLOUD_RUN_URL}/api/v1/webhooks/escalations"

echo "==> Pub/Sub topics and OIDC push subscriptions ready on ${PROJECT_ID}"
