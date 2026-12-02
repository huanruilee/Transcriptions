# Review ledger and delta re-review (frozen acceptance sets)

Status: **additive**. This protocol adds a machine-checkable acceptance ledger on
top of the existing gates. It does not change `transcription-codex-review.py`,
the sharded precommit review contract, the reading-quality audits, CI, or any
release authorization. A `PASS` receipt from this tool means only: *the frozen
mustfix set for the current round is closed and the delta since the last reviewed
commit was reviewed*. It never means "content approved", "human listening done",
or "released".

## Problem this solves

For a long lecture, the complete diff of one candidate revision is 300 KB+ of
session JSON/HTML. Two costs repeat every round:

1. **Re-review is always full-diff.** Fixing three sentences triggers a complete
   re-review of the whole lecture: 15-25 minutes per round, per lecture.
2. **The acceptance set is never frozen.** Each round closes the previous
   findings and the next round surfaces new ones (punctuation that flips a
   negation, added text without a source, audio-window evidence that does not
   match). With no frozen set there is no state in which the work is *done*, so
   the loop has no exit condition.

Both are process defects, not content defects. The ledger fixes them without
weakening any requirement: every finding is still recorded, still must be
resolved, and anything outside the freeze is reported as a warning on every gate
run instead of silently disappearing.

## Ledger file

Location: `reviews/ledgers/<course-slug>/<session_id>.json` (committed, so the
acceptance state is auditable and reviewable in the PR).

```json
{
  "schema": "transcript-review-ledger/v1",
  "session": "session_04",
  "course": "courses/20261129-朝聖正行開示",
  "created_at": "2026-12-02T10:00:00+00:00",
  "baseline_sha": "dfc3ce00",
  "findings": [
    {
      "id": "L04-F001",
      "severity": "mustfix",
      "status": "open",
      "source": "codex",
      "summary": "否定詞前的逗號使句意反轉",
      "evidence": "reviews/evidence/.../codex-round2.json#finding-3",
      "round_opened": 1,
      "round_closed": null
    }
  ],
  "rounds": [
    {
      "round": 1,
      "frozen_ids": ["L04-F001"],
      "range": { "from": "dfc3ce00", "to": "a1b2c3d4" },
      "verdict": "BLOCKED",
      "created_at": "2026-12-02T10:05:00+00:00",
      "notes": ""
    }
  ]
}
```

Field rules:

- `id`: stable, never reused. Convention `<SESSION>-F<NNN>` (e.g. `L04-F007`).
- `severity`: `mustfix` | `should` | `nit`. Only `mustfix` enters the acceptance set.
- `status`: `open` | `verified` | `rejected`. `rejected` requires a written reason
  (adjudication), and still blocks the gate unless `--allow-rejected` is passed
  explicitly by a human-authorized run.
- `source`: `codex` | `independent` | `human` | `test`.
- `rounds[].frozen_ids`: exactly the IDs this round accepts on. Nothing else.
- `rounds[].range`: the commit range actually reviewed (`from..to`).

## Workflow (per round)

```sh
TOOL=scripts/transcript_review_ledger.py
LEDGER=reviews/ledgers/chaosheng-20261129/session_04.json

# 1. once per lecture
python3 $TOOL init --ledger $LEDGER --session session_04 \
  --course courses/20261129-朝聖正行開示 --repo <worktree>

# 2. record every finding the reviewer returned (new IDs only)
python3 $TOOL add --ledger $LEDGER --id L04-F012 --severity mustfix \
  --source codex --summary "音窗證據標記無對應音窗" --evidence <path>

# 3. freeze this round's acceptance set (all open mustfix, or an explicit --ids list)
python3 $TOOL freeze --ledger $LEDGER --repo <worktree>

# 4. review ONLY the delta, not the whole lecture
python3 $TOOL delta --ledger $LEDGER --repo <worktree>   # prints `git diff A..B --stat`

# 5. close findings with evidence (or adjudicate as rejected with a reason)
python3 $TOOL verify --ledger $LEDGER --id L04-F012 --evidence <path>
python3 $TOOL reject --ledger $LEDGER --id L04-F009 --reason "引文在原文第 3 段，非新增"

# 6. gate
python3 $TOOL gate --ledger $LEDGER --receipt <external>/gate-round1.json
```

`gate` exit codes: `0` = PASS, `2` = BLOCKED, `1` = usage/validation error.
Blockers are returned as JSON so a CI log and a human see the same facts.

## Rules for the reviewer prompt

When the ledger is in use, the review request must carry:

1. the frozen ID list and the original finding text for each ID,
2. the delta range `git diff <from>..<to>` (not the full lecture diff),
3. the complete evidence needed for those IDs (audio windows, sources, ledger),
4. the instruction: *report only (a) whether each frozen ID is closed, and
   (b) any NEW finding with a new ID*. New findings are recorded for the next
   round; they do not silently expand the current acceptance set.

This keeps the reviewer honest (it cannot re-litigate the whole lecture each
round) while preserving complete coverage over the life of the lecture: every
finding is in the ledger and every finding must end `verified` or `rejected`.

## CI

`.github/workflows/acceptance.yml` gates any ledger touched by a PR:
`python3 scripts/transcript_review_ledger.py gate --ledger <file>`. An open
frozen finding fails CI, so "done" is decided by the repository, not by an
agent's self-report. Ledgers not touched by the PR are not gated, so an
in-progress lecture on another branch cannot block unrelated work.

## Non-goals

- Not a substitute for the strict Codex gate, the independent re-review, or the
  reading-quality audits.
- Not a waiver mechanism: `--allow-rejected` records a human adjudication, it
  does not remove the finding.
- Not a publication switch: publication still requires exact-head CI, the normal
  merge, and post-merge verification on the same `main` SHA.
