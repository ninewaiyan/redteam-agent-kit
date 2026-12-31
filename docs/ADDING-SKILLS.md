# Adding Skills, Agents & MCP Servers

The kit is designed to grow: add markdown files, re-run the installer, done.

## Add a skill

### 1. Scaffold + install

```bash
node scripts/new-skill.mjs my-skill "Use when the user asks for ..."
```

- Creates `skills/my-skill/SKILL.md` in the repo
- Installs it to `~/.config/opencode/skills/my-skill/SKILL.md` (global)
- Use `--project` to install into `./.opencode/skills/` instead, or `--config-dir DIR`

### 2. Edit the skill

`skills/my-skill/SKILL.md` format:

```markdown
---
name: my-skill
description: Use when ... (this text is what the model sees to decide when to load it — be specific about trigger phrases)
---

# My Skill

## When to use
...

## Workflow
1. ...
2. ...

## Guardrails
- Authorized targets only (see `scope-roe`)
- Evidence in `engagements/<slug>/evidence/`, actions in `log.md`
- Candidate findings only; `exploit-validator` verifies
```

Notes:
- **Skill ID = directory name** under `skills/` (lowercase kebab-case). The frontmatter `name` is only a display label.
- Supporting files live beside `SKILL.md` (e.g. `scripts/`, `references/`). Reference them relative to the skill dir or with the installed path `~/.config/opencode/skills/<id>/...`. Make scripts executable (`chmod +x`); the installer preserves/sets exec bits on `*.sh`.
- For security skills, always pair with `scope-roe` and update the ledger via `engagement-notes`.

### 3. Sync

```bash
./scripts/install.sh        # repo -> ~/.config/opencode (or use --project)
./scripts/health.sh         # verify skill appears
```

OpenCode hot-reloads skills; `/reload` forces it.

## Add an agent

Create `agents/<agent-id>.md` (OpenCode V2 frontmatter):

```markdown
---
description: One-line purpose shown to the parent model when choosing a subagent.
mode: subagent          # primary | subagent | all
permissions:
  - action: subagent
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: allow
  - action: edit
    resource: "*"
    effect: allow
  - action: webfetch
    resource: "*"
    effect: allow
---

You are the <Role> specialist.

## Startup
1. Load the `<skill-id>` skill.
2. Read the engagement `scope.md`, `state.md`, `findings.md`.
3. Verify targets with `scope-check.sh`; log actions to `log.md`.

## Workflow
...

## Deliverable
Return concise findings + evidence paths; update the ledger.
```

- The body is the agent's system prompt.
- `mode: primary` makes it selectable as a main agent; `subagent` only via delegation; `all` both.
- `permissions` is an ordered list, last match wins. Actions: `shell`, `edit`, `read`, `webfetch`, `websearch`, `subagent`, `skill`, `glob`, `grep`. To restrict edits to engagement folders:

```yaml
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: edit
    resource: "**/engagements/**"
    effect: allow
```

- Add the agent to the delegation map in `agents/red-team-lead.md` if it should be used by the lead.
- Re-run `./scripts/install.sh`.

## Add an MCP server

1. Add it to `config/opencode.jsonc.template` under `mcp.servers` (OpenCode V2 shape):

```jsonc
"my-server": {
  "type": "local",
  "command": ["npx", "-y", "my-mcp-package"],
  "environment": { "MY_TOKEN": "{env:MY_TOKEN}" },
  "disabled": true   // enable after exporting the env var
}
```

2. Re-run `./scripts/install.sh` — `scripts/setup-config.mjs` merges the new server into your existing config without touching other settings.
3. Set `"disabled": false` and export the env var when ready.

## Local-only customizations

- Add skills directly in `~/.config/opencode/skills/<id>/SKILL.md` for personal experiments, or mirror them into the repo `skills/` to keep them versioned and portable.
- Keep engagement data, evidence, secrets, and wordlists **out** of this repo (see `.gitignore`).
