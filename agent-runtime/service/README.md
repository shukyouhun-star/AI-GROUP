# ARI gateway v3 — process-isolated review service candidate

This is a generic, authenticated, single-owner review service, NOT a deployed autonomous agent platform. Eight entry points A-H run as separate OS child processes per API request. Processes terminate after one request; they are not eight persistent VPS daemons. Role definitions are preserved in cycle-v2.mjs. Workers do not have web, shell, ML execution, GitHub write or other external tool access. H full cycle uses the existing primary/QC2/synthesis gates. No release is approved automatically.

## Test without credentials
Node.js 22+ from root: node --test agent-runtime/service/gateway.test.mjs
The tests launch real local HTTP and child processes, with synthetic mock responses only. No paid calls.

## Trusted Linux host setup (not executed by this commit)
1. Resolve HTTP 401: put valid OPENAI_API_KEY and OPENAI_MODEL in ari-live-smoke environment; ensure model access and API billing. Run existing main smoke with live=true and require 15 unique complete responses. Never expose key to chat or source.
2. Check out approved commit. Create owner-only directory OUTSIDE repo (mkdir -m 700 /private/ari-state). Configure environment securely: ARI_STATE_DIR absolute path, ARI_GATEWAY_TOKEN random 32+ characters, OPENAI_API_KEY, OPENAI_MODEL, ARI_ALLOW_BILLABLE=YES, optional ARI_PORT=8787 and ARI_MAX_JOBS=10. Use service manager and a protected environment/credential store. Do not put credentials on command line or in public repo.
3. Start node agent-runtime/service/gateway.mjs. Binds 127.0.0.1 only. Use authenticated HTTPS reverse proxy or secure tunnel for remote clients. Never expose unauthenticated HTTP. Restrict proxy access to owner, set response timeout >300s, protect data and tokens. Do not attach a public anonymous tool.
4. Authenticate GET /health; it does NOT verify API connection. POST /v1/run JSON {"command":"#A","task":"approved synthetic test","authorize":true}; Authorization: Bearer <gateway token>. #A..#G, comma subset, #ALL, #A~#G are direct reviews. #H performs one full cycle with optional issue manifest (max 15 API calls). One job at a time, max 10 jobs per process by default; this resets on restart and is NOT a spend cap. API provider billing remains separate. No automatic retries.
5. GET /v1/runs/{sessionId} reads the private saved result with the same authorization. Results survive service restart, but RUNNING receipts after a crash require operator reconciliation; no automatic resume or repeated paid requests. Never publish receipts. This is single-owner, not multi-tenant; no per-user isolation. Request body limit 64KiB. No arbitrary executable names accepted.
6. Connect ChatGPT through a supported, authorized remote tool integration that invokes the gateway. Tags alone cannot activate code. The adapter, VPS/service management, TLS and real two-session test are separate acceptance gates. No native ChatGPT model weights or running ChatGPT instance are stored in GitHub.
7. Release gates: live API response, independent tool execution with approved project inputs, reproducible tests and explicit approval. For PROHorse E, do not expose private race data or promote unvalidated models. GitHub public repository stores generic code only.

## Acceptance
- Per-agent process tests, HTTP auth, parallel subset and full H, failure isolation, persistent receipts: CI mock evidence.
- Actual AI responses and model access, TLS/host hardening, role tools, persistent autonomous job scheduling, ChatGPT connector and cross-session live invocation: NOT VERIFIED until actual deployment evidence.


## New versioned API
See [PROTOCOL_V31.md](PROTOCOL_V31.md) for the 3.1 directives registry, /v2 routes, receipt schema, selected/H orchestration, live verification and deployment blockers. The original /v1 behavior above is retained as a legacy compatibility interface.
