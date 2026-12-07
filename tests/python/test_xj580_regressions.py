"""Independent regressions for PR #580 (author: xiaoguanjia; reviewer: xiaojian).

Three findings, each reproduced against head 44b1750 with synthetic fixtures
only (no real data, no provider call). All three must fail on 44b1750 and pass
once the finding is fixed.

F1 (fail-open) A LINE-form index dependency span is still validated by line
   numbers only. Every byte-range export of one over-long line reports the same
   first_line/last_line, so a line-form span claiming the WHOLE line is accepted
   for a batch that received only a slice of it. Contract (docs/RELEASE_ACCEPTANCE.md
   FORMAL): "index span 必須是完整已分派 range".

F2 (regression) The new whole-region tiling rule is applied to legacy LINE-form
   patch spans too. An ordinary multiline hunk spanning 3 shards may be
   reconciled as two dependency groups (seam A with shards 1+2, seam B with
   shards 2+3); every span is a complete hunk/shard intersection and the base
   commit accepts it, but this head rejects it.

F3 (wrong metadata) For any patch section after the first, `boundaries` are
   section-relative but `span_lines()` slices the full diff with those offsets,
   so it counts newlines of an earlier file: dependency manifests report a wrong
   `last_line` (e.g. 1-184 for bytes that are lines 1-170).
"""
import hashlib
import json
import re
import runpy
import unittest

import test_transcription_plan_capacity as fixtures  # noqa: F401  (FORMAL_BATCH path)
import test_transcription_release_workflow as wf


