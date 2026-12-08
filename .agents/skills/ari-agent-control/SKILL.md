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
