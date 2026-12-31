#!/usr/bin/env bash
# Initialize a new engagement workspace with scope/RoE and ledger templates.
# Usage: init-engagement.sh <client-slug> [engagement-root]
set -euo pipefail

ROOT="${2:-${REDTEAM_ENGAGEMENTS_DIR:-$PWD/engagements}}"
SLUG="${1:?usage: init-engagement.sh <client-slug> [engagement-root]}"
DIR="$ROOT/$SLUG"

mkdir -p "$DIR"/{evidence,reports,artifacts,evidence/recon,evidence/web,evidence/api,evidence/ad,evidence/pivot}

if [ ! -f "$DIR/scope.md" ]; then
cat > "$DIR/scope.md" <<'EOF'
# Scope & Rules of Engagement (fill this before testing)

## Authorization
- Engagement / contract ref:
- Authorized by (name, role):
- Emergency contact:
- Testing window (local time):
- Timezone:

## In-scope targets
<!-- One per line: domain, URL, IP, or CIDR. Example: app.example.com / 10.10.10.0/24 / *.example.com -->
- 

## Out of scope
- 

## Constraints
- Rate limit / max req/s:
- Thread cap:
- Prohibited actions (DoS, destructive writes, persistence, social engineering, ...):
- Account lockout threshold (AD):
- Data handling / retention:

## Stop conditions
- Redirect or host outside allowlist
- Service outage or degraded performance
- PII / third-party sensitive data encountered
- Scope ambiguity or missing authorization
EOF
fi

if [ ! -f "$DIR/state.md" ]; then
cat > "$DIR/state.md" <<'EOF'
# Engagement State

_Last updated:_

## Current objective
-

## Next steps
1.

## Open questions / blockers
-
EOF
fi

if [ ! -f "$DIR/findings.md" ]; then
cat > "$DIR/findings.md" <<'EOF'
# Findings Ledger

Status values: candidate | verified | rejected | needs-info

| ID | Title | Severity | Target | Status | Evidence | MITRE |
|----|-------|----------|--------|--------|----------|-------|
EOF
fi

if [ ! -f "$DIR/log.md" ]; then
cat > "$DIR/log.md" <<'EOF'
# Action Log

| Time (local) | Agent | Action / Command | Target | Result | Evidence |
|---|---|---|---|---|---|
EOF
fi

if [ ! -f "$DIR/creds.md" ]; then
cat > "$DIR/creds.md" <<'EOF'
# Credential / Access Inventory

> Record references/redacted values only; store raw secrets in an encrypted vault.

| Ref | Principal | Type (password/hash/token/key) | Source | Privilege | Validated | Notes |
|-----|-----------|-------------------------------|--------|-----------|-----------|-------|
EOF
fi

if [ ! -f "$DIR/attack-graph.md" ]; then
cat > "$DIR/attack-graph.md" <<'EOF'
# Attack Graph

```mermaid
flowchart LR
  Internet --> Target
```
EOF
fi

echo "$DIR"
