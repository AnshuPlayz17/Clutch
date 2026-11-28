#!/usr/bin/env bash
# Starts the RedString backend (http://localhost:8787) and the web app (http://localhost:5173) together.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d node_modules ] || bun install
[ -f demo-docs/out/site/calder/leadership.html ] || bun demo-docs/generate.ts
trap 'kill 0' EXIT INT TERM
bun --watch apps/server/src/index.ts &
(cd apps/web && bunx vite --host) &
wait
