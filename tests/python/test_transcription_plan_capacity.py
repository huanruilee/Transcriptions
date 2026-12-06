"""Formal no-send framing regressions on private synthetic Git repositories."""
import hashlib
import json
from pathlib import Path
import runpy
import subprocess
import sys
import unittest
from unittest.mock import patch

import test_transcription_release_workflow as fixtures


class PlanCapacityTests(unittest.TestCase):
    def setUp(self):
        self.fixture = fixtures.WorkflowTests()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()
        self.gate = runpy.run_path(str(fixtures.FORMAL_BATCH))

    def prepare(self, *, large=False, late_violation=False):
        f = self.fixture
        if large:
            original_logs = f.formal_test_logs

            def formal_logs():
                original_logs()
                path = f.mp.parent / 'reading-quality.log'
                report = json.loads(path.read_bytes())
                session = report['sessions'][0]
                # One complete report at the size of the known capacity issue,
                # not padding appended after JSON or omitted from the proof.
                warnings, cards = [], []
                for i in range(487):
                    sid = f'synthetic-{i:04d}'
                    code = 'YELLOW_FIXTURE'
                    warnings.append(dict(sentenceId=sid, code=code,
                                         message='Synthetic review warning about adjacent line boundaries. ' * 3))
                    cards.append(dict(id=sid, ruleCode=code, hint='Inspect the adjacent synthetic line. ' * 3))
                session.update(warnings=warnings, radarCards=cards, metrics={'warningCount': len(warnings)})
                encode = lambda: (json.dumps(report, indent=2, ensure_ascii=False) + '\n').encode()
                remaining = 255355 - len(encode())
                self.assertGreaterEqual(remaining, 0)
                cards[-1]['hint'] += (' review context' * (remaining // 15 + 1))[:remaining]
                if late_violation:
                    session['violations'] = [{'code': 'LATE_SYNTHETIC_FAILURE'}]
                    self.assertGreater(encode().index(b'LATE_SYNTHETIC_FAILURE'), 192000)
                else:
                    self.assertEqual(len(encode()), 255355)
                    self.assertGreater(len(json.dumps(report, separators=(',', ':')).encode()), 192000)
                path.write_bytes(encode())

            f.formal_test_logs = formal_logs
        runner, task, exercise = f.native_plan_fixture(formal=True)
        self.args = dict(task, repo=f.repo, course=f.course, session='sessions/session_01.json',
                         review_mode='candidate')
        return runner, exercise

    def cli(self, **override):
        argv = [sys.executable, fixtures.FORMAL_BATCH, 'preflight', *(
            str(token) for key, value in (self.args | override).items()
            for token in ('--' + key.replace('_', '-'), value))]
        proc = subprocess.run(argv, capture_output=True, text=True)
        self.assertEqual(proc.stderr, '')
        return proc.returncode, json.loads(proc.stdout)

    def generate(self, **override):
        f = self.fixture
        executable = f.root / 'fixture-codex'
        return self.gate['generate'](**(self.args | override), archive=Path(self.args['plan_dir']).parent / 'never.jsonl',
                                     codex_executable=executable, codex_sha256=fixtures.w.gate.digest(executable.read_bytes()),
                                     scratch=f.root, authorize_native=True)

    def test_real_size_audit_is_fully_validated_but_never_sent(self):
        self.prepare(large=True)
        before = set(self.fixture.root.rglob('*'))
        exit_code, report = self.cli()
        self.assertEqual((exit_code, report['status'], report['release_eligible']), (2, 'BLOCKED', False))
        c = report['capacity']
        self.assertEqual((c['reading_quality_raw_log_bytes'], c['prompt_cap_bytes']), (255355, 192000))
        self.assertGreater(c['reading_quality_evidence_json_bytes'], 192000)
        self.assertEqual(len(c['requests']), len(self.fixture.native_plan['batches']) + 1)
        self.assertEqual(c['requests'][-1]['request'], 'minimum cross-batch')
        for item in c['requests']:
            self.assertFalse(item['fits_byte_cap'])
            self.assertGreater(item['prompt_bytes'], item['metadata_bytes'] + item['payload_bytes'])
            self.assertGreater(item['metadata_bytes'], c['reading_quality_evidence_json_bytes'])
        self.assertNotIn('Synthetic review warning', json.dumps(report))
        self.assertEqual(set(self.fixture.root.rglob('*')), before)
        # Generation reaches precisely the same block, before even trying to
        # resolve or use a native reviewer. No replacement evidence is sent.
        plan_globals = self.gate['PLAN']._execute_checked.__globals__
        transport = plan_globals['_transport']()
        with patch.dict(plan_globals, _transport=lambda: transport), patch.object(transport, '_execute_prepared') as send:
            with self.assertRaises(ValueError) as exc:
                self.generate()
            self.assertEqual(str(exc.exception), report['reason'])
            send.assert_not_called()
        self.assertFalse((Path(self.args['plan_dir']).parent / 'never.jsonl').exists())

    def test_late_violation_is_not_hidden_behind_capacity(self):
        self.prepare(large=True, late_violation=True)
        exit_code, report = self.cli()
        self.assertEqual((exit_code, report['status']), (2, 'BLOCKED'))
        self.assertIn('formal test reading-quality: incomplete or failed session report', report['reason'])
        self.assertNotIn('capacity', report)

    def test_large_complete_cross_hunk_blocks_at_offline_payload_phase(self):
        f = self.fixture
        f.sharded_fixture()
        derivative = f.course + '/synthetic-derivative.txt'
        f.stage_extra(derivative, ''.join(f'{i:04d} synthetic old row ' + 'x' * 436 + '\n' for i in range(500)))
        f.git('commit', '-qm', 'Synthetic derivative baseline', '--only', '--', derivative)
        f.stage_extra(derivative, 'Synthetic replacement.\n')
        diff = f.pin_sharded_evidence()
        f.formal_test_logs()
        packed = f.shard_cli('pack', '--sharded', '--max-shard-bytes', '78000')
        self.assertEqual(packed.returncode, 0, packed.stdout + packed.stderr)
        shards = json.loads((f.out / 'shards' / 'manifest.json').read_bytes())['shards']
        hunk_at = diff.index(f'diff --git a/{derivative} '.encode())
        hunk = diff[hunk_at:]
        self.assertIn(len(hunk), range(229000, 231001))
        self.assertEqual(hunk.count(b'\n@@ '), 1)
        spans, first = [], 1
        for i, shard in enumerate(shards, 1):
            start = max(hunk_at, shard['offset'])
            end = shard['offset'] + shard['bytes']
            if start < end:
                stop = first + diff[start:end].count(b'\n')
                spans.append(dict(source='patch', path=derivative, batch=i, first_line=first, last_line=stop - 1))
                first = stop
        self.assertEqual(first - 1, hunk.count(b'\n'))
        self.assertGreater(len(spans), 1)
        files = [dict(path=path, role=role, ranges=[dict(first_line=1, last_line=1, batches=batches)])
                 for path, role, batches in ((f.relative, 'session', [1]), (f.course + '/course.json', 'publication', [1]),
                                             (derivative, 'evidence', [s['batch'] for s in spans]))]
        obligations = f.out.parent / 'obligations.json'
        fixtures.w.save(obligations, dict(version=1, files=files, unresolved=[],
                                           dependencies=[dict(id='full-hunk', spans=spans)]))
        plan_dir = f.out.parent / 'no-plan'
        # No pin can be issued for an oversized offline artifact. Its phase
        # must report the original byte capacity failure before pin comparison.
        self.args = dict(packet=f.out / 'packet.json', obligations=obligations, plan_dir=plan_dir,
                         obligations_sha256=hashlib.sha256(obligations.read_bytes()).hexdigest(), plan_sha256='0' * 64,
                         repo=f.repo, course=f.course, session='sessions/session_01.json', review_mode='candidate')
        exit_code, report = self.cli()
        self.assertEqual((exit_code, report['status']), (2, 'BLOCKED'))
        originals = len(hunk) + len(f.context.read_bytes()) + len((f.out / 'context.md').read_bytes())
        self.assertRegex(report['reason'], r'^plan validation: offline payload exceeds cap: cross-batch\.payload has '
                         rf'\d+ framed bytes \({originals} original bytes\), cap 192000; no truncation$')
        self.assertFalse(plan_dir.exists())

    def test_exact_native_sizes_boundaries_and_pins(self):
        _, exercise = self.prepare()
        exit_code, report = self.cli()
        self.assertEqual((exit_code, report['status'], report['release_eligible']),
                         (0, 'CAPACITY_PREFLIGHT_OK', False))
        measurements = report['capacity']['requests']
        # Existing synthetic subprocess intercept returns the minimal result;
        # this checks actual production framing without running any executable.
        _, calls = exercise(run_native=self.generate)
        self.assertEqual([m['prompt_bytes'] for m in measurements], [len(p) for _, p in calls])
        audit_path = self.fixture.mp.parent / 'reading-quality.log'
        audit = audit_path.read_bytes()
        for entry, (argv, prompt) in zip(measurements, calls, strict=True):
            self.assertEqual(Path(argv[0]).name, 'fixture-codex')
            meta = prompt.split(b'<REVIEW_REQUEST>\n', 1)[1].split(b'<PLAN_PAYLOAD>\n', 1)[0]
            self.assertEqual(len(meta), entry['metadata_bytes'])
            evidence = json.loads(meta)['formal_test_evidence'][0]
            self.assertEqual(evidence['text'].encode(), audit)
            self.assertEqual(evidence['log_sha256'], fixtures.w.gate.digest(audit))
        cross_size = measurements[-1]['prompt_bytes']
        self.assertGreater(cross_size, max(m['prompt_bytes'] for m in measurements[:-1]))
        self.assertEqual(self.cli(max_prompt_bytes=cross_size)[0], 0)
        low_exit, low_report = self.cli(max_prompt_bytes=cross_size - 1)
        self.assertEqual(low_exit, 2)
        self.assertIn(f'minimum cross-batch: exact framed prompt {cross_size} bytes', low_report['reason'])
        archive = Path(self.args['plan_dir']).parent / 'never.jsonl'
        archive.unlink()
        limited = dict(self.fixture.native_good, accepted_limitations=[dict(source_gap='Synthetic gap',
                                                                             public_disclosure='Fixture notice')])

        def generate_at_minimum():
            with self.assertRaisesRegex(ValueError, 'cross-batch prompt budget and framing: exact framed prompt'):
                self.generate(max_prompt_bytes=cross_size)

        _, calls = exercise(run_native=generate_at_minimum, replies=lambda _: limited)
        self.assertEqual(len(calls), 1)
        self.assertFalse(archive.exists())
        for overrides in (dict(plan_sha256='0' * 64), dict(obligations_sha256='0' * 64),
                          dict(session='sessions/wrong.json'), dict(review_mode='strict'),
                          dict(max_prompt_bytes=192001)):
            with self.subTest(overrides=overrides):
                self.assertEqual(self.cli(**overrides)[0], 2)
        # An edited log is not accepted by retaining the old packet/plan pins.
        audit_path.write_bytes(audit + b'\n')
        self.assertEqual(self.cli()[0], 2)


if __name__ == '__main__':
    unittest.main()
