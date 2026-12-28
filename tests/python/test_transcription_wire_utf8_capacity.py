"""Regressions for the transport wire UTF-8 fix (kanban t_cd6d0fbd).

Root cause (run 780, root card t_2e6728aa): ``transcription_review_batch_transport._wire``
serialised metadata with ``ensure_ascii=True`` and ``.encode('ascii')``, inflating CJK
evidence ~1.62x (``\\uXXXX`` escapes). At shard cap 34,000 the 第 08 講 geometry (10
batches + 17 reconciles + 1 evidence unit) pushed the minimum cross-batch framed prompt
to 225,889 B against the 192,000 B cap; xiaofa's 12-08 simulation showed the structural
metadata alone is ~198,380 B even without formal evidence, so only the serialisation
fix clears it (simulated 183,448 B -> CAPACITY_PREFLIGHT_OK).

Layer 1 pins ``_wire`` itself: raw UTF-8 output, exact dump parameters, round-trip, and
a CJK-heavy metadata block that crosses the 192,000 B cap only when ASCII-escaped.
These run everywhere (no external inputs).

Layer 2 pins the real 第 08 講 geometry end to end: pack (shard cap 34,000) ->
check-packet -> plan prepare/check -> batch-gate preflight must return
CAPACITY_PREFLIGHT_OK with every request inside the unchanged 192,000 B cap. It reads
the private evidence tree outside the repo and skips when that tree is absent (CI).
"""
import importlib.util
import json
from pathlib import Path
import shutil
import unittest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / 'scripts'

# Private evidence tree (0700, outside the repo) pinned by run 756/780; absent on CI.
RUN756 = Path('/home/henry/.gx10/xiaoyan/outputs/chaosheng-0810/run756')
REPO = Path('/home/henry/.gx10/projects/chaosheng-0810/pub08-gate')
CONTRACT_SHA = '36fc05eed3fa5c98bfafedc6e0c24fa526556ae7c6c54509841b796ef0fb9cdb'
OBLIGATIONS_SHA = '9fcca522b26b02c0bdd70fa79f3101c0bf61a45c8045a8169c3a0750bbcde20f'
# pub08-gate pins verified by run 780 (REPORT.md, "Pins").
GATE_HEAD = '7566d0d129cc1938f6644be81e4b0b3a77f5c1a2'
GATE_TREE = 'b0d6efb7e1556e0d58728499d2f69bc3590e25eb'
DIFF_BYTES = 291738
SHARD_CAP = 34000
SHARD_COUNT = 10
PROMPT_CAP = 192000
ASCII_MIN_CROSS_BATCH = 225889  # run 780 measured oversize on the ASCII wire.
SIM_MIN_CROSS_BATCH = 183448    # xiaofa 12-08 simulation after ensure_ascii=False.
SIM_READING_EVIDENCE = 249651
SIM_FORMAL_EVIDENCE = 255722


def _module(name, script):
    spec = importlib.util.spec_from_file_location(name, script)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class WireUtf8Test(unittest.TestCase):
    """Layer 1: the serialisation fix itself; synthetic data only."""

    def setUp(self):
        self.transport = _module('wire_utf8_transport',
                                 SCRIPTS / 'transcription_review_batch_transport.py')
        self.wire = self.transport['_wire'] if isinstance(self.transport, dict) else self.transport._wire

    def test_wire_emits_raw_utf8_and_pins_dump_parameters(self):
        value = {'evidence': '佛', 'n': 1}
        expected = (json.dumps(value, sort_keys=True, indent=2,
                               ensure_ascii=False, allow_nan=False) + '\n').encode('utf-8')
        got = self.wire(value)
        self.assertEqual(got, expected)
        self.assertIn('佛'.encode('utf-8'), got)
        self.assertNotIn(b'\\u4f5b', got)
        self.assertTrue(got.endswith(b'\n'))
        got.decode('utf-8')  # strict: the wire must stay valid UTF-8.

    def test_wire_round_trips_cjk_and_non_bmp(self):
        value = {'text': '般若波羅蜜多', 'astral': '\U00020001', 'nested': [{'k': '空性'}]}
        self.assertEqual(self.transport._json(self.wire(value)), value)

    def test_wire_shrinks_cjk_against_ascii(self):
        value = {'evidence': ['中觀根本慧論'*8] * 8}
        ascii_wire = (json.dumps(value, sort_keys=True, indent=2,
                                 allow_nan=False) + '\n').encode('ascii')
        self.assertLess(len(self.wire(value)), len(ascii_wire))

    def test_cjk_metadata_crosses_cap_only_when_escaped(self):
        # The structural mechanism of the oversize: a CJK-heavy cross-batch
        # metadata block fits the 192,000 B prompt cap in UTF-8 but not when
        # every code point is ASCII-escaped.
        instruction = b'Cross-batch reconciliation.'
        metadata = {'records': [{'quote': '如所有性及盡所有性'*3400} for _ in range(2)]}
        ascii_prompt = instruction + b'\n' + (
            json.dumps(metadata, sort_keys=True, indent=2, allow_nan=False) + '\n').encode('ascii')
        utf8_prompt = instruction + b'\n' + self.wire(metadata)
        self.assertGreater(len(ascii_prompt), PROMPT_CAP)
        self.assertLessEqual(len(utf8_prompt), PROMPT_CAP)


