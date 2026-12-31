# Manual Setup Guide (All OS)

This guide installs the RedTeam Agent Kit into OpenCode V2 on Linux, macOS, WSL, or Windows, and installs the security tools the skills/MCP server use.

---

## 0. Prerequisites

| Requirement | Why | Check |
|---|---|---|
| OpenCode V2 | runs skills/agents/MCP | `opencode --version` |
| Node.js ≥ 20 + npm/npx | MCP servers + config merge | `node --version && npm --version` |
| Python 3 + uv/uvx | fetch/git/time MCP servers | `python3 --version && uvx --version` |
| git | clone repo | `git --version` |
| Go ≥ 1.21 (optional) | install Go security tools | `go version` |
| bash | `install.sh`, scope scripts, MCP server | `bash --version` |

Install Node and uv without sudo if needed:

```bash
# uv (cross-platform, userspace)
curl -LsSf https://astral.sh/uv/install.sh | sh

# Node options:
# - nvm: https://github.com/nvm-sh/nvm
# - or system package manager (apt/brew/winget)
```

Windows: use **WSL** for the full experience (recommended for security tooling). The kit itself also installs natively via PowerShell; the `wsl-security-tools` MCP server needs `bash` (WSL or Git Bash) to execute security tools.

---

## 1. Install the kit

```bash
git clone https://github.com/<your-username>/redteam-agent-kit.git
cd redteam-agent-kit
```

### Linux / macOS / WSL (global)

```bash
./scripts/install.sh
```

Writes:
- `~/.config/opencode/skills/*`
- `~/.config/opencode/agents/*.md`
- `~/.config/opencode/mcp-servers/wsl-security-tools/` (+ `npm install`)
- `~/.config/opencode/mcp-servers/redteam-ops/` (+ `npm install`)
- merges MCP servers into `~/.config/opencode/opencode.jsonc` (existing config backed up as `opencode.jsonc.bak.<timestamp>`)

### Project-only install

```bash
./scripts/install.sh --project --workspace /path/to/project
```

Writes to `<project>/.opencode/{skills,agents,mcp-servers}` and `<project>/opencode.jsonc` (project config overrides global).

### Windows PowerShell

```powershell
pwsh ./scripts/install.ps1
# or project only:
pwsh ./scripts/install.ps1 -Project -Workspace C:\path\to\project
```

Custom config dir: `./scripts/install.sh --config-dir /custom/path` or `-ConfigDir C:\custom\path`.

### What the installer changes

- `~/.config/opencode/skills/` — all 37 skills (overwrites same-named skills only)
- `~/.config/opencode/agents/` — 8 agents (overwrites same-named agents)
- `~/.config/opencode/mcp-servers/wsl-security-tools/` — MCP server + deps
- `~/.config/opencode/mcp-servers/redteam-ops/` — scope-gated orchestration MCP + deps (`ops_status`, `tool_run`, `workflow_run`, jobs)
- `~/.config/opencode/opencode.jsonc` — adds/updates `mcp.servers` entries from the kit; keeps other settings

Manual alternative: copy `skills/`, `agents/` yourself, copy both `mcp-servers/wsl-security-tools` and `mcp-servers/redteam-ops` and run `npm install --omit=dev` in each, then merge `config/opencode.jsonc.template` (replace `{{MCP_SERVER_DIR}}`, `{{REDTEAM_OPS_DIR}}` and `{{WORKSPACE}}`).

---

## 2. Install the security tools

Skills call tools by name on PATH. Put user-installed binaries in `~/.local/bin` (or `~/go/bin`) and ensure it is on PATH:

```bash
export PATH="$HOME/.local/bin:$HOME/go/bin:$PATH"
# add to ~/.bashrc / ~/.zshrc to persist
```

### Go tools (Linux / macOS / WSL)

```bash
export GOBIN="$HOME/.local/bin"
go install github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest
go install github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest
go install github.com/projectdiscovery/httpx/cmd/httpx@latest
go install github.com/projectdiscovery/katana/cmd/katana@latest
go install github.com/ffuf/ffuf/v2@latest
go install github.com/jpillora/chisel@latest
go install github.com/tomnomnom/waybackurls@latest
go install github.com/lc/gau/v2/cmd/gau@latest
go install github.com/tomnomnom/anew@latest
go install github.com/tomnomnom/unfurl@latest
go install github.com/tomnomnom/gf@latest
go install github.com/tomnomnom/qsreplace@latest
go install github.com/ropnop/kerbrute@latest
go install github.com/projectdiscovery/dnsx/cmd/dnsx@latest
go install github.com/projectdiscovery/naabu/v2/cmd/naabu@latest
```

Optional pivoting: `go install github.com/nicocha30/ligolo-ng/cmd/proxy@latest` and `.../agent@latest`.

### Python tools (isolated with pipx recommended)

