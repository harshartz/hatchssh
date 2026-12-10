# Hatch installer for Windows (PowerShell 5.1+).
#
#   irm https://github.com/__GITHUB_REPO__/releases/latest/download/install.ps1 | iex
#
# Options via environment variables (set before running):
#   $env:HATCH_VERSION = "v0.2.0"   # specific release tag (default: latest)
#   $env:HATCH_FORCE = "1"          # reinstall even if up to date
#   $env:HATCH_UNINSTALL = "1"      # remove Hatch
#
# Hatch was called NEXSSH before v0.2.0. Installing over an NEXSSH install replaces it;
# saved sessions and passwords are kept (the app data location did not change).

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"  # Invoke-WebRequest is very slow with the progress bar
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# NEXSSH_* names are still read so older docs and scripts keep working.
function Get-Opt($name, $default) {
  $v = [Environment]::GetEnvironmentVariable("HATCH_$name")
  if (-not $v) { $v = [Environment]::GetEnvironmentVariable("NEXSSH_$name") }
  if ($v) { $v } else { $default }
}

$Repo = Get-Opt "REPO" "__GITHUB_REPO__"
$Version = Get-Opt "VERSION" "latest"
$InstallDir = Join-Path $env:LOCALAPPDATA "Hatch"
$Receipt = Join-Path $InstallDir "install-receipt.txt"
$LegacyDir = Join-Path $env:LOCALAPPDATA "NEXSSH"

function Say($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "error: $msg" -ForegroundColor Red; throw $msg }

# The unrendered placeholder has no "/", so this also catches an unconfigured script.
if ($Repo -notmatch "/") { Fail "Release repository is not configured; set `$env:HATCH_REPO = 'owner/repo'." }

function Add-ToUserPath($dir) {
  $path = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not (($path -split ";") -contains $dir)) {
    [Environment]::SetEnvironmentVariable("Path", (($path.TrimEnd(";"), $dir) -join ";").TrimStart(";"), "User")
    $env:Path = "$env:Path;$dir"
    Say "Added $dir to your PATH (open a new terminal to use 'hatchssh')"
  }
}

function Remove-FromUserPath($dir) {
  $path = [Environment]::GetEnvironmentVariable("Path", "User")
  $parts = $path -split ";" | Where-Object { $_ -and ($_.TrimEnd("\") -ne $dir.TrimEnd("\")) }
  [Environment]::SetEnvironmentVariable("Path", ($parts -join ";"), "User")
}

function Stop-Hatch {
  # "nexssh" is the pre-rename process name.
  $running = Get-Process -Name "hatchssh", "nexssh" -ErrorAction SilentlyContinue
  if ($running) {
    Write-Host "Hatch is running and must be closed to continue. Active SSH sessions will end." -ForegroundColor Yellow
    $running | Stop-Process -Force
    Start-Sleep -Seconds 1
  }
}

# Removes an NEXSSH (pre-rename) install. Its silent uninstaller leaves app data and
# saved passwords alone, and Hatch reads the same app data.
function Remove-Legacy {
  if (-not (Test-Path $LegacyDir)) { return }
  Say "Removing the old NEXSSH install"
  $uninstaller = Join-Path $LegacyDir "uninstall.exe"
  if (Test-Path $uninstaller) {
    Start-Process -FilePath $uninstaller -ArgumentList "/S" -Wait
    # NSIS uninstallers re-launch themselves from %TEMP%; give that copy time to finish.
    for ($i = 0; $i -lt 20 -and (Test-Path (Join-Path $LegacyDir "nexssh.exe")); $i++) { Start-Sleep -Milliseconds 500 }
  }
  Remove-FromUserPath $LegacyDir
  Remove-Item -Recurse -Force $LegacyDir -ErrorAction SilentlyContinue
}

if ((Get-Opt "UNINSTALL" "") -eq "1") {
  $uninstaller = Join-Path $InstallDir "uninstall.exe"
  if (-not (Test-Path $uninstaller) -and -not (Test-Path $LegacyDir)) { Fail "Hatch does not appear to be installed in $InstallDir" }
  Stop-Hatch
  if (Test-Path $uninstaller) {
    Say "Uninstalling Hatch"
    Start-Process -FilePath $uninstaller -ArgumentList "/S" -Wait
    Remove-FromUserPath $InstallDir
  }
  Remove-Legacy
  Say "Hatch uninstalled. Your saved sessions remain in %APPDATA%."
  return
}

# Resolve "latest" to a tag via the release redirect (avoids GitHub API rate limits).
if ($Version -eq "latest") {
  $resp = Invoke-WebRequest -Uri "https://github.com/$Repo/releases/latest" -UseBasicParsing -MaximumRedirection 5
  $final = $resp.BaseResponse.ResponseUri.AbsoluteUri
  if (-not $final) { $final = $resp.BaseResponse.RequestMessage.RequestUri.AbsoluteUri }  # PowerShell 7
  if ($final -notmatch "/tag/(.+)$") { Fail "No published releases found for $Repo" }
  $Version = $Matches[1]
}

$hasLegacy = Test-Path $LegacyDir
if ((Test-Path $Receipt) -and ((Get-Content $Receipt -Raw).Trim() -eq $Version) -and -not $hasLegacy -and ((Get-Opt "FORCE" "") -ne "1")) {
  Say "Hatch $Version is already installed (set `$env:HATCH_FORCE='1' to reinstall)"
  return
}

# Windows on ARM runs the x64 build through built-in emulation.
$asset = "hatch-windows-x64-setup.exe"
$base = "https://github.com/$Repo/releases/download/$Version"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("hatch-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null

try {
  Say "Downloading Hatch $Version ($asset)"
  Invoke-WebRequest -Uri "$base/$asset" -OutFile (Join-Path $tmp $asset) -UseBasicParsing

  try {
    Invoke-WebRequest -Uri "$base/SHA256SUMS.txt" -OutFile (Join-Path $tmp "SHA256SUMS.txt") -UseBasicParsing
    $line = Get-Content (Join-Path $tmp "SHA256SUMS.txt") | Where-Object { $_ -match "\s\*?$([regex]::Escape($asset))$" } | Select-Object -First 1
    if (-not $line) { Fail "$asset is missing from SHA256SUMS.txt" }
    $expected = ($line -split "\s+")[0].ToLower()
    $actual = (Get-FileHash (Join-Path $tmp $asset) -Algorithm SHA256).Hash.ToLower()
    if ($expected -ne $actual) { Fail "Checksum mismatch for $asset" }
    Say "Checksum verified"
  } catch [System.Net.WebException] {
    Write-Host "warning: SHA256SUMS.txt not found; skipping checksum verification" -ForegroundColor Yellow
  }

  Stop-Hatch
  Say "Running installer"
  # Tauri's NSIS installer: /S = silent, /D = install directory (must be last).
  $proc = Start-Process -FilePath (Join-Path $tmp $asset) -ArgumentList "/S", "/D=$InstallDir" -Wait -PassThru
  if ($proc.ExitCode -ne 0) { Fail "Installer exited with code $($proc.ExitCode)" }

  Add-ToUserPath $InstallDir
  Set-Content -Path $Receipt -Value $Version

  # Only after the new install succeeded, so a failed download never leaves you with nothing.
  Remove-Legacy

  Say "Hatch $Version installed."
  if ($hasLegacy) { Say "NEXSSH is now Hatch. The command is now 'hatchssh' (was 'nexssh')." }
  Write-Host "    Version:   hatchssh --version"
  Write-Host "    Start:     hatchssh   (or from the Start menu)"
  Write-Host "    Updates:   hatchssh check-update  /  hatchssh update"
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
