# Review ledgers

Committed acceptance state for a lecture's review rounds. Protocol:
[`docs/TRANSCRIPT_REVIEW_LEDGER.md`](../../docs/TRANSCRIPT_REVIEW_LEDGER.md).

Layout: `reviews/ledgers/<course-slug>/<session_id>.json`

- One ledger per lecture session, created with
  `python3 scripts/transcript_review_ledger.py init`.
- Finding IDs are stable and never reused: `<SESSION>-F<NNN>` (e.g. `L04-F012`).
- A round freezes the mustfix IDs it accepts on; CI gates any ledger touched by a
  PR and fails while a frozen finding is still `open`.
- A `PASS` receipt means the frozen set is closed and the delta was reviewed. It
  is not a content approval, a human-listening sign-off, or a release switch.