```bash
# sqlmap (git clone wrapper is simplest if pipx has no sqlmap package)
git clone --depth 1 https://github.com/sqlmapproject/sqlmap.git ~/tools/sqlmap
printf '#!/bin/sh\nexec python3 %s/tools/sqlmap/sqlmap.py "$@"\n' "$HOME" > ~/.local/bin/sqlmap
chmod +x ~/.local/bin/sqlmap

# NetExec (provides nxc, netexec)
pipx install git+https://github.com/Pennyw0rth/NetExec

# BloodHound Python collector
pipx install bloodhound

# Impacket scripts (GetUserSPNs.py, secretsdump.py, ntlmrelayx.py, ...)
pipx install impacket

# Optional ADCS
pipx install certipy-ad
```

If you use a venv instead, symlink the binaries into `~/.local/bin` so the MCP server finds them.

### Ruby (evil-winrm)

```bash
gem install --user-install evil-winrm
# ensure the gem bin dir is on PATH
```

### System tools

```bash
# Debian / Kali / WSL
sudo apt update
sudo apt install -y nmap whatweb ruby ruby-dev build-essential

# macOS
brew install nmap whatweb ruby

# Windows
winget install Nmap.Nmap
# whatweb / evil-winrm / etc. — use WSL for the full toolset
```

### Wordlists (SecLists subset)

```bash
SEC="$HOME/.local/share/seclists/Discovery/Web-Content"
mkdir -p "$SEC/api"
base="https://raw.githubusercontent.com/danielmiessler/SecLists/master/Discovery/Web-Content"
for f in common.txt api/api-endpoints.txt raft-small-words.txt raft-medium-words.txt raft-large-words.txt Common-DB-Backups.txt; do
  curl -fsSL "$base/$f" -o "$SEC/$f"
done
# optional small admin-panel list (or copy from the kit author's SecLists mirror)
```

Override the wordlists location with `REDTEAM_SECLISTS_DIR=/path/to/seclists`.

### Verify tools

```bash
./scripts/health.sh        # or pwsh ./scripts/health.ps1
# inside OpenCode, call the wsl-security-tools MCP tool: security-tools-check
```

---

## 3. Optional MCP servers & API keys

These are configured but `disabled: true` until you provide secrets:

| Server | Env var / setup |
|---|---|
| `github` | export `GITHUB_TOKEN`, set `"disabled": false` |
| `shodan` | export `SHODAN_API_KEY`, set `"disabled": false` |
| `supabase` | export `SUPABASE_ACCESS_TOKEN`, set `"disabled": false` |
| `cloudflare` | export `CLOUDFLARE_API_TOKEN`, set `"disabled": false` |
| `burp` | replace `<API_KEY>` with your Burp MCP key + start Burp MCP, set `"disabled": false` |
| `obsidian` | point the command at your vault launcher / MCP server, set `"disabled": false` |

OpenCode config: `~/.config/opencode/opencode.jsonc` (global) or `<project>/opencode.jsonc`.

---

## 4. Verify installation

```bash
opencode mcp list          # expect wsl-security-tools connected (+ other MCPs)
./scripts/health.sh        # scorecard: tools, MCP, skills, agents, config, wordlists
```

Inside OpenCode:
- `/reload` (or it hot-reloads) → skills like `scope-roe`, `engagement-notes`, `ad-attack`, `api-security`, `network-pivot` should be advertised.
- Agents available: `red-team-lead` (primary), `recon`, `web-pentest`, `api-exploit`, `ad-attack`, `pivot`, `exploit-validator`, `report-writer`.

---

## 5. First engagement

```bash
~/.config/opencode/skills/scope-roe/scripts/init-engagement.sh my-client
$EDITOR ./engagements/my-client/scope.md     # fill in authorization, targets, constraints
```

Open OpenCode in the project directory and use the `red-team-lead` agent:

```text
Use the red-team-lead agent. Authorized engagement: my-client.
In scope: app.example.com. Out of scope: everything else.
Testing window: today 10:00-18:00. Rate limit 5 req/s. No destruction.
Start with planning and recon.
```

The lead will load `scope-roe` + `engagement-notes` + `opsec`, confirm scope, delegate to `recon` → specialists → `exploit-validator` → `report-writer`.

---

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| MCP server shows `failed` / `node not found` | ensure `node` is on PATH for the OpenCode service; check `opencode mcp list` and logs under `~/.local/share/opencode/log/` |
| `wsl-security-tools` tools report MISSING | `export PATH="$HOME/.local/bin:$HOME/go/bin:$PATH"`, rerun tool installs, call `security-tools-check` |
| `npm install` failed in MCP dir | `cd ~/.config/opencode/mcp-servers/wsl-security-tools && npm install --omit=dev` |
| Existing config broken after merge | restore `~/.config/opencode/opencode.jsonc.bak.<timestamp>` |
| `npx` MCP servers slow on first connect | they download packages on first use; wait or pre-warm with `npx -y <pkg> --help` |
| Windows: bash tools fail | run OpenCode inside WSL, or install Git Bash and set `"disabled": true` on `wsl-security-tools` |
| Skills not appearing | confirm files exist at `~/.config/opencode/skills/<id>/SKILL.md`; run `/reload` |
| Scope scripts not executable | `chmod +x ~/.config/opencode/skills/scope-roe/scripts/*.sh` |
