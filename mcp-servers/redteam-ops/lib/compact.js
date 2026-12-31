// Token-saving helpers: compact parsed results, text stats, small tails.
export function compactValue(v, opts = {}) {
  const { maxArray = 40, maxString = 600, maxDepth = 6 } = opts;
  let trimmed = false;

  function walk(x, depth) {
    if (x === null || x === undefined) return x;
    if (typeof x === "string") {
      if (x.length > maxString) {
        trimmed = true;
        return x.slice(0, maxString) + "…";
      }
      return x;
    }
    if (typeof x !== "object") return x;
    if (depth >= maxDepth) {
      trimmed = true;
      return "[max depth]";
    }
    if (Array.isArray(x)) {
      const arr = x.slice(0, maxArray).map((i) => walk(i, depth + 1));
      if (x.length > maxArray) {
        trimmed = true;
        arr.push(`… (+${x.length - maxArray} more)`);
      }
      return arr;
    }
    const out = {};
    for (const [k, v] of Object.entries(x)) out[k] = walk(v, depth + 1);
    return out;
  }

  return { value: walk(v, 0), trimmed };
}

export function countLines(s) {
  if (!s) return 0;
  return String(s).split(/\r?\n/).length;
}

export function textStats(s) {
  const str = String(s || "");
  return {
    bytes: Buffer.byteLength(str),
    chars: str.length,
    lines: countLines(str),
  };
}

/** Last N non-empty-ish lines, capped to maxChars. */
export function tailText(text, n = 8, maxChars = 800) {
  const str = String(text || "");
  if (!str) return "";
  const lines = str.split(/\r?\n/).filter((l) => l.trim() !== "");
  let out = lines.slice(-n).join("\n");
  if (out.length > maxChars) out = "…" + out.slice(-maxChars);
  return out;
}

export function headText(text, n = 8, maxChars = 800) {
  const str = String(text || "");
  if (!str) return "";
  const lines = str.split(/\r?\n/).filter((l) => l.trim() !== "");
  let out = lines.slice(0, n).join("\n");
  if (out.length > maxChars) out = out.slice(0, maxChars) + "…";
  return out;
}
