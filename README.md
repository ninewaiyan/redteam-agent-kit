# RedTeam Agent Kit

Portable **OpenCode V2** configuration kit for authorized red-team and penetration testing: 37 skills, 8 specialist agents, two security MCP servers (`wsl-security-tools` + scope-gated `redteam-ops`), scope/RoE discipline scripts, and cross-OS installers.

Works on **Linux, macOS, WSL (Kali), and Windows** (PowerShell installer; bash-based MCP tools work in WSL/Git Bash).

> ⚠️ Use only against systems you are authorized to test. The kit enforces a scope/RoE gate (`scope-roe`) — fill `scope.md` before any active testing.

---

## What's inside

```
redteam-agent-kit/
├── skills/                     # 37 OpenCode skills (SKILL.md per folder)
│   ├── scope-roe/              # target allowlist, RoE, logging, scope-check script
│   ├── engagement-notes/       # persistent findings/state/creds/attack-graph ledger
│   ├── report-writer/          # client report: CVSS 4.0, MITRE ATT&CK, evidence index
│   ├── ad-attack/              # Active Directory methodology
│   ├── api-security/           # REST/GraphQL/JWT/OAuth/BOLA/BFLA testing
│   ├── network-pivot/          # chisel/SSH/ligolo tunneling
│   └── ... (web-pentest, opsec, cloud, osint, cve, web3, etc.)
├── agents/                     # 8 OpenCode agents
│   ├── red-team-lead.md        # primary orchestrator (loads scope/notes, delegates)
│   ├── recon.md                # asset discovery & inventory (read-only)
│   ├── web-pentest.md          # web exploitation specialist
│   ├── api-exploit.md          # API specialist
│   ├── ad-attack.md            # AD specialist
│   ├── pivot.md                # network pivoting specialist
│   ├── exploit-validator.md    # independent reproduction / false-positive rejection
│   └── report-writer.md        # report builder (verified findings only)
├── mcp-servers/wsl-security-tools/  # MCP server: nuclei, subfinder, httpx, katana, ffuf,
│                                    # sqlmap, nmap, whatweb, chisel, nxc, bloodhound, evil-winrm
├── mcp-servers/redteam-ops/         # Scope-gated orchestration MCP: 18-tool registry, argv-only
│                                    # spawn, scope gate, background jobs, workflows, evidence/log
├── config/opencode.jsonc.template   # OpenCode V2 MCP config template
├── scripts/
│   ├── install.sh / install.ps1     # cross-OS installer (copies files, merges config)
│   ├── setup-config.mjs             # safe JSONC config merge (preserves your settings)
│   ├── new-skill.mjs                # scaffold + install a new skill
│   └── health.sh / health.ps1       # stack health scorecard
└── docs/
    ├── SETUP.md                # manual setup for every OS + tool installation
    ├── AGENT-SETUP.md          # copy-paste prompt to let an AI agent install it
    ├── ADDING-SKILLS.md        # add new skills/agents/MCP servers
    └── EVALUATION.md           # measure setup health & agent capability
```

---

## Quick start — manual

