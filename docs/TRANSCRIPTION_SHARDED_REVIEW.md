# Lossless sharded precommit review (opt-in v2)

This tool implements Henry's explicitly authorized isolated sharding experiment. It
**does not change** the default legacy `transcription-codex-review.py` v2 gate, its
256000-byte full-diff limit, or any source/content/reading-quality requirement.
Do not use for publication until the implementation has independent review.
No course files, sources, provider configuration, or release authorization are changed.

## Contract and limits

- Python 3.11+, Git; actual review additionally requires the authorized `codex`
  CLI and **gpt-6.1-sol**, `--ignore-user-config`, ephemeral **read-only** sandbox.
  There is no provider/model fallback and no CLI synthetic approval mode.
- Fix the whole HEAD, actual index tree, index entries (mode/blob/stage/path, **not**
  cached stat metadata, so a benign `git status` / `git checkout --` /
  `git update-index --refresh` cannot invalidate a sealed bundle), unstaged tracked diff and
  complete staged full-index binary-diff bytes/hash. The caller stages deliberately
  **before** prepare; this tool never stages, commits, pushes, refreshes the target
  index, or writes target Git objects. Tree calculation uses an external copied
  index/object store and read-only object alternates.
- Full diffs may exceed 256000 bytes. Every UTF-8 byte belongs to exactly one
  ordered half-open `[start,end)` shard, each at most **256000 bytes**. No whitespace
  normalization, minification, truncation or dropped original bytes. Giant lines
  can split at UTF-8 boundaries. Fragments are **not independently complete patches**.
- Changed regular UTF-8 files only. Binary, symlink, gitlink, conflict, unsafe path,
  sensitive filename (both rename endpoints) or legacy secret-pattern detection
  blocks preparation. Both full old and staged blobs are scanned, not just hunks.
  Secret detection inherits a heuristic, not a comprehensive DLP guarantee.
- A manifest records every affected path/mode/blob ID, complete diff size/hash,
  all shard ranges/sizes/hashes, boundary windows and file/hunk headers, tool
  version/hash, model, policy and mode. Each internal boundary carries at least
  2048 available bytes on either side (expanded to valid UTF-8), exact offsets,
  line-fragment status and a required integration closure. These windows are
  **not automatically sufficient semantic evidence**: supply additional full
  evidence or receive BLOCKED. The actual model must judge sufficiency.
- Every shard context and the integration context are at most **64000 bytes**,
  including evidence-file wrappers and generated boundary closure metadata.
  Integration payload (complete manifest + every shard receipt/result + boundary
  closure data) is also at most **256000 bytes**. Oversize integration is explicitly
  BLOCKED, never reduced to a mechanical summary or partial evidence.
- Context inputs must be complete original evidence files. All source files used
  by any shard must also be supplied in full to integration. The operator must
  additionally supply the **complete required source/public evidence**, test
  commands/results, provenance, reader notices and cross-file relationships;
  a path/hash or private note is not a substitute for the content. The tool cannot
  discover omitted evidence from an arbitrary course schema; the independent
  reviewer must return `evidence_missing` when needed. A large publication whose
  complete required evidence cannot fit integration's context is **BLOCKED**.
- All bundles, receipts, logs, raw model results and Codex scratch must be outside
  the target repo and Git metadata. All path components are checked for symlinks.
  `TMPDIR`/scratch is environment-controlled, so it is validated before any
  `mkdir`/temporary directory: a scratch root inside the worktree, inside the Git
  common dir, or reachable only through a symlink is rejected rather than written to.
  Evidence can be a regular source file in the repo or an external file; its
  original bytes/hash are checked on every validation. No target worktree code is
  executed for context validation. Any `REVIEW_CONTEXT_MANIFEST` marker is rejected
  (including inline or malformed markers); supply plain new sealed original evidence.

## CLI lifecycle

Run from any directory. Use a fresh, private external bundle directory for every
attempt. Set `TMPDIR` to the permitted external scratch directory **before** Python
starts (legacy imports and other subprocesses also honor it).

```sh
export TMPDIR=/home/henry/.hermes/profiles/xiaoguanjia/cache/scratch
REPO=/absolute/isolated/target-repo
BUNDLE=/absolute/external/task-evidence/attempt-01
TOOL=/absolute/path/to/scripts/transcription_sharded_review.py
MODE=candidate  # or strict; must be identical at EVERY step

python3 "$TOOL" prepare --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE"
# Inspect manifest.json for the exact number and ranges of shards.
```

Write an external `contexts.json` with exactly one path-list per shard, in manifest
order, and an integration list containing **all required complete evidence**. Paths
must be absolute. Example format only (not real evidence):

