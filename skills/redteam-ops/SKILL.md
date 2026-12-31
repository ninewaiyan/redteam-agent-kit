---
name: redteam-ops
description: Use when running security tools via the redteam-ops MCP server, checking scope, launching scans, managing background jobs, or running built-in workflows (recon, web-quick, port-scan). Covers the tool registry, scope gate, evidence/logging, dry-run and job workflow.
---

# redteam-ops (Scope-gated Tool Orchestration MCP)

`redteam-ops` is the kit's second security MCP server (alongside `wsl-security-tools`).
It is HexStrike-inspired but **stdio-only, argv-only (no shell), and scope-gated**.

## Golden rules

1. **Scope first.** Every active tool call is checked against the engagement's
   `scope.md` `## In-scope targets`. If the target is out of scope or no scope
   file is found, the call is **blocked** and the tool does not run.
2. **Call `ops_status` first** to see installed tools, wordlists, active jobs and
   the resolved engagement.
3. **Dry-run when unsure**: `tool_run({tool, params, dryRun:true})` returns the
   exact argv + scope result without executing anything.
4. **Use background jobs** for long scans (ffuf, nuclei, nmap full) and poll
   `job_status`.
5. **Report findings in the engagement ledger** (`findings.md`) as before —
   this MCP only handles execution + evidence.

## Scope / engagement resolution

Order:
1. `engagement` argument (slug or path)
2. env `REDTEAM_ENGAGEMENT_DIR`
3. newest `engagements/*/scope.md` under `REDTEAM_ENGAGEMENTS_DIR` or
   `./engagements` (also searches parent directories)

`scope.md` entries supported: `example.com`, `*.example.com`, `1.2.3.4`,
`10.0.0.0/24`, `http://host:port`. IPv4 CIDRs + exact IPs/domains/wildcards.

## MCP tools

| Tool | Use |
|---|---|
| `ops_status` | Installed tools (category/risk/path), wordlists, jobs, engagement/scope |
| `scope_check` | `{target, engagement?}` → allowed / reason |
| `tool_run` | `{tool, params, dryRun?, background?, raw?, maxItems?, timeout?, engagement?}` — compact by default (raw stays in evidence file) |
| `workflow_run` | `{workflow, target, options?}` → `recon` / `web-quick` / `port-scan` |
| `job_list` / `job_status` / `job_cancel` | background job management (`job_status` takes `tailLines`) |
| `evidence_query` | Token-efficient evidence access: `stats` / `head` / `tail` / `grep` / `extract` (ports, urls, hosts, findings, emails, all) |
| `suggest_tools` | `{target, goal}` → recommended tool/params for web/domain/network + recon/content/vuln/ports |

> **Token discipline:** `tool_run` returns only the compact `parsed` summary +
> output stats + evidence path by default. Load raw text only with `raw:true`
> (truncated) and inspect saved files with `evidence_query`. See the
> `output-distill` skill for the full workflow.

### Registered tools

`nmap`, `nuclei`, `subfinder`, `httpx`, `katana`, `ffuf`, `gobuster`, `sqlmap`,
`whatweb`, `nikto`, `dalfox`, `gau`, `waybackurls`, `naabu`, `dnsx`, `nxc`,
`bloodhound-python`, `evil-winrm`.

Each has typed params (see `mcp-servers/redteam-ops/lib/registry.js` or the tool
README) and a parser returning compact summaries.

## Typical flows

**Start of session**
```
ops_status {}
scope_check {"target": "https://app.example.com"}
```

**Web quick look (dry-run → run)**
```
tool_run {"tool":"whatweb","params":{"url":"https://app.example.com"},"dryRun":true}
tool_run {"tool":"whatweb","params":{"url":"https://app.example.com"}}
tool_run {"tool":"nuclei","params":{"target":"https://app.example.com","severity":"medium","rateLimit":80}}
```

**Content discovery in background**
```
tool_run {"tool":"ffuf","params":{"url":"https://app.example.com/FUZZ","wordlist":"common","threads":30},"background":true}
job_status {"jobId":"job-1"}
job_cancel {"jobId":"job-1"}
```

**Recon workflow (domain)**
```
workflow_run {"workflow":"recon","target":"example.com","options":{"vulnScan":false}}
```

**Network**
```
tool_run {"tool":"nmap","params":{"target":"10.10.10.5","scanType":"version","ports":"22,80,443"}}
tool_run {"tool":"nmap","params":{"target":"10.10.10.0/24","scanType":"quick"},"background":true}
```

**SQL injection (only when an input looks injectable, stay low risk)**
```
tool_run {"tool":"sqlmap","params":{"url":"https://app.example.com/item?id=1","level":1,"risk":1}}
```

**AD**
```
tool_run {"tool":"nxc","params":{"protocol":"smb","target":"10.10.10.10","username":"user","password":"pass","shares":true}}
tool_run {"tool":"bloodhound-python","params":{"domain":"corp.local","username":"user","password":"pass","dcIp":"10.10.10.10"}}
```

## Evidence & action log (automatic)

When an engagement is resolved:
- raw output: `<engagement>/evidence/ops/<tool>-<timestamp>.txt`
- log row appended to `<engagement>/log.md`
- background jobs: `<engagement>/evidence/ops/<tool>-<timestamp>-jobN.log`
- sensitive fields (`password`, `hash`, `cookie`) are redacted in commands/logs.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `blocked: true`, `NO_SCOPE` | No `scope.md` found → run `init-engagement.sh <slug>`, add target to `## In-scope targets`, or set `REDTEAM_ENGAGEMENT_DIR` |
| `OUT_OF_SCOPE` | Add the host/CIDR/wildcard to `scope.md`; do not bypass |
| `tool not installed` | Install the binary (see `docs/SETUP.md`); `ops_status` shows what is missing |
| `job_status` shows `running` forever | Wait / poll; cancel with `job_cancel`; check timeout |
| Workflow stopped at first step | Check that tool is installed and target is in scope; each step is scope-checked |

For lab/demo use only, `REDTEAM_OPS_ALLOW_UNSCOPED=1` disables the gate — never
use that on a client engagement.
