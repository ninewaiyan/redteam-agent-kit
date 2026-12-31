---
name: report-writer
description: Use when turning verified findings from an authorized engagement into a client-ready penetration test report: executive summary, CVSS 4.0 scoring, MITRE ATT&CK mapping, reproduction steps, impact, remediation, and evidence index. Only validated findings; never include unverified candidates.
---

# Report Writer

Produces the final deliverable from the engagement ledger. Inputs are `findings.md` / `findings/F-*.md`, `evidence/`, `scope.md`, `log.md`, `attack-graph.md` under `engagements/<slug>/`.

## Hard rules

1. **Verified only.** Include only findings with status `verified` from `exploit-validator`. Ignore `candidate`, `needs-info`, and `rejected` (list rejected count in appendix if useful, without details that could mislead).
2. **Evidence-backed.** Every claim must reference an evidence file or command output. No speculation, no "could potentially" without stating it as a hypothesis in a separate note.
3. **Reproducible steps.** A client engineer must be able to reproduce with the exact steps, requests, accounts, and preconditions given.
4. **Redact.** No raw secrets, passwords, tokens, session cookies, or real user PII in the report. Use `[REDACTED]` or vault references. Trim evidence to what proves the finding.
5. **No severity inflation.** Score with CVSS 4.0 base metrics using the official vector; state assumptions (e.g., unauthenticated vs adjacent).
6. **Language.** Clear, factual, professional; impact in business terms as well as technical.

## Report structure

Save to `engagements/<slug>/reports/<slug>-report.md` (plus `executive-summary.md` if the user wants a short standalone summary).

```markdown
# Penetration Test Report — <Client>
**Classification:** Confidential
**Engagement:** <slug> · **Testing window:** <from scope.md> · **Report date:** <date>

## 1. Executive Summary
- Overall risk: Critical / High / Medium / Low
- 3–5 bullets: what was tested, what was found, the worst realistic business impact
- Finding count by severity: Critical N · High N · Medium N · Low N · Info N
- Key recommendation (1–2 sentences)

## 2. Scope & Rules of Engagement
- In-scope assets (copy from scope.md)
- Testing window, constraints, out-of-scope
- Authorization reference

## 3. Methodology
- Phases executed (recon, web, API, AD, cloud, pivoting…)
- Tools used (actual tools from log.md)
- Limitations / coverage gaps

## 4. Findings Summary
| ID | Title | Severity | CVSS 4.0 | Affected asset | Status |
|----|-------|----------|----------|----------------|--------|
| F-001 | … | Critical | 9.3 | app.example.com | Verified |

## 5. Findings (ordered by severity)

### F-001 — <Title>
- **Severity:** Critical — **CVSS 4.0:** 9.3 (`CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N`)
- **Affected asset:** <URL / host / endpoint>
- **MITRE ATT&CK:** T1190 — Exploit Public-Facing Application
- **Summary:** 1–2 sentences
- **Preconditions:** accounts, roles, network position
- **Steps to reproduce:** numbered exact steps / raw HTTP request
- **Evidence:** `evidence/...` (list files, key screenshots)
- **Impact:** technical + business impact
- **Remediation:** specific, prioritized, actionable (not "sanitize input")
- **References:** CWE, OWASP, CVE, vendor docs

## 6. Attack Chains
Narrative of chained findings (or "No multi-step chains were validated.")

## 7. Recommendations
Prioritized remediation roadmap: Immediate / Short-term / Long-term

## Appendix A — Evidence Index
| Evidence file | Finding | Description | SHA-256 |
|---|---|---|---|

## Appendix B — Tools & Timeline
Actual tools/versions; phase timeline summary; cleanup confirmation

## Appendix C — Notes & Limitations
Coverage gaps, untested areas, assumptions
```

## CVSS 4.0 quick guide

Use the official CVSS 4.0 vector string (e.g. `CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N`). Pick each metric from the actual exploit path, not worst-case fantasy. When unsure, state the assumption next to the score. Map severity bands: Critical ≥ 9.0, High 7.0–8.9, Medium 4.0–6.9, Low 0.1–3.9, None 0.0.

## MITRE ATT&CK mapping

Map each finding to at least one technique where applicable (e.g. T1190 Exploit Public-Facing Application, T1078 Valid Accounts, T1110 Brute Force, T1558 Steal or Forge Kerberos Tickets, T1552 Unsecured Credentials, T1098 Account Manipulation, T1556 Modify Authentication Process, T1210 Exploitation of Remote Services, T1021 Remote Services, T1071 Application Layer Protocol).

## Quality checklist before finalizing

- [ ] Every finding in report is `verified` in `findings.md` and matches validator confirmation
- [ ] Steps reproduce from a clean session; exact URLs/params present
- [ ] CVSS vectors present and consistent with narrative
- [ ] Evidence index matches files in `evidence/` and hashes verified
- [ ] No secrets/PII in report text or screenshots
- [ ] Remediation is specific and actionable
- [ ] Executive summary understandable by a non-technical executive
- [ ] Scope/date/limitations match `scope.md`
- [ ] Rejected/needs-info candidates excluded (count may appear in limitations)
