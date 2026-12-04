# NEXSSH installer for Windows (PowerShell 5.1+).
#
#   irm https://github.com/__GITHUB_REPO__/releases/latest/download/install.ps1 | iex
#
# Options via environment variables (set before running):
#   $env:NEXSSH_VERSION = "v0.2.0"   # specific release tag (default: latest)
#   $env:NEXSSH_FORCE = "1"          # reinstall even if up to date
#   $env:NEXSSH_UNINSTALL = "1"      # remove NEXSSH

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"  # Invoke-WebRequest is very slow with the progress bar
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = if ($env:NEXSSH_REPO) { $env:NEXSSH_REPO } else { "__GITHUB_REPO__" }
$Version = if ($env:NEXSSH_VERSION) { $env:NEXSSH_VERSION } else { "latest" }
$InstallDir = Join-Path $env:LOCALAPPDATA "NEXSSH"
$Receipt = Join-Path $InstallDir "install-receipt.txt"

function Say($msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "error: $msg" -ForegroundColor Red; throw $msg }

# The unrendered placeholder has no "/", so this also catches an unconfigured script.
if ($Repo -notmatch "/") { Fail "Release repository is not configured; set `$env:NEXSSH_REPO = 'owner/repo'." }

function Add-ToUserPath($dir) {
  $path = [Environment]::GetEnvironmentVariable("Path", "User")
  if (-not (($path -split ";") -contains $dir)) {
    [Environment]::SetEnvironmentVariable("Path", (($path.TrimEnd(";"), $dir) -join ";").TrimStart(";"), "User")
    $env:Path = "$env:Path;$dir"
    Say "Added $dir to your PATH (open a new terminal to use 'nexssh')"
  }
}

function Stop-Nexssh {
  $running = Get-Process -Name "nexssh" -ErrorAction SilentlyContinue
  if ($running) {
    Write-Host "NEXSSH is running and must be closed to continue. Active SSH sessions will end." -ForegroundColor Yellow
    $running | Stop-Process -Force
    Start-Sleep -Seconds 1
  }
}

if ($env:NEXSSH_UNINSTALL -eq "1") {
  $uninstaller = Join-Path $InstallDir "uninstall.exe"
  if (-not (Test-Path $uninstaller)) { Fail "NEXSSH does not appear to be installed in $InstallDir" }
  Stop-Nexssh
  Say "Uninstalling NEXSSH"
  Start-Process -FilePath $uninstaller -ArgumentList "/S" -Wait
  Say "NEXSSH uninstalled. Your saved sessions remain in %APPDATA%."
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

if ((Test-Path $Receipt) -and ((Get-Content $Receipt -Raw).Trim() -eq $Version) -and ($env:NEXSSH_FORCE -ne "1")) {
  Say "NEXSSH $Version is already installed (set `$env:NEXSSH_FORCE='1' to reinstall)"
  return
}

# Windows on ARM runs the x64 build through built-in emulation.
$asset = "nexssh-windows-x64-setup.exe"
$base = "https://github.com/$Repo/releases/download/$Version"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("nexssh-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $tmp | Out-Null

try {
  Say "Downloading NEXSSH $Version ($asset)"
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

  Stop-Nexssh
  Say "Running installer"
  # Tauri's NSIS installer: /S = silent, /D = install directory (must be last).
  $proc = Start-Process -FilePath (Join-Path $tmp $asset) -ArgumentList "/S", "/D=$InstallDir" -Wait -PassThru
  if ($proc.ExitCode -ne 0) { Fail "Installer exited with code $($proc.ExitCode)" }

  Add-ToUserPath $InstallDir
  Set-Content -Path $Receipt -Value $Version

  Say "NEXSSH $Version installed."
  Write-Host "    Version:   nexssh --version"
  Write-Host "    Start:     nexssh   (or from the Start menu)"
  Write-Host "    Updates:   nexssh check-update  /  nexssh update"
} finally {
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
}
