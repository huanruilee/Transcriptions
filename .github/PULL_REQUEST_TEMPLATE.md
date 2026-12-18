## Linked Work

Closes #

- Milestone:
- Implementer/agent:
- Commit author email:

## Change

- [ ] The scope is limited to the linked issue and milestone.
- [ ] Contract tests were added or updated before production code/data.
- [ ] Candidate, production, and publication states are explicitly distinguished.

## Evidence

- Targeted test command and result:
- Full regression command and result:
- Data/provenance checks:
- Deployment impact:

## Independent Review

- Reviewer/agent:
- Reviewed commit SHA:
- Verdict: `PASS`, `FAIL`, or `BLOCKED`
- Remaining risks or manual-review items:

The implementer and reviewer must use separate workspaces. A comment or green
structural test does not by itself establish transcript-content acceptance.

## Release acceptance — required for every agent

Follow [the release standard](../docs/RELEASE_ACCEPTANCE.md). Docs/tools-only changes
may mark transcript-specific fields N/A with a scope explanation; never use N/A
for changed session content or reader behavior.

### Before merge
- Canonical task ID / owner / protected dirty files:
- Course/session and exact allowed derivatives (or docs-only scope):
- Candidate/strict mode / actual authorization reference / remaining limitations:
- Source inventory, reviewer access/authorization, rawText/audio/ledger checks (not synthetic proof):
- Exact precommit HEAD / index tree / diff SHA256 / context SHA256:
- Reference the existing [test manifest and preflight](../docs/RELEASE_ACCEPTANCE.md#local-checks) by revision and digest. Summarize exits and skips without publishing private logs:
- Separate content / evidence / reader reviewers and evidence:
- Early real preview / visible native-download capture / all gap ranges:
- Strict or precommit review — Codex gpt-6.1-sol mode-bound receipt and immediate precommit --check:
- If using [candidate deferral](../docs/RELEASE_ACCEPTANCE.md#candidate-review-timing), record review_mode, deferred-to-postpublish, prior tracking issue, owner, deadline, counts and unverified windows:
- Exact PR head required CI and browser gate / legitimate findings resolved:
- Current phase, remaining gate, owner, and executable `next_action` (see [stage checkpoints](../docs/RELEASE_ACCEPTANCE.md#stage-checkpoints)):

### After merge — owner fills final evidence comment before claiming completion
- Merge main SHA / same-SHA Acceptance run / Pages deployment run:
- ORIGINAL public course+session URL / public JSON and date hashes:
- Real browser and native TXT capture, full text/timecodes/status/gap ranges:
- Effective annotation links / original audio and opening/ending checks:
- OBSERVED / VERIFIED / NOT_RUN; remaining limitations and next_action:

Opening this PR, green CI, auto-merge, an artifact checksum, or HTTP 200 alone is
not publication completion. Do not fabricate browser, test, authorization or human
listening evidence. Monitor failures are not automatically remote CI failures;
retain stale/duplicate events without repeating final notifications.
