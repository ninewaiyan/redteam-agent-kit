#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { exec } from "child_process";
import { promisify } from "util";
import os from "os";
import path from "path";

const execAsync = promisify(exec);

// --- Portable local environment (Linux / macOS / WSL; Windows via Git Bash) ---
const HOME = process.env.HOME || os.homedir();
const SECLISTS =
  process.env.REDTEAM_SECLISTS_DIR ||
  path.join(HOME, ".local", "share", "seclists");
const EXTRA_BINS = [
  process.env.REDTEAM_TOOLS_BIN,
  path.join(HOME, ".local", "bin"),
  path.join(HOME, "go", "bin"),
  path.join(HOME, ".local", "share", "redteam-tools", "bin"),
].filter(Boolean);
const PATH = [
  ...EXTRA_BINS,
  process.env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
].join(path.delimiter);
const SHELL = process.platform === "win32" ? process.env.REDTEAM_SHELL || "bash" : "/bin/bash";

// Single-quote a value for bash. Safe for arbitrary user-supplied strings.
function shq(value) {
  return `'${String(value ?? "").replace(/'/g, `'"'"'`)}'`;
}

function clampNumber(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// Execute a shell command directly in this WSL Kali Linux environment.
async function runKali(command, timeout = 120000) {
  try {
    const { stdout, stderr } = await execAsync(command, {
      timeout,
      maxBuffer: 10 * 1024 * 1024, // 10MB buffer
      shell: SHELL,
      env: { ...process.env, PATH },
    });
    return { success: true, output: stdout, error: stderr };
  } catch (error) {
    return {
      success: false,
      output: error.stdout || "",
      error: error.stderr || error.message,
    };
  }
}

// Backwards-compatible alias
const execWSL = runKali;

// Tool definitions
const TOOLS = {
  // === RECONNAISSANCE TOOLS ===

  "nuclei-scan": {
    description: "Run Nuclei vulnerability scanner with 13,722+ templates",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Target URL or domain to scan",
        },
        severity: {
          type: "string",
          enum: ["info", "low", "medium", "high", "critical"],
          description: "Minimum severity level (default: medium)",
          default: "medium",
        },
        tags: {
          type: "string",
          description: "Comma-separated tags to filter templates (e.g., 'cve,exposure,misconfig')",
        },
        templates: {
          type: "string",
          description: "Specific template path or name",
        },
        rateLimit: {
          type: "number",
          description: "Maximum requests per second (default: 150)",
          default: 150,
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 120)",
          default: 120,
        },
      },
      required: ["target"],
    },
  },

  "subfinder": {
    description: "Passive subdomain enumeration tool",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description: "Target domain to enumerate subdomains",
        },
        silent: {
          type: "boolean",
          description: "Show only subdomains in output",
          default: true,
        },
        recursive: {
          type: "boolean",
          description: "Use recursive subdomain enumeration",
          default: false,
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 60)",
          default: 60,
        },
      },
      required: ["domain"],
    },
  },

  "httpx": {
    description: "Fast HTTP toolkit for probing web servers",
    inputSchema: {
      type: "object",
      properties: {
        targets: {
          type: "string",
          description: "Target URL(s) or domain(s), comma-separated or newline-separated",
        },
        statusCode: {
          type: "boolean",
          description: "Display HTTP status code",
          default: true,
        },
        title: {
          type: "boolean",
          description: "Display page title",
          default: true,
        },
        techDetect: {
          type: "boolean",
          description: "Display detected technologies",
          default: true,
        },
        webServer: {
          type: "boolean",
          description: "Display web server name",
          default: false,
        },
        followRedirects: {
          type: "boolean",
          description: "Follow HTTP redirects",
          default: true,
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 60)",
          default: 60,
        },
      },
      required: ["targets"],
    },
  },

  "katana": {
    description: "Next-generation crawling and spidering framework",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Target URL to crawl",
        },
        depth: {
          type: "number",
          description: "Maximum crawl depth (default: 3)",
          default: 3,
        },
        headers: {
          type: "string",
          description: "Custom headers (format: 'Cookie: session=xxx')",
        },
        jsAnalysis: {
          type: "boolean",
          description: "Enable JavaScript file analysis",
          default: false,
        },
        formExtraction: {
          type: "boolean",
          description: "Extract form fields",
          default: true,
        },
        scope: {
          type: "string",
          description: "Crawling scope regex pattern",
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 120)",
          default: 120,
        },
      },
      required: ["url"],
    },
  },

  "ffuf": {
    description: "Fast web fuzzer for content discovery",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Target URL with FUZZ keyword (e.g., https://target.com/FUZZ)",
        },
        wordlist: {
          type: "string",
          enum: ["common", "api", "admin", "backup", "raft-small", "raft-medium", "raft-large"],
          description: "Wordlist to use (from SecLists)",
          default: "common",
        },
        matchCodes: {
          type: "string",
          description: "Match HTTP status codes (e.g., '200,301,302,403')",
          default: "200,301,302,403",
        },
        filterSize: {
          type: "string",
          description: "Filter response sizes (e.g., '1234,5678')",
        },
        threads: {
          type: "number",
          description: "Number of concurrent threads (default: 40)",
          default: 40,
        },
        maxTime: {
          type: "number",
          description: "Maximum running time in seconds (default: 300)",
          default: 300,
        },
        timeout: {
          type: "number",
          description: "Overall timeout in seconds (default: 360)",
          default: 360,
        },
      },
      required: ["url"],
    },
  },

  // === EXPLOITATION TOOLS ===

  "sqlmap": {
    description: "Automatic SQL injection and database takeover tool",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Target URL with parameter (e.g., https://target.com/page?id=1)",
        },
        data: {
          type: "string",
          description: "POST data (e.g., 'username=admin&password=test')",
        },
        cookie: {
          type: "string",
          description: "HTTP Cookie header value",
        },
        level: {
          type: "number",
          enum: [1, 2, 3, 4, 5],
          description: "Level of tests (1-5, default: 1)",
          default: 1,
        },
        risk: {
          type: "number",
          enum: [1, 2, 3],
          description: "Risk of tests (1-3, default: 1)",
          default: 1,
        },
        dbs: {
          type: "boolean",
          description: "Enumerate databases",
          default: false,
        },
        tables: {
          type: "boolean",
          description: "Enumerate tables",
          default: false,
        },
        dump: {
          type: "boolean",
          description: "Dump database table entries",
          default: false,
        },
        batch: {
          type: "boolean",
          description: "Never ask for user input (batch mode)",
          default: true,
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 300)",
          default: 300,
        },
      },
      required: ["url"],
    },
  },

  "nmap": {
    description: "Network port scanner and security auditing tool",
    inputSchema: {
      type: "object",
      properties: {
        target: {
          type: "string",
          description: "Target IP, hostname, or CIDR range",
        },
        scanType: {
          type: "string",
          enum: ["quick", "full", "udp", "stealth", "version", "vuln"],
          description: "Scan type preset",
          default: "quick",
        },
        ports: {
          type: "string",
          description: "Port specification (e.g., '80,443,8080' or '1-1000')",
        },
        scripts: {
          type: "string",
          description: "NSE scripts to run (e.g., 'vuln,exploit')",
        },
        serviceDetection: {
          type: "boolean",
          description: "Enable service/version detection",
          default: true,
        },
        osDetection: {
          type: "boolean",
          description: "Enable OS detection",
          default: false,
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 300)",
          default: 300,
        },
      },
      required: ["target"],
    },
  },

  // === ACTIVE DIRECTORY TOOLS ===

  "bloodhound": {
    description: "Active Directory attack path analysis (Python collector)",
    inputSchema: {
      type: "object",
      properties: {
        domain: {
          type: "string",
          description: "Target Active Directory domain",
        },
        username: {
          type: "string",
          description: "Domain username",
        },
        password: {
          type: "string",
          description: "Domain password",
        },
        dcIp: {
          type: "string",
          description: "Domain Controller IP address",
        },
        collectionMethod: {
          type: "string",
          enum: ["all", "dconly", "group", "localadmin", "session", "trusts", "loggedon"],
          description: "Collection method",
          default: "all",
        },
        outputDir: {
          type: "string",
          description: "Output directory for JSON files (default: current dir)",
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 600)",
          default: 600,
        },
      },
      required: ["domain", "username", "password", "dcIp"],
    },
  },

  "crackmapexec": {
    description: "Swiss army knife for pentesting networks (CME / NetExec nxc)",
    inputSchema: {
      type: "object",
      properties: {
        protocol: {
          type: "string",
          enum: ["smb", "winrm", "ssh", "ldap", "mssql", "rdp"],
          description: "Protocol to use",
          default: "smb",
        },
        target: {
          type: "string",
          description: "Target IP, hostname, or CIDR range",
        },
        username: {
          type: "string",
          description: "Username or username file",
        },
        password: {
          type: "string",
          description: "Password or password file",
        },
        hash: {
          type: "string",
          description: "NTLM hash for pass-the-hash",
        },
        shares: {
          type: "boolean",
          description: "Enumerate shares",
          default: false,
        },
        users: {
          type: "boolean",
          description: "Enumerate users",
          default: false,
        },
        groups: {
          type: "boolean",
          description: "Enumerate groups",
          default: false,
        },
        command: {
          type: "string",
          description: "Execute command on target",
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 180)",
          default: 180,
        },
      },
      required: ["target", "username", "password"],
    },
  },

  "evil-winrm": {
    description: "Ultimate WinRM shell for hacking/pentesting",
    inputSchema: {
      type: "object",
      properties: {
        ip: {
          type: "string",
          description: "Target IP address",
        },
        username: {
          type: "string",
          description: "Username",
        },
        password: {
          type: "string",
          description: "Password",
        },
        hash: {
          type: "string",
          description: "NTLM hash for pass-the-hash",
        },
        command: {
          type: "string",
          description: "Command to execute (non-interactive mode)",
        },
        scriptFile: {
          type: "string",
          description: "PowerShell script to execute",
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 60)",
          default: 60,
        },
      },
      required: ["ip", "username"],
    },
  },

  // === UTILITY TOOLS ===

  "whatweb": {
    description: "Web scanner for technology fingerprinting",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "Target URL",
        },
        aggression: {
          type: "number",
          enum: [1, 2, 3, 4],
          description: "Aggression level (1=passive, 4=aggressive, default: 3)",
          default: 3,
        },
        verbose: {
          type: "boolean",
          description: "Verbose output",
          default: true,
        },
        timeout: {
          type: "number",
          description: "Timeout in seconds (default: 60)",
          default: 60,
        },
      },
      required: ["url"],
    },
  },

  "chisel": {
    description: "Fast TCP/UDP tunnel over HTTP for pivoting",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["server", "client"],
          description: "Run as server or client",
        },
        serverHost: {
          type: "string",
          description: "Server host (client mode only)",
        },
        port: {
          type: "number",
          description: "Port to use (default: 8080)",
          default: 8080,
        },
        reverse: {
          type: "boolean",
          description: "Enable reverse tunneling (server mode)",
          default: false,
        },
        remotes: {
          type: "string",
          description: "Remote forwarding spec (client mode, e.g., 'R:socks')",
        },
      },
      required: ["mode"],
    },
  },

  "security-tools-check": {
    description: "Check which pentest tools are installed in this WSL Kali environment and show their paths",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
};

