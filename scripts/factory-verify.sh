#!/usr/bin/env bash
# Software-factory verification gate for Fieldnotes.
# Usage: ./scripts/factory-verify.sh   (safe to run from any directory)
set -euo pipefail

cd "$(dirname "$0")/.."

run_step() {
  local name="$1"
  shift
  echo ""
  echo "=== $name ==="
  echo "\$ $*"
  # `if` suppresses set -e, so capture the status and exit explicitly:
  # the gate must hard-fail on the first failing step.
  if "$@"; then
    echo "PASS: $name"
  else
    local rc=$?
    echo "FAIL: $name (exit $rc)"
    exit 1
  fi
}

echo "=== Dependencies ==="
if [ ! -d node_modules ]; then
  echo "node_modules missing — running npm ci"
  npm ci
  echo "PASS: npm ci"
else
  echo "PASS: node_modules present (skipping npm ci)"
fi

run_step "npm test" npm test
run_step "npm run build" npm run build
run_step "npm run build:server" npm run build:server

# test/api-smoke.ts spawns the server itself with COLLECTION_DISABLED=true
# (and COLLECT_ON_START=false) on an isolated temp DB (port 3197), so no
# env setup is needed here — just ensure the built frontend exists, which
# the build steps above guarantee.
run_step "node test/api-smoke.ts" node test/api-smoke.ts

echo ""
echo "ALL CHECKS PASSED (0 failures)"
