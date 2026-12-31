---
name: scope-roe
description: Use FIRST before any recon, scan, exploit, or report action in an authorized security engagement. Defines the target allowlist, rules of engagement, action logging, evidence handling, and stop conditions. Every action and finding must pass the scope gate.
---

# Scope & Rules of Engagement (RoE)

**This skill is mandatory for every engagement.** No active command against a target until scope is recorded and confirmed. Authorized testing only.

## 1. Start an engagement

Create the engagement workspace before touching anything:

```bash
~/.config/opencode/skills/scope-roe/scripts/init-engagement.sh <client-slug>
# default root: ./engagements/<client-slug>/
```

This creates:

```text
engagements/<client-slug>/
├── scope.md          # allowlist, constraints, stop conditions  ← fill this FIRST
├── state.md          # current objective, next steps, blockers
├── findings.md       # findings ledger (candidate → verified → rejected)
├── log.md            # timestamped action log
├── creds.md          # credential/access inventory (references only, no raw secrets)
├── attack-graph.md   # mermaid attack path graph
├── evidence/         # raw evidence (screenshots, responses, hashes)
├── artifacts/        # scripts/PoCs used
└── reports/          # deliverables
```

Fill `scope.md` **before** any testing. Required fields:

- Authorization / contract reference, authorized contact, emergency contact
- Testing window (local time) and time zone
- In-scope targets: exact domains, URLs, IPs, CIDRs, wildcard rules (one per line)
- Explicitly out-of-scope targets and third parties
- Constraints: rate limits, account lockout threshold, prohibited actions (DoS, destructive writes, persistence, social engineering unless explicitly allowed), data handling
- Stop conditions

If authorization or scope is unclear or missing: **stop and ask the user** (red-team-lead agent). Never infer scope from a domain name.

## 2. Scope gate — before EVERY active command

```bash
~/.config/opencode/skills/scope-roe/scripts/scope-check.sh <engagement-dir> <target-or-url>
# exit 0 = IN_SCOPE, exit 1 = OUT_OF_SCOPE, exit 2 = scope file missing
```

Rules:

1. Resolve DNS/redirects before testing; if a target resolves or redirects outside the allowlist, stop that test and log it.
2. One action at a time, inside the allowed window.
3. Respect rate limits and lockout thresholds (especially AD password spraying).
4. Never test third-party infrastructure (CDNs, SaaS, shared hosting) beyond what the client authorized.
5. Prefer proof-of-concept depth over volume. Do not exfiltrate real user data — prove access, minimize, delete local copies at the end per RoE.
6. No destructive payloads, persistence, or lateral movement to out-of-scope systems unless explicitly authorized in writing.

## 3. Logging — every action, as it happens

Append one row to `log.md` per command/campaign:

```markdown
| 2026-01-01 14:03 | recon | `subfinder -d example.com -silent` | example.com | 412 subdomains | evidence/recon/subfinder.txt |
```

Also:

- Save raw tool output to `evidence/` with descriptive filenames (`evidence/<phase>/<tool>-<target>-<timestamp>.txt`).
- Record command + parameters (not just results) so work is reproducible.
- Keep credentials in `creds.md` as **references only** (vault entry / redacted value), never plaintext passwords in logs or reports.

## 4. Stop conditions

Stop immediately and report to the user when any of these occur:

- A target resolves/redirects to an out-of-scope host
- Production outage, degraded performance, or accidental data modification
- Real PII / third-party sensitive data encountered (stop, log minimal metadata, do not copy further)
- Scope ambiguity or missing authorization
- Account lockout threshold reached or likely reached
- Target owner asks you to stop (emergency contact)
- Tool behaving unpredictably (wrong target, wrong flags, destructive default)

## 5. Evidence handling

- Store evidence under `evidence/` with a hash manifest: `sha256sum evidence/**/* > evidence/SHA256SUMS`.
- Trim/crop screenshots to what proves the finding; redact unrelated data and secrets.
- Keep raw outputs out of the final client report; reference evidence IDs.
- At close-out: list all client data, delete per RoE, confirm cleanup in the report appendix.

## 6. Integration with other skills/agents

- Lead agent loads this skill **first**, before `opsec`, `engagement-notes`, or any specialist skill.
- Every specialist agent (recon, web-pentest, api-exploit, ad-attack, pivot, exploit-validator, report-writer) works inside the same engagement directory and must read `scope.md` before acting.
- Findings created by any agent go into `findings.md` as `candidate`; only `exploit-validator` promotes them to `verified`.
- Reports are produced only by `report-writer` from `verified` findings.

## 7. Rate-limit defaults (unless RoE says otherwise)

- Web fuzzing: ≤ 40 threads, ≤ 10 req/s on production
- Password spraying: respect lockout threshold (pause before threshold; ≤ 1–2 attempts/account unless told otherwise)
- nmap: `-T3`/`-T4`, avoid `-T5` on production
- nuclei: `-rl 50` or lower
