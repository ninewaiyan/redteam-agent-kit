#!/usr/bin/env node
// redteam-ops MCP server
// HexStrike-inspired, scope-gated security tool runner for the RedTeam Agent Kit.
// Design goals: argv-only spawning (no shell strings), mandatory scope gate,
// background jobs, evidence + action log, parsed output, built-in workflows.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import fs from "fs";
import net from "net";
import os from "os";
import path from "path";

import { TOOL_SPECS, TOOL_NAMES, SECLISTS, WORDLISTS } from "./lib/registry.js";
import {
  resolveEngagement,
  engagementRoots,
  parseInScope,
  checkScope,
  checkScopeEntries,
  extractHost,
} from "./lib/scope.js";
import {
  resolveBinary,
  runForeground,
  startJob,
  listJobs,
  getJob,
  cancelJob,
  killAllJobs,
  saveEvidence,
  appendActionLog,
  cmdPreview,
} from "./lib/runner.js";
import { WORKFLOWS, WORKFLOW_NAMES } from "./lib/workflows.js";
import { compactValue, countLines, textStats, tailText } from "./lib/compact.js";
import { queryEvidence } from "./lib/evidence.js";

const DEFAULT_TIMEOUTS = {
  nmap: 300,
  nuclei: 180,
  subfinder: 90,
  httpx: 90,
  katana: 150,
  ffuf: 360,
  gobuster: 300,
  sqlmap: 400,
  whatweb: 60,
  nikto: 300,
  dalfox: 240,
  gau: 120,
  waybackurls: 120,
  naabu: 180,
  dnsx: 120,
  nxc: 180,
  "bloodhound-python": 600,
  "evil-winrm": 90,
};
const MAX_TIMEOUT_SEC = 7200;

function clampTimeout(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(MAX_TIMEOUT_SEC, Math.max(1, n));
}

function collectTargetValues(spec, params) {
  const out = [];
  for (const field of spec.targetFields || []) {
    const v = params?.[field];
    if (v === undefined || v === null) continue;
    const arr = Array.isArray(v) ? v : String(v).split(/[\n,]+/);
    for (const t of arr) {
      const s = String(t).trim();
      if (s) out.push(s);
    }
  }
  return out;
}

function redactParams(spec, params) {
  const copy = { ...(params || {}) };
  for (const f of spec.sensitiveFields || []) {
    if (copy[f] !== undefined) copy[f] = "***";
  }
  return copy;
}

function buildPreview(spec, params) {
  try {
    const red = redactParams(spec, params);
    const built = spec.buildArgs(red);
    const args = Array.isArray(built) ? built : built.args;
    return cmdPreview(spec.name, args);
  } catch {
    return `${spec.name} [invalid or redacted parameters]`;
  }
}

/**
 * Token-efficient presentation of a tool result.
 * - parsed output is compacted (array items / string length capped)
 * - raw stdout/stderr are omitted by default (they stay in the evidence file)
 * - raw:true re-includes truncated stdout/stderr when explicitly requested
 */
function presentResult(res, { raw = false, maxItems = 40 } = {}) {
  if (!res || typeof res !== "object") return res;
  const out = { ...res };

  if (out.parsed && typeof out.parsed === "object") {
    const c = compactValue(out.parsed, { maxArray: maxItems, maxString: 600 });
    out.parsed = c.value;
    if (c.trimmed) out.parsedTruncated = true;
  }

  if (typeof out.stdout === "string" || typeof out.stderr === "string") {
    const so = out.stdout || "";
    const se = out.stderr || "";
    out.outputStats = {
      stdoutBytes: Buffer.byteLength(so),
      stderrBytes: Buffer.byteLength(se),
      stdoutLines: countLines(so),
      stderrLines: countLines(se),
    };
    if (raw) {
      out.stdout = so.length > 8000 ? so.slice(0, 8000) + "\n...[truncated]" : so;
      out.stderr = se.length > 3000 ? se.slice(0, 3000) + "\n...[truncated]" : se;
    } else {
      delete out.stdout;
      delete out.stderr;
      const hasParsed = out.parsed && Object.keys(out.parsed).length > 0;
      if (!res.success || res.timedOut || !hasParsed) {
        if (so) out.stdoutTail = tailText(so, 8, 700);
        if (se) out.stderrTail = tailText(se, 6, 500);
      }
    }
  }

  if (out.evidence) {
    out.evidenceHint = `Full raw output saved; inspect with evidence_query({file:"${out.evidence}", mode:"extract"}) or mode:"grep".`;
  }
  return out;
}

function runStep(toolName, params) {
  return executeTool(toolName, params, { background: false, dryRun: false });
}

