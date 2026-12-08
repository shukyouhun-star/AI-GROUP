# ARI API execution environment v2.1

The public repository contains generic review code only. GitHub-hosted runner provides an opt-in synthetic connectivity test; it is not a production host or a persistent agent service. No user project input, source, logs, API keys or research datasets are accepted by the public smoke workflow.

## Configure once (account owner)
1. OpenAI API platform: choose a project, verify billing and permitted model; create a restricted project key. ChatGPT billing is separate. Budget alerts alone are not hard spend caps. If available, explicitly enable the project hard limit and a dedicated key spend limit; verify the settings. See https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform. Never send keys via chat or commit them.
2. GitHub Settings > Environments: create ari-live-smoke, restrict deployment branches to main, configure environment secret OPENAI_API_KEY and environment variable OPENAI_MODEL. Enable required reviewer if available and appropriate. Review workflow source before approving. Do not set repository-wide secrets for this example. Never enable debug logs for live runs.
3. Actions > ARI independent AI smoke test > Run workflow > main. First keep live=false (mock tests only). For a paid test, explicitly select live=true, after confirming cost and authorization. The live step runs one cycle with a maximum of 15 API requests; no automatic retry or scheduled run. The test accepts no private data and prints only counts and status. GitHub Actions public logs are not private.

## Local trusted host
Node.js 22+: node agent-runtime/smoke-cli.mjs --test. For authorized smoke only, configure OPENAI_API_KEY and OPENAI_MODEL in private process environment, set ARI_ALLOW_BILLABLE=YES, then node agent-runtime/smoke-cli.mjs --live. To retain private per-response IDs and checkpoints, use the existing cycle-cli.mjs with approved task and private output directory as described in PROCEDURE-v2.md. Do not upload those records to the public repository.

## Interpretation
TEST_PASSED = control tests only. connectionPassed=true in live mode requires 7 primary + 7 cross-review + 1 H response, distinct IDs, order, and completed response status. It confirms response delivery only, not factual correctness, actual external tool execution or business/model release. Production remains blocked until independent actual tests and approval. If credentials, permissions, billing or model availability are missing, stop and report BLOCKED. Workflow installation alone is not a verified runner execution.

## Safe failure diagnostics (v2.1.1)
The smoke summary now includes requestsAttempted and allowlisted error counts by phase. It never prints API keys, raw API messages or response IDs. HTTP_401 suggests authentication failure; HTTP_403 suggests permissions; HTTP_404 can indicate model or endpoint availability; HTTP_429 can indicate rate or quota limits; network/timeout errors require connectivity diagnosis. These are diagnostic possibilities, not conclusive causes. Do not automatically retry. A new run on main is required after code updates; rerunning an old workflow uses its original commit.
