#!/usr/bin/env bash
# Bump the version everywhere, commit, and create the release tag.
#   ./scripts/release.sh 0.2.0
# Then publish with:  git push origin main --follow-tags
set -euo pipefail

NEW="${1:-}"
[[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || { echo "usage: $0 X.Y.Z[-pre]" >&2; exit 1; }
cd "$(dirname "$0")/.."

[[ -z "$(git status --porcelain)" ]] || { echo "error: commit or stash your changes first" >&2; exit 1; }
git rev-parse "v$NEW" >/dev/null 2>&1 && { echo "error: tag v$NEW already exists" >&2; exit 1; }

# package.json is the source of truth (tauri.conf.json reads it); Cargo.toml must match.
npm version "$NEW" --no-git-tag-version --allow-same-version >/dev/null
sed -i.bak -E "0,/^version = \".*\"/s//version = \"$NEW\"/" src-tauri/Cargo.toml && rm src-tauri/Cargo.toml.bak
(cd src-tauri && cargo update --workspace --quiet)

git add package.json package-lock.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "release: v$NEW"
git tag -a "v$NEW" -m "NEXSSH v$NEW"

echo "Tagged v$NEW. Publish it with:"
echo "  git push origin HEAD --follow-tags"
