// Process runner, background job manager, evidence + action log writer.
import { spawn } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

const HOME = process.env.HOME || os.homedir();
const EXTRA_BINS = [
  process.env.REDTEAM_TOOLS_BIN,
  path.join(HOME, ".local", "bin"),
  path.join(HOME, "go", "bin"),
  path.join(HOME, ".local", "share", "redteam-tools", "bin"),
].filter(Boolean);

export function buildEnv() {
  const PATH = [...EXTRA_BINS, process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"].join(
    path.delimiter
  );
  return { ...process.env, PATH };
}

export function resolveBinary(binary) {
  if (binary.includes(path.sep)) {
    try {
      fs.accessSync(binary, fs.constants.X_OK);
      return binary;
    } catch {
      return null;
    }
  }
  const dirs = buildEnv().PATH.split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    const p = path.join(d, binary);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {
      /* keep searching */
    }
  }
  return null;
}

export function shellQuote(v) {
  const s = String(v ?? "");
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'"'"'`)}'`;
}
export function cmdPreview(binary, argv) {
  return [binary, ...argv.map(shellQuote)].join(" ");
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function saveEvidence(engagementDir, tool, content) {
  if (!engagementDir) return null;
  try {
    const dir = path.join(engagementDir, "evidence", "ops");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${tool}-${stamp()}-${Math.random().toString(36).slice(2, 6)}.txt`);
    fs.writeFileSync(file, content, "utf8");
    return file;
  } catch {
    return null;
  }
}

export function appendActionLog(engagementDir, row) {
  if (!engagementDir) return;
  try {
    const logPath = path.join(engagementDir, "log.md");
    if (!fs.existsSync(logPath)) {
      fs.writeFileSync(
        logPath,
        "# Action Log\n\n| Time | Agent | Action / Command | Target | Result | Evidence |\n|---|---|---|---|---|---|\n",
        "utf8"
      );
    }
    const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const line = `| ${esc(new Date().toISOString())} | ops-mcp | \`${esc(row.command)}\` | ${esc(row.target)} | ${esc(
      row.result
    )} | ${esc(row.evidence || "")} |\n`;
    fs.appendFileSync(logPath, line, "utf8");
  } catch {
    /* logging should never break tool execution */
  }
}

function makeResult(spec, binary, argv, stdout, stderr, extra = {}) {
  let parsed = null;
  try {
    parsed = spec && typeof spec.parse === "function" ? spec.parse(stdout, stderr) : null;
  } catch (e) {
    parsed = { parseError: String(e.message || e) };
  }
  return {
    tool: spec?.name,
    success: extra.success ?? extra.exitCode === 0,
    exitCode: extra.exitCode ?? null,
    signal: extra.signal ?? null,
    timedOut: extra.timedOut ?? false,
    durationMs: extra.durationMs ?? 0,
    command: cmdPreview(binary, argv),
    parsed,
    stdout: stdout.length > 20000 ? stdout.slice(0, 20000) + "\n...[truncated]" : stdout,
    stderr: stderr.length > 8000 ? stderr.slice(0, 8000) + "\n...[truncated]" : stderr,
  };
}

/**
 * Foreground execution. Does not use a shell.
 */
export function runForeground(binaryPath, argv, { spec, stdin, timeoutMs = 120000, maxBuffer = 10 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let child;
    try {
      child = spawn(binaryPath, argv, { env: buildEnv(), stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      return resolve(makeResult(spec, binaryPath, argv, "", String(error.message || error), { success: false, exitCode: -1 }));
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let killedByUs = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      if (stdout.length < maxBuffer) stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < maxBuffer) stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      if (!killedByUs) {
        resolve(
          makeResult(spec, binaryPath, argv, stdout, stderr + `\nspawn error: ${err.message}`, {
            success: false,
            exitCode: -1,
            durationMs: Date.now() - startedAt,
          })
        );
        killedByUs = true;
      }
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (killedByUs) return;
      killedByUs = true;
      resolve(
        makeResult(spec, binaryPath, argv, stdout, stderr, {
          success: code === 0 && !timedOut,
          exitCode: code,
          signal,
          timedOut,
          durationMs: Date.now() - startedAt,
        })
      );
    });

    if (stdin !== undefined && stdin !== null) child.stdin.write(stdin);
    child.stdin.end();
  });
}

// ---------------------------------------------------------------------------
// Background job manager
// ---------------------------------------------------------------------------
const jobs = new Map();
let jobSeq = 0;

