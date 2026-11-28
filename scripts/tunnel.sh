#!/usr/bin/env bash
# Exposes the RedString backend over https (needed for Plan B remote-mcp, and for a shareable brief link).
#   1. bun run start            # builds the web app and serves board + API + /mcp on :8787
#   2. bash scripts/tunnel.sh   # prints an https://….trycloudflare.com URL
# Then either set REDSTRING_PUBLIC_URL to that URL in the integration's Configure panel (Plan A, brief links),
# or use  <url>/mcp  as the remote-mcp URL (Plan B). Requires cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
set -euo pipefail
command -v cloudflared >/dev/null || { echo "cloudflared is not installed (macOS: brew install cloudflared)"; exit 1; }
exec cloudflared tunnel --url "http://localhost:${PORT:-8787}"
