import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, 'reviews/evidence/20261129-朝聖正行開示/rebuild_ledgers.py');
const VENV_PY = '/home/henry/projects/transcription-web/venv/bin/python';

/**
 * rebuild_ledgers imports OpenCC (s2t) at module load, because the lexical vs
 * script-only split depends on it. Run the snippet with whichever interpreter can
 * import it; skip when none can, rather than asserting on a half-loaded module.
 */
function runSnippet(code) {
  const pythons = [VENV_PY, 'python3'].filter(p => p === 'python3' || fs.existsSync(p));
  let lastErr = null;
  for (const py of pythons) {
    try {
      // python -c leaves argv[0]='-c', so the script path must be passed explicitly.
      return execFileSync(py, ['-c', code, SCRIPT], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    } catch (err) {
      lastErr = err;
      if (!/OpenCC \(s2t\) 無法載入/.test(String(err.stderr || ''))) throw err;
    }
  }
  return { skipped: true, reason: String(lastErr?.stderr || '') };
}

test('build rejects uncovered split audio before overwriting ledger; adjacent decimals rebuild twice', t => {
  const out = runSnippet(`
import importlib.util, json, pathlib, sys, tempfile
spec = importlib.util.spec_from_file_location("rb", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
with tempfile.TemporaryDirectory(prefix="source-first-r7-rebuild-") as tmp:
    root = pathlib.Path(tmp)
    m.COURSE, m.EV = root / "course", root / "evidence"
    (m.COURSE / "sessions").mkdir(parents=True)
    (m.EV / "session_03_build").mkdir(parents=True)
    (m.EV / "raw_asr").mkdir()
    clean = [{"start": 1.2345, "end": 5.6789, "text": "請問我回答"}]
    for kind in ("raw_asr", "cleaned_asr"):
        (m.EV / f"raw_asr/session_03.{kind}.json").write_text(json.dumps({"segments": clean}))
    ledger = m.LEDGER_PATH("03")
    session = m.COURSE / "sessions/session_03.json"
    boundary = dict(parentId="p", start=1.2345, end=5.6789, text="請問我回答", children=["p-a", "p-b"])
    sents = [dict(id=sid, start=a, end=b, text=text, splitOf="p", reviewNeeded=False)
             for sid, a, b, text in [("p-a", 1.2345, 3, "請問"), ("p-b", 3, 5.6789, "我回答")]]
    session.write_text(json.dumps(dict(paragraphs=[dict(sentences=sents)],
                                     qualityReview=dict(typoCorrections=dict(rules=[])))))
    bad = [None, {}, {"splitBoundaries": []}, {"splitBoundaries": [{}]},
           {"splitBoundaries": {}}, {"splitBoundaries": [None]}, [],
           {"splitBoundaries": [boundary, boundary]}]
    records = [{k: v for k, v in boundary.items() if k != field}
               for field in ("parentId", "text", "start", "end")]
    records += [dict(boundary, **{field: value}) for field, value in [
        ("text", ""), ("text", "  "), ("text", 123), ("start", None),
        ("start", True), ("start", "bad"), ("start", -1),
        ("end", float("nan")), ("end", float("inf")), ("end", 0)]]
    bad += [{"splitBoundaries": [b]} for b in records]
    for previous in bad:
        original = None if previous is None else json.dumps(previous)
        if original is None:
            ledger.unlink(missing_ok=True)
        else:
            ledger.write_text(original)
        try:
            m.build("03")
        except m.LedgerAlignmentError as exc:
            assert "boundary" in str(exc), str(exc)
        else:
            raise AssertionError(f"accepted missing/malformed original boundary: {previous}")
        assert (ledger.read_text() if ledger.exists() else None) == original
    rejected = []
    for label, spans in [
        ("middle", [(1.2345, 2), (4, 5.6789)]),
        ("start", [(1.3, 3), (3, 5.6789)]),
        ("end", [(1.2345, 3), (3, 5.6)]),
        ("adjacent", [(1.2345, 3.4567), (3.4567, 5.6789)]),
    ]:
        sents = [dict(id=sid, start=a, end=b, text=text, splitOf="p", reviewNeeded=False)
                 for sid, (a, b), text in zip(["p-a", "p-b"], spans, ["請問", "我回答"])]
        session.write_text(json.dumps(dict(sessionId="03", paragraphs=[dict(sentences=sents)],
                                         qualityReview=dict(typoCorrections=dict(rules=[])))))
        previous = json.dumps(dict(splitBoundaries=[boundary], sentinel="preserve original"))
        ledger.write_text(previous)
        try:
            first = m.build("03")["ledger"]
        except m.LedgerAlignmentError:
            assert ledger.read_text() == previous, label
            rejected.append(label)
        else:
            if label == "adjacent":
                second = m.build("03")["ledger"]
                assert first == second
                assert first["counts"]["sentenceCorrections"] == 0
                assert first["counts"]["splitBoundaryRecords"] == 2
                record = first["splitBoundaries"][0]
                assert (record["start"], record["end"]) == (1.2345, 5.6789)
    assert rejected == ["middle", "start", "end"], rejected
    original = dict(boundary, text="請問原始父句我回答")
    ledger.write_text(json.dumps(dict(splitBoundaries=[original])))
    first = m.build("03")["ledger"]
    assert first["splitBoundaries"][0]["text"] == original["text"]
    assert first["splitBoundaries"][0]["source"] == "preserved-from-previous-ledger"
    assert m.build("03")["ledger"] == first
    for changed in (False, True):
        for flags in ({}, {"reviewRequired": True}, {"reviewNeeded": False, "reviewRequired": True},
                      {"reviewNeeded": True, "reviewRequired": False}):
            sents[0]["text"] = "請問改字" if changed else "請問"
            for s in sents:
                for key in ("reviewNeeded", "reviewRequired"): s.pop(key, None)
                s.update(flags)
            session.write_text(json.dumps(dict(sessionId="03", paragraphs=[dict(sentences=sents)],
                                             qualityReview=dict(typoCorrections=dict(rules=[])))))
            result = m.build("03")["ledger"]
            expected = any(flags.values())
            assert result["counts"]["reviewNeeded"] == 2 * expected
            assert len(result["reviewNeeded"]) == 2 * expected
            rows = result["splitBoundaryCorrections"] + result["sentenceCorrections"]
            assert rows and all(r["reviewNeeded"] is expected for r in rows), rows
    for key in ("reviewNeeded", "reviewRequired"):
        for value in (None, 0, 1, "false", [], {}):
            sents[0].update(reviewNeeded=True, reviewRequired=True)
            sents[0][key] = value
            session.write_text(json.dumps(dict(paragraphs=[dict(sentences=sents)])))
            before = ledger.read_bytes()
            try: m.build("03")
            except m.LedgerAlignmentError as exc: assert "boolean" in str(exc)
            else: raise AssertionError((key, value))
            assert ledger.read_bytes() == before
print("OK")
`);
  if (out && out.skipped) return t.skip(`OpenCC unavailable: ${out.reason.slice(0, 120)}`);
  assert.match(out, /OK/);
});

const SNIPPET = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("rb", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

sents = [
    {"id": "seg-0001a", "start": 0.0, "end": 4.0, "text": "請問", "splitOf": "seg-0001", "reviewNeeded": True},
    {"id": "seg-0001b", "start": 4.0, "end": 8.0, "text": "我回答", "splitOf": "seg-0001", "reviewNeeded": False},
    {"id": "seg-0002", "start": 8.0, "end": 9.0, "text": "下一句。", "reviewNeeded": False},
]
boundaries = {"seg-0001": {"parentId": "seg-0001", "text": "請問我回答", "start": 0.0, "end": 8.0}}
units = m.group_units(sents, boundaries=boundaries)
clean = [
    {"start": 0.0, "end": 8.0, "text": "請問我回答吧"},
    {"start": 8.0, "end": 9.0, "text": "下一句。"},
]
corrections, split_boundaries = m.unit_corrections(
    units, sents, clean, [], boundaries, norm=m.norm, bare=m.bare, to_trad=m.to_trad
)
counted = [c for c in corrections if c.get("countsAsCorrection")]
children = [c for c in corrections if not c.get("countsAsCorrection")]
print(json.dumps({
    "countedIds": [c["id"] for c in counted],
    "kinds": [c["kind"] for c in counted],
    "reviewNeeded": [c.get("reviewNeeded") for c in counted],
    "childIds": [c["id"] for c in children],
    "childCounted": [c.get("countsAsCorrection") for c in children],
    "splitBoundaries": split_boundaries,
}, ensure_ascii=False))
`;

test('a split unit with a lexical correction is counted once and keeps its parent provenance', t => {
  const out = runSnippet(SNIPPET);
  if (out && out.skipped) {
    // No interpreter can import OpenCC here; mark the test skipped so the run does
    // not report unexecuted coverage as a pass.
    t.skip(`OpenCC 不可用：${out.reason.split('\n')[0]}`);
    return;
  }
  const data = JSON.parse(out);
  assert.deepEqual(data.countedIds, ['seg-0001'], 'the unit is counted under the removed parent id');
  assert.deepEqual(data.kinds, ['lexical'], '「我回答」→「我回答吧」是改字');
  assert.deepEqual(data.reviewNeeded, [true], 'reviewNeeded comes from the fragments, not a missing parent sentence');
  assert.deepEqual(data.childIds, ['seg-0001a', 'seg-0001b']);
  assert.deepEqual(data.childCounted, [false, false]);
  assert.equal(data.splitBoundaries.length, 1);
  const b = data.splitBoundaries[0];
  assert.equal(b.parentId, 'seg-0001');
  assert.equal(b.text, '請問我回答', 'the parent original text survives the rebuild');
  assert.deepEqual([b.start, b.end], [0, 8]);
  assert.deepEqual(b.children, ['seg-0001a', 'seg-0001b']);
  assert.equal(b.source, 'preserved-from-previous-ledger');
});

const UNCHANGED_SNIPPET = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("rb", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

sents = [
    {"id": "seg-0001a", "start": 0.0, "end": 4.0, "text": "請問", "splitOf": "seg-0001", "reviewNeeded": False},
    {"id": "seg-0001b", "start": 4.0, "end": 8.0, "text": "我回答", "splitOf": "seg-0001", "reviewNeeded": False},
]
boundaries = {"seg-0001": {"parentId": "seg-0001", "text": "請問我回答", "start": 0.0, "end": 8.0}}
units = m.group_units(sents, boundaries=boundaries)
clean = [{"start": 0.0, "end": 8.0, "text": "請問我回答"}]
corrections, split_boundaries = m.unit_corrections(
    units, sents, clean, [], boundaries, norm=m.norm, bare=m.bare, to_trad=m.to_trad
)
print(json.dumps({
    "counted": [c["id"] for c in corrections if c.get("countsAsCorrection")],
    "boundaryIds": [c["id"] for c in corrections if not c.get("countsAsCorrection")],
    "splitBoundaries": split_boundaries,
}, ensure_ascii=False))
`;

test('a split that needs no correction still records the parent boundary', t => {
  const out = runSnippet(UNCHANGED_SNIPPET);
  if (out && out.skipped) {
    t.skip(`OpenCC 不可用：${out.reason.split('\n')[0]}`);
    return;
  }
  const data = JSON.parse(out);
  assert.deepEqual(data.counted, [], 'identical ASR and body means no correction');
  assert.deepEqual(data.boundaryIds, ['seg-0001a', 'seg-0001b']);
  assert.equal(data.splitBoundaries.length, 1, 'provenance must survive a rebuild with no correction');
  assert.equal(data.splitBoundaries[0].text, '請問我回答');
});

test('a malformed existing ledger stops the rebuild instead of being overwritten', t => {
  const snippet = `
import importlib.util, json, pathlib, sys, tempfile
spec = importlib.util.spec_from_file_location("rb", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

root = pathlib.Path(tempfile.mkdtemp())
course = root / "courses" / "temp-course"
build = root / "reviews" / "evidence" / "temp-course"
(course / "sessions").mkdir(parents=True)
(build / "session_01_build").mkdir(parents=True)
(build / "raw_asr").mkdir(parents=True)
(course / "sessions" / "session_01.json").write_text(json.dumps({
    "paragraphs": [{"sentences": [{"id": "seg-0001", "start": 0, "end": 2, "text": "第一句。"}]}],
}))
(build / "raw_asr" / "session_01.cleaned_asr.json").write_text(json.dumps({"segments": []}))
ledger = build / "session_01_build" / "correction_ledger.json"
ledger.write_text("{ this is not json")

m.COURSE = course
m.EV = build
m.CONFIG["01"] = {"windows_glob": "wins_*.json"}
try:
    m.build("01")
except SystemExit as exc:
    assert "既有 ledger 無法讀取或解析" in str(exc), str(exc)
else:
    raise AssertionError("build() must refuse a malformed ledger")
assert ledger.read_text() == "{ this is not json", "original ledger must be untouched"
print("OK")
`;
  const out = runSnippet(snippet);
  if (out && out.skipped) {
    t.skip(`OpenCC unavailable: ${out.reason.slice(0, 120)}`);
    return;
  }
  assert.match(out, /OK/);
});

test('splitBoundaries keep the original time precision across rebuilds', t => {
  const snippet = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("rb", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

sents = [
    {"id": "seg-0001a", "start": 1.2345, "end": 3.0, "text": "請問", "splitOf": "seg-0001", "reviewNeeded": False},
    {"id": "seg-0001b", "start": 3.0, "end": 5.6789, "text": "我回答", "splitOf": "seg-0001", "reviewNeeded": False},
]
boundaries = {"seg-0001": {"parentId": "seg-0001", "text": "請問我回答",
                           "start": 1.2345, "end": 5.6789,
                           "children": ["seg-0001a", "seg-0001b"]}}
clean = [{"start": 1.2, "end": 5.7, "text": "請問我回答吧"}]

units = m.group_units(sents, boundaries=boundaries)
_, first = m.unit_corrections(units, sents, clean, [], boundaries,
                              norm=m.norm, bare=m.bare, to_trad=m.to_trad)
assert first[0]["start"] == 1.2345, first[0]
assert first[0]["end"] == 5.6789, first[0]
assert first[0]["source"] == "preserved-from-previous-ledger", first[0]

# Feed the emitted records back in: a second rebuild must reproduce them exactly.
again = {b["parentId"]: b for b in first}
units2 = m.group_units(sents, boundaries=again)
_, second = m.unit_corrections(units2, sents, clean, [], again,
                               norm=m.norm, bare=m.bare, to_trad=m.to_trad)
assert second == first, (first, second)
print("OK")
`;
  const out = runSnippet(snippet);
  if (out && out.skipped) {
    t.skip(`OpenCC unavailable: ${out.reason.slice(0, 120)}`);
    return;
  }
  assert.match(out, /OK/);
});