```json
{
  "shards": [
    ["/external/full-source.md", "/external/full-public-content.md", "/external/actual-tests.md"],
    ["/external/full-source.md", "/external/full-public-content.md", "/external/actual-tests.md"]
  ],
  "integration": ["/external/full-source.md", "/external/full-public-content.md", "/external/actual-tests.md"],
  "required_evidence": {
    "schema": "required-original-evidence-v1",
    "evidence": [],
    "obligations": []
  }
}
```

The empty arrays above are **format placeholders and MUST BLOCK**. A v1 contexts
spec is no longer accepted. Populate the sealed evidence universe before sealing:

- Each evidence entry has exactly `id`, `role`, `paths` (related changed paths),
  `origin`, `path`, `version_sha256` (SHA256 of the **entire authoritative bytes**),
  `start`, `end` (UTF8 half-open byte offsets), `quote` (exact nonempty original
  bytes decoded as UTF8), `evidence_type: "original"`, `command`, `exit_code`.
  **A 0-byte staged file** (e.g. an intentionally empty `.err` log) has no bytes to
  quote and must be declared explicitly: `empty_file: true` with `start: 0`,
  `end: 0`, `quote: ""` and the SHA256 of the empty blob. `empty_file` is the ONLY
  optional key and is forbidden for non-empty evidence; it never waives the path
  obligation. Integration receives the empty evidence IDs in `empty_evidence`, and
  the sealed contract keeps the empty-blob hash.
- Roles are `source`, `public`, `disclosure`, `tests`, `boundary`. Summaries and
  hash-only entries are not originals. Test entries include actual command argv,
  integer exit 0 and original log excerpt, not merely a PASS label. Non-test entries
  have `command: []`, `exit_code: null`. These are operator-supplied observations,
  not authenticated test execution; retain actual logs and independent verification.
- `origin: "index"` reads an exact ordinary stage-0 blob using Git, NOT the worktree.
  `origin: "pinned"` reads an absolute regular source/log path and verifies its full
  hash and quote. Public/disclosure roles must use actual index paths; private pinned
  context cannot masquerade as public disclosure. `origin: "deleted"` can locate the
  old blob for deletion coverage, but can NEVER satisfy a surviving limitation's
  public disclosure. `origin: "diff"`, `path: "full.diff"` is only for boundary bytes.
- Each obligation has exactly `id`, `kind`, `paths`, `evidence_ids`, `relation` (a
  nonempty explicit relationship requiring review). Every changed path requires
  `id: "path:<exact path>"`, `kind: "path"`, that one path, and source/public/
  disclosure/tests originals. Public and disclosure coverage must identify THAT
  exact path. Multiple changed paths additionally require `id: "cross-file"`,
  `kind: "cross-file"`, all changed paths, roles for every path and a relation
  description; add further explicit relationship obligations as necessary.
- Every internal boundary additionally requires `id: "boundary:<offset>"`,
  `kind: "boundary"`, and original diff evidence containing the complete connecting
  line(s) on both sides. Fixed 2KB windows alone cannot satisfy it. Giant connecting
  lines exceeding context capacity BLOCK; preparation can still split losslessly,
  but cannot manufacture integration readiness. Larger semantic units and remote
  source/public endpoints must also be declared/supplied when needed.

The **entire contract, including exact original quotes**, is declared exactly once in
`seal.json` and revalidated from authoritative bytes on every check. Contexts carry
only a **reference**: each shard context embeds a digest-only reference (schema,
`contract_sha256`, counts) so its size does not scale with the number of changed
paths; the integration context additionally embeds a compact locator table
(`evidence_by_path`, `shared_evidence`, `obligations`, `relations`, `empty_evidence`)
that indexes `manifest.state.changed` order and the sealed contract, because the
integration reviewer must return exact `obligation_closures`. Quotes, hashes and full
relation text stay in `seal.json`; the reference never replaces them, so no evidence
is dropped. `seal.json` is byte-bound (its canonical bytes are hashed into every
receipt and the aggregate), so editing the contract breaks every context digest.
Wrappers and generated metadata still count toward 64000 bytes; the cap is **not**
waived, deduplicated away by hash-only evidence, or raised, and any context that
cannot fit is BLOCKED rather than truncated. These are minimum machine-verifiable
obligations, not a semantic sufficiency proof.
The genuinely independent integration reviewer must inspect all necessary full
originals and always BLOCK if supplied excerpts/relations are insufficient, even
if every hash and local PASS matches.

