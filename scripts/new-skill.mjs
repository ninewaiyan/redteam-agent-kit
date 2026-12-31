#!/usr/bin/env node
// Scaffold a new skill into the kit and install it into OpenCode.
// Cross-platform (Node.js).
//
// Usage:
//   node scripts/new-skill.mjs <skill-id> "<description>" [--project] [--config-dir DIR]
//
// Creates:  <repo>/skills/<skill-id>/SKILL.md
// Installs: ~/.config/opencode/skills/<skill-id>/SKILL.md  (global, default)
//        or <cwd>/.opencode/skills/<skill-id>/SKILL.md     (with --project)

import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function fail(msg) {
  console.error(`[error] ${msg}`);
  process.exit(1);
}

const rawArgs = process.argv.slice(2);
const flags = new Set();
const positional = [];
let configDirArg = null;
for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === "--project") flags.add("project");
  else if (a === "--config-dir") configDirArg = rawArgs[++i];
  else if (a === "-h" || a === "--help") {
    console.log('Usage: node scripts/new-skill.mjs <skill-id> "<description>" [--project] [--config-dir DIR]');
    process.exit(0);
  } else positional.push(a);
}

const id = positional[0];
if (!id) fail('Missing <skill-id>. Usage: node scripts/new-skill.mjs <skill-id> "<description>"');
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) {
  fail("Skill ID must be lowercase kebab-case: ^[a-z0-9]+(-[a-z0-9]+)*$");
}
const description =
  positional[1] ||
  `Use when the user asks for ${id.replace(/-/g, " ")} tasks. Describe the trigger precisely here.`;

const repoSkillDir = path.join(REPO_ROOT, "skills", id);
const repoSkillFile = path.join(repoSkillDir, "SKILL.md");

if (fs.existsSync(repoSkillFile)) {
  fail(`Skill already exists in repo: ${repoSkillFile}`);
}

const title = id
  .split("-")
  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
  .join(" ");

const content = `---
name: ${id}
description: ${description}
---

# ${title}

<!-- Describe what this skill does and the exact conditions for using it. -->

## When to use

- Trigger phrases / scenarios:
- Do NOT use when:

## Inputs

- Engagement workspace (see \`scope-roe\` and \`engagement-notes\` if this is a security engagement)
- Target scope / authorization (authorized testing only)

## Workflow

1.
2.
3.

## Guardrails

- Authorized targets only; verify against \`scope.md\` before active actions.
- Save evidence under \`engagements/<slug>/evidence/\` and log actions in \`log.md\`.
- Create findings as \`candidate\`; only \`exploit-validator\` may mark them \`verified\`.

## Output

- Concise summary + evidence paths + findings added to the ledger.
`;

fs.mkdirSync(repoSkillDir, { recursive: true });
fs.writeFileSync(repoSkillFile, content, "utf8");
console.log(`[ok] Created repo skill: ${repoSkillFile}`);

const targetRoot = flags.has("project")
  ? path.join(process.cwd(), ".opencode", "skills")
  : path.join(configDirArg || process.env.OPENCODE_CONFIG_DIR || path.join(os.homedir(), ".config", "opencode"), "skills");

const installedDir = path.join(targetRoot, id);
fs.mkdirSync(installedDir, { recursive: true });
fs.copyFileSync(repoSkillFile, path.join(installedDir, "SKILL.md"));
console.log(`[ok] Installed skill: ${path.join(installedDir, "SKILL.md")}`);
console.log("[next] Edit the SKILL.md in the repo, then sync with ./scripts/install.sh (or copy it to your project .opencode/skills/).");
