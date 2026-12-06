"""Synthetic contract fixtures only; no transcript, Codex or provider receipts."""
from copy import deepcopy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

SCRIPTS = Path(__file__).resolve().parents[2] / 'scripts'
ATTEMPT = 'a' * 32  # synthetic test identifier, never a real review attempt
CAP = 200


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


class BatchContractTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.repo, self.bundle, self.records, self.context = (
            root / x for x in ('repo', 'bundle', 'records', 'context.txt'))
        self.repo.mkdir()
        self.records.mkdir()
        self.context.write_bytes(b'SYNTHETIC CONTEXT; no actual evidence or provider call\n')
        self.env = dict(os.environ, GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull,
                        LC_ALL='C', PYTHONDONTWRITEBYTECODE='1')
        self.git('init', '-q')
        self.git('config', 'user.name', 'Synthetic Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('commit', '-qm', 'synthetic empty base', '--allow-empty')
        self.stage(b'SYNTHETIC LINE ONLY\n' * 45)
        run = subprocess.run([sys.executable, SCRIPTS / 'transcription-review-shard-preflight.py',
                              'plan', '--repo', self.repo, '--bundle', self.bundle,
                              '--max-shard-bytes', str(CAP)], env=self.env, capture_output=True,
                             text=True, timeout=15)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.manifest_path = self.bundle / 'manifest.json'
        self.manifest_bytes = self.manifest_path.read_bytes()
        self.manifest = json.loads(self.manifest_bytes)
        self.assertGreater(len(self.manifest['shards']), 1)
        self.now = int(time.time()) - 10
        self.build_records()

    def git(self, *args):
        return subprocess.check_output(['git', '-C', self.repo, *args], env=self.env)

    def stage(self, raw):
        (self.repo / 'fixture.txt').write_bytes(raw)
        self.git('add', '--', 'fixture.txt')

    def put(self, name, value):
        raw = (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()
        (self.records / name).write_bytes(raw)
        return sha(raw)

    def build_records(self, mode='strict', limitations=None):
        self.common = {k: self.manifest[k] for k in ('head', 'tree', 'diff_sha256')}
        self.common.update(version=1, bundle_sha256=sha(self.manifest_bytes),
                           context_sha256=sha(self.context.read_bytes()), review_mode=mode,
                           attempt_id=ATTEMPT, model='gpt-6.1-sol',
                           policy_version='candidate-disclosure-v1')
        self.plan = dict(self.common, kind='plan', max_shard_bytes=CAP,
                         diff_bytes=self.manifest['diff_bytes'], shards=self.manifest['shards'])
        self.result = dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
                           evidence_missing=[], accepted_limitations=limitations or [])
        self.plan_sha = self.put('plan.json', self.plan)
        self.batches = [dict(self.common, kind='batch', plan_sha256=self.plan_sha,
                             batch_index=i, shard_sha256=shard['sha256'], reviewed_at=self.now,
                             codex_exit=0, result=deepcopy(self.result))
                        for i, shard in enumerate(self.manifest['shards'], 1)]
        self.final = dict(self.common, kind='cross_batch', plan_sha256=self.plan_sha,
                          reviewed_at=self.now + 1, codex_exit=0, result=deepcopy(self.result))
        self.write_batches_and_final()

    def write_batches_and_final(self):
        self.final['batch_receipt_sha256s'] = [
            self.put(f'batch-{i:06d}.json', batch) for i, batch in enumerate(self.batches, 1)]
        self.put('final.json', self.final)

    def cli(self, reason=None, *, mode='strict', attempt=ATTEMPT, cap=CAP):
        run = subprocess.run([sys.executable, SCRIPTS / 'transcription-review-batch-verify.py',
                              '--repo', self.repo, '--bundle', self.bundle, '--records', self.records,
                              '--context', self.context, '--review-mode', mode,
                              '--attempt-id', attempt, '--max-shard-bytes', str(cap)], env=self.env,
                             capture_output=True, text=True, timeout=15)
        self.assertEqual(run.returncode, 2 if reason else 0, run.stdout + run.stderr)
        if reason:
            self.assertEqual(run.stdout, '')
            self.assertIn('BLOCKED:', run.stderr)
            self.assertIn(reason, run.stderr)
        else:
            self.assertIn('STRUCTURALLY_VALID:', run.stdout)
            self.assertNotIn('PASS', run.stdout)
            self.assertEqual(run.stderr, '')

    def test_exact_snapshot_and_distinct_indices_even_for_equal_shard_hashes(self):
        hashes = [s['sha256'] for s in self.manifest['shards']]
        self.assertLess(len(set(hashes)), len(hashes))
        self.cli()
        (self.repo / 'fixture.txt').write_bytes(b'SYNTHETIC UNSTAGED CHANGE\n')
        self.cli()
        self.stage(b'sYNTHETIC LINE ONLY\n' + b'SYNTHETIC LINE ONLY\n' * 44)
        self.cli('manifest')
        self.stage(b'SYNTHETIC LINE ONLY\n' * 45)
        self.cli()
        commit = self.git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'synthetic next base')
        self.git('update-ref', 'HEAD', commit.strip())
        self.cli('manifest')

    def test_plan_rejects_mutated_snapshot_and_shard_metadata(self):
        for key, value in [('head', '0' * 40), ('tree', '0' * 40), ('diff_sha256', '0' * 64),
                           ('bundle_sha256', '0' * 64), ('diff_bytes', 0), ('version', True),
                           ('max_shard_bytes', CAP + 1), ('shards', self.plan['shards'][::-1])]:
            with self.subTest(key=key):
                self.put('plan.json', dict(self.plan, **{key: value}))
                self.cli('plan')
        plan = deepcopy(self.plan)
        plan['shards'][0]['offset'] += 1
        self.put('plan.json', plan)
        self.cli('plan')
        self.put('plan.json', self.plan)
        self.cli(cap=CAP + 1, reason='manifest')

    def test_preflight_bundle_payload_and_metadata_are_verified(self):
        first = self.bundle / self.manifest['shards'][0]['file']
        raw = first.read_bytes()
        first.write_bytes(bytes([raw[0] ^ 1]) + raw[1:])
        self.cli('shard')
        first.write_bytes(raw)
        self.manifest_path.write_bytes(self.manifest_bytes.replace(b'"version": 1', b'"version": 2'))
        self.cli('manifest')
        self.manifest_path.write_bytes(self.manifest_bytes)
        self.cli()

    def test_batch_envelope_rejects_swaps_duplicates_wrong_pins_and_missing_files(self):
        original = deepcopy(self.batches[0])
        for key, value in [('head', '0' * 40), ('tree', '0' * 40), ('diff_sha256', '0' * 64),
                           ('bundle_sha256', '0' * 64), ('plan_sha256', '0' * 64),
                           ('context_sha256', '0' * 64), ('review_mode', 'candidate'),
                           ('attempt_id', 'b' * 32), ('batch_index', True),
                           ('shard_sha256', '0' * 64), ('codex_exit', 1),
                           ('codex_exit', False), ('extra_shards', [])]:
            with self.subTest(key=key):
                self.batches[0] = dict(original, **{key: value})
                self.write_batches_and_final()  # rebind final so it cannot mask the batch check
                self.cli('batch 1')
        self.batches[0] = deepcopy(self.batches[1])
        self.write_batches_and_final()
        self.cli('batch 1')
        self.batches[0] = original
        self.write_batches_and_final()
        path = self.records / 'batch-000001.json'
        path.unlink()
        self.cli('missing or unexpected')
        self.write_batches_and_final()
        extra = self.records / 'batch-999999.json'
        extra.write_bytes(path.read_bytes())
        self.cli('missing or unexpected')
        outside = extra.rename(self.records.parent / extra.name)
        path.unlink()
        path.symlink_to(outside)
        self.cli('cannot access')
        path.unlink()
        os.mkfifo(path)
        self.cli('not a regular')

    def test_final_binds_exact_order_and_raw_receipt_bytes(self):
        for key, value in [('context_sha256', '0' * 64), ('tree', '0' * 40),
                           ('plan_sha256', '0' * 64), ('codex_exit', 1),
                           ('batch_receipt_sha256s', self.final['batch_receipt_sha256s'][::-1]),
                           ('batch_receipt_sha256s', self.final['batch_receipt_sha256s'][:-1]),
                           ('batch_receipt_sha256s', [self.final['batch_receipt_sha256s'][0]] * len(self.batches))]:
            with self.subTest(key=key, value=value):
                self.put('final.json', dict(self.final, **{key: value}))
                self.cli('cross-batch')
        self.put('final.json', self.final)
        path = self.records / 'batch-000001.json'
        path.write_bytes(path.read_bytes() + b'\n')
        self.cli('cross-batch')
        self.write_batches_and_final()
        plan_path = self.records / 'plan.json'
        raw = plan_path.read_bytes()
        plan_path.write_bytes(raw + b'\n')
        self.cli('batch 1')
        plan_path.write_bytes(raw)
        (self.records / 'final.json').unlink()
        self.cli('missing or unexpected')

    def test_both_modes_reject_blocked_results_in_any_record(self):
        for mode in ('strict', 'candidate'):
            self.build_records(mode)
            for key, value in [('verdict', 'BLOCKED'), ('verdict', 'CHANGES_REQUESTED'),
                               ('coverage_complete', 1), ('findings', ['synthetic finding']),
                               ('uncertainties', ['synthetic uncertainty']),
                               ('evidence_missing', ['synthetic evidence missing'])]:
                with self.subTest(mode=mode, key=key):
                    modified = dict(self.result, **{key: value})
                    self.batches[-1]['result'] = modified
                    self.write_batches_and_final()
                    self.cli(f'batch {len(self.batches)}', mode=mode)
                    self.batches[-1]['result'] = self.result
                    self.final['result'] = modified
                    self.write_batches_and_final()
                    self.cli('cross-batch', mode=mode)
                    self.final['result'] = self.result

    def test_candidate_limitations_are_shape_checked_and_cannot_disappear(self):
        limits = [{'source_gap': 'synthetic gap', 'public_disclosure': 'synthetic reader notice'}]
        self.build_records('strict', limitations=limits)
        self.cli('batch 1')
        self.build_records('candidate', limitations=limits)
        self.cli(mode='candidate')
        self.cli('plan', mode='strict')
        self.final['result']['accepted_limitations'] = []
        self.write_batches_and_final()
        self.cli('cross-batch', mode='candidate')
        self.build_records('candidate', limitations=[dict(limits[0], public_disclosure=' ')])
        self.cli('batch 1', mode='candidate')

    def test_stale_replays_context_change_and_ambiguous_json_are_rejected(self):
        self.cli('plan', attempt='b' * 32)
        raw = self.context.read_bytes()
        self.context.write_bytes(raw + b'CHANGED')
        self.cli('plan')
        self.context.write_bytes(raw)
        for timestamp in (True, self.now - 86400, self.now + 600):
            self.batches[0]['reviewed_at'] = timestamp
            self.write_batches_and_final()
            self.cli('batch 1')
        self.build_records()
        self.final['reviewed_at'] = self.now - 1
        self.put('final.json', self.final)
        self.cli('cross-batch')
        path = self.records / 'batch-000001.json'
        path.write_bytes(path.read_bytes().replace(b'"version": 1', b'"version": 1, "version": 1'))
        self.cli('JSON')


if __name__ == '__main__':
    unittest.main()
