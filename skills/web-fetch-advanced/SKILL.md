---
name: web-fetch-advanced
description: Use when webfetch fails, need to bypass bot detection, scrape JS sites, download files, or use custom headers/proxies. Multi-method web content fetching with fallback (WSL Kali native).
---

# Advanced Web Content Fetching

**PURPOSE**: Multi-method web content retrieval with automatic fallback when primary methods fail.

## When to Use This Skill

Use when:
- webfetch tool fails (rate limits, bot detection)
- Need to bypass simple anti-bot protection
- Scraping sites with JavaScript
- Downloading files
- API calls with custom headers
- Need stealth/anonymity

---

## Fetching Method Arsenal

### Method 1: MCP WebFetch (Default)

**Pros:**
- ✅ Built-in tool
- ✅ Simple to use
- ✅ Format conversion (markdown, text, html)

**Cons:**
- ❌ Rate limited by some sites
- ❌ No JavaScript execution
- ❌ Detected as bot by some sites

**Usage:**
```
Use webfetch tool directly
```

**Best For:**
- Documentation sites
- APIs
- Static content
- Government sites

---

### Method 2: curl (Default CLI on WSL Kali)

**Pros:**
- ✅ Preinstalled on Kali
- ✅ Full header and cookie control
- ✅ Proxy, TLS, HTTP/2, rate limiting
- ✅ File downloads

**Implementation:**
```bash
# Basic GET
curl -s https://example.com

# With custom User-Agent
curl -s -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" https://example.com

# Follow redirects
curl -s -L https://example.com

# With headers
curl -s -H "Accept: application/json" -H "Authorization: Bearer TOKEN" https://api.example.com

# POST request with JSON
curl -s -X POST -H "Content-Type: application/json" -d '{"key":"value"}' https://api.example.com

# Download file
curl -s -L -o output.pdf https://example.com/file.pdf

# With timeout
curl -s --max-time 30 https://example.com

# Through proxy
curl -s -x http://proxy:8080 https://example.com

# With cookies
curl -s -b "session=abc123" https://example.com

# Ignore SSL errors (for testing only!)
curl -s -k https://self-signed.example.com

# Rate limiting (bandwidth)
curl -s --limit-rate 50k https://example.com
```

**Best For:**
- API testing
- Bypassing bot detection (with custom headers)
- Proxy usage
- SSL/TLS testing
- Maximum control

---

### Method 3: Python requests

**Pros:**
- ✅ Excellent library ecosystem
- ✅ Session management
- ✅ Beautiful Soup integration
- ✅ Retry logic

**Implementation:**
```bash
# Simple GET
python3 -c "import requests; print(requests.get('https://example.com').text)"

# With headers
python3 - <<'EOF'
import requests
headers = {'User-Agent': 'Mozilla/5.0'}
r = requests.get('https://example.com', headers=headers)
print(r.text)
EOF

# Session with cookies
python3 - <<'EOF'
import requests
s = requests.Session()
s.get('https://example.com/login')  # Get cookies
r = s.get('https://example.com/protected')  # Use cookies
print(r.text)
EOF
```

**Best For:**
- Complex scraping
- Session management
- HTML parsing

---

### Method 4: Playwright Browser (JavaScript Support)

**Pros:**
- ✅ Full browser rendering
- ✅ JavaScript execution
- ✅ Bypasses most bot detection
- ✅ Can interact with page elements
- ✅ Screenshots

**Cons:**
- ❌ Slow (full browser)
- ❌ Resource intensive
- ❌ Complex for simple tasks

**Implementation:**
```
Use playwright MCP tools (navigate, snapshot, click, screenshot)
```

**Best For:**
- JavaScript-heavy sites (SPAs)
- Sites with bot detection
- Interactive content
- When you need to click/fill forms

---

## Automatic Fallback Strategy

```markdown
ATTEMPT 1: webfetch (fastest)
    ↓ If fails (429, timeout, error)

ATTEMPT 2: curl with realistic headers (stealth)
    ↓ If fails (blocked at TLS/bot level)

ATTEMPT 3: Python requests with session/cookies
    ↓ If still blocked

ATTEMPT 4: Playwright (full browser)
    ↓ If fails (JavaScript errors)

FALLBACK: Report failure with details
```

