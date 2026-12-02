#!/usr/bin/env bash
# Deploy the API, then stop warm containers so the new image actually serves.
#
# Modal can route a request to a container started before the deploy, and that
# container keeps running the previous code. This silently served a fixed
# module as broken twice. Stopping the containers forces the next request to
# start from the new image.
#
# Usage: deploy/deploy.sh   (from the repo root)
set -euo pipefail

cd "$(dirname "$0")/.."
MODAL="backend/.venv/bin/modal"

echo "==> Deploying"
env -u PYTHONPATH "$MODAL" deploy deploy/modal_app.py

echo "==> Stopping warm containers so the new image serves"
ids=$(
  env -u PYTHONPATH "$MODAL" container list 2>/dev/null \
    | awk '/ta-/{print $1}' | grep -E '^ta-' || true
)
if [ -z "$ids" ]; then
  echo "    none running"
else
  for id in $ids; do
    env -u PYTHONPATH "$MODAL" container stop -y "$id" >/dev/null 2>&1 || true
    echo "    stopped $id"
  done
fi

echo "==> Done. Verify the change is live before you report it."
