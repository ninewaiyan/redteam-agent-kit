---
name: output-distill
description: Use when scan/analysis output is large (nmap, nuclei, ffuf, httpx, dirsearch...) and could drain the context window/token budget. Teaches how to keep raw output in evidence files, read only compact parsed results, and query/distill saved evidence with evidence_query or shell filters.
---

# Output Distill — Never Drain Tokens on Raw Scan Output

Big tool output (nmap, nuclei, ffuf, httpx, katana, sqlmap) is **evidence, not
context**. Save it to disk, extract only the facts you need, and carry those
facts into `findings.md` / `reports/`.

## Golden rules

1. **Raw output stays on disk.** With `redteam-ops` `tool_run`, raw stdout/stderr
   is **not returned by default** — only the compact `parsed` summary + stats.
   Do **not** set `raw:true` unless you truly need a specific line. The evidence
   path is in `evidence` / `evidenceHint`.
2. **Look at the parsed summary first.** e.g. nmap → `parsed.openPorts`,
   nuclei → `parsed.findings` + `severities`, httpx → `parsed.hosts`.
   Keep `maxItems` small for a first look (10–20).
3. **Long scans → background + poll small.**
   `tool_run({..., background:true})` → `job_status({jobId, tailLines:5})`.
   Never ask for the full log in a job status.
4. **Query saved evidence instead of dumping it.**
   Use `evidence_query`:
   - `mode:"stats"` — know size first (`lines`, `bytes`)
   - `mode:"extract"` with `kind:"ports|urls|hosts|findings|emails|all"` — regex-extracted, deduped, capped list
   - `mode:"grep"` with `pattern` + `max` + `context` — line-numbered matches
   - `mode:"head|tail"` with `max` — tiny slice only
5. **Aggregate into notes, not transcripts.** Write unique hosts/ports/URLs/
   findings into the engagement `findings.md`; keep only representative lines
   and evidence paths in the final report.

## redteam-ops examples

```jsonc
// compact result (default): no stdout, only parsed + stats + evidence path
{ "tool": "tool_run", "params": { "tool": "nmap", "params": { "target": "10.0.0.5", "scanType": "version" } } }

// first look at big result: cap arrays
{ "tool": "tool_run", "params": { "tool": "nuclei", "params": { "target": "https://app.example", "severity": "medium" }, "maxItems": 15 } }

// inspect only what matters from the saved file
{ "tool": "evidence_query", "params": { "file": "nmap-20261231-....txt", "mode": "extract", "kind": "ports", "max": 50 } }
{ "tool": "evidence_query", "params": { "file": "nuclei-20261231-....txt", "mode": "grep", "pattern": "CVE-\\d{4}-\\d+|critical|high", "max": 20 } }
{ "tool": "evidence_query", "params": { "file": "ffuf-20261231-....txt", "mode": "grep", "pattern": "Status: (200|403)", "max": 30 } }

// only when you genuinely need raw text (still truncated)
{ "tool": "tool_run", "params": { "tool": "whatweb", "params": { "url": "https://app.example" }, "raw": true } }

// background job with a tiny tail
{ "tool": "job_status", "params": { "jobId": "job-1", "tailLines": 5 } }
```

## Shell pipelines (for direct tools / wsl-security-tools)

Always pipe through a cap/filter when running tools outside `redteam-ops`:

| Tool | Token-safe command |
|---|---|
| nmap | `nmap -T4 -F --open -oN /tmp/nmap.txt <t>; grep -E '^[0-9]+/' /tmp/nmap.txt` |
| nmap (big) | `nmap -T4 -p- --open -oX /tmp/nmap.xml <t>` then parse with `grep`/Python in a file, print only `<port` lines |
| nuclei | `nuclei -u <t> -silent -jsonl -severity medium,high,critical -rl 80 > out.jsonl; wc -l out.jsonl; head -20 out.jsonl` (then `jq`/grep fields) |
| httpx | `httpx -silent -json < hosts.txt > out.jsonl; jq -r '[.url,.status_code,.title]|@tsv' out.jsonl | head -40` |
| ffuf | `ffuf -u <url>/FUZZ -w <wl> -s -of json -o ffuf.json; jq -r '.results[:30][] | [.url,.status,.length]|@tsv' ffuf.json` |
| katana | `katana -u <url> -silent -jsonl -d 2 > crawl.jsonl; wc -l crawl.jsonl; head -30 crawl.jsonl` |
| sqlmap | `sqlmap -u <url> --batch --level 1 --risk 1 > sqlmap.txt 2>&1; grep -E 'Parameter:|Type:|vulnerable|Payload:' sqlmap.txt | head -20` |
| generic | `... > /tmp/out.txt 2>&1; wc -l /tmp/out.txt; head -30 /tmp/out.txt; grep -ic <pattern> /tmp/out.txt` |

Rules of thumb: **`head -N` (N ≤ 30), `grep -E`, `sort -u`, `wc -l`, `jq -c`**
for any output before it enters the chat. Count first, sample second.

## When you do need details

- Ask a specific question: "which ports are open?", "which URLs returned 200?",
  "which findings are high/critical?" → answer with a small table (≤ 20 rows).
- Summarize counts + top items; reference `evidence/ops/<file>` for the full data.
- If output is still huge, query again with a narrower `pattern` / smaller `max`.

## Anti-patterns

- ❌ `cat` a 5 MB nmap/nuclei JSON or ffuf output into the chat.
- ❌ `tool_run` with `raw:true` for a full scan "just in case".
- ❌ Returning 300 parsed results at once — cap with `maxItems` and summarize counts.
- ❌ Leaving credentials/tokens from raw logs in notes (redact; `redteam-ops` already redacts sensitive command params).
