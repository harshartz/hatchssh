#!/usr/bin/env bash
set -euo pipefail

# Builds NEXSSH from source on Ubuntu, installs the generated .deb package, and launches the app.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

run_root() {
  if [[ "${EUID}" -eq 0 ]]; then
    "$@"
  else
    sudo "$@"
  fi
}

if ! dpkg -s libwebkit2gtk-4.1-dev patchelf librsvg2-bin >/dev/null 2>&1; then
  echo "==> Installing Ubuntu Tauri build prerequisites..."
  run_root apt-get update
  run_root apt-get install -y \
    build-essential curl wget file patchelf pkg-config librsvg2-bin \
    libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
    librsvg2-dev libssl-dev libsqlite3-dev libsecret-1-dev libxdo-dev libfuse2
fi

if ! command -v cargo >/dev/null 2>&1 && [[ -f "${HOME}/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "${HOME}/.cargo/env"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>= 20) is not on PATH. Install Node.js first (e.g., via nvm)." >&2
  exit 1
fi

if ! command -v cargo >/dev/null 2>&1; then
  echo "Error: Rust/Cargo is not on PATH. Install Rust via https://rustup.rs first." >&2
  exit 1
fi

echo "==> Installing frontend dependencies..."
npm install

echo "==> Generating Tauri bundle icons..."
./scripts/generate-icons.sh

echo "==> Running frontend typecheck and unit tests..."
npm run typecheck
npm test

echo "==> Running Rust backend unit tests..."
(cd src-tauri && cargo test)

echo "==> Building Ubuntu .deb package..."
if ! npx tauri build --bundles deb; then
  echo "==> Tauri deb bundler failed (likely GStreamer asset download timeout); building binary without bundle and packaging via dpkg-deb..."
  npx tauri build --no-bundle

  DEB_ARCH="$(dpkg --print-architecture)"
  DEB_DIR="src-tauri/target/release/bundle/deb"
  STAGE_DIR="$(mktemp -d)"
  trap 'rm -rf "${STAGE_DIR}"' EXIT

  mkdir -p "${DEB_DIR}"
  mkdir -p -m 0755 \
    "${STAGE_DIR}/DEBIAN" \
    "${STAGE_DIR}/usr/bin" \
    "${STAGE_DIR}/usr/share/applications" \
    "${STAGE_DIR}/usr/share/icons/hicolor/32x32/apps" \
    "${STAGE_DIR}/usr/share/icons/hicolor/128x128/apps" \
    "${STAGE_DIR}/usr/share/icons/hicolor/256x256/apps"

  install -m 0755 "src-tauri/target/release/nexssh" "${STAGE_DIR}/usr/bin/nexssh"
  [[ -f "src-tauri/icons/32x32.png" ]] && install -m 0644 "src-tauri/icons/32x32.png" "${STAGE_DIR}/usr/share/icons/hicolor/32x32/apps/nexssh.png"
  [[ -f "src-tauri/icons/128x128.png" ]] && install -m 0644 "src-tauri/icons/128x128.png" "${STAGE_DIR}/usr/share/icons/hicolor/128x128/apps/nexssh.png"
  [[ -f "src-tauri/icons/128x128@2x.png" ]] && install -m 0644 "src-tauri/icons/128x128@2x.png" "${STAGE_DIR}/usr/share/icons/hicolor/256x256/apps/nexssh.png"

  cat > "${STAGE_DIR}/usr/share/applications/nexssh.desktop" <<'EOF'
[Desktop Entry]
Name=NEXSSH
Comment=One Gateway. All Your Servers.
Exec=nexssh
Icon=nexssh
Terminal=false
Type=Application
Categories=Network;Utility;
EOF
  chmod 0644 "${STAGE_DIR}/usr/share/applications/nexssh.desktop"

  cat > "${STAGE_DIR}/DEBIAN/control" <<EOF
Package: nexssh
Version: 0.1.0
Section: net
Priority: optional
Architecture: ${DEB_ARCH}
Depends: libwebkit2gtk-4.1-0, libgtk-3-0, libsecret-1-0
Maintainer: NEXSSH Contributors <noreply@nexssh.io>
Description: Secure SSH client and remote server manager
 NEXSSH is a modern Linux desktop SSH client, terminal multiplexer,
 and SFTP manager built with Tauri 2, Rust, React, and SQLite.
EOF
  chmod 0644 "${STAGE_DIR}/DEBIAN/control"

  dpkg-deb --build "${STAGE_DIR}" "${DEB_DIR}/NEXSSH_0.1.0_${DEB_ARCH}.deb"
fi

DEB_PATH="$(find src-tauri/target/release/bundle/deb -maxdepth 1 -name '*.deb' | head -n 1)"
if [[ -z "${DEB_PATH}" ]]; then
  echo "Error: .deb package not found after build." >&2
  exit 1
fi

echo "==> Installing ${DEB_PATH}..."
run_root apt-get install -y --reinstall "./${DEB_PATH}"

if [[ "${EUID}" -eq 0 ]]; then
  echo "==> NEXSSH installed system-wide (/usr/bin/nexssh)."
  echo "Switch to your desktop user (e.g., 'exit' from root) and run 'nexssh' or open NEXSSH from the Applications menu."
elif [[ -n "${DISPLAY:-}" || -n "${WAYLAND_DISPLAY:-}" ]]; then
  echo "==> Launching NEXSSH..."
  nohup nexssh >/dev/null 2>&1 &
  echo "NEXSSH installed and launched."
else
  echo "==> NEXSSH installed. Run 'nexssh' from your desktop session to launch."
fi
