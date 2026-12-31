# RedTeam Agent Kit installer for Windows PowerShell.
# Usage:
#   pwsh ./scripts/install.ps1 [-Project] [-Workspace <dir>] [-ConfigDir <dir>]
#
# Global install (default):  $HOME\.config\opencode\{skills,agents,mcp-servers} + opencode.jsonc
# Project install (-Project): <workspace>\.opencode\{skills,agents,mcp-servers} + <workspace>\opencode.jsonc
param(
  [switch]$Project,
  [string]$Workspace = (Get-Location).Path,
  [string]$ConfigDir = $(if ($env:OPENCODE_CONFIG_DIR) { $env:OPENCODE_CONFIG_DIR } else { Join-Path $HOME ".config\opencode" })
)

$ErrorActionPreference = "Stop"
$RepoDir = Split-Path -Parent $PSScriptRoot
$Workspace = (Resolve-Path $Workspace).Path

if ($Project) {
  $Target = Join-Path $Workspace ".opencode"
  $ConfigTarget = $Workspace
} else {
  $Target = $ConfigDir
  $ConfigTarget = $ConfigDir
}

Write-Host "== RedTeam Agent Kit installer ==" -ForegroundColor Cyan
Write-Host "repo:      $RepoDir"
Write-Host "mode:      $(if ($Project) { 'project' } else { 'global' })"
Write-Host "skills to: $Target\skills"
Write-Host "config:    $ConfigTarget\opencode.jsonc"

New-Item -ItemType Directory -Force -Path (Join-Path $Target "skills"), (Join-Path $Target "agents"), (Join-Path $Target "mcp-servers") | Out-Null

# 1) Skills & agents
Copy-Item -Recurse -Force (Join-Path $RepoDir "skills\*") (Join-Path $Target "skills")
Copy-Item -Force (Join-Path $RepoDir "agents\*.md") (Join-Path $Target "agents")
$skillCount = (Get-ChildItem -Recurse -Filter SKILL.md (Join-Path $Target "skills")).Count
$agentCount = (Get-ChildItem (Join-Path $Target "agents") -Filter *.md).Count
Write-Host "[ok] Installed $skillCount skills and $agentCount agents"

# 2) MCP servers
$McpDir = Join-Path $Target "mcp-servers\wsl-security-tools"
New-Item -ItemType Directory -Force -Path $McpDir | Out-Null
foreach ($f in @("index.js", "package.json", "README.md")) {
  Copy-Item -Force (Join-Path $RepoDir "mcp-servers\wsl-security-tools\$f") (Join-Path $McpDir $f)
}

$OpsDir = Join-Path $Target "mcp-servers\redteam-ops"
New-Item -ItemType Directory -Force -Path (Join-Path $OpsDir "lib") | Out-Null
foreach ($f in @("index.js", "package.json", "README.md")) {
  Copy-Item -Force (Join-Path $RepoDir "mcp-servers\redteam-ops\$f") (Join-Path $OpsDir $f)
}
Copy-Item -Force (Join-Path $RepoDir "mcp-servers\redteam-ops\lib\*.js") (Join-Path $OpsDir "lib")

if (Get-Command npm -ErrorAction SilentlyContinue) {
  Write-Host "[..] Installing MCP server dependencies (npm install)..."
  foreach ($d in @($McpDir, $OpsDir)) {
    Push-Location $d
    try {
      npm install --omit=dev --no-fund --no-audit | Out-Null
      if ($LASTEXITCODE -eq 0) { Write-Host "[ok] MCP dependencies installed ($(Split-Path -Leaf $d))" }
      else { Write-Warning "npm install failed — run manually: cd `"$d`"; npm install" }
    } finally { Pop-Location }
  }
} else {
  Write-Warning "npm not found — install Node.js, then run npm install in `"$McpDir`" and `"$OpsDir`""
}

# 3) Merge OpenCode config
if (Get-Command node -ErrorAction SilentlyContinue) {
  & node (Join-Path $RepoDir "scripts\setup-config.mjs") `
    --config-dir $ConfigTarget `
    --mcp-server-dir $McpDir `
    --redteam-ops-dir $OpsDir `
    --workspace $Workspace
} else {
  Write-Warning "node not found — install Node.js, then run:"
  Write-Host "node `"$RepoDir\scripts\setup-config.mjs`" --config-dir `"$ConfigTarget`" --mcp-server-dir `"$McpDir`" --redteam-ops-dir `"$OpsDir`" --workspace `"$Workspace`""
}

Write-Host ""
Write-Host "== Done ==" -ForegroundColor Green
Write-Host "Next:"
Write-Host "  1. Ensure security tools are on PATH (see docs/SETUP.md)."
Write-Host "  2. Reload OpenCode if needed (/reload) and run: opencode mcp list"
Write-Host "  3. On native Windows, run the wsl-security-tools MCP inside WSL/Git Bash (or leave it disabled)."
Write-Host "  4. Use the red-team-lead agent in OpenCode."
