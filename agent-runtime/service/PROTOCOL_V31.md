# ARI Gateway 3.1.0 — versioned review protocol (development branch)

## Scope and evidence
This release candidate preserves the eight A-H operating-system process entry points and the 69-test baseline at commit 2554fc8fe5a28427f9a74d77ab1f4c0bbe803259. It adds a versioned /v2 API; the original /v1 routes and cycle-v2 CLI remain compatibility interfaces with their previous semantics. Use /v2 for the new directives, routing and audit requirements. The gateway is a single-owner, on-demand review service; workers terminate after each model request. It does not install model weights, web/shell/ML/broker tools, a persistent task scheduler, a multi-tenant authorization system, or an MCP adapter. Never interpret successful model responses as proof of external work, correct predictions, or production release.

## Source of truth
- agent-runtime/directives/manifest.json: registry version and SHA-256 of each directive file. Startup and every v3.1 worker independently verify the manifest and active instructions against their trusted checkout. The effective directive hash includes the actual composed instructions, phase output schema and phase input schema in addition to the versioned manifest.
- directives/global.json, agents/A.json through H.json, projects/generic.json, prohorse.json, nq.json, modes.json: global > agent core > selected project > mode protocol > untrusted task context. User task and peer outputs are never promoted to system instructions.
- AGENT_MASTER.md: generated from core directive content. The applied commit is the repository commit containing this file (git rev-parse HEAD); no self-referential SHA is embedded.
- Add a project JSON and corresponding manifest hash to extend project knowledge; no core rewrite required. Pin the checkout/commit. Hashes detect drift against the versioned manifest, not a signature or defense against someone who can change both the manifest and code.
- service/schemas/*.schema.json: standard draft 2020-12 JSON schemas for external requests, phase inputs, phase responses and execution receipts; a fail-closed local validator implements the keywords actually used by these files.

## Routing
| /v2 command | Execution | Requests per successful first round |
|---|---|---:|
| #A through #G | Only specified agent, structured direct report and self-QC | 1 |
| #A,#C,#D | Selected agents only; caller supplies dependencies when needed; parallel DAG layers, QC1, peer QC2, selected coordinator synthesis | 3n+1 (n=selected count) |
| #H or no command | H planning, selected specialists, primary, QC1, QC2, H synthesis, final evidence gate | 3n+2 |
| #ALL or #A~#G | Same H orchestration, requires A-G all in plan | 23 |
One selected specialist in H mode is cross-reviewed by H, not replaced by H. With two or more specialists QC2 uses a peer ring. Invalid graphs, unauthorized agents, invalid JSON, duplicate response IDs, missing live receipt fields and process/provider errors block downstream phases. Selected collaboration does not infer a DAG from natural language: use dependencies in the request. Exact duplicate findings are merged and reviewer-reported conflicts/missing items retained with evidence references; semantic correctness remains unverified. Optional max_rounds=2 permits one rework cycle only when QC identifies correctable issues and the remaining budget allows it; transport failures are not retried automatically.

## Authenticated API (same loopback gateway)
Authorization: Bearer gateway token; Content-Type: application/json for POST.
- GET /health — legacy process readiness only, not live API proof.
- GET /v2/agents — registry version, hashes, agents, projects and tool permissions.
- GET /v2/schemas/request, /review, /plan, /qc, /synthesis, /receipt, /direct_input, /plan_input, /primary_input, /qc1_input, /qc2_input, /synthesis_input — versioned schemas.
- POST /v2/run — synchronous execution; task_id is a caller-generated UUID (idempotency key). Omit command for H mode. 
- GET /v2/runs/{task_id} — private persisted status/result. Each model call has its own execution_id and actual child PID; trace_id correlates the task. Input/output/final report references are JSON pointers within the private task receipt.
Same task_id + normalized request returns existing result without new model calls, including after restart; different request or test/live mode conflicts (409). One active job at a time across /v1 and /v2 (409 BUSY); /v2 persistent state-directory job count limit (429 JOB_LIMIT). UUID reservation is created before paid work. Interrupted RUNNING records are exposed as BLOCKED and require manual reconciliation, never automatic paid replay. Checkpoint writes use private temporary files and atomic rename; this is not a replicated database or a guaranteed power-loss-safe transaction system. Single process/owner only; do not share state across concurrent gateway instances.

### Example A: direct (one model call)
~~~json
{
  "task_id": "11111111-1111-4111-8111-111111111111",
  "command": "#C",
  "task": "Synthetic review: propose a validation plan for 100 chronological toy records. Do not claim external execution.",
  "project": "generic",
  "authorize": true,
  "budget": {"max_requests": 1, "max_output_tokens_per_call": 1800, "max_total_output_tokens": 1800, "max_rounds": 1}
}
~~~
### Example B: H orchestration (up to 23 model calls, one round)
~~~json
{
  "task_id": "22222222-2222-4222-8222-222222222222",
  "command": "#H",
  "task": "Synthetic review: select specialists for provenance and leakage checks on a toy chronological dataset; produce an evidence-limited plan.",
  "project": "generic",
  "authorize": true,
  "budget": {"max_requests": 23, "max_output_tokens_per_call": 1800, "max_total_output_tokens": 41400, "max_rounds": 1}
}
~~~
Generate a new task_id for a genuinely new task; do not reuse the example IDs in production.
### Selective collaboration dependency example
~~~json
{
  "task_id": "33333333-3333-4333-8333-333333333333",
  "command": "#A,#C,#D",
  "task": "Review input data, evaluation design and mathematical assumptions.",
  "project": "prohorse",
  "authorize": true,
  "dependencies": [{"agent_id":"C","depends_on":["A"]}],
  "budget": {"max_requests": 10, "max_rounds": 1}
}
~~~
A and D can run concurrently, C receives A's result. Only those three specialists may be invoked. Project directives provide review criteria, not private project history or actual data.

## Host setup and live verification
Node.js 22+ on a trusted Linux host; review checkout and pin approved commit. Create a directory outside the repository, owned by the service user, mode 0700. Set OPENAI_API_KEY and OPENAI_MODEL securely in the process environment (via protected service credentials or environment store), ARI_STATE_DIR, ARI_GATEWAY_TOKEN (32+ random characters), ARI_ALLOW_BILLABLE=YES; optional ARI_PORT=8787 and ARI_MAX_JOBS=10. Never put secrets in source, shell history, command-line arguments, chat or public logs. Run:
~~~sh
node agent-runtime/service/gateway.mjs
~~~
Listens only on 127.0.0.1. For a separately authorized client, configure TLS/authenticated reverse proxy or secure tunnel; ensure timeouts cover a full DAG execution and protect both token and receipt contents. No remote deployment is performed by this commit.

Non-billable regression:
~~~sh
node agent-runtime/route-cli.mjs --test
node agent-runtime/smoke-cli.mjs --test
node --test agent-runtime/service/gateway.test.mjs agent-runtime/service/gateway-v31.test.mjs
~~~
Actual Gateway live tests, using a private temporary loopback instance and fresh task_id, after explicit approval and valid environment credentials:
~~~sh
node agent-runtime/service/gateway-v31-live.mjs direct-c
node agent-runtime/service/gateway-v31-live.mjs orchestration
~~~
Use direct-f instead of direct-c if desired. Set ARI_ALLOW_BILLABLE=YES in the secure environment only after approval. Each command independently starts the gateway, posts a real schema-conforming payload to /v2/run, retrieves /v2/runs/{task_id}, validates the stored result and prints a sanitized receipt summary. Default temporary state is removed afterward; for private retained receipts set ARI_STATE_DIR to the protected directory before running. Logs include phase, process ID, directive hash, SHA-256 of provider request/response IDs, token usage, status and safe error code, never secret, raw prompt or response. Raw response/request IDs and contents are present only in the private receipt. If no key, invalid auth, unavailable model, invalid schema or missing live evidence, the command exits 2 and reports blocked/failed.

GitHub: after reviewed integration into main, choose Actions > ARI Gateway 3.1 live verification > Run workflow, select main and direct-c/direct-f or orchestration, check authorize_live. The workflow uses environment ari-live-smoke secret OPENAI_API_KEY and variable OPENAI_MODEL and is intentionally not billable on branch pushes or pull requests. Keep environment protected to main. A workflow on the development branch is not proof of availability on the default branch. Do not run both scenarios without explicitly authorizing their costs. Prior HTTP 401 must be fixed through a valid API key/project/model access; never bypass auth or use chat credentials.

### Expected results and acceptance
- Direct: mode=live, execution_mode=DIRECT, exactly one C or F receipt, no H, positive process_id, real provider request/response IDs, model ID, usage, directive hash, schema-valid output/self-QC, stored receipt identical; final_gate.api_connection=PASS.
- H: mode=live, execution_mode=ORCHESTRATION, H PLAN and SYNTHESIS plus n primary, n QC1, n cross-QC2, 3n+2 total unique model response IDs, dependency order enforced, only planned specialists, private receipt matches and api_connection=PASS.
- Both: validation_status=PASS denotes protocol/receipt integrity, not factual accuracy. review_status reflects review readiness, not tool execution. final_gate.external_execution=BLOCKED and release_status=BLOCKED; confirmed_cost remains unavailable. LIVE_SMOKE_PASS means real API delivery and routing only.
- Mock CI uses real child processes and HTTP, synthetic model responses; provider_request_id=null, final_gate.api_connection=BLOCKED, never counted as a live pass.

## Limits and remaining gates
Per-wave reservations cap requested model calls, maximum output tokens, request-body bytes and total bytes; provider-reported usage is recorded, not inferred. Input bytes are NOT an input-token measurement or currency estimate. Max output tokens includes provider-reported output tokens. Exact monetary charges and provider-enforced spend ceiling are not available to the service; a requested max_cost_usd is refused before calls. Configure independent provider limits and verify billed usage separately. Default no transport retries; bounded worker timeout (1–95s), 429 and 401 are explicit blockers. The /v1 job count remains legacy process-local; /v2 is the new persistent cap. Both share an admission lock. Neither cap is a currency spending cap.

Still required for final platform acceptance: real live direct and orchestration smoke receipts; approved main integration; trusted VPS/service manager, TLS/secret rotation and deployment tests; supported ChatGPT/MCP adapter and two actual sessions invoking the same deployed commit; authorized role-specific external tool execution, evidence-based task validation, durable scheduling/recovery beyond manual reconciliation; independent security and cost controls. No PASS is claimed for these unexecuted gates.
