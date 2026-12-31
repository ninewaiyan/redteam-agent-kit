# redteam-ops MCP Server

**Scope-gated security-tool orchestration for the RedTeam Agent Kit.**

Inspired by [HexStrike AI](https://github.com/0x4m4/hexstrike-ai) — a tool registry +
MCP adapter + workflows + process management — but re-engineered to be **safer and
leaner**:

| HexStrike idea | How `redteam-ops` does it |
|---|---|
| 150+ tools in a Flask HTTP server | Focused registry of 18 high-value tools, **stdio-only** (no network port, no auth gap) |
| `subprocess(..., shell=True)` string commands | **argv-only `spawn()`**, no shell interpolation |
| Unauthenticated `0.0.0.0:8888` RCE endpoint | Runs inside OpenCode via **stdio**; nothing listens on the network |
| No scope enforcement | **Mandatory scope gate** against the engagement `scope.md` allowlist before any active tool runs |
| Fire-and-forget tool calls | Structured params + **output parsers**, evidence capture and action logging |
| Synchronous long scans | **Background jobs** (`job_status` / `job_cancel`) |
| Workflow managers | 3 built-in workflows: `recon`, `web-quick`, `port-scan` |
| Ad-hoc credentials in args | Sensitive fields (`password`, `hash`, `cookie`) are **redacted** from logs/evidence |

---

## Tools exposed

| MCP tool | Purpose |
|---|---|
| `ops_status` | Installed tools (category/risk/path), wordlists, active jobs, engagement + scope summary. **Start here.** |
| `scope_check` | Check a domain/URL/IP/CIDR against the current `scope.md` allowlist |
| `tool_run` | Run one registered tool (`tool`, `params`, `dryRun`, `background`, `timeout`, `engagement`) |
| `workflow_run` | Run a playbook: `recon`, `web-quick`, `port-scan` |
| `job_list` / `job_status` / `job_cancel` | Background scan management |
| `evidence_query` | Token-efficient read of saved evidence: `stats`, `head`, `tail`, `grep` (regex + line numbers), `extract` (`ports`, `urls`, `hosts`, `findings`, `emails`, `all`) |
| `suggest_tools` | Rule-based tool/param recommendation by target type (web/domain/network) + goal |

### Token-efficient output

`tool_run` is **compact by default**:

- returns `parsed` (arrays/strings capped; `maxItems` override) + `outputStats`
  (`stdoutBytes`, `stdoutLines`, …) + `evidence` path / `evidenceHint`
- **omits** raw `stdout`/`stderr` — they are saved in the evidence file
- pass `raw: true` to include truncated stdout/stderr when you truly need it
- `job_status` returns only a small tail (default 20 lines / 1500 chars) plus
  `parsed`; use `tailLines` to adjust
- use `evidence_query` to inspect big files without loading them:
  `{file, mode:"extract", kind:"ports"}`, `{file, mode:"grep", pattern:"CVE-|high"}`, etc.

See the `output-distill` skill for the full token-saving workflow.

### Registered tools (`tool_run`)

`nmap`, `nuclei`, `subfinder`, `httpx`, `katana`, `ffuf`, `gobuster`, `sqlmap`,
`whatweb`, `nikto`, `dalfox`, `gau`, `waybackurls`, `naabu`, `dnsx`, `nxc`,
`bloodhound-python`, `evil-winrm`.

Each tool has a typed JSON schema (validated/clamped in code) and a parser that
returns a compact summary (e.g. nmap → open ports list, nuclei → findings with
severity, httpx → hosts with status/title/tech).

---

## Usage examples

```jsonc
// always start with status
{ "tool": "ops_status" }

// dry-run: preview argv + scope decision without executing
{ "tool": "tool_run", "params": { "tool": "nuclei", "params": { "target": "https://demo.example", "severity": "medium" }, "dryRun": true } }

// run a scan
{ "tool": "tool_run", "params": { "tool": "nmap", "params": { "target": "192.168.56.10", "scanType": "version" } } }

// long-running: background job
{ "tool": "tool_run", "params": { "tool": "ffuf", "params": { "url": "https://demo.example/FUZZ", "wordlist": "common" }, "background": true } }
{ "tool": "job_status", "params": { "jobId": "job-1" } }

// multi-step workflow
{ "tool": "workflow_run", "params": { "workflow": "recon", "target": "demo.example", "options": { "vulnScan": false } } }
```

---

## Scope gate (important)

Before an active tool call:

1. The server resolves the engagement directory:
   `REDTEAM_ENGAGEMENT_DIR` → explicit `engagement` argument → newest
   `engagements/<slug>/scope.md` under the workspace (`REDTEAM_ENGAGEMENTS_DIR`
   or `./engagements`).
2. Every target field (`target`, `url`, `domain`, `targets`, `ip`, `dcIp`, …) is
   checked against `## In-scope targets` in `scope.md` (domains, `*.wildcards`,
   IPs, CIDRs, URLs).
3. If target is **out of scope** or no `scope.md` exists → the call returns
   `blocked: true` and **the tool is not executed**.

`dryRun: true` still works without scope (useful for learning argv).
For unattended labs you can set `REDTEAM_OPS_ALLOW_UNSCOPED=1` — not recommended.

---

## Evidence & action log

When an engagement is resolved, every foreground run saves raw output under:

```
<engagement>/evidence/ops/<tool>-<timestamp>.txt
```

and appends a row to `<engagement>/log.md`:

```
| 2026-... | ops-mcp | `nuclei -u ...` | https://... | success | evidence/ops/... |
```

Background jobs write their output to `<engagement>/evidence/ops/<tool>-<ts>-jobN.log`.

---

## Environment

| Variable | Meaning |
|---|---|
| `REDTEAM_ENGAGEMENT_DIR` | Force a specific engagement directory |
| `REDTEAM_ENGAGEMENTS_DIR` | Where to search for engagements (default `./engagements`) |
| `REDTEAM_SECLISTS_DIR` | SecLists path (default `~/.local/share/seclists`) |
| `REDTEAM_TOOLS_BIN` | Extra directory prepended to `PATH` for tool binaries |
| `REDTEAM_OPS_ALLOW_UNSCOPED` | `1` disables the scope gate (lab/debug only) |

Binary discovery: `PATH` + `$REDTEAM_TOOLS_BIN`, `~/.local/bin`, `~/go/bin`,
`~/.local/share/redteam-tools/bin`.

---

## Add a new tool

1. Add an entry to `TOOL_SPECS` in `lib/registry.js`:
   - `category`, `risk`, `description`, `targetFields`, `sensitiveFields`
   - `inputSchema` (JSON schema for MCP)
   - `buildArgs(params)` → `string[]` or `{ args, stdin }` (no shell strings)
   - `parse(stdout, stderr)` → compact summary object
2. Reinstall / restart the MCP server; `ops_status` will show it with an
   `installed` flag.