Prerequisites: [OpenCode V2](https://opencode.ai), `git`, Node.js ≥ 20 (npm/npx), Python 3 + `uv` (uvx), and optionally Go for security tools.

### Linux / macOS / WSL

```bash
git clone https://github.com/<your-username>/redteam-agent-kit.git
cd redteam-agent-kit
./scripts/install.sh              # global: ~/.config/opencode/
# or project-only:
./scripts/install.sh --project --workspace /path/to/project
```

### Windows (PowerShell)

```powershell
git clone https://github.com/<your-username>/redteam-agent-kit.git
cd redteam-agent-kit
pwsh ./scripts/install.ps1
# project-only: pwsh ./scripts/install.ps1 -Project -Workspace C:\path\to\project
```

The installer:

1. copies `skills/` → `~/.config/opencode/skills/`
2. copies `agents/` → `~/.config/opencode/agents/`
3. installs the `wsl-security-tools` and `redteam-ops` MCP servers + their npm dependencies
4. merges the MCP servers into `~/.config/opencode/opencode.jsonc` (backs up existing config; preserves unrelated settings)

### Verify

```bash
./scripts/health.sh          # Linux/macOS/WSL
pwsh ./scripts/health.ps1    # Windows
opencode mcp list
```

### Start an engagement

```bash
~/.config/opencode/skills/scope-roe/scripts/init-engagement.sh my-client
# fill ./engagements/my-client/scope.md first!
```

Then open OpenCode in your project, select the **`red-team-lead`** agent (or just say `use the red-team-lead agent`), and describe the authorized target/scope.

---

## Quick start — let an AI agent install it for you

Paste the prompt from [`docs/AGENT-SETUP.md`](docs/AGENT-SETUP.md) into OpenCode / Claude Code / Cursor / any AI coding agent — it clones the repo, runs the right installer for your OS, verifies, and reports missing tools.

Short version:

```text
Install the RedTeam Agent Kit from <REPO_URL> into my OpenCode setup.
Follow docs/AGENT-SETUP.md in the repo: run the installer for my OS,
verify with scripts/health.sh (or health.ps1) and `opencode mcp list`,
then report installed skills/agents/MCP servers and any missing tools.
Do not run any security tests yet.
```

---

## Security tools

The kit uses tools already on your PATH (`$HOME/.local/bin`, `$HOME/go/bin`, system). Core set:

- **Go**: nuclei, subfinder, httpx, katana, ffuf, chisel, waybackurls, gau, anew, unfurl, gf, qsreplace, kerbrute, dnsx, naabu
- **Python**: sqlmap, NetExec (`nxc`), bloodhound-python, impacket scripts, certipy (optional)
- **Ruby**: evil-winrm
- **System**: nmap, whatweb
- **Wordlists**: SecLists subset in `$HOME/.local/share/seclists`

Full install commands for Linux/WSL/macOS/Windows are in [`docs/SETUP.md`](docs/SETUP.md). The MCP tool `security-tools-check` lists what's present.

---

## Add a new skill (whenever you need)

```bash
node scripts/new-skill.mjs my-new-skill "Use when ..."   # scaffolds + installs globally
# edit skills/my-new-skill/SKILL.md, then sync:
./scripts/install.sh
```

See [`docs/ADDING-SKILLS.md`](docs/ADDING-SKILLS.md) for skills with scripts, new agents, and MCP servers.

---

## Notes

- Disabled-by-default MCP servers (need secrets): `github` (`GITHUB_TOKEN`), `shodan` (`SHODAN_API_KEY`), `supabase` (`SUPABASE_ACCESS_TOKEN`), `cloudflare` (`CLOUDFLARE_API_TOKEN`), `burp` (Burp MCP URL/key), `obsidian`. Edit `opencode.jsonc` and set `"disabled": false` after exporting the env var.
- Config edits apply live in OpenCode (`/reload` forces a reload).
- If the workspace is not a git repository, the installer sets the `git` MCP server to `disabled: true` automatically (it refuses to start otherwise). Point `git` at a repo path and enable it when needed.
- On native Windows, the bash-based `wsl-security-tools` MCP server needs WSL or Git Bash (`bash` on PATH); otherwise leave it disabled — skills still work through direct shell. `redteam-ops` spawns binaries directly (argv, no shell) and reports missing tools via `ops_status`.
- `redteam-ops` enforces the engagement `scope.md` allowlist before every active tool call; it runs over stdio only (no listening port). Use `dryRun:true` to preview argv, `background:true` for long scans, and see `mcp-servers/redteam-ops/README.md` + the `redteam-ops` skill.
- Keep engagement evidence/secrets out of this repo; manage them in your engagement workspace and an encrypted vault.

## License

MIT — see [LICENSE](LICENSE).
