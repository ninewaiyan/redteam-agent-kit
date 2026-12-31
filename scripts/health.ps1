# RedTeam Agent Kit — stack health check for Windows PowerShell.
# Usage: pwsh ./scripts/health.ps1 [-ConfigDir <dir>]
param(
  [string]$ConfigDir = $(if ($env:OPENCODE_CONFIG_DIR) { $env:OPENCODE_CONFIG_DIR } else { Join-Path $HOME ".config\opencode" })
)

$pass = 0; $fail = 0
function Ok($name, $detail)  { Write-Host "  [OK]   $name : $detail" -ForegroundColor Green; $script:pass++ }
function Bad($name, $detail) { Write-Host "  [FAIL] $name : $detail" -ForegroundColor Red;   $script:fail++ }

$SkillsDir = Join-Path $ConfigDir "skills"
$AgentsDir = Join-Path $ConfigDir "agents"
$SecListsDir = if ($env:REDTEAM_SECLISTS_DIR) { $env:REDTEAM_SECLISTS_DIR } else { Join-Path $HOME ".local\share\seclists" }

Write-Host "== REDTEAM AGENT KIT HEALTH ==" -ForegroundColor Cyan
Write-Host "config: $ConfigDir"

$tools = @("nuclei","subfinder","httpx","katana","ffuf","sqlmap","nmap","whatweb","chisel",
           "bloodhound-python","nxc","evil-winrm","waybackurls","gau","anew","gf",
           "qsreplace","unfurl","kerbrute","dnsx","naabu","node","npm","npx","uv","uvx","go")
$present = 0; $missing = @()
foreach ($t in $tools) {
  if (Get-Command $t -ErrorAction SilentlyContinue) { $present++ } else { $missing += $t }
}
if ($missing.Count -eq 0) { Ok "security tools" "$present/$($tools.Count)" }
else { Ok "security tools" "$present/$($tools.Count)"; Bad "tools missing" ($missing -join ", ") }

if (Get-Command opencode -ErrorAction SilentlyContinue) {
  $mcpOut = (& opencode mcp list 2>$null) -join "`n"
  $conn = ([regex]::Matches($mcpOut, "connected")).Count
  $dis  = ([regex]::Matches($mcpOut, "disabled")).Count
  Ok "MCP servers" "$conn connected, $dis disabled"
} else {
  Bad "opencode CLI" "not on PATH"
}

$skills = @(Get-ChildItem -Recurse -Filter SKILL.md $SkillsDir -ErrorAction SilentlyContinue)
$agents = @(Get-ChildItem -Filter *.md $AgentsDir -ErrorAction SilentlyContinue)
Ok "installed skills" $skills.Count
Ok "installed agents" $agents.Count

foreach ($s in @("scope-roe","engagement-notes","report-writer","ad-attack","api-security","network-pivot")) {
  if (Test-Path (Join-Path $SkillsDir "$s\SKILL.md")) { Ok "skill $s" "present" } else { Bad "skill $s" "MISSING" }
}
foreach ($a in @("red-team-lead","recon","web-pentest","api-exploit","ad-attack","pivot","exploit-validator","report-writer")) {
  if (Test-Path (Join-Path $AgentsDir "$a.md")) { Ok "agent $a" "present" } else { Bad "agent $a" "MISSING" }
}

$cfg = Join-Path $ConfigDir "opencode.jsonc"
if (Test-Path $cfg) { Ok "opencode config" $cfg } else { Bad "opencode config" "missing" }

foreach ($w in @("common.txt","api\api-endpoints.txt","raft-small-words.txt","admin-panels.txt","Common-DB-Backups.txt")) {
  $p = Join-Path $SecListsDir "Discovery\Web-Content\$w"
  if ((Test-Path $p) -and ((Get-Item $p).Length -gt 0)) { Ok "wordlist $w" "ok" } else { Bad "wordlist $w" "MISSING" }
}

$total = $pass + $fail
Write-Host ""
if ($total -gt 0) {
  $score = [math]::Round($pass * 100 / $total)
  Write-Host "Checks passed : $pass / $total"
  Write-Host "Health score  : $score%"
}
