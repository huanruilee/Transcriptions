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
  imported with `sync-pending`, listed by `gate` as `pending_human`, and blocks
  only a publication gate (`gate --require-human`).
- A `PASS` receipt means the frozen set is closed and the delta was reviewed. It
  is not a content approval, a human-listening sign-off, or a release switch.

Current ledgers:

- `20261129-朝聖正行開示/session_04.json` — round 1 PASS, 39 `human` items open
  (audio windows W01–W55), `publicationState: candidate-review-required`.
- `20261129-朝聖正行開示/session_05.json` — round 1 PASS, 39 `human` items open,
  `publicationState: candidate-review-required`.
