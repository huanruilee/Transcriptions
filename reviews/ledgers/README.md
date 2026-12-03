# Review ledgers

Committed acceptance state for a lecture's review rounds. Protocol:
[`docs/TRANSCRIPT_REVIEW_LEDGER.md`](../../docs/TRANSCRIPT_REVIEW_LEDGER.md).

Layout: `reviews/ledgers/<course-slug>/<session_id>.json`

- One ledger per lecture session, created with
  `python3 scripts/transcript_review_ledger.py init`.
- Finding IDs are stable and never reused: `<SESSION>-F<NNN>` (e.g. `L04-F012`).
- A round freezes the mustfix IDs it accepts on; CI gates any ledger touched by a
  PR and fails while a frozen finding is still `open`.
- `severity: human` records a sentence only a human listener can close; it is
  imported with `sync-pending`, listed by `gate` as `pending_human`, and never
  blocks a review gate.
- Publication policy is *disclose, don't wait for a signature*: `gate
  --session-file <session.json>` passes with open `human` items as long as the
  session carries a reader-facing disclosure (`待閱校` / `候選稿` / `待聽核`).
  Missing disclosure blocks (`disclosure_missing`). `--human-policy block`
  (alias `--require-human`) is the strict opt-in.
- A `PASS` receipt means the frozen set is closed and the delta was reviewed. It
  is not a content approval or a human-listening sign-off; the reader-facing
  disclosure is what carries the remaining uncertainty.

Current ledgers:

- `20261129-朝聖正行開示/session_04.json` — round 1 PASS, 39 `human` items open
  (audio windows W01–W55), disclosure present, `publicationState:
  candidate-review-required`.
- `20261129-朝聖正行開示/session_05.json` — round 1 PASS, 39 `human` items open,
  disclosure present, `publicationState: candidate-review-required`.