// Tool execution handlers
const TOOL_HANDLERS = {
  "nuclei-scan": async (args) => {
    let cmd = `nuclei -u ${shq(args.target)} -silent`;

    const severity = args.severity || "medium";
    const severityLevels = ["info", "low", "medium", "high", "critical"];
    const severityIndex = Math.max(0, severityLevels.indexOf(severity));
    const includedSeverities = severityLevels.slice(severityIndex).join(",");
    cmd += ` -severity ${shq(includedSeverities)}`;

    if (args.tags) cmd += ` -tags ${shq(args.tags)}`;
    if (args.templates) cmd += ` -t ${shq(args.templates)}`;
    if (args.rateLimit) cmd += ` -rl ${clampNumber(args.rateLimit, 150, 1, 1000)}`;

    return await runKali(cmd, clampNumber(args.timeout, 120, 1, 3600) * 1000);
  },

  "subfinder": async (args) => {
    let cmd = `subfinder -d ${shq(args.domain)}`;
    if (args.silent) cmd += " -silent";
    if (args.recursive) cmd += " -recursive";

    return await runKali(cmd, clampNumber(args.timeout, 60, 1, 3600) * 1000);
  },

  "httpx": async (args) => {
    const targets = String(args.targets)
      .split(/[\n,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (targets.length === 0) {
      return { success: false, output: "", error: "No targets provided" };
    }
    const input = targets.map(shq).join(" ");
    let cmd = `printf '%s\\n' ${input} | httpx -silent`;

    if (args.statusCode) cmd += " -status-code";
    if (args.title) cmd += " -title";
    if (args.techDetect) cmd += " -tech-detect";
    if (args.webServer) cmd += " -web-server";
    if (args.followRedirects) cmd += " -follow-redirects";

    return await runKali(cmd, clampNumber(args.timeout, 60, 1, 3600) * 1000);
  },

  "katana": async (args) => {
    let cmd = `katana -u ${shq(args.url)} -silent`;

    if (args.depth) cmd += ` -d ${clampNumber(args.depth, 3, 1, 10)}`;
    if (args.headers) cmd += ` -H ${shq(args.headers)}`;
    if (args.jsAnalysis) cmd += " -jc";
    if (args.formExtraction) cmd += " -ef";
    if (args.scope) cmd += ` -fs ${shq(args.scope)}`;

    return await runKali(cmd, clampNumber(args.timeout, 120, 1, 3600) * 1000);
  },

  "ffuf": async (args) => {
    const wordlistMap = {
      common: `${SECLISTS}/Discovery/Web-Content/common.txt`,
      api: `${SECLISTS}/Discovery/Web-Content/api/api-endpoints.txt`,
      admin: `${SECLISTS}/Discovery/Web-Content/admin-panels.txt`,
      backup: `${SECLISTS}/Discovery/Web-Content/Common-DB-Backups.txt`,
      "raft-small": `${SECLISTS}/Discovery/Web-Content/raft-small-words.txt`,
      "raft-medium": `${SECLISTS}/Discovery/Web-Content/raft-medium-words.txt`,
      "raft-large": `${SECLISTS}/Discovery/Web-Content/raft-large-words.txt`,
    };

    const wordlist = wordlistMap[args.wordlist || "common"];
    let cmd = `ffuf -u ${shq(args.url)} -w ${shq(wordlist)} -s`;

    if (args.matchCodes) cmd += ` -mc ${shq(args.matchCodes)}`;
    if (args.filterSize) cmd += ` -fs ${shq(args.filterSize)}`;
    if (args.threads) cmd += ` -t ${clampNumber(args.threads, 40, 1, 200)}`;
    if (args.maxTime) cmd += ` -maxtime ${clampNumber(args.maxTime, 300, 1, 3600)}`;

    return await runKali(cmd, clampNumber(args.timeout, 360, 1, 7200) * 1000);
  },

  "sqlmap": async (args) => {
    let cmd = `sqlmap -u ${shq(args.url)}`;

    if (args.data) cmd += ` --data ${shq(args.data)}`;
    if (args.cookie) cmd += ` --cookie ${shq(args.cookie)}`;
    if (args.level) cmd += ` --level ${clampNumber(args.level, 1, 1, 5)}`;
    if (args.risk) cmd += ` --risk ${clampNumber(args.risk, 1, 1, 3)}`;
    if (args.dbs) cmd += " --dbs";
    if (args.tables) cmd += " --tables";
    if (args.dump) cmd += " --dump";
    if (args.batch) cmd += " --batch";
    cmd += " --random-agent";

    return await runKali(cmd, clampNumber(args.timeout, 300, 1, 7200) * 1000);
  },

  "nmap": async (args) => {
    const scanPresets = {
      quick: "-T4 -F",
      full: "-T4 -p-",
      udp: "-sU -T4",
      stealth: "-sS -T2",
      version: "-sV -T4",
      vuln: "-sV --script vuln -T4",
    };

    let cmd = `nmap ${scanPresets[args.scanType || "quick"]} ${shq(args.target)}`;

    if (args.ports) cmd += ` -p ${shq(args.ports)}`;
    if (args.scripts) cmd += ` --script ${shq(args.scripts)}`;
    if (args.serviceDetection && !args.scanType?.includes("version")) cmd += " -sV";
    if (args.osDetection) cmd += " -O";

    return await runKali(cmd, clampNumber(args.timeout, 300, 1, 7200) * 1000);
  },

  "bloodhound": async (args) => {
    let cmd = `bloodhound-python -u ${shq(args.username)} -p ${shq(args.password)} -d ${shq(args.domain)} -ns ${shq(args.dcIp)}`;

    if (args.collectionMethod) cmd += ` -c ${shq(args.collectionMethod)}`;
    if (args.outputDir) cmd += ` --zip -o ${shq(args.outputDir)}`;

    return await runKali(cmd, clampNumber(args.timeout, 600, 1, 7200) * 1000);
  },

  "crackmapexec": async (args) => {
    let cmd = `crackmapexec ${shq(args.protocol)} ${shq(args.target)} -u ${shq(args.username)} -p ${shq(args.password)}`;

    if (args.hash) cmd = `crackmapexec ${shq(args.protocol)} ${shq(args.target)} -u ${shq(args.username)} -H ${shq(args.hash)}`;
    if (args.shares) cmd += " --shares";
    if (args.users) cmd += " --users";
    if (args.groups) cmd += " --groups";
    if (args.command) cmd += ` -x ${shq(args.command)}`;

    return await runKali(cmd, clampNumber(args.timeout, 180, 1, 3600) * 1000);
  },

  "evil-winrm": async (args) => {
    if (!args.command) {
      return {
        success: false,
        output: "",
        error: "evil-winrm requires 'command' parameter for non-interactive use via MCP",
      };
    }

    let cmd = `evil-winrm -i ${shq(args.ip)} -u ${shq(args.username)}`;

    if (args.password) cmd += ` -p ${shq(args.password)}`;
    if (args.hash) cmd += ` -H ${shq(args.hash)}`;
    if (args.command) cmd += ` -c ${shq(args.command)}`;
    if (args.scriptFile) cmd += ` -s ${shq(args.scriptFile)}`;

    return await runKali(cmd, clampNumber(args.timeout, 60, 1, 1800) * 1000);
  },

  "whatweb": async (args) => {
    const aggression = clampNumber(args.aggression, 3, 1, 4);
    let cmd = `whatweb ${shq(args.url)} -a ${aggression}`;
    if (args.verbose) cmd += " --color never";

    return await runKali(cmd, clampNumber(args.timeout, 60, 1, 600) * 1000);
  },

  "chisel": async (args) => {
    const port = clampNumber(args.port, 8080, 1, 65535);
    if (args.mode === "server") {
      let cmd = `chisel server --port ${port}`;
      if (args.reverse) cmd += " --reverse";

      return {
        success: true,
        output: `Chisel server command (run manually in Kali):\n${cmd}`,
        error: "Note: Server mode requires manual execution and will run until stopped",
      };
    } else {
      if (!args.serverHost) {
        return {
          success: false,
          output: "",
          error: "Client mode requires 'serverHost' parameter",
        };
      }

      let cmd = `chisel client ${shq(args.serverHost)}:${port}`;
      if (args.remotes) cmd += ` ${shq(args.remotes)}`;

      return {
        success: true,
        output: `Chisel client command (run manually in Kali):\n${cmd}`,
        error: "Note: Client mode requires manual execution and will run until stopped",
      };
    }
  },

  "security-tools-check": async () => {
    const tools = [
      "nuclei",
      "subfinder",
      "httpx",
      "httpx-toolkit",
      "katana",
      "ffuf",
      "sqlmap",
      "nmap",
      "whatweb",
      "chisel",
      "bloodhound-python",
      "crackmapexec",
      "nxc",
      "evil-winrm",
      "node",
      "npm",
      "uv",
      "go",
    ];
    const cmd = `for t in ${tools.join(" ")}; do printf "%-18s %s\\n" "$t" "$(command -v "$t" || echo MISSING)"; done`;
    return await runKali(cmd, 15000);
  },
};

// Create MCP server
const server = new Server(
  {
    name: "wsl-security-tools",
    version: "1.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List tools handler
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: Object.entries(TOOLS).map(([name, config]) => ({
      name,
      description: config.description,
      inputSchema: config.inputSchema,
    })),
  };
});

// Call tool handler
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (!TOOL_HANDLERS[name]) {
    throw new Error(`Unknown tool: ${name}`);
  }

  try {
    const result = await TOOL_HANDLERS[name](args || {});

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              tool: name,
              success: result.success,
              output: result.output,
              error: result.error,
              arguments: args,
            },
            null,
            2
          ),
        },
      ],
    };
  } catch (error) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              tool: name,
              success: false,
              error: error.message,
              arguments: args,
            },
            null,
            2
          ),
        },
      ],
      isError: true,
    };
  }
});

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("WSL Security Tools MCP Server running on stdio (portable local mode)");
}

main().catch((error) => {
  console.error("Server error:", error);
  process.exit(1);
});
