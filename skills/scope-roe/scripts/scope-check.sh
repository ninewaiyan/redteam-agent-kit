#!/usr/bin/env bash
# Check a target against the "## In-scope targets" section of scope.md.
# Usage: scope-check.sh <engagement-dir> <target-or-url>
# Exit: 0 = IN_SCOPE, 1 = OUT_OF_SCOPE, 2 = scope/parse error
set -euo pipefail

DIR="${1:?usage: scope-check.sh <engagement-dir> <target-or-url>}"
TARGET="${2:?usage: scope-check.sh <engagement-dir> <target-or-url>}"
SCOPE="$DIR/scope.md"

if [ ! -f "$SCOPE" ]; then
  echo "NO_SCOPE_FILE: $SCOPE"
  exit 2
fi

python3 - "$SCOPE" "$TARGET" <<'PY'
import sys, re, ipaddress, fnmatch
from urllib.parse import urlparse

scope_path, target = sys.argv[1], sys.argv[2]
text = open(scope_path, encoding="utf-8", errors="replace").read()
m = re.search(r"##\s*In-scope targets(.*?)(?:\n##\s|\Z)", text, re.S | re.I)
if not m:
    print("NO_INSCOPE_SECTION")
    sys.exit(2)

entries = []
for line in m.group(1).splitlines():
    line = line.strip()
    if not line or line.startswith("<!--") or line.startswith("#"):
        continue
    line = re.sub(r"^[-*]\s+", "", line).strip()
    if not line:
        continue
    token = line.split()[0].strip("`,")
    entries.append(token)

raw = target.strip()
if "://" in raw:
    host = urlparse(raw).hostname or raw
else:
    host = raw.split("/")[0].split(":")[0]

try:
    ip = ipaddress.ip_address(host)
except ValueError:
    ip = None

def match(entry):
    if ip is not None:
        try:
            net = ipaddress.ip_network(entry, strict=False)
            if ip.version == net.version and ip in net:
                return True
        except ValueError:
            pass
    e = entry.lower()
    h = host.lower()
    if ip is None:
        if e.startswith("*."):
            e = e[2:]
        if h == e or h.endswith("." + e):
            return True
        if fnmatch.fnmatch(h, entry.lower()):
            return True
    return False

matched = [e for e in entries if match(e)]
if matched:
    print(f"IN_SCOPE {host} -> {matched[0]}")
    sys.exit(0)

print(f"OUT_OF_SCOPE {host} (not in scope.md allowlist)")
sys.exit(1)
PY
