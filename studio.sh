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
missing=()
if ! command -v ffmpeg >/dev/null 2>&1; then
  missing+=("ffmpeg")
fi
if ! command -v yt-dlp >/dev/null 2>&1; then
  missing+=("yt-dlp")
fi
if [ "${#missing[@]}" -gt 0 ]; then
  echo "Missing ${missing[*]}."
  echo "Mock mode can still open, but a live clip download needs both tools."
  echo "On a Mac: brew install ${missing[*]}"
fi
export STUDIO_MODE="${STUDIO_MODE:-mock}"
exec npm run studio
