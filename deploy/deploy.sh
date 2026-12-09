#!/usr/bin/env bash
# Deploy the API, then stop warm containers so the new image actually serves.
#
# Modal can route a request to a container started before the deploy, and that
# container keeps running the previous code. This silently served fixed modules
# as broken four times: a 404 for a committed route, a 422 for a validation
# fix, a keyless health report, and a missing Chromium.
#
# Containers are stopped in a short loop, because a request that arrives while
# the deploy finishes starts a new one on the old image.
#
# Usage: deploy/deploy.sh   (from the repo root)
set -euo pipefail

cd "$(dirname "$0")/.."
MODAL="backend/.venv/bin/modal"

echo "==> Deploying Modal apps (vigil + vigil-browser)"
env -u PYTHONPATH "$MODAL" deploy deploy/modal_app.py
env -u PYTHONPATH "$MODAL" deploy deploy/modal_browser.py

echo "==> Stopping warm containers so the new image serves"
for _ in 1 2 3 4 5 6; do
  ids=$(
    env -u PYTHONPATH "$MODAL" container list 2>/dev/null \
      | awk '/ta-/{print $1}' | grep -E '^ta-' || true
  )
  if [ -z "$ids" ]; then
    break
  fi
  for id in $ids; do
    env -u PYTHONPATH "$MODAL" container stop -y "$id" >/dev/null 2>&1 || true
  done
  sleep 5
done

left=$(
  env -u PYTHONPATH "$MODAL" container list 2>/dev/null \
    | awk '/^ta-/{c++} END{print c+0}'
)
echo "    containers left: $left"
echo "==> Done. Verify the change is live before you report it."
