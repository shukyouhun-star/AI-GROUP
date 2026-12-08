# ARI independent review and continuous improvement v2.0.0

## Scope
This generic runtime coordinates independent review requests, not autonomous engineering or trading agents. A-G roles: planning/data, domain/business, ML, math/statistics, independent evaluation, engineering, QC/security. H consolidates. Approved project specifications and gates remain authoritative. No private project data, source, keys or results belong in a public repository.

## Workflow
1. Preflight: establish requirements, baseline version, scope, applicable acceptance criteria, private input and approved budget. Each issue has stable id, owner, title. Previous session unresolved issues are merged; identity changes are rejected. No AI response automatically closes an issue.
2. Primary: seven independent parallel requests with shared task and owner-specific issues. Record unique response IDs, timestamps and status.
3. QC2: seven fresh independent parallel requests, each reviewing a different primary owner (A reviews B, ..., G reviews A). Each review must cover all target issue IDs exactly once, and return READY/REWORK/BLOCKED with reasons. Reject incomplete/duplicate/malformed/missing responses. H receives results only after both waves complete.
4. H synthesis: compare contradictions and prescribe rework. REWORK triggers a new cycle with prior findings; external blockers halt. Default two rounds, hard limit three; at most 15 requests per round, 45 per run. No unlimited retries. Previous checkpoint is preserved as JSONL and passed explicitly in the next session. A new session does not run automatically.
5. Actual engineering: authorized environment must execute data checks, ML training and temporal holdout tests, application/HTTP/UI regression tests and rollback tests. Record commands, code/data versions, logs, actual exit status and evidence. AI reviewers have no tools in this version. Do not treat review-ready as evidence.
6. Release: keep production baseline until real independent evidence satisfies all approved acceptance criteria. For ML, compare identical samples/metrics, leakage controls, uncertainty and regression; do not promote inferior or unproven challengers. For business/service, verify customer requirements, security/privacy, deployment and recovery. Human/authorized release approval is separate. Runtime always reports BLOCKED_EXTERNAL_EVIDENCE_AND_APPROVAL; it cannot certify or deploy.

## Tests (no charges)
Node.js 22+: from repository root, node agent-runtime/cycle-cli.mjs --test. Includes legacy tests and v2 injected/mock tests. No real API execution.

## Authorized live review only
On trusted server configure OPENAI_API_KEY and OPENAI_MODEL through secure environment; obtain explicit budget and set ARI_ALLOW_BILLABLE=YES. Live review sends approved task text and review outputs to API. API costs separate from subscription. No keys in chat or repository. Use private directory outside repository (0700) and new output path (0600). issues JSON example: [{"id":"ISSUE-1","owner":"C","title":"Compare baseline and challenger"}].

node agent-runtime/cycle-cli.mjs --live /private/task.txt /private/issues.json /private/session-001.jsonl - 2

Resume by supplying prior JSONL as fourth positional path after output: node agent-runtime/cycle-cli.mjs --live /private/task.txt /private/issues.json /private/session-002.jsonl /private/session-001.jsonl 2

No automatic issue closure, scheduler, shell, tools, GitHub write or production deployment by agents. A reviewer can be wrong; independent request IDs are not independent evidence. If access or credentials are absent, report BLOCKED; never fabricate IDs or tests. A damaged/truncated final checkpoint must be repaired from the last intact JSONL record by an operator, preserving original logs.
