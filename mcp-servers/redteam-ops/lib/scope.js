// Scope & engagement resolution for redteam-ops MCP.
// Mirrors skills/scope-roe/scripts/scope-check.sh, extended with URL/CIDR support.
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";

export function expandHome(p) {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function engagementRoots() {
  const roots = [];
  if (process.env.REDTEAM_ENGAGEMENTS_DIR) {
    roots.push(path.resolve(expandHome(process.env.REDTEAM_ENGAGEMENTS_DIR)));
  }
  // search ./engagements and up to 4 parent directories
  let cur = path.resolve(process.cwd());
  for (let i = 0; i < 5; i++) {
    const cand = path.join(cur, "engagements");
    if (!roots.includes(cand)) roots.push(cand);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return roots;
}

/**
 * Resolve the engagement directory.
 * Order: explicit arg (path or slug) -> REDTEAM_ENGAGEMENT_DIR -> newest scope.md under roots.
 */
export function resolveEngagement(explicit) {
  const isEngDir = (d) => d && fs.existsSync(path.join(d, "scope.md"));

  if (explicit) {
    const p = path.resolve(expandHome(String(explicit)));
    if (isEngDir(p)) return p;
    for (const root of engagementRoots()) {
      const cand = path.join(root, String(explicit));
      if (isEngDir(cand)) return cand;
    }
  }

  if (process.env.REDTEAM_ENGAGEMENT_DIR) {
    const p = path.resolve(expandHome(process.env.REDTEAM_ENGAGEMENT_DIR));
    if (isEngDir(p)) return p;
  }

  let best = null;
  let bestMtime = -1;
  for (const root of engagementRoots()) {
    let entries = [];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const dir = path.join(root, ent.name);
      const scopePath = path.join(dir, "scope.md");
      try {
        const st = fs.statSync(scopePath);
        if (st.isFile() && st.mtimeMs > bestMtime) {
          best = dir;
          bestMtime = st.mtimeMs;
        }
      } catch {
        /* no scope.md */
      }
    }
  }
  return best;
}

export function extractHost(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.includes("://")) {
    try {
      return new URL(s).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    } catch {
      /* fall through */
    }
  }
  s = s.split("/")[0];
  if (s.startsWith("[")) {
    const end = s.indexOf("]");
    if (end > 0) return s.slice(1, end).toLowerCase();
  }
  // host:port (single colon only; bare IPv6 has multiple)
  const firstColon = s.indexOf(":");
  const lastColon = s.lastIndexOf(":");
  if (firstColon !== -1 && firstColon === lastColon) s = s.slice(0, firstColon);
  return s.toLowerCase();
}

export function parseInScope(scopePath) {
  let text;
  try {
    text = fs.readFileSync(scopePath, "utf8");
  } catch {
    return null;
  }
  const m = text.match(/##\s*In-scope targets([\s\S]*?)(?:\n##\s|$)/i);
  if (!m) return null;
  const entries = [];
  for (const rawLine of m[1].split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("<!--") || line.startsWith("#")) continue;
    line = line.replace(/^[-*]\s+/, "").trim();
    if (!line || line === "" || line.startsWith("<!--")) continue;
    const token = line.split(/\s+/)[0].replace(/[`,]/g, "");
    if (token && !token.startsWith("<!--")) entries.push(token);
  }
  return entries;
}

function ipv4ToInt(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function matchCidrV4(ip, cidr) {
  const [netStr, bitsStr] = cidr.split("/");
  const ipInt = ipv4ToInt(ip);
  const netInt = ipv4ToInt(netStr);
  if (ipInt === null || netInt === null) return false;
  const bits = Number(bitsStr);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

function wildcardToRe(pat) {
  const esc = pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${esc}$`, "i");
}

function matchEntry(entry, host) {
  const e = String(entry).trim();
  if (!e) return false;
  const hostIsIp = net.isIP(host) !== 0;

  // CIDR form only: e.g. 10.0.0.0/24 (no scheme, single slash)
  const isCidr = /^[0-9a-fA-F:.]+\/\d+$/.test(e);
  if (isCidr) {
    if (!hostIsIp) return false;
    const netPart = e.split("/")[0];
    if (net.isIP(host) === 4 && net.isIP(netPart) === 4) return matchCidrV4(host, e);
    // IPv6 CIDR not supported in v1 (exact IPv6 entries still work below)
    return false;
  }

  let eh = e.includes("://") ? extractHost(e) : e.replace(/^\[|\]$/g, "");
  eh = eh.split("/")[0];
  // strip :port for hostnames / v4 (keep bare IPv6)
  const colons = (eh.match(/:/g) || []).length;
  if (colons === 1) eh = eh.split(":")[0];
  eh = eh.toLowerCase();
  if (!eh) return false;

  if (hostIsIp) return eh === host;

  if (eh.startsWith("*.")) eh = eh.slice(2);
  if (host === eh || host.endsWith("." + eh)) return true;
  if (eh.includes("*") || eh.includes("?")) return wildcardToRe(eh).test(host);
  return false;
}

/**
 * Check a single target against scope entries.
 * Returns { allowed, host, matched, reason }.
 */
export function checkScope(target, engagementDir) {
  if (!engagementDir) {
    return {
      allowed: false,
      noScope: true,
      host: extractHost(target),
      matched: null,
      reason: "NO_SCOPE: no engagement scope.md found (set REDTEAM_ENGAGEMENT_DIR or create engagements/<name>/scope.md)",
    };
  }
  const scopePath = path.join(engagementDir, "scope.md");
  const entries = parseInScope(scopePath);
  const host = extractHost(target);
  if (entries === null) {
    return { allowed: false, noScope: true, host, matched: null, reason: "NO_INSCOPE_SECTION in scope.md" };
  }
  if (!entries.length) {
    return { allowed: false, host, matched: null, reason: "scope.md In-scope targets is empty" };
  }
  if (!host) {
    return { allowed: false, host, matched: null, reason: "could not extract host from target" };
  }
  const matched = entries.find((e) => matchEntry(e, host));
  if (matched) {
    return { allowed: true, host, matched, reason: `IN_SCOPE ${host} -> ${matched}`, scopeFile: scopePath };
  }
  return {
    allowed: false,
    host,
    matched: null,
    reason: `OUT_OF_SCOPE ${host} (not in ${scopePath})`,
    scopeFile: scopePath,
  };
}

export function checkScopeEntries(targets, engagementDir) {
  const results = [];
  for (const t of targets) results.push(checkScope(t, engagementDir));
  const denied = results.filter((r) => !r.allowed);
  return { allowed: denied.length === 0, results, denied };
}