async function executeTool(toolName, rawParams, opts = {}) {
  const spec = TOOL_SPECS[toolName];
  if (!spec) {
    return { success: false, error: `unknown tool '${toolName}'`, availableTools: TOOL_NAMES };
  }
  const params = rawParams && typeof rawParams === "object" ? rawParams : {};
  const engagementDir = resolveEngagement(opts.engagement);

  // --- scope gate ---------------------------------------------------------
  const targets = collectTargetValues(spec, params);
  let scope = null;
  if (targets.length) {
    const sc = checkScopeEntries(targets, engagementDir);
    scope = {
      engagement: engagementDir,
      allowed: sc.allowed,
      checks: sc.results.map((r) => ({
        target: r.host,
        allowed: r.allowed,
        matched: r.matched,
        reason: r.reason,
      })),
    };
    const bypass = process.env.REDTEAM_OPS_ALLOW_UNSCOPED === "1";
    if (!sc.allowed && !opts.dryRun && !bypass) {
      return {
        success: false,
        blocked: true,
        reason: sc.denied[0].reason,
        scope,
        engagement: engagementDir,
        hint: "Add the target to ## In-scope targets in scope.md (or set REDTEAM_ENGAGEMENT_DIR).",
      };
    }
  }

  // --- build argv (no shell) ---------------------------------------------
  let argv, stdin;
  try {
    const built = spec.buildArgs(params);
    if (Array.isArray(built)) {
      argv = built;
      stdin = undefined;
    } else {
      argv = built.args;
      stdin = built.stdin;
    }
  } catch (e) {
    return { success: false, error: `invalid parameters: ${String(e.message || e)}`, scope };
  }

  const binaryPath = resolveBinary(toolName);
  const preview = buildPreview(spec, params);
  const timeoutSec = clampTimeout(opts.timeout ?? params.timeout, DEFAULT_TIMEOUTS[toolName] || 120);
  const timeoutMs = timeoutSec * 1000;
  const targetSummary = targets.join(",") || "n/a";

  if (opts.dryRun) {
    return {
      success: true,
      dryRun: true,
      tool: toolName,
      command: preview,
      installed: Boolean(binaryPath),
      binaryPath: binaryPath || null,
      scope,
      engagement: engagementDir,
      note: "dry run: no command executed",
    };
  }

  if (!binaryPath) {
    return {
      success: false,
      error: `tool not installed: ${toolName}`,
      installed: false,
      command: preview,
      scope,
      engagement: engagementDir,
    };
  }

  // --- background job -----------------------------------------------------
  if (opts.background) {
    const job = startJob(binaryPath, argv, {
      spec,
      stdin,
      timeoutMs,
      engagementDir,
      target: targetSummary,
      command: preview,
    });
    return {
      success: true,
      background: true,
      jobId: job.id,
      status: job.status,
      tool: toolName,
      command: preview,
      outputFile: job.outputFile,
      timeoutSec,
      scope,
      engagement: engagementDir,
      hint: `Poll with job_status({jobId:"${job.id}"}).`,
    };
  }

  // --- foreground run -----------------------------------------------------
  const res = await runForeground(binaryPath, argv, { spec, stdin, timeoutMs });
  res.command = preview;
  res.timeoutSec = timeoutSec;
  res.engagement = engagementDir;
  res.scope = scope;

  const evidenceContent =
    `# tool: ${toolName}\n# time: ${new Date().toISOString()}\n# command: ${preview}\n` +
    `# target: ${targetSummary}\n# exit: ${res.exitCode} timedOut=${res.timedOut}\n` +
    `# engagement: ${engagementDir || "none"}\n\n=== STDOUT ===\n${res.stdout}\n\n=== STDERR ===\n${res.stderr}\n`;
  const ev = saveEvidence(engagementDir, toolName, evidenceContent);
  if (ev) res.evidence = ev;
  appendActionLog(engagementDir, {
    command: preview,
    target: targetSummary,
    result: res.timedOut ? "timeout" : res.success ? "success" : `exit=${res.exitCode}`,
    evidence: ev ? path.relative(engagementDir, ev) : "",
  });
  return res;
}