@unittest.skipUnless(RUN756.is_dir() and REPO.is_dir(),
                     '第 08 講 private evidence tree absent (run756 / pub08-gate)')
class Lecture08CrossBatchCapacityTest(unittest.TestCase):
    """Layer 2: the real geometry; pack -> prepare -> preflight at cap 34,000."""

    def test_preflight_ok_at_cap_34000(self):
        attempt = RUN756 / 'attempt-wire-utf8-regression'
        plan_dir = RUN756 / 'review-plan-wire-utf8-regression-01'
        for path in (attempt, plan_dir):
            if path.exists():
                shutil.rmtree(path)
            self.addCleanup(shutil.rmtree, path, True)

        workflow = _module('wire_utf8_workflow', SCRIPTS / 'transcription-release-workflow.py')
        plan = _module('wire_utf8_plan', SCRIPTS / 'transcription-review-plan.py')
        gate = _module('wire_utf8_gate', SCRIPTS / 'transcription-review-batch-gate.py')

        packet = workflow.pack_sharded(
            repo=REPO, contract_path=RUN756 / 'contract.json', tests=RUN756 / 'tests.json',
            out_dir=attempt, source_context=RUN756 / 'source-evidence.md', cap=SHARD_CAP)
        self.assertEqual(packet['status'], 'prepared_not_reviewed')
        sharding = packet['sharding']
        self.assertEqual(sharding['max_shard_bytes'], SHARD_CAP)
        self.assertEqual(sharding['shard_count'], SHARD_COUNT)
        self.assertEqual(sharding['diff_bytes'], DIFF_BYTES)
        state = packet['state']
        self.assertEqual((state['head'], state['tree']), (GATE_HEAD, GATE_TREE))
        self.assertEqual(workflow.validate_sharded_packet(attempt / 'packet.json')['status'],
                         'prepared_not_reviewed')

        obligations = RUN756 / 'obligations-34000-xiaofa.json'
        prepared, plan_sha = plan.run('prepare', attempt / 'packet.json', obligations,
                                      OBLIGATIONS_SHA, plan_dir, PROMPT_CAP)
        self.assertEqual(prepared['status'], 'prepared_not_reviewed')
        self.assertEqual(len(prepared['batches']), SHARD_COUNT)
        checked, _ = plan.run('check', attempt / 'packet.json', obligations,
                              OBLIGATIONS_SHA, plan_dir, PROMPT_CAP)
        self.assertEqual(checked['status'], 'prepared_not_reviewed')

        result = gate.preflight(
            repo=REPO, course='courses/20261129-朝聖正行開示', session='sessions/session_08.json',
            packet=attempt / 'packet.json', obligations=obligations, plan_dir=plan_dir,
            obligations_sha256=OBLIGATIONS_SHA, plan_sha256=plan_sha, review_mode='candidate')
        self.assertEqual(result['status'], 'CAPACITY_PREFLIGHT_OK')
        capacity = result['capacity']
        self.assertEqual(capacity['prompt_cap_bytes'], PROMPT_CAP)   # cap not raised
        self.assertEqual(capacity['payload_cap_bytes'], PROMPT_CAP)
        rows = {row['request']: row for row in capacity['requests']}
        self.assertEqual(len(rows), 28)
        self.assertTrue(all(row['fits_byte_cap'] for row in capacity['requests']))
        minimum = rows['minimum cross-batch']['prompt_bytes']
        self.assertLessEqual(minimum, PROMPT_CAP)
        self.assertLess(minimum, ASCII_MIN_CROSS_BATCH)              # strictly better than run 780
        self.assertEqual(minimum, SIM_MIN_CROSS_BATCH)               # xiaofa simulation pin
        self.assertEqual(capacity['reading_quality_evidence_json_bytes'], SIM_READING_EVIDENCE)
        self.assertEqual(capacity['formal_test_evidence_json_bytes'], SIM_FORMAL_EVIDENCE)


if __name__ == '__main__':
    unittest.main()
