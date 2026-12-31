---
name: api-security
description: Use when testing REST, GraphQL, gRPC, or WebSocket APIs in an authorized engagement: discovery, auth/token flaws, JWT/OAuth issues, BOLA/BFLA, mass assignment, injection, SSRF, rate limits, race conditions, business logic. Works with curl, ffuf, nuclei, katana and the WSL Kali toolchain.
---

# API Security Testing

Authorized engagements only. Load `scope-roe` first; record targets and rate limits, and store all output in `engagements/<slug>/evidence/api/`. Keep test accounts provided by the client; never use real user data beyond proof.

## Tooling

```bash
export PATH="$HOME/.local/bin:$PATH"
# curl, ffuf, nuclei, katana, httpx, sqlmap, gau, waybackurls, jq, python3
# wordlists: $HOME/.local/share/seclists/Discovery/Web-Content/
```

## Phase 1 — Discovery & inventory

- OpenAPI/Swagger: `/swagger.json`, `/openapi.json`, `/api-docs`, `/v2/api-docs`, `/v3/api-docs`, `/swagger-ui/`, `/docs`
- GraphQL: `/graphql`, `/graphiql`, `/api/graphql`, introspection query
- gRPC: reflection (`grpcurl list`), `.proto` files in repos/JS
- From JS bundles: `katana -u <url> -jc -silent`, `gau <domain>`, `waybackurls <domain>`, grep for `/api/`, `fetch(`, `axios`, endpoint strings
- Fuzz base paths with ffuf:

```bash
ffuf -u https://target.com/FUZZ -w $HOME/.local/share/seclists/Discovery/Web-Content/common.txt -mc 200,201,204,301,302,401,403,405 -fs 0
ffuf -u https://target.com/api/FUZZ -w $HOME/.local/share/seclists/Discovery/Web-Content/api/api-endpoints.txt -mc all -fc 404
```

- Check methods per endpoint: `OPTIONS`, `TRACE`, `405 Allow` headers, hidden verbs.
- Versioning: `/v1/` → `/v2/` → `/v3/`, beta/internal endpoints, mobile API hosts (`api.`, `internal.` discovered via DNS/recon).

Record each endpoint + method + auth requirement in `state.md`/`attack-graph.md`.

## Phase 2 — Authentication & token testing

- **JWT**: decode (`cut -d. -f1-2 | base64 -d`), inspect `alg`, `kid`, `jku`, `x5u`, expiry, `aud`, `iss`.
  - Try `alg: none`; RS256→HS256 confusion with public key; `kid` path traversal / SQLi; weak HMAC secret cracking (hashcat `-m 16500`) only on engagement tokens; expired token reuse; missing signature verification.
  - Tamper claims: `sub`, `role`, `tenant`, `exp`, `email` — check server-side authorization, not just UI.
- **OAuth2 / OIDC**: `redirect_uri` manipulation (open redirect, prefix/suffix, `@`, path traversal), missing `state`/PKCE, token leakage via Referer, authorization code reuse, scope escalation, implicit flow in 2026.
- **API keys**: query param vs header leakage, keys in JS/source maps, keys in logs, key rotation/scope.
- **Session/cookie**: flags (`Secure`, `HttpOnly`, `SameSite`), token in localStorage vs HttpOnly cookie; session fixation after login.
- **MFA/2FA**: response manipulation, backup codes, bypass via direct API step skip.

## Phase 3 — Authorization (highest-value API bugs)

- **BOLA/IDOR**: with two accounts (A/B), swap object IDs (`/users/{id}`, `/invoices/{id}`, `/orders/{id}`), UUIDs vs sequential, nested resources (`/users/A/orders/B`). Also test missing IDs, negative/0, wildcard `*`.
- **BFLA**: low-priv user calls admin endpoints (same path, `/admin/...`, different HTTP method, internal headers, GraphQL mutations).
- **Tenant isolation**: change `tenant_id`, org header, subdomain, JWT claim.
- **Mass assignment / property-level auth**: add extra JSON fields (`role`, `is_admin`, `verified`, `balance`, `owner_id`, `status`) to create/update; try arrays/objects/null.
- **Hidden parameters**: common names (`debug`, `admin`, `internal`, `preview`, `dry_run`), discover from API docs/JS.
- Test unauthenticated, expired, and lowered-privilege tokens for every request.

## Phase 4 — Input handling & server-side bugs

- **Injection**: SQLi (`sqlmap -u <url> --batch --level 2 --risk 1` or manual), NoSQLi (`{"$ne":""}`, `{"$gt":""}`), command/template injection in fields.
- **SSRF**: URL fields, webhooks, image fetch, PDF generators, `redirect_uri`, GraphQL fetchers. Use a callback listener you control; probe metadata `169.254.169.254`, localhost, internal hosts (only in-scope).
- **XXE**: XML/SOAP endpoints, SVG/file parsers.
- **Path traversal / file read**: download endpoints, `file=`, `path=`, `template=`.
- **GraphQL**: introspection enabled; field suggestions; query batching/aliases for rate-limit bypass; deeply nested queries (DoS risk — avoid heavy payloads without approval); mutations missing authz; `__typename` leaks.
- **Rate limits**: brute-force/OTP/password reset endpoint behavior with low request counts; document threshold without causing outage.
- **Race conditions**: parallel requests on coupon/refund/invite/withdrawal flows (use small concurrency: ≤10), check for double-spend/duplicate actions.
- **Business logic**: negative quantities, price/currency tampering, step skipping (call step 3 directly), coupon stacking, trial abuse.

## Phase 5 — Evidence & finding creation

- Save request/response pairs: `curl -sS -D headers.txt -o body.txt ...`, or copy raw HTTP.
- Redact tokens/cookies in files going into the report (keep raw in `evidence/api/` only if client allows; otherwise redact immediately).
- Create `candidate` finding in `findings.md` with reproduction steps, affected endpoint, impact, MITRE (T1190, T1078, T1552, T1098...) and evidence path.
- Hand to `exploit-validator` before reporting.

## Quick checklist

- [ ] API inventory complete (openapi / graphql / JS / wayback)
- [ ] Auth bypass on every endpoint with lower-priv token
- [ ] IDOR/BOLA tested with 2 accounts
- [ ] Mass assignment / hidden params tested
- [ ] JWT/OAuth/API key issues checked
- [ ] Rate limit / race / business logic reviewed
- [ ] All evidence saved + findings ledger updated
