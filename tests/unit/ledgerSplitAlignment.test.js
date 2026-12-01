import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, 'scripts/ledger_alignment.py');

for (const [name, spans, parent, accepted] of [
  ['internal gap', [[0, 2], [4, 6]], [0, 6], false],
  ['gap without parent record', [[0, 2], [4, 6]], null, false],
  ['parent start omitted', [[1, 3], [3, 6]], [0, 6], false],
  ['parent end omitted', [[0, 3], [3, 5]], [0, 6], false],
  ['both ends and middle omitted', [[1, 2], [4, 5]], [0, 6], false],
  ['adjacent', [[0, 3], [3, 6]], [0, 6], true],
  ['decimal adjacent', [[1.2345, 3.4567], [3.4567, 5.6789]], [1.2345, 5.6789], true],
  ['decimal gap', [[0, 0.3], [0.300001, 0.6]], [0, 0.6], false],
  ['decimal endpoint omitted', [[0.000001, 0.3], [0.3, 0.6]], [0, 0.6], false],
  ['decimal parent mismatch', [[0, 0.3], [0.3, 0.600001]], [0, 0.6], false],
  ['overlap', [[0, 3], [2.99, 6]], [0, 6], false],
  ['out of order', [[3, 6], [0, 3]], [0, 6], false],
  ['boolean child', [[false, 3], [3, 6]], [0, 6], false],
  ['boolean parent', [[0, 3], [3, 6]], [false, 6], false],
  ['infinite', [[0, 3], [3, 'inf']], null, false],
  ['nan', [[0, 'nan'], [3, 6]], null, false],
]) {
  test(`split coverage fails closed: ${name}`, () => {
    const out = runPy(`
import json, sys
sys.path.insert(0, "scripts")
from ledger_alignment import group_units, LedgerAlignmentError
spans, parent = json.loads(${JSON.stringify(JSON.stringify([spans, parent]))})
sents = [dict(id=f"p-{i}", start=a, end=b, text="字", splitOf="p") for i, (a, b) in enumerate(spans)]
boundaries = {"p": dict(start=parent[0], end=parent[1], text="字字")} if parent else None
try:
    group_units(sents, boundaries=boundaries)
except LedgerAlignmentError:
    print("rejected")
else:
    print("accepted")
`);
    assert.equal(out, accepted ? 'accepted' : 'rejected');
  });
}

function runPy(code) {
  return execFileSync('python3', ['-c', code], { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
}

test('ledger_alignment self-test passes (split grouping, boundary records, malformed input)', () => {
  const out = execFileSync('python3', [SCRIPT, '--self-test'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /SELF_TEST_PASS/);
});

test('a split unit is counted once, not once per fragment', () => {
  const out = runPy(`
import json, sys
sys.path.insert(0, "scripts")
from ledger_alignment import group_units, analyse_unit

def norm(t):
    return "".join(ch for ch in t if ch not in "，。！？、；： \\n")

# The parent is removed from the body when it is split; fragments carry the text.
sentences = [
    {"id": "seg-0001a", "start": 0.0, "end": 4.0, "text": "請問", "splitOf": "seg-0001"},
    {"id": "seg-0001b", "start": 4.0, "end": 8.0, "text": "我回答", "splitOf": "seg-0001"},
]
units = group_units(sentences)
rec = analyse_unit(units[0], "請問我回答吧", norm=norm)
print(json.dumps({
    "units": len(units),
    "body": units[0]["text"],
    "counted": [r["id"] for r in [rec] if r and r["countsAsCorrection"]],
    "children": [c["id"] for c in rec["children"]],
    "childrenCounted": any(c["countsAsCorrection"] for c in rec["children"]),
}, ensure_ascii=False))
`);
  const data = JSON.parse(out);
  assert.equal(data.units, 1);
  assert.equal(data.body, '請問我回答');
  assert.deepEqual(data.counted, ['seg-0001']);
  assert.deepEqual(data.children, ['seg-0001a', 'seg-0001b']);
  assert.equal(data.childrenCounted, false);
});

test('the committed session 03 has no split declarations, so units equal sentences', () => {
  const out = runPy(`
import json, sys
sys.path.insert(0, "scripts")
from ledger_alignment import group_units
s = json.load(open("courses/20261129-朝聖正行開示/sessions/session_03.json"))
sents = [x for p in s["paragraphs"] for x in p["sentences"]]
units = group_units(sents)
print(json.dumps({"sentences": len(sents), "units": len(units), "splits": sum(1 for u in units if u["children"])}))
`);
  assert.deepEqual(JSON.parse(out), { sentences: 321, units: 321, splits: 0 });
});

test('a split whose children were later corrected keeps the boundary and counts the edit', () => {
  const out = runPy(`
import sys
sys.path.insert(0, "scripts")
from ledger_alignment import group_units, analyse_unit

def norm(t):
    return "".join(ch for ch in t if ch not in "，。！？、；： ")

sents = [
    {"id": "p-1", "start": 0, "end": 3, "text": "請問", "splitOf": "p"},
    {"id": "p-2", "start": 3, "end": 6, "text": "我回答吧", "splitOf": "p"},
]
boundaries = {"p": {"parentId": "p", "text": "請問我回答", "start": 0, "end": 6, "children": ["p-1", "p-2"]}}
units = group_units(sents, boundaries=boundaries)
assert units[0].get("boundaryDiverged") is True, units[0]
assert units[0].get("boundaryText") == "請問我回答", units[0]
rec = analyse_unit(units[0], "請問我回答吧", norm=norm)
assert rec is not None and rec["countsAsCorrection"] is True, rec
assert rec["kind"] == "lexical", rec["kind"]
print("OK")
`);
  assert.match(out, /OK/);
});

test('a later edit and its revert keep a single ASR baseline and disclose the boundary edit', () => {
  const out = runPy(`
import sys
sys.path.insert(0, "scripts")
from ledger_alignment import group_units, analyse_unit

def norm(t):
    return "".join(ch for ch in t if ch not in "，。！？、；： ")

def run(children_text):
    sents = [
        {"id": "p-1", "start": 0, "end": 3, "text": children_text[0], "splitOf": "p"},
        {"id": "p-2", "start": 3, "end": 6, "text": children_text[1], "splitOf": "p"},
    ]
    b = {"p": {"parentId": "p", "text": "乙丁", "start": 0, "end": 6, "children": ["p-1", "p-2"]}}
    unit = group_units(sents, boundaries=b)[0]
    return analyse_unit(unit, "甲", norm=norm)

first = run(["丙", "丁"])
assert first["basis"] == "asr", first
assert first["deltas"] == ["甲→丙丁"], first["deltas"]
assert first["boundaryEdit"]["basis"] == "split-boundary-edit", first["boundaryEdit"]
assert first["boundaryEdit"]["deltas"] == ["乙→丙"], first["boundaryEdit"]["deltas"]
assert first["boundaryEdit"]["sourceText"] == "乙丁", first["boundaryEdit"]

# Reverting the child back to the recorded parent text keeps the ASR baseline.
revert = run(["乙", "丁"])
assert revert["basis"] == "asr", revert
assert revert["deltas"] == ["甲→乙丁"], revert["deltas"]
assert "boundaryEdit" not in revert, revert
print("OK")
`);
  assert.match(out, /OK/);
});
