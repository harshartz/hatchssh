#!/usr/bin/env bash
set -euo pipefail

# NEXSSH one-line Ubuntu installer
# Usage:
#   curl -fsSL https://github.com/<OWNER>/<REPO>/releases/latest/download/install.sh | NEXSSH_REPO=<OWNER>/<REPO> bash
# Options:
#   --repo <owner/repo>   GitHub repository hosting NEXSSH releases (or set NEXSSH_REPO)
#   --method <deb|appimage>
#   --version <tag>       Specific release tag (default: latest)
#   --launch              Launch NEXSSH immediately after installation

REPO="${NEXSSH_REPO:-__GITHUB_REPO__}"
METHOD="auto"
VERSION="latest"
LAUNCH_AFTER="false"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo)
      REPO="${2:-}"
      shift 2
      ;;
    --method)
      METHOD="${2:-}"
      shift 2
      ;;
    --version)
      VERSION="${2:-}"
      shift 2
      ;;
    --launch)
      LAUNCH_AFTER="true"
      shift
      ;;
    -h|--help)
      sed -n '3,12p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "${REPO}" || "${REPO}" == "__GITHUB_REPO__" || "${REPO}" == *"<OWNER>"* ]]; then
  echo "Error: GitHub repository is not configured." >&2
  echo "Pass --repo <owner/repo> or set NEXSSH_REPO=<owner/repo> before piping to bash." >&2
  exit 1
fi

ARCH_RAW="$(uname -m)"
case "${ARCH_RAW}" in
  x86_64|amd64)
    DEB_ARCH="amd64"
    APPIMAGE_ARCH="amd64"
    ;;
  aarch64|arm64)
    DEB_ARCH="arm64"
    APPIMAGE_ARCH="aarch64"
    ;;
  *)
    echo "Unsupported CPU architecture: ${ARCH_RAW}" >&2
    exit 1
    ;;
esac

if [[ "${METHOD}" == "auto" ]]; then
  if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
    METHOD="deb"
  else
    METHOD="appimage"
  fi
fi

if [[ "${VERSION}" == "latest" ]]; then
  API_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  API_URL="https://api.github.com/repos/${REPO}/releases/tags/${VERSION}"
fi

echo "==> Fetching NEXSSH release metadata from ${REPO} (${VERSION})..."
RELEASE_JSON="$(curl -fsSL -H "Accept: application/vnd.github+json" "${API_URL}")"

extract_asset_url() {
  local pattern="$1"
  printf '%s\n' "${RELEASE_JSON}" \
    | grep -oE '"browser_download_url":\s*"[^"]+"' \
    | sed -E 's/"browser_download_url":\s*"([^"]+)"/\1/' \
    | grep -E "${pattern}" \
    | head -n 1 || true
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

CHECKSUM_URL="$(extract_asset_url 'SHA256SUMS\.txt$')"

if [[ "${METHOD}" == "deb" ]]; then
  ASSET_URL="$(extract_asset_url "_${DEB_ARCH}\.deb$")"
  if [[ -z "${ASSET_URL}" ]]; then
    ASSET_URL="$(extract_asset_url '\.deb$')"
  fi
else
  ASSET_URL="$(extract_asset_url "_${APPIMAGE_ARCH}\.AppImage$")"
  if [[ -z "${ASSET_URL}" ]]; then
    ASSET_URL="$(extract_asset_url '\.AppImage$')"
  fi
fi

if [[ -z "${ASSET_URL}" ]]; then
  echo "Error: Could not find a matching ${METHOD} release asset in ${REPO} (${VERSION})." >&2
  exit 1
fi

ASSET_FILE="$(basename "${ASSET_URL}")"
echo "==> Downloading ${ASSET_FILE}..."
curl -fsSL "${ASSET_URL}" -o "${TMP_DIR}/${ASSET_FILE}"

if [[ -n "${CHECKSUM_URL}" ]]; then
  echo "==> Verifying SHA-256 checksum..."
  curl -fsSL "${CHECKSUM_URL}" -o "${TMP_DIR}/SHA256SUMS.txt"
  (
    cd "${TMP_DIR}"
    sha256sum -c --ignore-missing SHA256SUMS.txt
  )
else
  echo "Warning: SHA256SUMS.txt not found in release; skipping checksum verification." >&2
fi

if [[ "${METHOD}" == "deb" ]]; then
  echo "==> Installing ${ASSET_FILE} via apt..."
  if [[ "${EUID}" -eq 0 ]]; then
    apt-get update </dev/null
    apt-get install -y "${TMP_DIR}/${ASSET_FILE}" </dev/null
  else
    sudo apt-get update </dev/null
    sudo apt-get install -y "${TMP_DIR}/${ASSET_FILE}" </dev/null
  fi
  BIN_PATH="$(command -v nexssh || echo "/usr/bin/nexssh")"
else
  echo "==> Installing AppImage to ${HOME}/.local/bin/nexssh..."
  mkdir -p "${HOME}/.local/bin" "${HOME}/.local/share/applications"
  install -m 0755 "${TMP_DIR}/${ASSET_FILE}" "${HOME}/.local/bin/nexssh"
  cat > "${HOME}/.local/share/applications/nexssh.desktop" <<EOF
[Desktop Entry]
Name=NEXSSH
Comment=One Gateway. All Your Servers.
Exec=${HOME}/.local/bin/nexssh
Terminal=false
Type=Application
Categories=Network;Utility;
EOF
  BIN_PATH="${HOME}/.local/bin/nexssh"
fi

echo "==> NEXSSH installed successfully (${BIN_PATH})."

if [[ "${LAUNCH_AFTER}" == "true" ]]; then
  echo "==> Launching NEXSSH..."
  nohup "${BIN_PATH}" >/dev/null 2>&1 &
else
  echo "Run 'nexssh' (or open NEXSSH from your application menu) to start."
fi
