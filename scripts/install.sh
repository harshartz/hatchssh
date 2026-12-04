#!/usr/bin/env bash
# NEXSSH installer for Linux and macOS.
#
#   curl -fsSL https://github.com/__GITHUB_REPO__/releases/latest/download/install.sh | bash
#
# Options (append after `bash -s --`, e.g. `| bash -s -- --version v0.2.0`):
#   --version <tag>     Install a specific release tag (default: latest)
#   --method <m>        Linux only: deb | rpm | appimage (default: auto-detect)
#   --force             Reinstall even if this version is already installed
#   --uninstall         Remove NEXSSH
#   --launch            Start NEXSSH after installing
#   --repo <owner/repo> Install from another GitHub repository
# Environment equivalents: NEXSSH_VERSION, NEXSSH_METHOD, NEXSSH_REPO.
# NEXSSH_DOWNLOAD_BASE overrides the asset URL prefix (mirrors / testing; requires --version).

set -euo pipefail

REPO="${NEXSSH_REPO:-__GITHUB_REPO__}"
VERSION="${NEXSSH_VERSION:-latest}"
METHOD="${NEXSSH_METHOD:-auto}"
FORCE=false
UNINSTALL=false
LAUNCH=false

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/nexssh"
RECEIPT="$DATA_DIR/install-receipt"

say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --version)   VERSION="${2:?--version needs a tag}"; shift 2 ;;
    --method)    METHOD="${2:?--method needs a value}"; shift 2 ;;
    --repo)      REPO="${2:?--repo needs owner/repo}"; shift 2 ;;
    --force)     FORCE=true; shift ;;
    --uninstall) UNINSTALL=true; shift ;;
    --launch)    LAUNCH=true; shift ;;
    -h|--help)   sed -n '2,15p' "${BASH_SOURCE[0]:-$0}" 2>/dev/null || true; exit 0 ;;
    *)           die "unknown option: $1 (see --help)" ;;
  esac
done

# The unrendered placeholder has no "/", so this also catches an unconfigured script.
[[ "$REPO" == */* ]] \
  || die "release repository is not configured; pass --repo <owner/repo>"
command -v curl >/dev/null || die "curl is required"

# ---------- helpers ----------

SUDO=""
need_root() {
  if [[ $EUID -eq 0 ]]; then SUDO=""
  elif command -v sudo >/dev/null; then SUDO="sudo"
  else die "root privileges are required (install sudo or run as root)"
  fi
}

read_receipt() { [[ -f "$RECEIPT" ]] && grep -E "^$1=" "$RECEIPT" | head -1 | cut -d= -f2- || true; }

write_receipt() {
  mkdir -p "$DATA_DIR"
  printf 'version=%s\nmethod=%s\npackage=%s\npath=%s\nrepo=%s\n' "$1" "$2" "$3" "$4" "$REPO" > "$RECEIPT"
}

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

download_base() {
  if [[ -n "${NEXSSH_DOWNLOAD_BASE:-}" ]]; then echo "${NEXSSH_DOWNLOAD_BASE%/}"
  elif [[ "$VERSION" == latest ]]; then echo "https://github.com/$REPO/releases/latest/download"
  else echo "https://github.com/$REPO/releases/download/$VERSION"
  fi
}

# Resolve "latest" to a concrete tag by following the release redirect (no API rate limit).
resolve_tag() {
  if [[ "$VERSION" != latest ]]; then echo "$VERSION"; return; fi
  [[ -z "${NEXSSH_DOWNLOAD_BASE:-}" ]] || die "NEXSSH_DOWNLOAD_BASE requires --version <tag>"
  local url
  url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest")" \
    || die "could not reach https://github.com/$REPO/releases"
  [[ "$url" == */tag/* ]] || die "no published releases found for $REPO"
  echo "${url##*/tag/}"
}