async function executeWorkflow(name, target, opts = {}) {
  const wf = WORKFLOWS[name];
  if (!wf) return { success: false, error: `unknown workflow '${name}'`, availableWorkflows: WORKFLOW_NAMES };
  const engagementDir = resolveEngagement(opts.engagement);
  const t = String(target || "").trim();
  if (!t) return { success: false, error: "target is required" };

  const scope = checkScope(t, engagementDir);
  const bypass = process.env.REDTEAM_OPS_ALLOW_UNSCOPED === "1";
  if (!scope.allowed && !bypass) {
    return {
      success: false,
      blocked: true,
      reason: scope.reason,
      engagement: engagementDir,
      hint: "Add the target to ## In-scope targets in scope.md (or set REDTEAM_ENGAGEMENT_DIR).",
    };
  }

  const stepSummary = (toolName, r) => {
    let parsed = r.parsed || null;
    let parsedTruncated = false;
    if (parsed && typeof parsed === "object") {
      const c = compactValue(parsed, { maxArray: 20, maxString: 400 });
      parsed = c.value;
      parsedTruncated = c.trimmed;
    }
    const s = {
      tool: toolName,
      success: r.success,
      exitCode: r.exitCode,
      timedOut: r.timedOut,
      durationMs: r.durationMs,
      parsed,
      parsedTruncated: parsedTruncated || undefined,
      evidence: r.evidence,
      error: r.error,
    };
    if (!r.success || r.timedOut) {
      if (typeof r.stdout === "string" && r.stdout) s.stdoutTail = tailText(r.stdout, 8, 600);
      if (typeof r.stderr === "string" && r.stderr) s.stderrTail = tailText(r.stderr, 6, 500);
    }
    return s;
  };

  let stepIndex = 0;
  const ctx = {
    target: t,
    options: opts.options && typeof opts.options === "object" ? opts.options : {},
    runStep: async (toolName, params) => {
      stepIndex += 1;
      const r = await executeTool(toolName, params, { engagement: engagementDir });
      return stepSummary(`${stepIndex}:${toolName}`, r);
    },
  };

  try {
    const out = await wf.run(ctx);
    return { success: true, engagement: engagementDir, scope, ...out };
  } catch (e) {
    return { success: false, error: `workflow failed: ${String(e.message || e)}`, workflow: name, target: t };
  }
}

async function opsStatus(args = {}) {
  const engagementDir = resolveEngagement(args.engagement);
  const entries = engagementDir ? parseInScope(path.join(engagementDir, "scope.md")) || [] : [];
  const tools = TOOL_NAMES.map((name) => {
    const spec = TOOL_SPECS[name];
    const bin = resolveBinary(name);
    return {
      tool: name,
      category: spec.category,
      risk: spec.risk,
      installed: Boolean(bin),
      path: bin || null,
      targetFields: spec.targetFields || [],
      description: spec.description,
    };
  });
  const wordlists = Object.entries(WORDLISTS).map(([name, wl]) => ({
    name,
    path: wl,
    exists: fs.existsSync(wl),
  }));
  return {
    server: "redteam-ops",
    version: "1.0.0",
    platform: process.platform,
    node: process.version,
    cwd: process.cwd(),
    engagement: engagementDir,
    scopeFile: engagementDir ? path.join(engagementDir, "scope.md") : null,
    inScopeEntries: entries,
    engagementRoots: engagementRoots(),
    seclistsDir: SECLISTS,
    wordlists,
    tools,
    installedCount: tools.filter((t) => t.installed).length,
    totalTools: tools.length,
    jobs: listJobs(),
    workflows: WORKFLOW_NAMES,
    env: {
      REDTEAM_ENGAGEMENT_DIR: process.env.REDTEAM_ENGAGEMENT_DIR || null,
      REDTEAM_ENGAGEMENTS_DIR: process.env.REDTEAM_ENGAGEMENTS_DIR || null,
      REDTEAM_OPS_ALLOW_UNSCOPED: process.env.REDTEAM_OPS_ALLOW_UNSCOPED === "1",
    },
  };
}