```sh
python3 "$TOOL" seal --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE" \
  --contexts /absolute/external/contexts.json
# Repeat review for EVERY manifest shard ID (zero-based); sequentially is simplest.
python3 "$TOOL" review --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE" --shard 0
python3 "$TOOL" review --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE" --shard 1
# ...all remaining shards; never assume the example count is your count.
python3 "$TOOL" integration --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE"
python3 "$TOOL" aggregate --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE"
# Run immediately before an independently authorized commit:
python3 "$TOOL" check --repo "$REPO" --bundle "$BUNDLE" --mode "$MODE"
```

Every command exits **0** only for its own successful phase, otherwise **2 / BLOCKED**
(argparse usage errors also exit 2). `prepare`/`seal` explicitly mean **not reviewed**;
shard success is only scoped approval. Only `aggregate` plus an immediately successful
`check` is whole-diff formal approval. It is not human listening acceptance, confirmed
status, a release authorization, a Git hook, CI, browser verification or publication.
`check` before any aggregate exists BLOCKS with `no formal aggregate approval
(aggregate.json absent; ...)` rather than a bare file-not-found, so an unreviewed
bundle can never be mistaken for a failed read.

`seal.json` locks exact manifest bytes and complete generated context bytes/source
references. It cannot be resealed or silently repaired. On changes create a fresh
bundle. A failed unsealed seal attempt may leave partial contexts, but no approval;
prefer a fresh bundle even then. The seal and receipt machine metadata use canonical
JSON; that formatting restriction **never applies to original diff/evidence/model
result bytes**, which are retained exactly. Original result JSON is saved as
`<key>.result.json`; terminal logs as `<key>.log` and both hashes are checked.

`aggregate.json` is **recomputed, never trusted**: `aggregate` writes the one
canonical aggregate object and `check` recomputes it from the bundle and requires
byte-identical canonical bytes, so `approved`, `synthetic`, `binding`, `base`,
`receipt_hashes` and the limitation provenance cannot be hand-edited into an
approval. A receipt binds its review key, payload hash, log hash, result hash,
reviewed `base` (the merge-base of the PR base ref recorded by `prepare --base`) and
the `synthetic` flag into its own hash, so a synthetic receipt cannot be promoted to
a formal one by editing bundle JSON: the formal path additionally requires a real
reviewer transcript that the tool checks (`review_sha256`), and integration cannot
be recomputed while any shard receipt is synthetic.

Each review invalidates old aggregate approval before preflight. Rereviewing a shard
also invalidates integration. Every review has a final state/context/tool/coverage
check even on errors. Any missing/extra/reordered shard, gap/overlap, invalid UTF-8,
source/context/manifest/target/tool change, broken/duplicate-key/unknown-schema JSON,
nonzero model exit, stale (>86400 seconds) or future receipt, mode mismatch, missing
scope, blocker or incomplete coverage prevents full approval. A shard receipt change
invalidates integration because its exact contents are included in integration input;
aggregate/check revalidate every shard, integration, raw result, log and exact coverage.

## Reviewer policy

Legacy base result fields, `approved`, secret checks and full strict/candidate policy
text are reused; **the executable legacy context-facts verifier is NOT called**.
The v2 result schema adds `limitation_closures` to every result, and
`obligation_closures` to integration. No legacy limit is raised or bypassed in-place.

Integration must return exactly one closure per sealed obligation:
`{"id": "...", "evidence_ids": ["..."], "sufficient": true}` with the exact sealed
evidence-ID order, only after independently checking semantic sufficiency. A generic
legacy PASS, empty list, missing ID, false sufficiency or mismatched evidence BLOCKS.
Every accepted limitation retains the legacy `source_gap` / `public_disclosure`
fields and a stable identity `SHA256(encoded(limitation))` (canonical tool JSON).
Each requires `{"limitation_index": 0, "source_evidence": "...", "public_evidence": "..."}`
in `limitation_closures`, with its zero-based result-list index. The trusted tool
computes stable SHA256 identities and adds them to aggregate provenance; the model
must not calculate or invent cryptographic hashes. The gap/disclosure quotes must occur in supplied original
source and **current indexed** disclosure bytes. Integration must globally carry the
entire child limitation union and corresponding closures; it cannot launder child
limitations into an empty list. Aggregate retains the union and per-receipt closure
provenance. Strict still forbids ALL limitations.

Every shard call evaluates only its supplied range **and associated evidence**, never
claims a fragment is the whole patch, and must BLOCK when that scope lacks required
evidence. After **all actual shard approvals**, a separate real model call reviews
semantic cross-file relationships and every file/hunk/giant-line boundary closure.
Machine range validation/aggregation never substitutes for that call.