export function startJob(binaryPath, argv, { spec, stdin, timeoutMs = 300000, engagementDir, target, command } = {}) {
  let outFile;
  if (engagementDir) {
    const dir = path.join(engagementDir, "evidence", "ops");
    fs.mkdirSync(dir, { recursive: true });
    outFile = path.join(dir, `${spec.name}-${stamp()}-job${jobSeq + 1}.log`);
  } else {
    outFile = path.join(os.tmpdir(), `redteam-ops-${spec.name}-${Date.now()}-job${jobSeq + 1}.log`);
  }
  const fd = fs.openSync(outFile, "w");
  const startedAt = Date.now();
  const id = `job-${++jobSeq}`;

  let child;
  try {
    child = spawn(binaryPath, argv, { env: buildEnv(), stdio: ["pipe", fd, fd] });
  } catch (error) {
    fs.closeSync(fd);
    return { id, tool: spec.name, status: "failed", error: String(error.message || error) };
  }

  const rec = {
    id,
    tool: spec.name,
    spec,
    argv,
    command,
    target,
    outputFile: outFile,
    status: "running",
    exitCode: null,
    signal: null,
    timedOut: false,
    startedAt,
    endedAt: null,
    timeoutMs,
    engagementDir,
    child,
  };
  jobs.set(id, rec);

  const timer = setTimeout(() => {
    rec.timedOut = true;
    try {
      child.kill("SIGKILL");
    } catch {
      /* ignore */
    }
  }, timeoutMs);

  child.on("error", (err) => {
    clearTimeout(timer);
    rec.status = "failed";
    rec.error = String(err.message || err);
    rec.endedAt = Date.now();
    try {
      fs.closeSync(fd);
    } catch {
      /* ignore */
    }
  });
  child.on("close", (code, signal) => {
    clearTimeout(timer);
    try {
      fs.closeSync(fd);
    } catch {
      /* ignore */
    }
    if (rec.status === "cancelled") {
      rec.exitCode = code;
      rec.signal = signal;
      rec.endedAt = Date.now();
      return;
    }
    rec.exitCode = code;
    rec.signal = signal;
    rec.endedAt = Date.now();
    rec.status = rec.timedOut ? "timeout" : code === 0 ? "completed" : "failed";
    let output = "";
    try {
      output = fs.readFileSync(outFile, "utf8");
    } catch {
      /* ignore */
    }
    let parsed = null;
    try {
      parsed = spec && spec.parse ? spec.parse(output, "") : null;
    } catch (e) {
      parsed = { parseError: String(e.message || e) };
    }
    rec.parsed = parsed;
    appendActionLog(engagementDir, {
      command,
      target,
      result: `background ${rec.status} exit=${code ?? "null"}${rec.timedOut ? " (timeout)" : ""}`,
      evidence: engagementDir ? path.relative(engagementDir, outFile) : outFile,
    });
  });

  if (stdin !== undefined && stdin !== null) child.stdin.write(stdin);
  child.stdin.end();
  return rec;
}

function publicJob(rec, withOutput = false, opts = {}) {
  const base = {
    id: rec.id,
    tool: rec.tool,
    status: rec.status,
    exitCode: rec.exitCode,
    signal: rec.signal,
    timedOut: rec.timedOut,
    startedAt: new Date(rec.startedAt).toISOString(),
    endedAt: rec.endedAt ? new Date(rec.endedAt).toISOString() : null,
    durationMs: (rec.endedAt || Date.now()) - rec.startedAt,
    command: rec.command,
    target: rec.target,
    outputFile: rec.outputFile,
    error: rec.error,
  };
  if (withOutput) {
    const tailChars = Math.max(200, Math.min(8000, Number(opts.tailChars) || 1500));
    const tailLines = Math.max(1, Math.min(200, Number(opts.tailLines) || 20));
    try {
      const size = fs.statSync(rec.outputFile).size;
      const start = Math.max(0, size - tailChars * 2);
      const fd = fs.openSync(rec.outputFile, "r");
      const buf = Buffer.alloc(size - start);
      fs.readSync(fd, buf, 0, buf.length, start);
      fs.closeSync(fd);
      let text = buf.toString("utf8");
      text = text.split(/\r?\n/).slice(-tailLines).join("\n");
      if (text.length > tailChars) text = "…" + text.slice(-tailChars);
      base.outputTail = text;
      base.outputBytes = size;
      base.outputTailNote = "raw output is in outputFile; use evidence_query for targeted inspection";
    } catch {
      base.outputTail = "";
    }
    if (rec.parsed) base.parsed = rec.parsed;
  }
  return base;
}

export function listJobs() {
  return [...jobs.values()].map((r) => publicJob(r, false));
}
export function getJob(id, opts = {}) {
  const rec = jobs.get(id);
  if (!rec) return null;
  return publicJob(rec, true, opts);
}
export function cancelJob(id) {
  const rec = jobs.get(id);
  if (!rec) return { ok: false, error: `unknown job: ${id}` };
  if (rec.status !== "running") return { ok: false, error: `job ${id} is not running (status=${rec.status})` };
  rec.status = "cancelled";
  try {
    rec.child.kill("SIGTERM");
    setTimeout(() => {
      try {
        rec.child.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }, 2000);
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
  return { ok: true, id, status: "cancelled" };
}

export function killAllJobs() {
  for (const rec of jobs.values()) {
    if (rec.status === "running") {
      try {
        rec.child.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }
  }
}
