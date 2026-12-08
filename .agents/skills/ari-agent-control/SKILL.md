---
name: ari-agent-control
description: Coordinate A-G independent reviews, cross-QC, bounded rework and session carryover using the generic runtime when authorized.
---

# ARI agent control v2.0.0

1. Preserve approved project instructions, data and all required gates. Read agent-runtime/PROCEDURE-v2.md and use cycle-cli.mjs for the v2 review workflow. Legacy cli.mjs remains available.
2. Assign stable issue ID, owner and acceptance criteria. A-G roles: planning/data; domain/business; ML; mathematics/statistics; independent evaluation; engineering; QC/security. H controls the process. Preserve prior unresolved issues.
3. Run --test first. With explicit API/budget/data authorization and valid credentials, execute --live using a private task, issue manifest and new private JSONL path. Supply prior session JSONL to carry open issues. Do not send sensitive data or run automatically.
4. Execute seven primary requests, seven independent cross-QC requests, then H. Failed, incomplete, duplicate or malformed responses block the relevant gate. REWORK loops within the authorized limit; external blockers are retained. Record real response IDs and checkpoint evidence.
5. Review-ready is not engineering completion. Agents lack external execution tools in this version. Actual ML, source changes, data checks, regression, deployment and acceptance must be executed in authorized environments, with independent evidence. Never close issues or claim PASS from reviewer text alone.
6. ChatGPT Projects do not automatically run repository code. If no API or shell environment exists, report BLOCKED, not live execution. Preserve existing specialized gates and never substitute simulation for actual verification.

## Explicit agent routing (v2.2.0)
- `#A` through `#G`, comma-separated tags (e.g. `#A,#C,#F`), or `#ALL` / `#A~#G`: use `node agent-runtime/route-cli.mjs --live '#A' /private/task.txt /private/new-result.json` only in an authorized runtime. Direct routing does not run cross-QC or H synthesis. For #H full review/approval coordination, use the existing cycle CLI and release gates; never equate reviewer responses with approval.
- Run `node agent-runtime/route-cli.mjs --test` before live use. Each new invocation generates a session ID; outputs are private and no prior conversation is injected. To carry unresolved issues across sessions use the existing cycle CLI with explicit prior JSONL.
- Tags in arbitrary ChatGPT chats do not invoke GitHub code by themselves. A configured, authenticated execution tool/service must invoke the CLI; no such global registration or persistent hosting is provided by this file. Never report live success without real response evidence.