fetch_verified() { # <asset> <dest-dir>
  local asset="$1" dir="$2" base
  base="$(download_base)"
  say "Downloading $asset"
  curl -fL --progress-bar "$base/$asset" -o "$dir/$asset" \
    || die "download failed: $base/$asset"
  if curl -fsSL "$base/SHA256SUMS.txt" -o "$dir/SHA256SUMS.txt" 2>/dev/null; then
    local expected actual
    expected="$(awk -v f="$asset" '$2 == f || $2 == "*"f {print $1}' "$dir/SHA256SUMS.txt")"
    [[ -n "$expected" ]] || die "$asset is missing from SHA256SUMS.txt"
    actual="$(sha256 "$dir/$asset")"
    [[ "$expected" == "$actual" ]] || die "checksum mismatch for $asset (expected $expected, got $actual)"
    say "Checksum verified"
  else
    warn "SHA256SUMS.txt not found in release; skipping checksum verification"
  fi
}

# ---------- platform detection ----------

OS="$(uname -s)"
case "$(uname -m)" in
  x86_64|amd64)  ARCH=x86_64 ;;
  aarch64|arm64) ARCH=aarch64 ;;
  *) die "unsupported CPU architecture: $(uname -m)" ;;
esac

# ---------- uninstall ----------

uninstall() {
  local method package path
  method="$(read_receipt method)"; package="$(read_receipt package)"; path="$(read_receipt path)"
  case "$method" in
    deb) need_root; say "Removing $package (apt)"; $SUDO apt-get remove -y "$package" </dev/null ;;
    rpm)
      need_root; say "Removing $package (rpm)"
      if command -v dnf >/dev/null; then $SUDO dnf remove -y "$package" </dev/null
      elif command -v zypper >/dev/null; then $SUDO zypper --non-interactive remove "$package" </dev/null
      else $SUDO rpm -e "$package"; fi ;;
    appimage)
      say "Removing AppImage"
      rm -f "$HOME/.local/bin/nexssh" "$HOME/.local/share/applications/nexssh.desktop" "$DATA_DIR/NEXSSH.AppImage" ;;
    macos)
      say "Removing $path"
      rm -rf "$path"
      for link in /usr/local/bin/nexssh /opt/homebrew/bin/nexssh "$HOME/.local/bin/nexssh"; do
        [[ -L "$link" ]] && rm -f "$link"
      done ;;
    *) die "no NEXSSH installation receipt found at $RECEIPT" ;;
  esac
  rm -f "$RECEIPT"
  say "NEXSSH uninstalled. Your saved sessions remain in the app data directory."
}

if $UNINSTALL; then uninstall; exit 0; fi

# ---------- install ----------

TAG="$(resolve_tag)"
VERSION="$TAG" # pin downloads to the resolved tag so all files come from one release
INSTALLED="$(read_receipt version)"
if [[ "$INSTALLED" == "$TAG" ]] && ! $FORCE; then
  say "NEXSSH $TAG is already installed (use --force to reinstall)"
  exit 0
fi
say "Installing NEXSSH $TAG for $OS/$ARCH${INSTALLED:+ (replacing $INSTALLED)}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