class Pr580Regressions(unittest.TestCase):
    def setUp(self):
        self.f = wf.WorkflowTests()
        self.addCleanup(self.f.doCleanups)
        self.f.setUp()
        self.gate = runpy.run_path(str(wf.FORMAL_BATCH))

    # ---- fixtures (same shapes as tests/python/test_transcription_plan_capacity.py)
    def long_line_fixture(self, shard_bytes=24000, chars=40000, step=20000):
        f = self.f
        derivative = f.course + '/synthetic-long-line.txt'
        f.stage_extra(derivative, '{"rows":"' + '漢' * chars + '"}')
        private = f.root / 'private-long'
        private.mkdir(mode=0o700)
        f.cp, f.mp, f.out = (private / name for name in ('contract.json', 'tests.json', 'attempt'))
        f.plan(allow_path=[derivative])
        tests = wf.w.load(f.root / 'tests.json')
        for entry in tests['tests']:
            log = wf.Path(entry['log'])
            log.chmod(0o600)
            log.rename(private / log.name)
            entry['log'] = log.name
        wf.w.save(f.mp, tests)
        f.context = private / 'source.md'
        f.context.write_text('Complete generated source context.\n')
        f.context.chmod(0o600)
        diff = f.pin_sharded_evidence()
        f.formal_test_logs()
        packed = f.shard_cli('pack', '--sharded', '--max-shard-bytes', str(shard_bytes))
        self.assertEqual(packed.returncode, 0, packed.stdout + packed.stderr)
        shards = json.loads((f.out / 'shards' / 'manifest.json').read_bytes())['shards']
        return f, derivative, diff, shards, step

    def cross_fixture(self, rows, shard_bytes):
        f = self.f
        f.sharded_fixture()
        derivative = f.course + '/synthetic-derivative.txt'
        f.stage_extra(derivative, ''.join(f'{i:04d} synthetic old row ' + 'x' * 436 + '\n' for i in range(rows)))
        f.git('commit', '-qm', 'Synthetic derivative baseline', '--only', '--', derivative)
        f.stage_extra(derivative, 'Synthetic replacement.\n')
        diff = f.pin_sharded_evidence()
        f.formal_test_logs()
        packed = f.shard_cli('pack', '--sharded', '--max-shard-bytes', str(shard_bytes))
        self.assertEqual(packed.returncode, 0, packed.stdout + packed.stderr)
        shards = json.loads((f.out / 'shards' / 'manifest.json').read_bytes())['shards']
        hunk_at = diff.index(f'diff --git a/{derivative} '.encode())
        hunk = diff[hunk_at:]
        self.assertEqual(hunk.count(b'\n@@ '), 1)
        spans, first = [], 1
        for i, shard in enumerate(shards, 1):
            start = max(hunk_at, shard['offset'])
            end = shard['offset'] + shard['bytes']
            if start < end:
                stop = first + diff[start:end].count(b'\n')
                spans.append(dict(source='patch', path=derivative, batch=i, first_line=first, last_line=stop - 1))
                first = stop
        files = [dict(path=path, role=role, ranges=[dict(first_line=1, last_line=1, batches=batches)])
                 for path, role, batches in ((f.relative, 'session', [1]), (f.course + '/course.json', 'publication', [1]),
                                             (derivative, 'evidence', [s['batch'] for s in spans]))]
        obligations = f.out.parent / 'obligations.json'
        wf.w.save(obligations, dict(version=1, files=files, unresolved=[],
                                    dependencies=[dict(id='full-hunk', spans=spans)]))
        return f, derivative, obligations, diff, hunk_at, hunk, spans

    def material(self, packet, path, plan_dir, formal):
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        return self.gate['PLAN']._material(packet, path, sha, plan_dir, 192000, formal=formal)

    def formal(self, f):
        return self.gate['_target'](f.repo, f.course, 'sessions/session_01.json')

    def patch_spans(self, diff, origin, end, shards):
        spans = []
        for i, shard in enumerate(shards, 1):
            a, b = max(origin, shard['offset']), min(end, shard['offset'] + shard['bytes'])
            if a < b:
                spans.append(dict(source='patch', path=None, batch=i, byte_offset=a - origin, byte_bytes=b - a,
                                  sha256=hashlib.sha256(diff[a:b]).hexdigest()))
        return spans

    # ---- F1: line-form index span satisfied by a partial byte-range export
    def test_f1_line_form_index_span_is_not_satisfied_by_a_slice(self):
        f, derivative, diff, shards, step = self.long_line_fixture()
        n = len(shards)
        sections = {}
        starts = [m.start() for m in re.finditer(rb'^diff --git ', diff, re.MULTILINE)]
        for a, b in zip(starts, starts[1:] + [len(diff)]):
            sections[re.match(rb'diff --git a/(.+?) b/', diff[a:a + 500]).group(1).decode()] = (a, b)
        origin, end = sections[derivative]
        patch = self.patch_spans(diff, origin, end, shards)
        for span in patch:
            span['path'] = derivative
        raw = (f.repo / derivative).read_bytes()
        half = len(raw) // 2
        while (raw[half] & 0xC0) == 0x80:
            half -= 1
        # r1 -> batches 1..N, r2 -> batches 2..N: batch 1 holds ONLY r1.
        ranges = [dict(byte_offset=0, byte_bytes=half, sha256=hashlib.sha256(raw[:half]).hexdigest(),
                       batches=list(range(1, n + 1))),
                  dict(byte_offset=half, byte_bytes=len(raw) - half,
                       sha256=hashlib.sha256(raw[half:]).hexdigest(), batches=list(range(2, n + 1)))]
        obligations = dict(version=1, unresolved=[], files=[
            dict(path=f.relative, role='session', ranges=[dict(first_line=1, last_line=1, batches=[1])]),
            dict(path=f.course + '/course.json', role='publication',
                 ranges=[dict(first_line=1, last_line=1, batches=[1])]),
            dict(path=derivative, role='evidence', ranges=ranges)],
            dependencies=[dict(id='probe-line-span', spans=[
                dict(source='index', path=derivative, batch=1, first_line=1, last_line=1), *patch])])
        path = f.out.parent / 'obligations-f1.json'
        wf.w.save(path, obligations)
        try:
            plan, _ = self.material(f.out / 'packet.json', path, f.out.parent / 'plan-f1', self.formal(f))[:2]
        except ValueError:
            return
        got = sum(r['bytes'] for r in [e for e in plan['exports'] if e['path'] == derivative][0]['ranges']
                  if 1 in r['batches'])
        self.fail(f'F1: line-form index span claiming the whole {len(raw)} B line was accepted for batch 1, '
                  f'which received only {got} B')

    # ---- F2: legacy line-form patch groups rejected by the new tiling rule
    def test_f2_legacy_line_form_seam_groups_still_plan(self):
        f, derivative, obligations, diff, hunk_at, hunk, spans = self.cross_fixture(606, 78000)
        base = wf.w.load(obligations)
        self.assertGreaterEqual(len(spans), 3)
        base['dependencies'] = [dict(id='seam-a', spans=spans[:2]), dict(id='seam-b', spans=spans[1:])]
        mutated = f.out.parent / 'obligations-f2.json'
        wf.w.save(mutated, base)
        try:
            plan, _ = self.material(f.out / 'packet.json', mutated, f.out.parent / 'plan-f2', self.formal(f))[:2]
        except ValueError as exc:
            self.fail(f'F2: complete hunk/shard seam groups rejected: {exc}')
        seams = [(a['batch'], b['batch']) for a, b in zip(plan['dependency_slices'], plan['dependency_slices'][1:])
                 if a['batch'] != b['batch'] and a['offset'] + a['bytes'] == b['offset']]
        self.assertTrue(seams)

    # ---- F3: patch-span line numbers counted in the wrong file section
    def test_f3_patch_span_lines_belong_to_their_own_section(self):
        f, derivative, obligations, diff, hunk_at, hunk, spans = self.cross_fixture(606, 78000)
        plan, _ = self.material(f.out / 'packet.json', obligations, f.out.parent / 'plan-f3', self.formal(f))[:2]
        section = diff[hunk_at:]
        bad = []
        for span in plan['dependency_spans']:
            if span['source'] != 'patch':
                continue
            rel_start = span['offset'] - hunk_at
            body = section[rel_start:rel_start + span['bytes']]
            first = 1 + section[:rel_start].count(b'\n')
            last = first + body.count(b'\n') - (1 if body.endswith(b'\n') else 0)
            if (first, max(first, last)) != (span['first_line'], span['last_line']):
                bad.append((span['batch'], span['first_line'], span['last_line'], first, max(first, last)))
        self.assertEqual(bad, [], f'F3: wrong patch line numbers (batch, reported_first, reported_last, '
                                  f'actual_first, actual_last): {bad}')


if __name__ == '__main__':
    unittest.main()
