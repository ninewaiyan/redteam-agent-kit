// Tool registry for redteam-ops MCP.
// Every tool builds an argv array (never a shell string) and has a parser
// that turns raw output into a compact, model-friendly summary.
import os from "os";
import path from "path";

const HOME = process.env.HOME || os.homedir();
export const SECLISTS =
  process.env.REDTEAM_SECLISTS_DIR || path.join(HOME, ".local", "share", "seclists");

export const WORDLISTS = {
  common: `${SECLISTS}/Discovery/Web-Content/common.txt`,
  api: `${SECLISTS}/Discovery/Web-Content/api/api-endpoints.txt`,
  admin: `${SECLISTS}/Discovery/Web-Content/admin-panels.txt`,
  backup: `${SECLISTS}/Discovery/Web-Content/Common-DB-Backups.txt`,
  "raft-small": `${SECLISTS}/Discovery/Web-Content/raft-small-words.txt`,
  "raft-medium": `${SECLISTS}/Discovery/Web-Content/raft-medium-words.txt`,
  "raft-large": `${SECLISTS}/Discovery/Web-Content/raft-large-words.txt`,
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
const clampInt = (v, def, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
};
const bool = (v, def = false) => (v === undefined ? def : v === true || v === "true" || v === 1);
const str = (v, def = "") => (v === undefined || v === null ? def : String(v));

function cleanTarget(v) {
  const s = str(v).trim();
  if (!s) throw new Error("empty target");
  if (s.startsWith("-")) throw new Error(`invalid target (must not start with '-'): ${s}`);
  if (/[\r\n\0]/.test(s)) throw new Error("invalid target (control characters)");
  return s;
}
function cleanVal(v) {
  const s = str(v);
  if (/\0/.test(s)) throw new Error("invalid value (NUL)");
  return s;
}
function stripAnsi(s) {
  return String(s || "").replace(/\x1b\[[0-9;]*m/g, "");
}
function lines(s) {
  return String(s || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}
function parseJsonLines(s) {
  const out = [];
  for (const l of lines(s)) {
    if (!l.startsWith("{")) continue;
    try {
      out.push(JSON.parse(l));
    } catch {
      /* ignore non-json line */
    }
  }
  return out;
}
const uniq = (arr) => [...new Set(arr)];

const SEVERITIES = ["info", "low", "medium", "high", "critical"];

function wordlistArgs(name) {
  const key = str(name, "common");
  const wl = WORDLISTS[key];
  if (!wl) throw new Error(`unknown wordlist '${key}' (allowed: ${Object.keys(WORDLISTS).join(", ")})`);
  return wl;
}

// ---------------------------------------------------------------------------
// tool specs
// ---------------------------------------------------------------------------
export const TOOL_SPECS = {
  nmap: {
    category: "network",
    risk: "medium",
    description: "Port/service scanner (nmap). Presets: quick, full, udp, stealth, version, vuln.",
    targetFields: ["target"],
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Target IP, hostname or CIDR" },
        scanType: { type: "string", enum: ["quick", "full", "udp", "stealth", "version", "vuln"], default: "quick" },
        ports: { type: "string", description: "Port list/ranges e.g. '22,80,443' or '1-1000'" },
        scripts: { type: "string", description: "NSE script name/category e.g. 'vuln' or 'http-title'" },
        serviceDetection: { type: "boolean", default: false },
        osDetection: { type: "boolean", default: false },
        timeout: { type: "number", default: 300, description: "Timeout seconds (1-7200)" },
      },
      required: ["target"],
    },
    buildArgs(p) {
      const presets = {
        quick: ["-T4", "-F"],
        full: ["-T4", "-p-"],
        udp: ["-sU", "-T4"],
        stealth: ["-sS", "-T2"],
        version: ["-sV", "-T4"],
        vuln: ["-sV", "--script", "vuln", "-T4"],
      };
      const scanType = presets[p.scanType] ? p.scanType : "quick";
      const args = [...presets[scanType], cleanTarget(p.target)];
      if (p.ports) args.push("-p", cleanVal(p.ports));
      if (p.scripts) args.push("--script", cleanVal(p.scripts));
      if (bool(p.serviceDetection) && scanType !== "version" && !args.includes("-sV")) args.push("-sV");
      if (bool(p.osDetection)) args.push("-O");
      return args;
    },
    parse(stdout) {
      const openPorts = [];
      for (const l of lines(stdout)) {
        const m = l.match(/^(\d+)\/(tcp|udp)\s+open\s+(\S+)\s*(.*)$/i);
        if (m) openPorts.push({ port: Number(m[1]), protocol: m[2], service: m[3], version: m[4].trim() });
      }
      return { openPorts, count: openPorts.length };
    },
  },

  nuclei: {
    category: "web",
    risk: "medium",
    description: "Nuclei vulnerability scanner (template-based). Returns parsed findings (severity/template/host).",
    targetFields: ["target"],
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "URL or host to scan" },
        severity: { type: "string", enum: SEVERITIES, default: "medium", description: "Minimum severity (includes higher)" },
        tags: { type: "string", description: "Comma-separated template tags" },
        templates: { type: "string", description: "Template path/id" },
        rateLimit: { type: "number", default: 100, description: "Requests per second (1-1000)" },
        timeout: { type: "number", default: 180, description: "Timeout seconds" },
      },
      required: ["target"],
    },
    buildArgs(p) {
      const sev = str(p.severity, "medium");
      const idx = SEVERITIES.includes(sev) ? SEVERITIES.indexOf(sev) : 2;
      const args = [
        "-u", cleanTarget(p.target),
        "-silent", "-jsonl",
        "-severity", SEVERITIES.slice(idx).join(","),
        "-rl", String(clampInt(p.rateLimit, 100, 1, 1000)),
      ];
      if (p.tags) args.push("-tags", cleanVal(p.tags));
      if (p.templates) args.push("-t", cleanVal(p.templates));
      return args;
    },
    parse(stdout) {
      const arr = [];
      for (const o of parseJsonLines(stdout)) {
        arr.push({
          template: o["template-id"] || o.templateID || o.template || "",
          name: o.info?.name || "",
          severity: o.info?.severity || "",
          host: o.host || o["matched-at"] || "",
          matchedAt: o["matched-at"] || "",
        });
      }
      const severities = {};
      for (const f of arr) severities[f.severity || "unknown"] = (severities[f.severity || "unknown"] || 0) + 1;
      return { findings: arr.slice(0, 300), count: arr.length, severities };
    },
  },

  subfinder: {
    category: "recon",
    risk: "low",
    description: "Passive subdomain enumeration (subfinder).",
    targetFields: ["domain"],
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Root domain e.g. example.com" },
        silent: { type: "boolean", default: true },
        recursive: { type: "boolean", default: false },
        timeout: { type: "number", default: 90 },
      },
      required: ["domain"],
    },
    buildArgs(p) {
      const args = ["-d", cleanTarget(p.domain)];
      if (bool(p.silent, true)) args.push("-silent");
      if (bool(p.recursive)) args.push("-recursive");
      return args;
    },
    parse(stdout) {
      const subs = uniq(lines(stdout).filter((l) => /^[a-zA-Z0-9_.*-]+$/.test(l)));
      return { subdomains: subs.slice(0, 1000), count: subs.length };
    },
  },

  httpx: {
    category: "web",
    risk: "low",
    description: "HTTP probing / tech detection (httpx). Targets via stdin.",
    targetFields: ["targets"],
    inputSchema: {
      type: "object",
      properties: {
        targets: { type: "string", description: "Comma/newline-separated hosts/URLs" },
        statusCode: { type: "boolean", default: true },
        title: { type: "boolean", default: true },
        techDetect: { type: "boolean", default: true },
        webServer: { type: "boolean", default: false },
        followRedirects: { type: "boolean", default: true },
        timeout: { type: "number", default: 90 },
      },
      required: ["targets"],
    },
    buildArgs(p) {
      const targets = String(p.targets || "")
        .split(/[\n,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map(cleanTarget);
      if (!targets.length) throw new Error("no targets provided");
      const args = ["-silent", "-json"];
      if (bool(p.statusCode, true)) args.push("-status-code");
      if (bool(p.title, true)) args.push("-title");
      if (bool(p.techDetect, true)) args.push("-tech-detect");
      if (bool(p.webServer)) args.push("-web-server");
      if (bool(p.followRedirects, true)) args.push("-follow-redirects");
      return { args, stdin: targets.join("\n") + "\n" };
    },
    parse(stdout) {
      const hosts = [];
      for (const o of parseJsonLines(stdout)) {
        hosts.push({
          url: o.url || o.input || "",
          status: o.status_code ?? null,
          title: o.title || "",
          tech: o.tech || [],
          webserver: o.webserver || "",
        });
      }
      return { hosts: hosts.slice(0, 500), count: hosts.length };
    },
  },

  katana: {
    category: "web",
    risk: "low",
    description: "Web crawler / URL discovery (katana).",
    targetFields: ["url"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Start URL" },
        depth: { type: "number", default: 3 },
        jsAnalysis: { type: "boolean", default: false },
        formExtraction: { type: "boolean", default: false },
        scope: { type: "string", description: "Regex scope filter (-fs)" },
        timeout: { type: "number", default: 150 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      const args = ["-u", cleanTarget(p.url), "-silent", "-jsonl", "-d", String(clampInt(p.depth, 3, 1, 10))];
      if (bool(p.jsAnalysis)) args.push("-jc");
      if (bool(p.formExtraction)) args.push("-fx");
      if (p.scope) args.push("-fs", cleanVal(p.scope));
      return args;
    },
    parse(stdout) {
      const urls = [];
      for (const o of parseJsonLines(stdout)) {
        const u = o.request?.endpoint || o.request?.url || o.endpoint || o.url || "";
        if (u) urls.push(u);
      }
      const u = uniq(urls);
      return { urls: u.slice(0, 1000), count: u.length };
    },
  },

  ffuf: {
    category: "web",
    risk: "medium",
    description: "Fast web fuzzer for content discovery (ffuf). URL must contain FUZZ.",
    targetFields: ["url"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL containing FUZZ e.g. https://target/FUZZ" },
        wordlist: { type: "string", enum: Object.keys(WORDLISTS), default: "common" },
        matchCodes: { type: "string", default: "200,204,301,302,307,401,403" },
        filterSize: { type: "string", description: "Filter responses by size" },
        threads: { type: "number", default: 40 },
        maxTime: { type: "number", default: 300 },
        timeout: { type: "number", default: 360 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      const args = [
        "-u", cleanTarget(p.url),
        "-w", wordlistArgs(p.wordlist),
        "-s",
        "-mc", cleanVal(p.matchCodes || "200,204,301,302,307,401,403"),
        "-t", String(clampInt(p.threads, 40, 1, 200)),
        "-maxtime", String(clampInt(p.maxTime, 300, 1, 3600)),
      ];
      if (p.filterSize) args.push("-fs", cleanVal(p.filterSize));
      return args;
    },
    parse(stdout) {
      const results = [];
      for (const l of lines(stdout)) {
        const m = l.match(/^(\S+)\s+\[Status:\s*(\d+),\s*Size:\s*(\d+)/);
        if (m) results.push({ path: m[1], status: Number(m[2]), size: Number(m[3]) });
        else if (l.includes(":: ") || l.includes("Status:")) results.push({ raw: l });
      }
      return { results: results.slice(0, 300), count: results.length };
    },
  },

  gobuster: {
    category: "web",
    risk: "medium",
    description: "Directory/file brute-force (gobuster dir). Fallback to ffuf.",
    targetFields: ["url"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Base URL" },
        wordlist: { type: "string", enum: Object.keys(WORDLISTS), default: "common" },
        extensions: { type: "string", description: "Extensions e.g. php,html,js" },
        threads: { type: "number", default: 20 },
        timeout: { type: "number", default: 300 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      const args = [
        "dir", "-u", cleanTarget(p.url),
        "-w", wordlistArgs(p.wordlist),
        "-t", String(clampInt(p.threads, 20, 1, 200)),
        "-q", "--no-error",
      ];
      if (p.extensions) args.push("-x", cleanVal(p.extensions));
      return args;
    },
    parse(stdout) {
      const results = [];
      for (const l of lines(stdout)) {
        const m = l.match(/^(https?:\/\/\S+|\/\S*)\s+\(Status:\s*(\d+)\)\s+\[Size:\s*(\d+)\]/);
        if (m) results.push({ path: m[1], status: Number(m[2]), size: Number(m[3]) });
      }
      return { results: results.slice(0, 300), count: results.length };
    },
  },

  sqlmap: {
    category: "web",
    risk: "high",
    description: "Automated SQL injection detection/exploitation (sqlmap). Use only on authorized targets; prefer low risk/level.",
    targetFields: ["url"],
    sensitiveFields: ["cookie"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target URL (with parameters)" },
        data: { type: "string", description: "POST body" },
        cookie: { type: "string", description: "Cookie header value" },
        level: { type: "number", default: 1 },
        risk: { type: "number", default: 1 },
        dbs: { type: "boolean", default: false },
        tables: { type: "boolean", default: false },
        dump: { type: "boolean", default: false },
        batch: { type: "boolean", default: true },
        timeout: { type: "number", default: 400 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      const args = ["-u", cleanTarget(p.url), "--random-agent"];
      if (p.data) args.push("--data", cleanVal(p.data));
      if (p.cookie) args.push("--cookie", cleanVal(p.cookie));
      args.push("--level", String(clampInt(p.level, 1, 1, 5)));
      args.push("--risk", String(clampInt(p.risk, 1, 1, 3)));
      if (bool(p.dbs)) args.push("--dbs");
      if (bool(p.tables)) args.push("--tables");
      if (bool(p.dump)) args.push("--dump");
      if (bool(p.batch, true)) args.push("--batch");
      return args;
    },
    parse(stdout) {
      const text = stripAnsi(stdout);
      const findings = [];
      for (const l of lines(text)) {
        if (/parameter:|Type:|Title:|Payload:|is vulnerable|sqlmap identified/i.test(l)) findings.push(l);
      }
      const vulnerable = /sqlmap identified the following injection|parameter .*is vulnerable/i.test(text);
      return { vulnerable, findings: findings.slice(0, 100), findingCount: findings.length };
    },
  },

  whatweb: {
    category: "web",
    risk: "low",
    description: "Web technology fingerprinting (whatweb).",
    targetFields: ["url"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        aggression: { type: "number", default: 3, description: "1-4 (3 is aggressive)" },
        timeout: { type: "number", default: 60 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      return [
        cleanTarget(p.url),
        "-a", String(clampInt(p.aggression, 3, 1, 4)),
        "--color=never",
        "--no-errors",
      ];
    },
    parse(stdout) {
      const l = lines(stripAnsi(stdout));
      return { banner: l.slice(0, 20) };
    },
  },

  nikto: {
    category: "web",
    risk: "medium",
    description: "Web server vulnerability scanner (nikto).",
    targetFields: ["url"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        timeout: { type: "number", default: 300 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      return ["-h", cleanTarget(p.url), "-nointeractive"];
    },
    parse(stdout) {
      const findings = [];
      for (const l of lines(stripAnsi(stdout))) {
        if (/^\+\s/.test(l) && !/Target IP|Target Hostname|Target Port|Start Time|End Time|Server:|^\+\s+The anti-CSRF/i.test(l)) {
          findings.push(l.replace(/^\+\s*/, ""));
        }
      }
      return { findings: findings.slice(0, 100), count: findings.length };
    },
  },

  dalfox: {
    category: "web",
    risk: "medium",
    description: "XSS scanner (dalfox).",
    targetFields: ["url"],
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        timeout: { type: "number", default: 240 },
      },
      required: ["url"],
    },
    buildArgs(p) {
      return [cleanTarget(p.url), "--no-color"];
    },
    parse(stdout) {
      const findings = lines(stripAnsi(stdout)).filter((l) => /POC|\[V\]|Found|vulnerable/i.test(l));
      return { findings: findings.slice(0, 100), count: findings.length };
    },
  },

  gau: {
    category: "recon",
    risk: "low",
    description: "Fetch known URLs from archives (gau).",
    targetFields: ["domain"],
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string" },
        timeout: { type: "number", default: 120 },
      },
      required: ["domain"],
    },
    buildArgs(p) {
      return [cleanTarget(p.domain)];
    },
    parse(stdout) {
      const urls = uniq(lines(stdout).filter((l) => /^https?:\/\//i.test(l)));
      return { urls: urls.slice(0, 1000), count: urls.length };
    },
  },

  waybackurls: {
    category: "recon",
    risk: "low",
    description: "Wayback Machine URL discovery (waybackurls).",
    targetFields: ["domain"],
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string" },
        timeout: { type: "number", default: 120 },
      },
      required: ["domain"],
    },
    buildArgs(p) {
      return [cleanTarget(p.domain)];
    },
    parse(stdout) {
      const urls = uniq(lines(stdout).filter((l) => /^https?:\/\//i.test(l)));
      return { urls: urls.slice(0, 1000), count: urls.length };
    },
  },

  naabu: {
    category: "network",
    risk: "medium",
    description: "Fast port scanner (naabu).",
    targetFields: ["target"],
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string" },
        topPorts: { type: "number", default: 100, description: "Top N ports (or 0 for full)" },
        rate: { type: "number", default: 1000 },
        timeout: { type: "number", default: 180 },
      },
      required: ["target"],
    },
    buildArgs(p) {
      const args = ["-host", cleanTarget(p.target), "-silent"];
      const top = clampInt(p.topPorts, 100, 0, 65535);
      if (top > 0) args.push("-top-ports", String(top));
      args.push("-rate", String(clampInt(p.rate, 1000, 1, 10000)));
      return args;
    },
    parse(stdout) {
      const ports = lines(stdout).filter((l) => /:\d+$/.test(l));
      return { ports: ports.slice(0, 500), count: ports.length };
    },
  },

  dnsx: {
    category: "recon",
    risk: "low",
    description: "DNS toolkit: resolve / probe subdomains (dnsx).",
    targetFields: ["domain"],
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain or comma/newline separated host list" },
        timeout: { type: "number", default: 120 },
      },
      required: ["domain"],
    },
    buildArgs(p) {
      const hosts = String(p.domain || "")
        .split(/[\n,]+/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map(cleanTarget);
      if (!hosts.length) throw new Error("no domain/hosts provided");
      return { args: ["-silent", "-resp"], stdin: hosts.join("\n") + "\n" };
    },
    parse(stdout) {
      const records = lines(stdout);
      return { records: records.slice(0, 500), count: records.length };
    },
  },

  nxc: {
    category: "ad",
    risk: "high",
    description: "NetExec (nxc) network service enumeration/execution (SMB/WinRM/LDAP/SSH/...).",
    targetFields: ["target"],
    sensitiveFields: ["password", "hash"],
    inputSchema: {
      type: "object",
      properties: {
        protocol: { type: "string", enum: ["smb", "winrm", "ssh", "ldap", "mssql", "rdp", "ftp", "vnc"], default: "smb" },
        target: { type: "string", description: "IP, host or CIDR" },
        username: { type: "string" },
        password: { type: "string" },
        hash: { type: "string", description: "NTLM hash (use instead of password)" },
        shares: { type: "boolean", default: false },
        users: { type: "boolean", default: false },
        groups: { type: "boolean", default: false },
        command: { type: "string", description: "Command to execute (-x)" },
        timeout: { type: "number", default: 180 },
      },
      required: ["target"],
    },
    buildArgs(p) {
      const args = [str(p.protocol, "smb"), cleanTarget(p.target)];
      if (p.username) args.push("-u", cleanVal(p.username));
      if (p.hash) args.push("-H", cleanVal(p.hash));
      else if (p.password) args.push("-p", cleanVal(p.password));
      if (bool(p.shares)) args.push("--shares");
      if (bool(p.users)) args.push("--users");
      if (bool(p.groups)) args.push("--groups");
      if (p.command) args.push("-x", cleanVal(p.command));
      return args;
    },
    parse(stdout) {
      const interesting = lines(stripAnsi(stdout)).filter(
        (l) => /\[\+\]|\[-\]|\[*\]|Pwn3d|READ|WRITE|ADMIN|SUCCESS|FAILURE|STATUS/i.test(l)
      );
      return { highlights: interesting.slice(0, 200), count: interesting.length };
    },
  },

  "bloodhound-python": {
    category: "ad",
    risk: "high",
    description: "BloodHound data collector for Active Directory (bloodhound-python).",
    targetFields: ["dcIp", "domain"],
    sensitiveFields: ["password"],
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string" },
        username: { type: "string" },
        password: { type: "string" },
        dcIp: { type: "string", description: "Domain controller IP" },
        collectionMethod: {
          type: "string",
          enum: ["all", "dconly", "group", "localadmin", "session", "trusts", "loggedon"],
          default: "all",
        },
        outputDir: { type: "string", description: "Output directory for collected files" },
        timeout: { type: "number", default: 600 },
      },
      required: ["domain", "username", "password", "dcIp"],
    },
    buildArgs(p) {
      const args = [
        "-u", cleanVal(p.username),
        "-p", cleanVal(p.password),
        "-d", cleanTarget(p.domain),
        "-ns", cleanTarget(p.dcIp),
        "-c", str(p.collectionMethod, "all"),
      ];
      if (p.outputDir) args.push("--zip", "-o", cleanVal(p.outputDir));
      return args;
    },
    parse(stdout) {
      const l = lines(stripAnsi(stdout));
      return { lines: l.slice(-50), count: l.length };
    },
  },

  "evil-winrm": {
    category: "ad",
    risk: "high",
    description: "WinRM command execution (evil-winrm). Non-interactive: requires command.",
    targetFields: ["ip"],
    sensitiveFields: ["password", "hash"],
    inputSchema: {
      type: "object",
      properties: {
        ip: { type: "string" },
        username: { type: "string" },
        password: { type: "string" },
        hash: { type: "string" },
        command: { type: "string", description: "Command to run via -c (required)" },
        scriptFile: { type: "string" },
        timeout: { type: "number", default: 90 },
      },
      required: ["ip", "username", "command"],
    },
    buildArgs(p) {
      if (!p.command) throw new Error("evil-winrm requires 'command' for non-interactive use");
      const args = ["-i", cleanTarget(p.ip), "-u", cleanVal(p.username)];
      if (p.password) args.push("-p", cleanVal(p.password));
      if (p.hash) args.push("-H", cleanVal(p.hash));
      args.push("-c", cleanVal(p.command));
      if (p.scriptFile) args.push("-s", cleanVal(p.scriptFile));
      return args;
    },
    parse(stdout) {
      const l = lines(stripAnsi(stdout));
      return { output: l.slice(-200), count: l.length };
    },
  },
};

export const TOOL_NAMES = Object.keys(TOOL_SPECS);
for (const name of TOOL_NAMES) TOOL_SPECS[name].name = name;
