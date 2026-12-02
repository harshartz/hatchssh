#!/usr/bin/env bash
set -euo pipefail

# Generates PNG/ICO/ICNS Tauri bundle icons from assets/branding/nexssh-icon.svg.
# Requires librsvg2-bin (rsvg-convert) or @tauri-apps/cli installed via npm.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SVG_ICON="${ROOT_DIR}/assets/branding/nexssh-icon.svg"
OUT_PNG="${ROOT_DIR}/assets/branding/nexssh-icon-1024.png"

if command -v rsvg-convert >/dev/null 2>&1; then
  rsvg-convert -w 1024 -h 1024 "${SVG_ICON}" -o "${OUT_PNG}"
elif command -v magick >/dev/null 2>&1; then
  magick -background none -density 384 "${SVG_ICON}" -resize 1024x1024 "${OUT_PNG}"
else
  echo "Install librsvg2-bin (rsvg-convert) or imagemagick first, then re-run." >&2
  exit 1
fi

cd "${ROOT_DIR}"
npx tauri icon "${OUT_PNG}"
echo "Generated Tauri bundle icons in src-tauri/icons/"
