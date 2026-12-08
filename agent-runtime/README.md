# Independent AI reviewer runtime v1.0.0

Generic review runner for Node.js 22+. Seven distinct stateless Responses API requests (A-G) run concurrently, followed by a separate H synthesis request only if all seven responses are complete and IDs are distinct. This is not a native ChatGPT Project skill or a persistent autonomous agent service. The workers have no tool permissions or external actions; they review supplied text only. The H response is a synthesis, not an independent proof of correctness.

## Test without credentials or charges

```sh
node agent-runtime/cli.mjs --test
```

Tests use injected mock responses, never live AI calls. They exercise parallel dispatch, duplicate ID rejection, incomplete/empty response rejection, worker and H failures, missing credentials, invalid task and explicit test mode. A test PASS is not live API proof.

## Live execution (explicit, potentially billable)

On a trusted server, configure OPENAI_API_KEY securely in the process environment and OPENAI_MODEL to an available API model. Do not paste keys in chat, commit keys, or store them in client apps. Review costs and data handling before running. Send only approved, non-sensitive task text, <=12000 characters. The output path must not exist; use a private directory outside the repository. Example:

```sh
node agent-runtime/cli.mjs --live /private/task.txt /private/run-001.json
```

No automatic retries; each request has a 90s timeout and max_output_tokens=1800. The program exits 2 on failure. Results include per-agent response IDs, time bounds, usage if supplied, and individual outputs. LIVE_RESPONSES_RECEIVED confirms response delivery, not analysis accuracy or actual external tool execution. API billing is separate from ChatGPT. No scheduled jobs, deployments or actual betting actions. Do not publish private input/output or credentials.

API reference: https://developers.openai.com/api/reference/resources/responses/methods/create
