---
name: ari-agent-control
description: Coordinate independent A-G review requests and H synthesis using the repository's generic agent runtime when execution permissions and credentials are available.
---

# Independent agent execution

1. Read applicable approved project specifications before selecting work. Do not replace specialized requirements or lower their gates. Keep private project files outside the public repository.
2. Use agent-runtime/cli.mjs with Node.js 22+ in an authorized server environment. Run --test to verify the dispatcher; test responses are not live AI execution.
3. For authorized billable execution, verify model availability, credentials, task-data permission and budget. Run --live with a private task file and a new private output path. Never expose credentials or private results. Do not run automatically without authorization.
4. A-G are independent requests sharing only the task input. H receives their completed outputs after all seven finish. A failed or duplicate response blocks normal completion. These reviewers do not have external tools in v1.0.0.
5. Verify unique live response IDs, mode, individual statuses and H status. Report delivery separately from analysis correctness, external tool execution, ML training and project-specific acceptance gates. Missing credentials or unavailable execution are BLOCKED, not PASS. Never invent response IDs or substitute role-play for live calls.
6. ChatGPT Projects do not execute this file or repository code automatically. If no authorized shell/API runtime exists, state the blocker and give the explicit execution command; do not claim independent AI calls occurred.