function suggestTools(args = {}) {
  const target = String(args.target || "").trim();
  const host = extractHost(target);
  const engagementDir = resolveEngagement(args.engagement);
  const scope = target ? checkScope(target, engagementDir) : null;
  const goal = args.goal || "all";

  let type = "domain";
  if (target.includes("://")) type = "web";
  else if (net.isIP(host) || target.includes("/")) type = "network";

  const map = {
    web: [
      ["whatweb", "technology fingerprinting", { url: target }],
      ["httpx", "status/title/tech probe", { targets: target }],
      ["katana", "crawl URLs/JS endpoints", { url: target, depth: 2, jsAnalysis: true }],
      ["ffuf", "content discovery (FUZZ)", { url: target.replace(/\/+$/, "") + "/FUZZ", wordlist: "common" }],
      ["nuclei", "template vulnerability scan", { target, severity: "medium" }],
      ["nikto", "web server misconfig/vulns", { url: target }],
      ["gobuster", "directory brute-force (ffuf fallback)", { url: target }],
      ["sqlmap", "SQL injection (only if a param looks injectable)", { url: target, level: 1, risk: 1 }],
    ],
    domain: [
      ["subfinder", "passive subdomain enumeration", { domain: host }],
      ["dnsx", "DNS resolution of hosts", { domain: host }],
      ["gau", "archived URLs", { domain: host }],
      ["waybackurls", "Wayback URLs", { domain: host }],
      ["httpx", "probe discovered hosts", { targets: host }],
      ["nuclei", "scan discovered web hosts", { target: `http://${host}`, severity: "medium" }],
    ],
    network: [
      ["nmap", "port/service scan", { target, scanType: "quick" }],
      ["naabu", "fast port scan", { target, topPorts: 100 }],
      ["nmap", "service/version detection", { target, scanType: "version" }],
      ["nmap", "vuln NSE scripts", { target, scanType: "vuln" }],
    ],
  };
  const wanted = map[type] || [];
  const goalFilter = {
    recon: ["subfinder", "dnsx", "httpx", "whatweb", "gau", "waybackurls"],
    content: ["ffuf", "gobuster", "katana", "gau", "waybackurls"],
    vuln: ["nuclei", "nikto", "sqlmap", "dalfox", "nmap"],
    ports: ["nmap", "naabu"],
    all: null,
  }[goal];
  const recommended = wanted
    .filter(([tool]) => !goalFilter || goalFilter.includes(tool))
    .map(([tool, why, exampleParams]) => ({
      tool,
      why,
      installed: Boolean(resolveBinary(tool)),
      category: TOOL_SPECS[tool]?.category,
      risk: TOOL_SPECS[tool]?.risk,
      exampleParams,
    }));

  return {
    target,
    host,
    type,
    goal,
    currentScope: scope
      ? { allowed: scope.allowed, reason: scope.reason, engagement: engagementDir, matched: scope.matched }
      : null,
    recommended,
    workflows: WORKFLOW_NAMES,
    next: `Call tool_run({tool, params}) or workflow_run({workflow, target}). Dry-run first with tool_run({tool, params, dryRun:true}) to preview argv.`,
  };
}

// ---------------------------------------------------------------------------
// MCP tool definitions
// ---------------------------------------------------------------------------
const TOOLS = [
  {
    name: "ops_status",
    description:
      "Show installed security tools (with category/risk), wordlists, active jobs, and the resolved engagement/scope. Start here.",
    inputSchema: {
      type: "object",
      properties: { engagement: { type: "string", description: "Engagement slug or directory (optional)" } },
    },
  },
  {
    name: "scope_check",
    description: "Check whether a target (domain/URL/IP/CIDR) is allowed by the current engagement's scope.md allowlist.",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "Target to check" },
        engagement: { type: "string", description: "Engagement slug or directory (optional)" },
      },
      required: ["target"],
    },
  },
  {
    name: "tool_run",
    description:
      "Run a registered security tool with structured parameters. Enforces the scope gate, spawns argv (no shell), parses output, saves evidence and appends an action-log row. Supports dryRun and background jobs.",
    inputSchema: {
      type: "object",
      properties: {
        tool: { type: "string", enum: TOOL_NAMES, description: "Registered tool name" },
        params: { type: "object", description: "Tool-specific parameters (see tool schema via ops_status / README)" },
        dryRun: { type: "boolean", default: false, description: "Return planned argv + scope result without executing" },
        background: { type: "boolean", default: false, description: "Run as background job; returns jobId" },
        raw: { type: "boolean", default: false, description: "Include truncated raw stdout/stderr (default false: parsed summary only; raw stays in evidence file)" },
        maxItems: { type: "number", description: "Max items kept per parsed array (default 40)" },
        timeout: { type: "number", description: "Optional timeout override in seconds" },
        engagement: { type: "string", description: "Engagement slug or directory (optional)" },
      },
      required: ["tool"],
    },
  },
  {
    name: "workflow_run",
    description: `Run a multi-step playbook (scope-gated per step): ${WORKFLOW_NAMES.join(", ")}.`,
    inputSchema: {
      type: "object",
      properties: {
        workflow: { type: "string", enum: WORKFLOW_NAMES },
        target: { type: "string" },
        options: { type: "object", description: "Workflow options (e.g. severity, wordlist, vulnScan, skip)" },
        engagement: { type: "string" },
      },
      required: ["workflow", "target"],
    },
  },
  {
    name: "job_list",
    description: "List background jobs and their statuses.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "job_status",
    description: "Get a background job's status, compact parsed summary, small output tail and evidence file.",
    inputSchema: {
      type: "object",
      properties: {
        jobId: { type: "string" },
        tailLines: { type: "number", description: "Output tail lines to include (default 20, max 200)" },
      },
      required: ["jobId"],
    },
  },
  {
    name: "job_cancel",
    description: "Cancel a running background job.",
    inputSchema: {
      type: "object",
      properties: { jobId: { type: "string" } },
      required: ["jobId"],
    },
  },
  {
    name: "evidence_query",
    description:
      "Token-efficient access to saved evidence files (instead of loading raw output): mode stats | head | tail | grep | extract. extract kinds: ports, urls, hosts, findings, emails, all.",
    inputSchema: {
      type: "object",
      properties: {
        file: { type: "string", description: "Evidence path, workspace-relative path, or filename under <engagement>/evidence/ops" },
        mode: { type: "string", enum: ["stats", "head", "tail", "grep", "extract"], default: "stats" },
        pattern: { type: "string", description: "Regex for mode=grep" },
        kind: { type: "string", enum: ["all", "ports", "urls", "hosts", "findings", "emails"], default: "all", description: "For mode=extract" },
        max: { type: "number", description: "Max items/lines to return (default 50, max 500)" },
        context: { type: "number", description: "Context lines around grep matches (0-5)" },
        caseSensitive: { type: "boolean", default: false },
        engagement: { type: "string", description: "Engagement slug or directory (optional)" },
      },
      required: ["file"],
    },
  },
  {
    name: "suggest_tools",
    description: "Suggest appropriate tools/params for a target type (web/domain/network) and goal (recon/content/vuln/ports/all).",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string" },
        goal: { type: "string", enum: ["all", "recon", "content", "vuln", "ports"], default: "all" },
        engagement: { type: "string" },
      },
      required: ["target"],
    },
  },
];

