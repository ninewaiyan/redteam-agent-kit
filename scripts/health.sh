#!/usr/bin/env bash
# RedTeam Agent Kit — stack health scorecard (Linux / macOS / WSL)
# Usage: ./scripts/health.sh [--config-dir DIR]
set -uo pipefail
export PATH="$HOME/.local/bin:$HOME/go/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

CONFIG_DIR="${OPENCODE_CONFIG_DIR:-$HOME/.config/opencode}"
if [ "${1:-}" = "--config-dir" ] && [ -n "${2:-}" ]; then CONFIG_DIR="$2"; fi
SKILLS_DIR="$CONFIG_DIR/skills"
AGENTS_DIR="$CONFIG_DIR/agents"
SECLISTS_DIR="${REDTEAM_SECLISTS_DIR:-$HOME/.local/share/seclists}"

pass=0; fail=0
ok()   { printf "  [\033[32m✓\033[0m] %-34s %s\n" "$1" "$2"; pass=$((pass+1)); }
bad()  { printf "  [\033[31m✗\033[0m] %-34s %s\n" "$1" "$2"; fail=$((fail+1)); }
sect() { printf "\n\033[1m%s\033[0m\n" "$1"; }

echo "══════════════════════════════════════════════════════════════"
echo " REDTEAM AGENT KIT HEALTH — $(date '+%Y-%m-%d %H:%M')"
echo " config: $CONFIG_DIR"
echo "══════════════════════════════════════════════════════════════"

# 1) Security tools
sect "1) Security tools"
tools=(nuclei subfinder httpx katana ffuf sqlmap nmap whatweb chisel
       bloodhound-python nxc crackmapexec netexec evil-winrm
       waybackurls gau anew gf qsreplace unfurl kerbrute dnsx naabu
       node npm npx uv uvx go sqlmap)
tp=0; tm=()
for t in "${tools[@]}"; do
  if command -v "$t" >/dev/null 2>&1; then tp=$((tp+1)); else tm+=("$t"); fi
done
ok "tools present" "$tp/${#tools[@]}"
[ "${#tm[@]}" -gt 0 ] && bad "tools missing" "${tm[*]}"
echo "  tool score: $(( tp * 100 / ${#tools[@]} ))%"

# 2) MCP servers
sect "2) MCP servers"
if command -v opencode >/dev/null 2>&1; then
  mcp_out="$(timeout 35 opencode mcp list 2>/dev/null || true)"
  mcp_conn=$(printf '%s\n' "$mcp_out" | grep -c 'connected' || true)
  mcp_dis=$(printf '%s\n' "$mcp_out" | grep -c 'disabled' || true)
  mcp_fail=$(printf '%s\n' "$mcp_out" | grep -cE 'failed|error' || true)
  mcp_total=$(( mcp_conn + mcp_dis + mcp_fail ))
  ok "MCP servers" "$mcp_conn connected / $mcp_total ($mcp_dis disabled, $mcp_fail failed)"
  printf '%s\n' "$mcp_out" | grep -E 'wsl-security-tools|redteam-ops|failed|error' | sed 's/^/      /' || true
else
  bad "opencode CLI" "not on PATH"
fi

# 3) Skills & agents
sect "3) Skills & agents"
n_skills=$(find "$SKILLS_DIR" -name SKILL.md 2>/dev/null | wc -l | tr -d ' ')
n_agents=$(find "$AGENTS_DIR" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l | tr -d ' ')
ok "installed skills" "$n_skills"
ok "installed agents" "$n_agents"
for s in scope-roe engagement-notes report-writer ad-attack api-security network-pivot; do
  if [ -f "$SKILLS_DIR/$s/SKILL.md" ]; then ok "skill $s" "present"; else bad "skill $s" "MISSING"; fi
done
for a in red-team-lead recon web-pentest api-exploit ad-attack pivot exploit-validator report-writer; do
  if [ -f "$AGENTS_DIR/$a.md" ]; then ok "agent $a" "present"; else bad "agent $a" "MISSING"; fi
done

# 4) Engagement plumbing & config
sect "4) Engagement plumbing & config"
[ -x "$SKILLS_DIR/scope-roe/scripts/init-engagement.sh" ] && ok "scope-roe init script" "executable" || bad "scope-roe init script" "missing"
[ -x "$SKILLS_DIR/scope-roe/scripts/scope-check.sh" ] && ok "scope-check script" "executable" || bad "scope-check script" "missing"
[ -f "$CONFIG_DIR/opencode.jsonc" ] && ok "opencode config" "$CONFIG_DIR/opencode.jsonc" || bad "opencode config" "missing"
if [ -f "$CONFIG_DIR/opencode.jsonc" ] && command -v node >/dev/null 2>&1; then
  if node -e '
    const fs=require("fs");
    let t=fs.readFileSync(process.argv[1],"utf8"),o="",s=0,e=0;
    for(let i=0;i<t.length;i++){const c=t[i],n=t[i+1];
      if(s){o+=c; if(e)e=0; else if(c==="\\")e=1; else if(c==="\"")s=0; continue;}
      if(c==="\""){s=1;o+=c;continue;}
      if(c==="/"&&n==="/"){while(i<t.length&&t[i]!=="\n")i++;o+="\n";continue;}
      if(c==="/"&&n==="*"){i+=2;while(i<t.length&&!(t[i]==="*"&&t[i+1]==="/"))i++;i++;continue;}
      o+=c;}
    JSON.parse(o);
  ' "$CONFIG_DIR/opencode.jsonc" 2>/dev/null; then
    ok "config JSON" "valid"
  else
    bad "config JSON" "invalid"
  fi
fi

# 5) Wordlists
sect "5) Wordlists ($SECLISTS_DIR)"
for w in common.txt api/api-endpoints.txt raft-small-words.txt admin-panels.txt Common-DB-Backups.txt; do
  [ -s "$SECLISTS_DIR/Discovery/Web-Content/$w" ] && ok "wordlist $w" "ok" || bad "wordlist $w" "MISSING"
done

# Summary
sect "Summary"
total=$(( pass + fail ))
if [ "$total" -gt 0 ]; then
  score=$(( pass * 100 / total ))
  echo "  Checks passed : $pass / $total"
  echo "  Health score  : ${score}%"
  if   [ "$score" -ge 90 ]; then echo "  Verdict       : READY — stack healthy"
  elif [ "$score" -ge 70 ]; then echo "  Verdict       : MOSTLY READY — fix failures above"
  else                            echo "  Verdict       : DEGRADED — fix failures above"
  fi
fi
echo "══════════════════════════════════════════════════════════════"
