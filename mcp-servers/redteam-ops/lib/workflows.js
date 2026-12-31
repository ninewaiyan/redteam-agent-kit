// Built-in multi-step workflows (HexStrike-style playbooks, scope-gated per step).
import net from "net";
import { extractHost } from "./scope.js";

function isIp(host) {
  return net.isIP(host) !== 0;
}

const cleanTarget = (v) => String(v ?? "").trim();

export const WORKFLOWS = {
  recon: {
    description: "Subdomain enumeration (subfinder, for domains) then HTTP probing (httpx). Optional nuclei.",
    async run(ctx) {
      const target = cleanTarget(ctx.target);
      const host = extractHost(target);
      const steps = [];
      let hosts = [target];

      if (!isIp(host) && !target.includes("://")) {
        const sub = await ctx.runStep("subfinder", { domain: host, silent: true });
        steps.push({ step: "subfinder", result: sub });
        const subs = sub?.parsed?.subdomains || [];
        if (subs.length) {
          const maxHosts = ctx.options.maxHosts || 100;
          hosts = [...subs.slice(0, maxHosts), host];
        }
      }

      const probe = await ctx.runStep("httpx", {
        targets: hosts.join(","),
        statusCode: true,
        title: true,
        techDetect: true,
        followRedirects: true,
      });
      steps.push({ step: "httpx", result: probe });

      if (ctx.options.vulnScan === true) {
        const live =
          probe?.parsed?.hosts
            ?.filter((h) => h.status && h.status < 500)
            .map((h) => h.url)
            .slice(0, 5) || [];
        const scanTargets = live.length ? live : [hosts[0]];
        const nucResults = [];
        for (const t of scanTargets) {
          nucResults.push(
            await ctx.runStep("nuclei", { target: t, severity: ctx.options.severity || "medium" })
          );
        }
        steps.push({ step: "nuclei", result: nucResults, scanned: scanTargets });
      }
      return { workflow: "recon", target, steps };
    },
  },

  "web-quick": {
    description: "Quick web pass: whatweb fingerprint → ffuf content discovery → nuclei (medium+).",
    async run(ctx) {
      const target = cleanTarget(ctx.target);
      const steps = [];
      const skip = new Set(ctx.options.skip || []);

      if (!skip.has("whatweb")) {
        steps.push({ step: "whatweb", result: await ctx.runStep("whatweb", { url: target }) });
      }
      if (!skip.has("ffuf")) {
        const fuzzUrl = target.includes("FUZZ") ? target : target.replace(/\/+$/, "") + "/FUZZ";
        steps.push({
          step: "ffuf",
          result: await ctx.runStep("ffuf", {
            url: fuzzUrl,
            wordlist: ctx.options.wordlist || "common",
            matchCodes: ctx.options.matchCodes || "200,204,301,302,307,401,403",
            threads: ctx.options.threads || 30,
            maxTime: ctx.options.maxTime || 240,
          }),
        });
      }
      if (!skip.has("nuclei")) {
        steps.push({
          step: "nuclei",
          result: await ctx.runStep("nuclei", {
            target,
            severity: ctx.options.severity || "medium",
            rateLimit: ctx.options.rateLimit || 100,
          }),
        });
      }
      return { workflow: "web-quick", target, steps };
    },
  },

  "port-scan": {
    description: "Nmap port scan (quick/version/vuln) with optional ports/scripts.",
    async run(ctx) {
      const target = cleanTarget(ctx.target);
      const params = {
        target,
        scanType: ctx.options.scanType || "quick",
      };
      if (ctx.options.ports) params.ports = ctx.options.ports;
      if (ctx.options.scripts) params.scripts = ctx.options.scripts;
      if (ctx.options.serviceDetection) params.serviceDetection = true;
      if (ctx.options.osDetection) params.osDetection = true;
      const res = await ctx.runStep("nmap", params);
      return { workflow: "port-scan", target, steps: [{ step: "nmap", result: res }] };
    },
  },
};

export const WORKFLOW_NAMES = Object.keys(WORKFLOWS);
