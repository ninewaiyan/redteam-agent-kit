#!/usr/bin/env node
// Merge the RedTeam Agent Kit MCP servers into an OpenCode config file.
// Cross-platform (Node.js). Preserves unrelated settings in an existing config.
//
// Usage:
//   node scripts/setup-config.mjs \
//     --config-dir ~/.config/opencode \
//     --mcp-server-dir ~/.config/opencode/mcp-servers/wsl-security-tools \
//     --redteam-ops-dir ~/.config/opencode/mcp-servers/redteam-ops \
//     --workspace /path/to/workspace

import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    }
  }
  return args;
}

function expandHome(p) {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return p;
}

// Strip // and /* */ comments outside JSON strings so we can parse JSONC.
function stripJsoncComments(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const n = text[i + 1];
    if (inString) {
      out += c;
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      continue;
    }
    if (c === "/" && n === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
      continue;
    }
    out += c;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const configDir = path.resolve(expandHome(args["config-dir"] || path.join(os.homedir(), ".config", "opencode")));
const mcpServerDir = path.resolve(
  expandHome(args["mcp-server-dir"] || path.join(configDir, "mcp-servers", "wsl-security-tools"))
);
const redteamOpsDir = path.resolve(
  expandHome(args["redteam-ops-dir"] || path.join(configDir, "mcp-servers", "redteam-ops"))
);
const workspace = path.resolve(expandHome(args["workspace"] || process.cwd()));

const templatePath = path.join(REPO_ROOT, "config", "opencode.jsonc.template");
const configPath = path.join(configDir, "opencode.jsonc");

function toPosix(p) {
  return p.replace(/\\/g, "/");
}

let templateText = fs.readFileSync(templatePath, "utf8");
templateText = templateText
  .replaceAll("{{MCP_SERVER_DIR}}", toPosix(mcpServerDir))
  .replaceAll("{{REDTEAM_OPS_DIR}}", toPosix(redteamOpsDir))
  .replaceAll("{{WORKSPACE}}", toPosix(workspace));

const template = JSON.parse(stripJsoncComments(templateText));

fs.mkdirSync(configDir, { recursive: true });

let existing = {};
let hadExisting = false;
if (fs.existsSync(configPath)) {
  hadExisting = true;
  const raw = fs.readFileSync(configPath, "utf8");
  try {
    existing = JSON.parse(stripJsoncComments(raw));
  } catch (err) {
    const backup = `${configPath}.bak.${Date.now()}`;
    fs.copyFileSync(configPath, backup);
    console.warn(`[warn] Existing config had invalid JSON/JSONC. Backed up to ${backup}`);
    console.warn(`[warn] Writing a fresh config at ${configPath}`);
    existing = {};
  }
  if (hadExisting && fs.existsSync(configPath) && existing && Object.keys(existing).length > 0) {
    const backup = `${configPath}.bak.${Date.now()}`;
    fs.copyFileSync(configPath, backup);
    console.log(`[ok] Backed up existing config -> ${backup}`);
  }
}

// Preserve unrelated settings, merge MCP servers (kit servers override same-name entries).
const merged = { ...existing };
if (!merged.$schema) merged.$schema = "https://opencode.ai/config.json";
merged.mcp = merged.mcp && typeof merged.mcp === "object" ? merged.mcp : {};
merged.mcp.servers = merged.mcp.servers && typeof merged.mcp.servers === "object" ? merged.mcp.servers : {};

const kitServers = template.mcp?.servers || {};
for (const [name, cfg] of Object.entries(kitServers)) {
  merged.mcp.servers[name] = cfg;
}

// The git MCP server refuses to start unless the workspace is a git repo.
function isInsideGitRepo(dir) {
  let cur = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(cur, ".git"))) return true;
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
}
if (!isInsideGitRepo(workspace) && merged.mcp.servers.git) {
  merged.mcp.servers.git.disabled = true;
  console.log(`[note] Workspace is not a git repository — git MCP server set to disabled:true (repo: ${toPosix(workspace)}).`);
}

const header = "// OpenCode config — RedTeam Agent Kit MCP servers merged by scripts/setup-config.mjs\n";
fs.writeFileSync(configPath, header + JSON.stringify(merged, null, 2) + "\n", "utf8");

console.log(`[ok] Config written: ${configPath}`);
console.log(`[ok] Merged ${Object.keys(kitServers).length} MCP servers (mcp.servers).`);
console.log(`[ok] wsl-security-tools -> node ${toPosix(path.join(mcpServerDir, "index.js"))}`);
console.log(`[ok] redteam-ops -> node ${toPosix(path.join(redteamOpsDir, "index.js"))}`);
if (process.platform === "win32") {
  console.log("[note] wsl-security-tools executes shell commands; on Windows use WSL or Git Bash, or set it disabled:true in the config.");
}
console.log("[next] Reload OpenCode if needed (/reload) and check with: opencode mcp list");