### Implementation Example

**Scenario:** User asks to fetch https://target.com

```bash
# Try Method 1: webfetch tool first (fastest)

# If 429 or timeout — curl with stealth headers:
curl -s -L \
  -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36" \
  -H "Accept: text/html,application/xhtml+xml" \
  -H "Accept-Language: en-US,en;q=0.9" \
  -H "Referer: https://google.com" \
  https://target.com

# If JavaScript required: use playwright MCP tools
```

---

## Stealth Techniques

### Bypass Basic Bot Detection

**1. Realistic User-Agent:**
```
Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36
```

**2. Full Header Set:**
```bash
curl -s -L https://target.com \
  -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" \
  -H "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8" \
  -H "Accept-Language: en-US,en;q=0.9" \
  -H "Accept-Encoding: gzip, deflate, br" \
  -H "DNT: 1" \
  -H "Referer: https://www.google.com/search?q=target+site" \
  --compressed
```

**3. Random Delays:**
```bash
# Between requests: 1-3 seconds
sleep $((RANDOM % 3 + 1))
```

**4. Referer Spoofing:**
```bash
-H "Referer: https://www.google.com/search?q=target+site"
```

---

## Special Use Cases

### Case 1: Download Large Files

```bash
curl -L -o file.zip --progress-bar https://example.com/largefile.zip
# or
wget -c https://example.com/largefile.zip -O file.zip
```

### Case 2: Scrape API with Pagination

```bash
for page in $(seq 1 10); do
  curl -s \
    -H "Authorization: Bearer TOKEN" \
    "https://api.example.com/items?page=$page" >> data.json
  sleep 2  # Rate limiting
done
```

### Case 3: Bypass Cloudflare Basic Protection

**Best Method:** Playwright browser

```
1. playwright navigate to target
2. playwright wait_for (wait for challenge)
3. playwright snapshot (get content after JS loads)
```

### Case 4: Get Data Behind Login

```python
import requests

s = requests.Session()

# Login
login_data = {'username': 'user', 'password': 'pass'}
s.post('https://example.com/login', data=login_data)

# Now authenticated
r = s.get('https://example.com/protected/data')
print(r.text)
```

---

## Performance Comparison

| Method | Speed | Stealth | JS Support | Resource Usage |
|--------|-------|---------|------------|----------------|
| webfetch | ⚡⚡⚡ Fast | 🥷 Low | ❌ No | 💻 Low |
| curl | ⚡⚡⚡ Fast | 🥷🥷 Medium | ❌ No | 💻 Low |
| Python requests | ⚡⚡ Medium | 🥷🥷 Medium | ❌ No | 💻 Medium |
| Playwright | ⚡ Slow | 🥷🥷🥷 High | ✅ Yes | 💻💻💻 High |

---

## Troubleshooting

### Error: 429 Too Many Requests

**Solution:**
1. Add delays between requests
2. Use different User-Agent
3. Try through proxy
4. Use Playwright (appears as real browser)

### Error: SSL Certificate Error

**Solution:**
```bash
# curl: Ignore SSL (testing only!)
curl -k https://target.com
```

### Error: Timeout

**Solution:**
```bash
# Increase timeout
curl --max-time 60 https://slow-site.com
```

### Error: Blocked by Cloudflare/Bot Detection

**Solution:**
1. Use Playwright (full browser)
2. Add realistic headers
3. Use proxy/VPN
4. Add cookies from real browser session

---

## Summary

**Quick Decision Tree:**

```
Need JavaScript? → Playwright
Need speed? → curl
Need stealth? → Playwright or curl with headers
Need file download? → curl -L -o / wget -c
Need API call? → curl or Python requests
Site blocking you? → Try fallback chain
```

**Always Available Methods:**
1. ✅ webfetch (MCP tool)
2. ✅ curl (Kali)
3. ✅ Python requests
4. ✅ Playwright (if MCP enabled)

**Never rely on single method - always have fallbacks!** 🎯
