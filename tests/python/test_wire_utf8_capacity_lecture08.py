"""Pinned 第 08 講 cross-batch capacity regression (kanban t_cd6d0fbd).

Replays the real lecture-08 geometry end to end at shard cap 34,000:
pack -> check-packet -> plan prepare/check -> batch-gate preflight must return
CAPACITY_PREFLIGHT_OK with every request inside the unchanged 192,000 B cap.

Before the wire UTF-8 fix this geometry measured 225,889 B on the minimum
cross-batch request (run 780, BLOCKED); after it, 183,448 B — matching
xiaofa's 12-08 simulation exactly. The synthetic ``_wire`` layer lives in
``test_transcription_wire_utf8_capacity.py`` (portable CI gate subset);
this file reads the private evidence tree outside the repo and is therefore
kept out of that subset (same convention as test_xj580_regressions.py etc.),
skipping when the tree is absent.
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


@unittest.skipUnless(RUN756.is_dir() and REPO.is_dir(),
                     '第 08 講 private evidence tree absent (run756 / pub08-gate)')
class Lecture08CrossBatchCapacityTest(unittest.TestCase):
    """The real geometry; pack -> prepare -> preflight at cap 34,000."""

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
