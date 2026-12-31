// Evidence file querying + extraction (token-efficient access to big scan outputs).
import fs from "fs";
import path from "path";

function truncate(s, n = 400) {
  const str = String(s ?? "");
  return str.length > n ? str.slice(0, n) + "…" : str;
}

/**
 * Resolve an evidence file path, restricted to the engagement directory or cwd.
 * Accepts absolute path, workspace-relative path, or filename relative to
 * <engagement>/evidence/ops.
 */
export function resolveEvidenceFile(file, engagementDir) {
  if (!file) throw new Error("file is required");
  const allowedRoots = [];
  if (engagementDir) allowedRoots.push(path.resolve(engagementDir));
  allowedRoots.push(path.resolve(process.cwd()));

  const candidates = [];
  if (path.isAbsolute(file)) {
    candidates.push(file);
  } else {
    candidates.push(path.resolve(process.cwd(), file));
    if (engagementDir) {
      candidates.push(path.resolve(engagementDir, file));
      candidates.push(path.resolve(engagementDir, "evidence", file));
      candidates.push(path.resolve(engagementDir, "evidence", "ops", file));
    }
  }

  for (const c of candidates) {
    try {
      if (!fs.existsSync(c) || !fs.statSync(c).isFile()) continue;
      const real = fs.realpathSync(c);
      const ok = allowedRoots.some((root) => {
        try {
          const r = fs.realpathSync(root);
          return real === r || real.startsWith(r + path.sep);
        } catch {
          return false;
        }
      });
      if (ok) return real;
    } catch {
      /* keep looking */
    }
  }
  throw new Error(
    `evidence file not found or outside engagement/workspace: ${file} (searched relative to ${engagementDir || process.cwd()})`
  );
}

const EXTRACTORS = {
  ports(text) {
    const out = [];
    const re = /\b(\d{1,5})\/(tcp|udp)\s+open\s+([^\s]+)/gi;
    let m;
    while ((m = re.exec(text))) out.push(`${m[1]}/${m[2]} ${m[3]}`);
    return out;
  },
  urls(text) {
    const out = [];
    const re = /https?:\/\/[^\s"'<>\\]+/g;
    let m;
    while ((m = re.exec(text))) {
      out.push(m[0].replace(/[),.;:'"]+$/, ""));
    }
    return out;
  },
  hosts(text) {
    const out = [];
    const ipRe = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
    const domRe = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi;
    let m;
    while ((m = ipRe.exec(text))) out.push(m[0]);
    while ((m = domRe.exec(text))) out.push(m[0].toLowerCase());
    return out;
  },
  findings(text) {
    const out = [];
    for (const raw of text.split(/\r?\n/)) {
      const l = raw.trim();
      if (!l) continue;
      if (/(?:\[(?:critical|high|medium|low|info|vuln)\]|CVE-\d{4}-\d{4,}|vulnerab|injection|\bxss\b|\bssrf\b|\brce\b|exposed|misconfig|\bPOC\b|\[V\]|\[plus\])/i.test(l)) {
        out.push(truncate(l, 300));
      }
    }
    return out;
  },
  emails(text) {
    const out = [];
    const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
    let m;
    while ((m = re.exec(text))) out.push(m[0]);
    return out;
  },
};

function uniqCap(arr, max) {
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const k = item.toLowerCase?.() ?? String(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

export function queryEvidence({
  file,
  mode = "stats",
  pattern,
  kind = "all",
  max = 50,
  context = 0,
  caseSensitive = false,
  engagementDir,
}) {
  let resolved;
  try {
    resolved = resolveEvidenceFile(file, engagementDir);
  } catch (e) {
    return { success: false, error: String(e.message || e) };
  }

  const text = fs.readFileSync(resolved, "utf8");
  const lines = text.split(/\r?\n/);
  const stats = {
    bytes: Buffer.byteLength(text),
    chars: text.length,
    lines: lines.length,
    nonEmptyLines: lines.filter((l) => l.trim() !== "").length,
  };
  const base = { success: true, file: resolved, mode, stats };

  if (mode === "stats") {
    return {
      ...base,
      firstLine: truncate(lines.find((l) => l.trim()) || "", 200),
      lastLine: truncate([...lines].reverse().find((l) => l.trim()) || "", 200),
    };
  }

  if (mode === "head" || mode === "tail") {
    const n = Math.max(1, Math.min(500, Number(max) || 30));
    const slice = mode === "head" ? lines.slice(0, n) : lines.slice(-n);
    return {
      ...base,
      lines: slice.map((l) => truncate(l, 500)),
      truncated: lines.length > n,
    };
  }

  if (mode === "grep") {
    if (!pattern) return { ...base, success: false, error: "grep mode requires 'pattern'" };
    let re;
    try {
      re = new RegExp(pattern, caseSensitive ? "g" : "gi");
    } catch (e) {
      return { ...base, success: false, error: `invalid regex: ${String(e.message || e)}` };
    }
    const hitIdx = [];
    for (let i = 0; i < lines.length; i++) {
      re.lastIndex = 0;
      if (re.test(lines[i])) hitIdx.push(i);
    }
    const cap = Math.max(1, Math.min(500, Number(max) || 50));
    const ctx = Math.max(0, Math.min(5, Number(context) || 0));
    const want = new Map();
    for (const i of hitIdx.slice(0, cap)) {
      for (let j = Math.max(0, i - ctx); j <= Math.min(lines.length - 1, i + ctx); j++) {
        want.set(j, true);
      }
    }
    const out = [...want.keys()]
      .sort((a, b) => a - b)
      .map((i) => `${i + 1}: ${truncate(lines[i], 400)}`);
    return {
      ...base,
      totalMatches: hitIdx.length,
      returnedMatches: Math.min(hitIdx.length, cap),
      matches: out,
      truncated: hitIdx.length > cap,
    };
  }

  if (mode === "extract") {
    const cap = Math.max(1, Math.min(500, Number(max) || 50));
    if (kind === "all") {
      const results = {};
      for (const [k, fn] of Object.entries(EXTRACTORS)) {
        const found = uniqCap(fn(text), cap);
        results[k] = { items: found, count: found.length, truncated: found.length >= cap };
      }
      return { ...base, kind, results };
    }
    const fn = EXTRACTORS[kind];
    if (!fn) {
      return {
        ...base,
        success: false,
        error: `unknown kind '${kind}' (allowed: all, ${Object.keys(EXTRACTORS).join(", ")})`,
      };
    }
    const found = uniqCap(fn(text), cap);
    return { ...base, kind, items: found, count: found.length, truncated: found.length >= cap };
  }

  return {
    ...base,
    success: false,
    error: "unknown mode (allowed: stats, head, tail, grep, extract)",
  };
}
