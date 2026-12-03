#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required. See docs/SETUP.md."
  exit 1
fi
if [ ! -d node_modules ]; then
  npm install
fi
export STUDIO_MODE="${STUDIO_MODE:-mock}"
exec npm run studio
