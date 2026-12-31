---
name: engagement-notes
description: Use during long or multi-session authorized security engagements to keep persistent state on disk: findings ledger, hosts/services, credentials inventory, attack graph, timeline and next steps. Prevents losing context after compaction and keeps every agent aligned.
---

# Engagement Notes (Persistent State)

Chat memory is volatile (especially after context compaction). The engagement folder is the source of truth. Every agent reads it at start and updates it after each meaningful action.

## Files (created by `scope-roe` init script)

| File | Purpose |
|---|---|
| `engagements/<slug>/scope.md` | Authorization, allowlist, constraints, stop conditions |
| `engagements/<slug>/state.md` | Current objective, next steps, blockers — **the resume anchor** |
| `engagements/<slug>/findings.md` | Findings ledger: candidate → verified/rejected |
| `engagements/<slug>/creds.md` | Credential/access inventory (references only, no raw secrets) |
| `engagements/<slug>/log.md` | Timestamped action log |
| `engagements/<slug>/attack-graph.md` | Mermaid graph of paths and pivots |
| `engagements/<slug>/evidence/` | Raw evidence files |
| `engagements/<slug>/reports/` | Report deliverables |

## Resume protocol (run at start of every session / after compaction)

1. Read `scope.md`, `state.md`, `findings.md` (and `attack-graph.md` if present).
2. Read the last ~30 lines of `log.md` for recent actions.
3. Check pending `candidate` findings and `Next steps` in `state.md`.
4. Restate in one short paragraph: scope summary, current objective, open candidates, next action. Then continue.

Keep resume light: never dump whole evidence files into context — reference paths.

## Finding record template

Add a row to `findings.md` immediately when something looks interesting, even if unverified:

```markdown
| F-001 | IDOR on /api/invoices/{id} | High (candidate) | app.example.com | candidate | evidence/api/F-001-*.png | T1190 |
```

When details are needed, create `engagements/<slug>/findings/F-001.md`:

```markdown
# F-001 — IDOR on /api/invoices/{id}

- Status: candidate | verified | rejected | needs-info
- Severity: CVSS 4.0 pending — vector: CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N
- Target / endpoint: https://app.example.com/api/invoices/123
- Affected users / scope: two test accounts (provided by client)
- Prerequisites:
- Reproduction steps:
  1.
  2.
- Expected vs actual:
- Evidence: evidence/api/F-001-*.png
- Impact (business + technical):
- Remediation:
- MITRE ATT&CK:
- Validator: (name/agent, date, result)
```

Rules:

- Default status is `candidate`. Only `exploit-validator` may set `verified` (after independent reproduction) or `rejected`.
- Mark negative results too (rules out duplicate work): `F-00x-rejected` row or note in `state.md`.
- Severity is provisional until validated; never inflate.

## Credential / access inventory (`creds.md`)

Record **references**, not secrets:

| Ref | Principal | Type | Source | Privilege | Validated | Notes |
|---|---|---|---|---|---|---|
| C-01 | jdoe@corp.local | password | vault:eng-123/jdoe | Domain User | yes | found in config backup |
| C-02 | SVC-SQL hash | NTLM | vault:eng-123/svcsql | svc | no | candidate for PtH |

Raw secrets go in an encrypted vault or the user's password manager. In markdown, store redacted values (`pass****`) or vault references only.

## State file — keep it short and current

`state.md` should always answer, in under ~25 lines:

- What is the objective right now?
- What are the next 3 concrete steps?
- What is blocked or needs client confirmation?
- Open candidate finding IDs awaiting validation

Update it after every phase, not only at the end.

## Hosts / inventory table (add to `state.md` or `attack-graph.md`)

| Host / URL | IP | Ports / Services | Tech | Access | Notes |
|---|---|---|---|---|---|
| app.example.com | 10.10.10.5 | 443 nginx | Next.js 15 | none | API at /api |

## Attack graph (`attack-graph.md`)

Keep a mermaid diagram current as paths grow:

```mermaid
flowchart LR
  Internet -->|443| Web[app.example.com]
  Web -->|SSRF| Meta[169.254.169.254]
  Web -->|F-001 IDOR| Data[(User invoices)]
```

## Logging rule

After each tool run / hypothesis test, append to `log.md` (time, agent, command/campaign, target, result, evidence path). If a finding ID is involved, include it.

## Compaction & handoff checklist

Before ending a session (or when handing to another agent):

- [ ] `state.md` updated (objective, next steps, blockers)
- [ ] New findings in `findings.md` with status
- [ ] Evidence files saved under `evidence/` with clear names
- [ ] `attack-graph.md` reflects new access/pivots
- [ ] `creds.md` updated (references only)
- [ ] Last actions recorded in `log.md`
