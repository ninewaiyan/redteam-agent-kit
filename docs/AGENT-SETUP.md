# Agent-Assisted Setup (One Prompt)

Paste the prompt below into OpenCode (or Claude Code / Cursor / any AI coding agent) to let it install the kit for you. Replace `<REPO_URL_OR_LOCAL_PATH>` with your GitHub repo URL or a local path, and set your OS.

---

## Copy-paste prompt — install the kit

```text
You are setting up the "RedTeam Agent Kit" (OpenCode V2 skills, agents, MCP servers) on my machine.

Repo: <REPO_URL_OR_LOCAL_PATH>
My OS: <Linux / macOS / WSL Kali / Windows>

Do this, step by step:

1. Get the repo:
   - If the repo is a git URL: clone it into a sensible place (e.g. ~/redteam-agent-kit) and cd into it.
   - If it is a local path: cd into it.

2. Read README.md and docs/SETUP.md in the repo first so you follow the project's own instructions.

3. Run the installer for my OS:
   - Linux/macOS/WSL: ./scripts/install.sh
   - Windows PowerShell: pwsh ./scripts/install.ps1
   (If it is not executable, run: chmod +x scripts/install.sh && ./scripts/install.sh.)

4. If the installer reports missing prerequisites (node, npm, npx, uv/uvx, git, go), install them in user space when possible (no sudo unless strictly required; if sudo/password is needed and you cannot run it, tell me the exact command to run).
   Node is required for the config merge and MCP server. uv/uvx is required for fetch/git/time MCP servers.

5. Install or verify the core security tools listed in docs/SETUP.md if they are missing (Go tools into ~/.local/bin via GOBIN, python tools via pipx/pip --user, wordlists into ~/.local/share/seclists). Do not reinstall tools that already exist.

6. Verify:
   - Run ./scripts/health.sh (Linux/macOS/WSL) or pwsh ./scripts/health.ps1 (Windows)
   - Run `opencode mcp list` if the opencode CLI is available
   - Confirm skills (scope-roe, engagement-notes, report-writer, ad-attack, api-security, network-pivot) and agents (red-team-lead, recon, web-pentest, api-exploit, ad-attack, pivot, exploit-validator, report-writer) are installed under ~/.config/opencode/.

7. Report back a concise summary:
   - installed skills count, agents count
   - MCP servers connected / disabled
   - tools present vs missing (with install commands for anything missing)
   - any warnings or follow-up actions for me

Constraints:
- Do NOT run any scans, exploits, or security tests yet. Setup only.
- Do not delete or overwrite unrelated OpenCode settings; the installer merges config and backs up existing files. If something fails, stop and report the error instead of improvising destructive fixes.
- On native Windows, note that the bash-based wsl-security-tools MCP server needs WSL or Git Bash; don't force it if unavailable.
```

---

## Copy-paste prompt — add a new skill later

```text
Using the RedTeam Agent Kit, add a new skill.

Skill ID: <kebab-case-id>
Purpose / trigger: <when should the agent load it>
Extra files needed: <scripts/references, if any>

Steps:
1. Run: node scripts/new-skill.mjs <kebab-case-id> "<description>"
2. Fill in the generated skills/<kebab-case-id>/SKILL.md with the methodology, workflow, guardrails, and output format. If it needs scripts, place them in skills/<kebab-case-id>/scripts/ and chmod +x them.
3. Re-sync the installed copy: ./scripts/install.sh  (or copy the skill folder to ~/.config/opencode/skills/<id>/)
4. Verify with ./scripts/health.sh and tell me the new skill is ready.
```

---

## Copy-paste prompt — run an engagement (after setup)

```text
Use the red-team-lead agent for an authorized engagement.

Client/slug: <client-slug>
In scope: <domains / URLs / IPs / CIDRs>
Out of scope: everything else
Testing window: <time + timezone>
Constraints: <rate limit, lockout threshold, prohibited actions>
Authorization reference: <contract/email/approval>

Start by creating/initializing the engagement workspace, confirm the scope with me,
then plan and delegate to the specialist agents. Log everything in the engagement folder.
```

For WSL Kali, the engagement init command is:

```bash
~/.config/opencode/skills/scope-roe/scripts/init-engagement.sh <client-slug>
```