- **strict**: zero accepted limitations, findings, uncertainties or missing evidence.
- **candidate**: accepted limitations only for source gaps already publicly disclosed
  in supplied body/`readerNotice`; quote/locate disclosure. Reading-quality RED,
  false human-listening claims, claimed-confirmed status, hidden negation conflict,
  missing required evidence or unresolved blockers always prevent approval.

## Explicit release packet adapter

The default release workflow is unchanged: legacy packets retain schema 1 and the
256000-byte cap. There is no automatic fallback. Opt in explicitly to packet schema
2, `approval_kind: "sharded-precommit-v2"`, binding the exact sealed graph:

```sh
python3 scripts/transcription-release-workflow.py pack --repo "$REPO" \
  --contract /external/contract.json --tests /external/tests.json \
  --out-dir /external/packet-attempt --approval-kind sharded-precommit-v2 \
  --review-bundle "$BUNDLE"
python3 scripts/transcription-release-workflow.py check-packet --packet /external/packet-attempt/packet.json
# Formal approval check, not merely preparation:
python3 scripts/transcription-release-workflow.py check-packet \
  --packet /external/packet-attempt/packet.json --require-approval
```

Pack/check retain exact authorization scope, eight actual test/log bindings,
session/course/publication policy and 64000-byte packet context checks. A graph with
no review output may produce/validate a `prepared_not_reviewed` packet only; this is
never approval. Once aggregate output exists, **even ordinary check-packet invokes
the new formal check**: synthetic/blocked/stale/future/code/hash/target/mode/version
failures cannot be hidden by falling back to preparation or legacy. `--require-approval`
also requires a formal graph when no aggregate exists. Synthetic fixtures can test
prepare/pack/check then injected reviews/integration/aggregate, but the final
official approval check MUST BLOCK. The sharded tool hash includes this adapter.

## Python API and synthetic testing

Import by path (`importlib.util.spec_from_file_location`) because scripts are not a
Python package. Main entry points:

```python
prepare(repo: Path, bundle: Path, mode='strict')       # returns manifest
seal(repo, bundle, spec: dict, mode='strict')          # returns immutable seal
validate(repo, bundle, mode='strict')                 # raises on any mismatch
review(repo, bundle, key, mode='strict', runner=None) # returns scoped receipt
# key is 'shard-000000', etc., or 'integration'
aggregate(repo, bundle, mode='strict', synthetic=False)
check(repo, bundle, mode='strict')                    # True or raises; NEVER synthetic
```

An explicitly injected `runner(command, input=..., stdout=..., stderr=..., timeout=600)`
must write schema JSON to command's `--output-last-message` path and return an object
with `returncode`. This is a testing seam only. **Every injected runner is marked
`synthetic: true` regardless of output.** `aggregate(..., synthetic=True)` exercises
validation but emits `approved: false, synthetic_lifecycle_ok: true`; real aggregate
and CLI `check` reject it. There is no synthetic-to-real promotion API or CLI switch.
Synthetic scoped `approved: true` is only a fixture assertion, never a formal PASS.

```sh
python3 -m unittest discover -s tests/python -p 'test_transcription_sharded_review.py' -v
python3 -m unittest discover -s tests/python -p 'test_transcription_*.py' -v
node --test tests/unit/transcriptionReleaseTools.test.js
python3 -m py_compile scripts/transcription_sharded_review.py tests/python/test_transcription_sharded_review.py
python3 scripts/transcription_sharded_review.py --help
```

The existing Node portable-tools wrapper discovers this suite automatically, so
`npm test` includes it. Tests cover exact **305787-byte single-file full diff**, multiple
files, multibyte UTF-8, giant lines, deletion/rename, binary/modes/symlink escape,
old/renamed secrets, all range and payload/context/manifest/receipt integrity failures,
stale/future/mode/schema/tool changes, source/target changes, integration requirements
and limits, synthetic non-promotion, and exact legacy **256001-byte rejection**.

## Trust and concurrency boundary

This is a **local trusted-tool workflow**, NOT cryptographic adversarial attestation.
A user who can edit the tool, monkeypatch Python/subprocesses, replace Codex, alter the
clock or rewrite every local hash/receipt can forge artifacts. Filesystem checks are
not a race-proof sandbox against a hostile concurrent writer. Operate one writer per
worktree/private bundle, retain independent review and inspect terminal provenance.
`check` cannot atomically lock Git through a later commit: do not change sources,
index, evidence, tool or mode between check and commit. The tool never commits for you.
Hashes bind bytes; they do not prove authentic sources, true tests, human identity or
that the model actually listened. Independent review is required before rollout.
