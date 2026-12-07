#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required. See docs/SETUP.md."
  exit 1
fi

lock_hash() {
  if [ "$(uname)" = "Darwin" ]; then
    shasum -a 256 package-lock.json | awk '{print $1}'
  else
    sha256sum package-lock.json | awk '{print $1}'
  fi
}

need_install=0
if [ ! -d node_modules ]; then
  need_install=1
elif [ -f package-lock.json ]; then
  current="$(lock_hash)"
  stored=""
  if [ -f node_modules/.studio-lock-hash ]; then
    stored="$(tr -d '[:space:]' < node_modules/.studio-lock-hash)"
  fi
  if [ "$stored" != "$current" ]; then
    need_install=1
  fi
fi
if [ "$need_install" -eq 1 ]; then
  echo "Installing new packages…"
  npm install
  if [ -f package-lock.json ]; then
    mkdir -p node_modules
    printf '%s\n' "$(lock_hash)" > node_modules/.studio-lock-hash
  fi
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
# Do not set STUDIO_MODE here. Next.js reads .env and .env.local, and it will not
# override a variable that is already exported. The app treats an unset value as mock.
exec npm run studio
