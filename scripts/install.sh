#!/usr/bin/env bash
# RedTeam Agent Kit installer for Linux / macOS / WSL.
# Usage:
#   ./scripts/install.sh [--project] [--workspace DIR] [--config-dir DIR]
#
# Global install (default):   ~/.config/opencode/{skills,agents,mcp-servers} + opencode.jsonc
# Project install (--project): <workspace>/.opencode/{skills,agents,mcp-servers} + <workspace>/opencode.jsonc
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="global"
WORKSPACE="$PWD"
CONFIG_DIR="${OPENCODE_CONFIG_DIR:-$HOME/.config/opencode}"

while [ $# -gt 0 ]; do
  case "$1" in
    --project) MODE="project"; shift ;;
    --workspace) WORKSPACE="$2"; shift 2 ;;
    --config-dir) CONFIG_DIR="$2"; MODE="custom"; shift 2 ;;
    -h|--help)
      sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [ "$MODE" = "project" ]; then
  TARGET="$WORKSPACE/.opencode"
  CONFIG_TARGET="$WORKSPACE"
else
  TARGET="$CONFIG_DIR"
  CONFIG_TARGET="$CONFIG_DIR"
fi

echo "== RedTeam Agent Kit installer =="
echo "repo:       $REPO_DIR"
echo "mode:       $MODE"
echo "skills to:  $TARGET/skills"
echo "agents to:  $TARGET/agents"
echo "config:     $CONFIG_TARGET/opencode.jsonc"

mkdir -p "$TARGET/skills" "$TARGET/agents" "$TARGET/mcp-servers"

# 1) Skills & agents
cp -R "$REPO_DIR/skills/." "$TARGET/skills/"
cp "$REPO_DIR/agents/"*.md "$TARGET/agents/"
find "$TARGET/skills" -name '*.sh' -exec chmod +x {} + 2>/dev/null || true
echo "[ok] Installed $(find "$TARGET/skills" -name SKILL.md | wc -l | tr -d ' ') skills and $(ls "$TARGET/agents/"*.md | wc -l | tr -d ' ') agents"

# 2) MCP servers
MCP_DIR="$TARGET/mcp-servers/wsl-security-tools"
mkdir -p "$MCP_DIR"
cp "$REPO_DIR/mcp-servers/wsl-security-tools/index.js" \
   "$REPO_DIR/mcp-servers/wsl-security-tools/package.json" \
   "$REPO_DIR/mcp-servers/wsl-security-tools/README.md" "$MCP_DIR/"

OPS_DIR="$TARGET/mcp-servers/redteam-ops"
mkdir -p "$OPS_DIR/lib"
cp "$REPO_DIR/mcp-servers/redteam-ops/index.js" \
   "$REPO_DIR/mcp-servers/redteam-ops/package.json" \
   "$REPO_DIR/mcp-servers/redteam-ops/README.md" "$OPS_DIR/"
cp "$REPO_DIR/mcp-servers/redteam-ops/lib/"*.js "$OPS_DIR/lib/"

if command -v npm >/dev/null 2>&1; then
  echo "[..] Installing MCP server dependencies (npm install)..."
  for d in "$MCP_DIR" "$OPS_DIR"; do
    (cd "$d" && npm install --omit=dev --no-fund --no-audit >/dev/null 2>&1) \
      && echo "[ok] MCP dependencies installed ($(basename "$d"))" \
      || echo "[warn] npm install failed — run it manually: (cd '$d' && npm install)"
  done
else
  echo "[warn] npm not found — install Node.js/npm, then run: (cd '$MCP_DIR' && npm install) and (cd '$OPS_DIR' && npm install)"
fi

# 3) Merge OpenCode config
if command -v node >/dev/null 2>&1; then
  node "$REPO_DIR/scripts/setup-config.mjs" \
    --config-dir "$CONFIG_TARGET" \
    --mcp-server-dir "$MCP_DIR" \
    --redteam-ops-dir "$OPS_DIR" \
    --workspace "$WORKSPACE"
else
  echo "[warn] node not found — cannot merge opencode.jsonc automatically."
  echo "       Install Node.js, then run:"
  echo "       node '$REPO_DIR/scripts/setup-config.mjs' --config-dir '$CONFIG_TARGET' --mcp-server-dir '$MCP_DIR' --redteam-ops-dir '$OPS_DIR' --workspace '$WORKSPACE'"
fi

echo
echo "== Done =="
echo "Next:"
echo "  1. Ensure security tools are on PATH (see docs/SETUP.md / scripts/health.sh)."
echo "  2. Reload OpenCode if needed (/reload) and run: opencode mcp list"
echo "  3. Start an engagement:"
echo "     ~/.config/opencode/skills/scope-roe/scripts/init-engagement.sh <client-slug>"
echo "  4. Ask OpenCode: use the red-team-lead agent (or select it in the agent picker)."