install_linux() {
  if [[ "$METHOD" == auto ]]; then
    if command -v apt-get >/dev/null && command -v dpkg >/dev/null; then METHOD=deb
    elif command -v dnf >/dev/null || command -v yum >/dev/null || command -v zypper >/dev/null; then METHOD=rpm
    else METHOD=appimage
    fi
  fi

  case "$METHOD" in
    deb)
      local asset="nexssh-linux-$ARCH.deb" pkg
      fetch_verified "$asset" "$TMP"
      pkg="$(dpkg-deb -f "$TMP/$asset" Package)"
      need_root
      say "Installing with apt (may ask for your password)"
      $SUDO apt-get install -y "$TMP/$asset" </dev/null
      write_receipt "$TAG" deb "$pkg" "$(command -v nexssh || echo /usr/bin/nexssh)"
      ;;
    rpm)
      local asset="nexssh-linux-$ARCH.rpm" pkg
      fetch_verified "$asset" "$TMP"
      pkg="$(rpm -qp --qf '%{NAME}' "$TMP/$asset" 2>/dev/null || echo nexssh)"
      need_root
      say "Installing RPM (may ask for your password)"
      if command -v dnf >/dev/null; then $SUDO dnf install -y "$TMP/$asset" </dev/null
      elif command -v yum >/dev/null; then $SUDO yum install -y "$TMP/$asset" </dev/null
      else $SUDO zypper --non-interactive install --allow-unsigned-rpm "$TMP/$asset" </dev/null
      fi
      write_receipt "$TAG" rpm "$pkg" "$(command -v nexssh || echo /usr/bin/nexssh)"
      ;;
    appimage)
      local asset="nexssh-linux-$ARCH.AppImage" bin="$HOME/.local/bin/nexssh"
      fetch_verified "$asset" "$TMP"
      mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications" "$DATA_DIR"
      chmod 0755 "$TMP/$asset"
      # mv (rename) instead of copying in place, so a running copy is not corrupted.
      mv -f "$TMP/$asset" "$DATA_DIR/NEXSSH.AppImage"
      if ldconfig -p 2>/dev/null | grep -q 'libfuse\.so\.2'; then
        ln -sf "$DATA_DIR/NEXSSH.AppImage" "$bin"
      else
        warn "libfuse2 not found; NEXSSH will run in extract mode (slower start). Install libfuse2 for best results."
        rm -f "$bin"
        printf '#!/bin/sh\nAPPIMAGE_EXTRACT_AND_RUN=1 exec "%s" "$@"\n' "$DATA_DIR/NEXSSH.AppImage" > "$bin"
        chmod 0755 "$bin"
      fi
      cat > "$HOME/.local/share/applications/nexssh.desktop" <<EOF
[Desktop Entry]
Name=NEXSSH
Comment=One Gateway. All Your Servers.
Exec=$bin
Terminal=false
Type=Application
Categories=Network;Utility;
EOF
      write_receipt "$TAG" appimage nexssh "$bin"
      ;;
    *) die "unknown --method '$METHOD' (use deb, rpm or appimage)" ;;
  esac
}

install_macos() {
  local asset="nexssh-macos-universal.app.tar.gz" apps="/Applications" bin_dir
  fetch_verified "$asset" "$TMP"
  tar -xzf "$TMP/$asset" -C "$TMP"
  [[ -d "$TMP/NEXSSH.app" ]] || die "archive did not contain NEXSSH.app"
  # curl downloads are not quarantined, but clear the flag in case a proxy added it.
  xattr -dr com.apple.quarantine "$TMP/NEXSSH.app" 2>/dev/null || true

  [[ -w "$apps" ]] || apps="$HOME/Applications"
  mkdir -p "$apps"
  rm -rf "$apps/NEXSSH.app"
  mv "$TMP/NEXSSH.app" "$apps/NEXSSH.app"

  # Expose the CLI (`nexssh --version`) on PATH without sudo where possible.
  for bin_dir in /usr/local/bin /opt/homebrew/bin "$HOME/.local/bin"; do
    if [[ -d "$bin_dir" && -w "$bin_dir" ]] || [[ "$bin_dir" == "$HOME/.local/bin" ]]; then
      mkdir -p "$bin_dir"
      ln -sf "$apps/NEXSSH.app/Contents/MacOS/nexssh" "$bin_dir/nexssh"
      break
    fi
  done
  write_receipt "$TAG" macos NEXSSH.app "$apps/NEXSSH.app"
}

case "$OS" in
  Linux)  install_linux ;;
  Darwin) install_macos ;;
  MINGW*|MSYS*|CYGWIN*) die "on Windows, run in PowerShell: irm https://github.com/$REPO/releases/latest/download/install.ps1 | iex" ;;
  *) die "unsupported operating system: $OS" ;;
esac

say "NEXSSH $TAG installed."
if command -v nexssh >/dev/null; then
  echo "    Version:   $(nexssh --version 2>/dev/null || echo "$TAG")"
  echo "    Start:     nexssh   (or open NEXSSH from your applications menu)"
  echo "    Updates:   nexssh check-update  /  nexssh update"
else
  warn "'nexssh' is not on your PATH yet. Add this to your shell profile:"
  # shellcheck disable=SC2016 # printed literally for the user to paste
  echo '    export PATH="$HOME/.local/bin:$PATH"'
fi

if $LAUNCH; then
  nohup nexssh >/dev/null 2>&1 &
fi