const server = new Server(
  { name: "redteam-ops", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = args && typeof args === "object" ? args : {};
  const ok = (obj) => ({
    content: [{ type: "text", text: JSON.stringify(obj, null, 2) }],
  });
  const fail = (obj) => ({
    content: [{ type: "text", text: JSON.stringify(obj, null, 2) }],
    isError: true,
  });

  try {
    switch (name) {
      case "ops_status":
        return ok(await opsStatus(a));
      case "scope_check": {
        const engagementDir = resolveEngagement(a.engagement);
        const scope = checkScope(a.target, engagementDir);
        return ok({ ...scope, engagement: engagementDir });
      }
      case "tool_run": {
        const res = await executeTool(a.tool, a.params || {}, {
          dryRun: Boolean(a.dryRun),
          background: Boolean(a.background),
          timeout: a.timeout,
          engagement: a.engagement,
        });
        return ok(presentResult(res, { raw: Boolean(a.raw), maxItems: a.maxItems }));
      }
      case "workflow_run": {
        const res = await executeWorkflow(a.workflow, a.target, {
          options: a.options || {},
          engagement: a.engagement,
        });
        return res.success ? ok(res) : fail(res);
      }
      case "job_list":
        return ok({ jobs: listJobs() });
      case "job_status": {
        const j = getJob(a.jobId, { tailLines: a.tailLines });
        if (!j) return fail({ success: false, error: `unknown job: ${a.jobId}` });
        if (j.parsed && typeof j.parsed === "object") {
          const c = compactValue(j.parsed, { maxArray: 40, maxString: 600 });
          j.parsed = c.value;
          if (c.trimmed) j.parsedTruncated = true;
        }
        return ok(j);
      }
      case "evidence_query": {
        const engagementDir = resolveEngagement(a.engagement);
        const r = queryEvidence({
          file: a.file,
          mode: a.mode || "stats",
          pattern: a.pattern,
          kind: a.kind || "all",
          max: a.max,
          context: a.context,
          caseSensitive: Boolean(a.caseSensitive),
          engagementDir,
        });
        return r.success ? ok(r) : fail(r);
      }
      case "job_cancel": {
        const r = cancelJob(a.jobId);
        return r.ok ? ok(r) : fail(r);
      }
      case "suggest_tools":
        return ok(suggestTools(a));
      default:
        return fail({ success: false, error: `unknown tool: ${name}` });
    }
  } catch (e) {
    return fail({ success: false, error: String(e?.stack || e?.message || e) });
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("redteam-ops MCP server running on stdio");
}

process.on("SIGINT", () => {
  killAllJobs();
  process.exit(0);
});
process.on("SIGTERM", () => {
  killAllJobs();
  process.exit(0);
});

main().catch((e) => {
  console.error("redteam-ops fatal:", e);
  process.exit(1);
});
