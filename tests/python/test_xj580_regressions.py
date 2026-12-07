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

INDEX_SPAN_MESSAGE = 'dependency source span is not exported to its batch as required'
TILING_MESSAGE = 'formal patch dependency does not tile the complete hunk regions it claims'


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

    def cross_fixture(self, rows, shard_bytes, replacement='Synthetic replacement.\n'):
        f = self.f
        f.sharded_fixture()
        derivative = f.course + '/synthetic-derivative.txt'
        f.stage_extra(derivative, ''.join(f'{i:04d} synthetic old row ' + 'x' * 436 + '\n' for i in range(rows)))
        f.git('commit', '-qm', 'Synthetic derivative baseline', '--only', '--', derivative)
        f.stage_extra(derivative, replacement)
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
        files = [dict(path=path, role=role, ranges=[dict(first_line=1, last_line=last_line, batches=batches)])
                 for path, role, last_line, batches in (
                     (f.relative, 'session', 1, [1]), (f.course + '/course.json', 'publication', 1, [1]),
                     (derivative, 'evidence', replacement.count('\n'), [s['batch'] for s in spans]))]
        obligations = f.out.parent / 'obligations.json'
        wf.w.save(obligations, dict(version=1, files=files, unresolved=[],
                                    dependencies=[dict(id='full-hunk', spans=spans)]))
        self.shards = shards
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

    def sections(self, diff):
        found, starts = {}, [m.start() for m in re.finditer(rb'^diff --git ', diff, re.MULTILINE)]
        for a, b in zip(starts, starts[1:] + [len(diff)]):
            found[re.match(rb'diff --git a/(.+?) b/', diff[a:a + 500]).group(1).decode()] = (a, b)
        return found

    # ---- F1: line-form index span satisfied by a partial byte-range export
    def over_claiming_line_span(self):
        """Obligations whose line-form index span claims the whole over-long line
        although batch 1 was only scheduled a byte-range slice of it."""
        f, derivative, diff, shards, step = self.long_line_fixture()
        n = len(shards)
        origin, end = self.sections(diff)[derivative]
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
        return f, derivative, path

    def test_f1_line_form_index_span_is_not_satisfied_by_a_slice(self):
        f, derivative, path = self.over_claiming_line_span()
        # The guard must fire with its own message: any unrelated ValueError
        # would otherwise turn this regression green for the wrong reason.
        with self.assertRaises(ValueError) as caught:
            self.material(f.out / 'packet.json', path, f.out.parent / 'plan-f1', self.formal(f))
        self.assertIn(INDEX_SPAN_MESSAGE, str(caught.exception))

    def test_r1_non_formal_line_form_over_claim_is_rejected_the_same_way(self):
        # The same claim must also be rejected on the non-FORMAL branch, where
        # the rule is containment in the batch's scheduled range rather than
        # exact equality with it.
        f, derivative, path = self.over_claiming_line_span()
        with self.assertRaises(ValueError) as caught:
            self.material(f.out / 'packet.json', path, f.out.parent / 'plan-r1-nonformal', None)
        self.assertIn(INDEX_SPAN_MESSAGE, str(caught.exception))

    def test_r1_non_formal_contained_line_span_is_accepted_where_formal_rejects_it(self):
        # A two-line original scheduled whole to every batch: claiming only its
        # first line is contained in the batch's export (accepted non-FORMAL)
        # but is not that exact export (rejected FORMAL).
        f, derivative, obligations, *_ = self.cross_fixture(
            606, 78000, replacement='Synthetic replacement one.\nSynthetic replacement two.\n')
        base = wf.w.load(obligations)
        spans = base['dependencies'][0]['spans']
        base['dependencies'] = [dict(id='full-hunk', spans=[
            dict(source='index', path=derivative, batch=1, first_line=1, last_line=1), *spans])]
        mutated = f.out.parent / 'obligations-r1.json'
        wf.w.save(mutated, base)
        plan, _ = self.material(f.out / 'packet.json', mutated, f.out.parent / 'plan-r1-accept', None)[:2]
        self.assertTrue(any(span['source'] == 'index' and span['batch'] == 1
                            for span in plan['dependency_spans']))
        with self.assertRaises(ValueError) as caught:
            self.material(f.out / 'packet.json', mutated, f.out.parent / 'plan-r1-formal', self.formal(f))
        self.assertIn(INDEX_SPAN_MESSAGE, str(caught.exception))

    # ---- R2: the whole-region tiling guard still applies to byte-form claims
    def byte_form_claim(self, drop=None):
        f, derivative, obligations, diff, hunk_at, hunk, line_spans = self.cross_fixture(606, 78000)
        base = wf.w.load(obligations)
        origin, end = self.sections(diff)[derivative]
        self.assertEqual(origin, hunk_at)
        spans = self.patch_spans(diff, origin, end, self.shards)
        for span in spans:
            span['path'] = derivative
        self.assertGreaterEqual(len(spans), 3)
        groups = []
        if drop is not None:
            # Cover the seam the dropped span left behind in a SEPARATE
            # line-form group: the split-boundary pairing guard then has its
            # paired original spans, so the gapped claim can only be rejected
            # by the tiling guard itself.
            seam = spans[drop]['batch']
            groups.append(dict(id='seam-cover', spans=[
                dict(span) for span in line_spans if span['batch'] in (seam - 1, seam, seam + 1)]))
            self.assertEqual(len(groups[-1]['spans']), 3)
            del spans[drop]
        base['dependencies'] = [dict(id='full-hunk', spans=spans), *groups]
        path = f.out.parent / f'obligations-r2-{drop}.json'
        wf.w.save(path, base)
        return f, path, origin, end

    def test_r2_complete_byte_form_patch_claim_is_accepted(self):
        f, path, origin, end = self.byte_form_claim()
        plan, _ = self.material(f.out / 'packet.json', path, f.out.parent / 'plan-r2-ok', self.formal(f))[:2]
        tiled = sorted((span['offset'], span['offset'] + span['bytes'])
                       for span in plan['dependency_spans'] if span['source'] == 'patch')
        self.assertEqual(tiled[0][0], origin)
        self.assertEqual(tiled[-1][1], end)
        self.assertTrue(all(a[1] == b[0] for a, b in zip(tiled, tiled[1:])),
                        f'R2: complete byte-form claim is not contiguous: {tiled}')

    def test_r2_gapped_byte_form_patch_claim_is_rejected(self):
        # F2 narrowed the whole-region rule to byte-form claims; removing a
        # middle span must still be REJECTED by that exact guard.
        f, path, origin, end = self.byte_form_claim(drop=1)
        with self.assertRaises(ValueError) as caught:
            self.material(f.out / 'packet.json', path, f.out.parent / 'plan-r2-gap', self.formal(f))
        self.assertIn(TILING_MESSAGE, str(caught.exception))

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
