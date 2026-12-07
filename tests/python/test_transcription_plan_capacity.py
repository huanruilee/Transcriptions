"""Formal no-send framing regressions on private synthetic Git repositories."""
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import unittest
from dataclasses import replace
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

    def test_real_size_audit_is_split_into_bounded_units_and_never_sent(self):
        self.prepare(large=True)
        before = set(self.fixture.root.rglob('*'))
        exit_code, report = self.cli()
        self.assertEqual((exit_code, report['status'], report['release_eligible']),
                         (0, 'CAPACITY_PREFLIGHT_OK', False))
        c = report['capacity']
        self.assertEqual((c['reading_quality_raw_log_bytes'], c['prompt_cap_bytes']), (255355, 192000))
        self.assertGreater(c['reading_quality_evidence_json_bytes'], 192000)
        self.assertEqual(len(c['requests']), len(self.fixture.native_plan['batches']) + 1)
        self.assertEqual(c['requests'][-1]['request'], 'minimum cross-batch')
        # Every request now fits: the oversized audit is split into exact
        # bounded units instead of being re-sent whole to each request.
        for item in c['requests']:
            self.assertTrue(item['fits_byte_cap'], item)
            self.assertLess(item['metadata_bytes'], c['reading_quality_evidence_json_bytes'])
        self.assertNotIn('Synthetic review warning', json.dumps(report))
        self.assertEqual(set(self.fixture.root.rglob('*')), before)

        # The units mechanically cover the original log: ordered, contiguous,
        # digest-bound, and each assigned to exactly one request.
        PLAN = self.gate['PLAN']
        plan, payloads, check_files, recheck_inputs, shard, tests = PLAN._material(
            self.args['packet'], self.args['obligations'], self.args['obligations_sha256'],
            self.args['plan_dir'], 192000, formal=self.gate['_target'](
                self.args['repo'], self.args['course'], self.args['session']))
        reserve = len(PLAN._FORMAL_INSTRUCTIONS) + len(PLAN._REQUEST) + len(PLAN._PAYLOAD) + len(PLAN._END) + 8192
        budgets = [max(0, 192000 - a['bytes'] - reserve) for a in [*plan['batches'], plan['cross_batch']]]
        evidence = PLAN._plan_evidence(tests, budgets)
        audit = next(t for t in tests if t['name'] == 'reading-quality')
        units = evidence['units']['reading-quality']
        manifest = evidence['manifest']['reading-quality']
        self.assertEqual(manifest['artifact_sha256'], audit['log_sha256'])
        self.assertEqual(manifest['artifact_bytes'], audit['log_bytes'])
        PLAN.UNITS.verify(audit['text'].encode(), manifest)
        self.assertEqual(''.join(u['text'] for u in units), audit['text'])
        self.assertEqual([u['index'] for u in units], list(range(1, len(units) + 1)))
        owners = evidence['owners']['reading-quality']
        self.assertEqual(len(owners), len(units))
        self.assertTrue(all(owners), owners)
        # No single request carries the whole log back alone.
        self.assertGreater(len(set(owners)), 1)
        for group in range(1, len(budgets) + 1):
            carried = sum(u['bytes'] for u, owner in zip(units, owners) if owner == group)
            self.assertLess(carried, 192000)
        self.assertEqual(sum(u['bytes'] for u in units), audit['log_bytes'])
        self.assertTrue(all(u['bytes'] <= PLAN.EVIDENCE_UNIT_CAP for u in units))
        self.assertGreater(len(units), 1)
        # The cross-batch reviewer reads real evidence units too, and every
        # assigned unit's final text re-encodes to its original bytes.
        self.assertIn(len(budgets), owners)
        self.assertGreater(sum(u['bytes'] for u, o in zip(units, owners) if o == len(budgets)), 0)
        for unit in units:
            self.assertEqual(hashlib.sha256(unit['text'].encode('utf-8')).hexdigest(), unit['sha256'])
        self.assertEqual(b''.join(u['text'].encode('utf-8') for u in units), audit['text'].encode('utf-8'))

    def test_late_violation_is_not_hidden_behind_capacity(self):
        self.prepare(large=True, late_violation=True)
        exit_code, report = self.cli()
        self.assertEqual((exit_code, report['status']), (2, 'BLOCKED'))
        self.assertIn('formal test reading-quality: incomplete or failed session report', report['reason'])
        self.assertNotIn('capacity', report)

    def cross_fixture(self, rows, shard_bytes):
        f = self.fixture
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
        self.assertEqual(first - 1, hunk.count(b'\n'))
        self.assertGreater(len(spans), 1)
        files = [dict(path=path, role=role, ranges=[dict(first_line=1, last_line=1, batches=batches)])
                 for path, role, batches in ((f.relative, 'session', [1]), (f.course + '/course.json', 'publication', [1]),
                                             (derivative, 'evidence', [s['batch'] for s in spans]))]
        obligations = f.out.parent / 'obligations.json'
        fixtures.w.save(obligations, dict(version=1, files=files, unresolved=[],
                                           dependencies=[dict(id='full-hunk', spans=spans)]))
        plan_dir = f.out.parent / 'no-plan'
        self.args = dict(packet=f.out / 'packet.json', obligations=obligations, plan_dir=plan_dir,
                         obligations_sha256=hashlib.sha256(obligations.read_bytes()).hexdigest(), plan_sha256='0' * 64,
                         repo=f.repo, course=f.course, session='sessions/session_01.json', review_mode='candidate')
        PLAN = self.gate['PLAN']
        formal = self.gate['_target'](f.repo, f.course, 'sessions/session_01.json')
        return f, PLAN, formal, obligations, plan_dir, diff, hunk_at, hunk

    def test_oversized_cross_hunk_is_reviewed_in_ordered_complete_reconciles(self):
            # 229390+ original bytes cannot be shown to the cross-batch reviewer in
            # one 192000-byte request. A digest or an excerpt is not the original, so
            # the originals are split into ordered complete slices and every cut
            # point between two adjacent slices is adjudicated by one reconcile
            # request that carries both sides in full. The final cross request
            # integrates only those verified records.
            f, PLAN, formal, obligations, plan_dir, diff, hunk_at, hunk = self.cross_fixture(500, 78000)
            self.assertIn(len(hunk), range(229000, 231001))
            sha = hashlib.sha256(obligations.read_bytes()).hexdigest()
            packet = f.out / 'packet.json'
            plan, plan_sha = PLAN.run('prepare', packet, obligations, sha, plan_dir, 192000)
            cuts = plan['reconcile_cuts']
            self.assertGreaterEqual(len(cuts), 2)
            self.assertEqual([entry['cut'] for entry in plan['reconciles'] if entry['cut'] is not None],
                             [cut['index'] for cut in cuts])
            report = PLAN.preflight_formal_plan(packet=packet, obligations=obligations, obligations_sha256=sha,
                                                plan_dir=plan_dir, plan_sha256=plan_sha,
                                                review_mode='candidate', formal=formal)
            self.assertEqual(report['status'], 'CAPACITY_PREFLIGHT_OK', report.get('reason'))
            requests = report['capacity']['requests']
            self.assertEqual(len(requests), len(plan['batches']) + len(plan['reconciles']) + 1)
            self.assertEqual(requests[-1]['request'], 'minimum cross-batch')
            self.assertTrue(all(item['fits_byte_cap'] for item in requests), requests)
            # Each reconcile request carries its complete original slices verbatim,
            # including both sides of the cut point it has to adjudicate.
            for index, entry in enumerate(plan['reconciles'], 1):
                self.assertEqual(requests[len(plan['batches']) + index - 1]['request'],
                                 f'cross-batch reconcile {index}')
                payload = (plan_dir / entry['payload']['file']).read_bytes()
                self.assertLessEqual(len(payload), 192000)
                meta, body = payload.split(b'\n', 1)
                reads = json.loads(meta)['reads']
                expected = [plan['dependency_slices'][i - 1] for i in entry['slices']]
                self.assertEqual([{key: ref[key] for key in expected[0]} for ref in reads], expected)
                for ref in reads:
                    original = diff[ref['offset']:ref['offset'] + ref['bytes']]
                    self.assertEqual(body[ref['payload_offset']:ref['payload_offset'] + ref['bytes']], original)
                    self.assertEqual(hashlib.sha256(original).hexdigest(), ref['sha256'])
                if entry['cut'] is not None:
                    cut = cuts[entry['cut'] - 1]
                    self.assertEqual(entry['slices'][:2], [cut['left'], cut['right']])
                    joined = diff[cut['offset']:cut['offset'] + cut['bytes']]
                    self.assertEqual(hashlib.sha256(joined).hexdigest(), cut['sha256'])
                    self.assertEqual(body[reads[0]['payload_offset']:reads[1]['payload_offset'] + reads[1]['bytes']],
                                     joined)
            # The slice manifest tiles the hunk exactly: every byte once, in order.
            tiled = sorted((item['offset'], item['offset'] + item['bytes']) for item in plan['dependency_slices'])
            self.assertEqual(sum(end - start for start, end in tiled), len(hunk))
            self.assertEqual((tiled[0][0], tiled[-1][1]), (hunk_at, hunk_at + len(hunk)))
            self.assertTrue(all(a[1] == b[0] for a, b in zip(tiled, tiled[1:])))
            self.assertEqual({index for entry in plan['reconciles'] for index in entry['slices']},
                             set(range(1, len(plan['dependency_slices']) + 1)))
            # The final cross request integrates records; it does not carry the hunk.
            cross = (plan_dir / plan['cross_batch']['file']).read_bytes()
            self.assertLess(len(cross), len(hunk))
            self.assertNotIn(hunk, cross)
            header = json.loads(cross.split(b'\n', 1)[0])
            self.assertEqual(header['reconcile_payload_sha256s'],
                             [entry['payload']['sha256'] for entry in plan['reconciles']])
            self.assertEqual(header['dependency_slices'], plan['dependency_slices'])
            self.assertEqual(header['reconcile_cuts'], plan['reconcile_cuts'])

            # Reconcile records must bind the cut point, the exact slices, the
            # completed batch records and the payload they reviewed.
            transport = PLAN._transport()
            minimum = dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
                           accepted_limitations=[], evidence_missing=[])

            def record_for(artifact, **options):
                request, _ = PLAN._frame_request(transport, plan, plan_sha, artifact,
                                                 (plan_dir / artifact['file']).read_bytes(), **options)
                return dict(version=1, kind='injected_reviewer_execution',
                            **transport._prompt_evidence(*request, minimum, b''))

            batch_records = [record_for(artifact, batch=i) for i, artifact in enumerate(plan['batches'], 1)]
            reconcile_records = [record_for(entry['payload'], batch_records=batch_records, reconcile=entry['index'])
                                 for entry in plan['reconciles']]
            PLAN._verify_reconciles(plan, batch_records, reconcile_records, transport)
            # A reconcile request binds the batch records that actually exist and
            # never resends their bodies; the final request carries them.
            request, _ = PLAN._frame_request(transport, plan, plan_sha, plan['reconciles'][0]['payload'],
                                             (plan_dir / plan['reconciles'][0]['payload']['file']).read_bytes(),
                                             batch_records=batch_records, reconcile=1)
            self.assertEqual(request[1]['batch_record_sha256s'],
                             [PLAN.DIGEST(transport._wire(record)) for record in batch_records])
            framed = json.loads(request[0].split(b'<REVIEW_REQUEST>\n', 1)[1].split(b'<PLAN_PAYLOAD>\n', 1)[0])
            self.assertNotIn('batch_records', framed)
            self.assertEqual(framed['binding']['reconcile_cut']['index'], framed['binding']['reconcile'])

            def rejected(reason, records=None, mutate=None):
                saved = json.loads(json.dumps(plan))
                try:
                    if mutate:
                        mutate(plan)
                    with self.assertRaisesRegex(PLAN.Blocked, reason):
                        PLAN._verify_reconciles(plan, batch_records,
                                                reconcile_records if records is None else records, transport)
                finally:
                    plan.clear()
                    plan.update(saved)

            rejected('missing or extra cross-batch reconcile records', records=reconcile_records[:-1])
            rejected('missing or extra cross-batch reconcile records', records=[*reconcile_records, reconcile_records[0]])

            def drop_cut(mutated):
                mutated['reconciles'][0]['cut'] = None

            def duplicate_cut(mutated):
                mutated['reconciles'][1]['cut'] = mutated['reconciles'][0]['cut']

            def split_pair(mutated):
                entry = mutated['reconciles'][0]
                entry['slices'][:2] = list(reversed(entry['slices'][:2]))

            def contradict_digest(mutated):
                mutated['dependency_slices'][0]['sha256'] = '0' * 64

            def overlap_ranges(mutated):
                # Keep the manifest digest consistent so the range check itself fires.
                mutated['dependency_slices'][1]['offset'] = mutated['dependency_slices'][0]['offset']
                mutated['dependency_slice_manifest_sha256'] = PLAN.DIGEST(PLAN.WIRE(mutated['dependency_slices']))

            rejected('do not adjudicate every cut point exactly once, in order', mutate=drop_cut)
            rejected('do not adjudicate every cut point exactly once, in order', mutate=duplicate_cut)
            rejected('does not carry both complete sides of its cut point', mutate=split_pair)
            rejected('does not match its bound digest', mutate=contradict_digest)
            rejected('overlap', mutate=overlap_ranges)

            def tamper_record(records):
                copy = json.loads(json.dumps(records))
                copy[0]['originals'][0]['bytes'] += 1
                return copy

            def tamper_cut(records):
                copy = json.loads(json.dumps(records))
                copy[0]['binding']['reconcile_cut']['bytes'] += 1
                return copy

            def incomplete(records):
                copy = json.loads(json.dumps(records))
                copy[0]['result'] = dict(copy[0]['result'], coverage_complete=False)
                return copy

            rejected('does not bind the exact original slices it reviewed', records=tamper_record(reconcile_records))
            rejected('does not bind the cut point it was asked to adjudicate', records=tamper_cut(reconcile_records))
            rejected('did not adjudicate its complete original slices', records=incomplete(reconcile_records))

            # Positive control: when the complete originals do fit one request they
            # are still carried verbatim, middle included, with nothing elided.
            self.fixture = fixtures.WorkflowTests()
            self.addCleanup(self.fixture.doCleanups)
            self.fixture.setUp()
            f, PLAN, formal, obligations, plan_dir, diff, hunk_at, hunk = self.cross_fixture(120, 20000)
            self.assertLess(len(hunk), 192000)
            plan, payloads, *_ = PLAN._material(f.out / 'packet.json', obligations,
                                                hashlib.sha256(obligations.read_bytes()).hexdigest(),
                                                plan_dir, 192000, formal=formal)
            self.assertEqual(plan['reconciles'], [])
            self.assertEqual(plan['reconcile_cuts'], [])
            cross = payloads['cross-batch.payload']
            self.assertLessEqual(len(cross), 192000)
            meta, body = cross.split(b'\n', 1)
            reads = json.loads(meta)['reads']
            self.assertEqual(sum(r['bytes'] for r in reads if r['source'] == 'patch'), len(hunk))
            self.assertTrue(hunk in body)
            self.assertIn(hunk[len(hunk) // 2:len(hunk) // 2 + 120], body)

            # A missing, overlapping or contradictory span still fails closed.
            def mutate(mutator):
                mutated = json.loads(obligations.read_bytes())
                mutator(mutated)
                fixtures.w.save(obligations, mutated)
                try:
                    PLAN._material(f.out / 'packet.json', obligations,
                                   hashlib.sha256(obligations.read_bytes()).hexdigest(), plan_dir, 192000, formal=formal)
                except ValueError as exc:
                    return str(exc)
                self.fail('mutated obligations were accepted')

            def drop_span(mutated):
                mutated['dependencies'][0]['spans'].pop(1)

            def overlap(mutated):
                mutated['dependencies'][0]['spans'][1]['first_line'] -= 1

            def contradict(mutated):
                mutated['dependencies'][0]['spans'][0]['path'] = mutated['dependencies'][0]['spans'][0]['path'] + '-other'

            self.assertTrue(mutate(drop_span))
            self.assertTrue(mutate(overlap))
            self.assertTrue(mutate(contradict))

    def test_non_adjacent_dependency_spans_are_legal(self):
        # A dependency may name two separate regions of one original: the bytes
        # between them are not part of the obligation. Only a repeated or
        # overlapping range contradicts the original.
        PLAN = self.gate['PLAN']
        raw = b''.join(b'row %04d\n' % index for index in range(100))
        base = dict(source='index', path='synthetic.txt', dependency='gapped', git_blob='0' * 40)
        first = dict(base, batch=1, first_line=1, last_line=2, offset=0, bytes=18,
                     sha256=PLAN.DIGEST(raw[0:18]), raw=raw)
        second = dict(base, batch=2, first_line=40, last_line=41, offset=360, bytes=18,
                      sha256=PLAN.DIGEST(raw[360:378]), raw=raw)
        units, refs = PLAN._cross_units([first, second])
        self.assertEqual([region['offset'] for region, _ in refs], [0, 360])
        slices = PLAN._dependency_slices([first, second], 9)
        PLAN._verify_slices([first, second], slices)
        cuts = PLAN._cut_points(slices)
        # Every cut point stays inside one span: the legal gap is not a cut.
        self.assertTrue(all(cut['offset'] + cut['bytes'] <= 18 or cut['offset'] >= 360 for cut in cuts))
        overlapping = dict(second, offset=8, sha256=PLAN.DIGEST(raw[8:26]))
        with self.assertRaisesRegex(PLAN.Blocked, 'overlap'):
            PLAN._cross_units([first, overlapping])

    def test_range_union_hole_or_dropped_span_is_rejected(self):
        # Coverage is a byte union, not an outer-endpoint comparison. A hole in
        # the middle, or a whole batch span dropped with the manifest renumbered
        # and re-digested, must both be rejected mechanically.
        f, PLAN, formal, obligations, plan_dir, diff, hunk_at, hunk = self.cross_fixture(606, 78000)
        sha = hashlib.sha256(obligations.read_bytes()).hexdigest()
        plan, plan_sha = PLAN.run('prepare', f.out / 'packet.json', obligations, sha, plan_dir, 192000)
        PLAN._verify_manifest_coverage(plan)  # positive control
        keys = ('dependency', 'source', 'path', 'batch', 'offset', 'bytes', 'sha256', 'first_line', 'last_line')
        spans = [{key: item[key] for key in keys} for item in plan['dependency_spans']]
        slices = [dict(index=item['index'], ref=dict(item)) for item in plan['dependency_slices']]

        def renumber(entries):
            for position, item in enumerate(entries, 1):
                item['index'] = position

        # Drop one interior slice. The outer endpoints still match the hunk, so
        # only a range-union check can see the silently uncovered bytes.
        hole = [dict(entry, ref=dict(entry['ref'])) for entry in slices if entry['index'] != 2]
        renumber(hole)
        uncovered = slices[1]['ref']['bytes']
        self.assertGreater(uncovered, 0)
        with self.assertRaisesRegex(PLAN.Blocked, 'do not cover exactly the original dependency spans'):
            PLAN._verify_slices(spans, hole)

        # Drop a whole batch span, then renumber the manifest and every cut and
        # re-digest both: the plan must still be rejected because the delivered
        # byte union no longer equals the original hunk.
        mutated = json.loads(json.dumps(plan))
        drop = {item['index'] for item in mutated['dependency_slices'] if item['batch'] == 2}
        self.assertTrue(drop)
        old_to_new, kept = {}, []
        for item in mutated['dependency_slices']:
            if item['index'] not in drop:
                old_to_new[item['index']] = len(kept) + 1
                kept.append(dict(item, index=len(kept) + 1))
        mutated['dependency_slices'] = kept
        mutated['dependency_slice_manifest_sha256'] = PLAN.DIGEST(PLAN.WIRE(kept))
        cuts = []
        for cut in mutated['reconcile_cuts']:
            if cut['left'] in drop or cut['right'] in drop:
                continue
            cuts.append(dict(cut, index=len(cuts) + 1,
                             left=old_to_new[cut['left']], right=old_to_new[cut['right']]))
        mutated['reconcile_cuts'] = cuts
        mutated['reconcile_cut_manifest_sha256'] = PLAN.DIGEST(PLAN.WIRE(cuts))
        covered = sum(item['bytes'] for item in kept)
        self.assertLess(covered, len(hunk))
        with self.assertRaisesRegex(PLAN.Blocked, 'do not cover exactly the original dependency spans'):
            PLAN._verify_manifest_coverage(mutated)

    def test_multi_reconcile_generate_and_replay_end_to_end(self):
        # The real native path (fixture capture, never a provider) must run and
        # replay for 3 batches + one reconcile per cut point (interior splits
        # and batch seams alike) + the final cross request. Reconcile requests
        # are rebuilt from the batch records that actually came back, so no
        # request binds a placeholder result.
        f, PLAN, formal, obligations, plan_dir, diff, hunk_at, hunk = self.cross_fixture(500, 85000)
        sha = hashlib.sha256(obligations.read_bytes()).hexdigest()
        packet = f.out / 'packet.json'
        plan, plan_sha = PLAN.run('prepare', packet, obligations, sha, plan_dir, 192000)
        self.assertEqual(len(plan['batches']), 3)
        cuts = plan['reconcile_cuts']
        self.assertEqual(len(plan['reconciles']), len(cuts))
        self.assertEqual([entry['cut'] for entry in plan['reconciles']], [cut['index'] for cut in cuts])
        archive = plan_dir.parent / 'formal.jsonl'
        executable = f.root / 'fixture-codex'
        executable.write_bytes(b'\x7fELF synthetic sentinel; never execute')
        executable.chmod(0o700)
        pin = PLAN.WORKFLOW.gate.digest(executable.read_bytes())
        good = dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
                    accepted_limitations=[], evidence_missing=[])
        count = len(plan['batches']) + len(plan['reconciles'])
        limits = [dict(source_gap=f'Synthetic gap {i}', public_disclosure=f'Fixture notice {i}')
                  for i in range(count)]
        calls = []
        real_run = subprocess.run
        omit_reconcile_limit = False

        def intercept(argv, **kwargs):
            if argv[0] == 'git':
                return real_run(argv, **kwargs)
            self.assertEqual(argv[0], str(executable))
            index = len(calls)
            calls.append(kwargs['input'])
            final_limits = limits[:-1] if omit_reconcile_limit else limits
            message = json.dumps(dict(good, accepted_limitations=final_limits if index == count else [limits[index]]))
            Path(argv[argv.index('--output-last-message') + 1]).write_bytes(message.encode())
            events = (dict(type='thread.started', thread_id=f'fixture-{index}'), dict(type='turn.started'),
                      dict(type='item.completed', item=dict(id='answer', type='agent_message', text=message)),
                      dict(type='turn.completed', usage=dict(input_tokens=22, cached_input_tokens=0,
                                                            output_tokens=9)))
            return subprocess.CompletedProcess(argv, 0, b''.join(json.dumps(e).encode() + b'\n' for e in events),
                                               b'fixture diagnostics')

        args = dict(repo=f.repo, course=f.course, session='sessions/session_01.json',
                    codex_executable=executable, codex_sha256=pin, packet=packet, obligations=obligations,
                    obligations_sha256=sha, plan_dir=plan_dir, plan_sha256=plan_sha, review_mode='candidate',
                    archive=archive)
        with patch.dict(os.environ, {'TRANSCRIPTION_CODEX_EXECUTABLE': str(executable)}), patch.object(
                subprocess, 'run', side_effect=intercept):
            archive_sha = self.gate['generate'](**args, scratch=f.root, authorize_native=True)
        self.assertEqual(archive_sha, PLAN.WORKFLOW.gate.digest(archive.read_bytes()))
        self.assertEqual(len(calls), len(plan['batches']) + len(plan['reconciles']) + 1)
        self.assertEqual(len(archive.read_bytes().split(b'\n')), len(calls) + 2)

        transport = PLAN._transport()
        target = self.gate['_scope'](f.repo, f.course, 'sessions/session_01.json', executable, pin)
        replay = PLAN._replay_native_archive(formal=target, packet=packet, obligations=obligations,
                                             obligations_sha256=sha, plan_dir=plan_dir, plan_sha256=plan_sha,
                                             review_mode='candidate', archive=archive, archive_sha256=archive_sha)
        self.assertEqual(replay['status'], 'NATIVE_ARCHIVE_REPLAY_VERIFIED', replay.get('reason'))
        self.assertEqual(len(replay['batch_records']), 3)
        self.assertEqual(len(replay['reconcile_records']), len(cuts))
        self.assertTrue(replay['cross_batch_record'])
        batch_sha = [PLAN.DIGEST(transport._wire(record)) for record in replay['batch_records']]

        def request_of(prompt):
            return json.loads(prompt.split(b'<REVIEW_REQUEST>\n', 1)[1].split(b'<PLAN_PAYLOAD>\n', 1)[0])

        # Every reconcile request binds the batch records that really returned.
        for prompt in calls[len(plan['batches']):len(plan['batches']) + len(plan['reconciles'])]:
            request = request_of(prompt)
            self.assertEqual(request['binding']['kind'], 'reconcile')
            self.assertEqual(request['binding']['batch_record_sha256s'], batch_sha)
            self.assertNotIn('batch_records', request)
            self.assertEqual(request['binding']['reconcile_cut']['index'], request['binding']['reconcile'])
        # The final cross request carries every complete result in order, but
        # only digests of the full records, which replay still reconstructs.
        final = request_of(calls[-1])
        self.assertEqual(final['binding']['kind'], 'cross_batch')
        for kind in ('batch', 'reconcile'):
            records = replay[f'{kind}_records']
            self.assertEqual(final[f'{kind}_records'], [dict(index=record['binding'][kind], result=record['result'])
                                                       for record in records])
            self.assertEqual(final['binding'][f'{kind}_record_sha256s'],
                             [PLAN.DIGEST(transport._wire(record)) for record in records])
        self.assertEqual(calls[-1].split(b'<PLAN_PAYLOAD>\n', 1)[1],
                         (plan_dir / plan['cross_batch']['file']).read_bytes() + b'\n</PLAN_PAYLOAD>\n')
        self.assertNotIn(hunk, calls[-1])
        check = dict(args, archive_sha256=archive_sha)
        self.assertEqual(self.gate['check'](**check), 3)

        # Rewrite only a reconcile's archived stderr and its local envelope
        # digest. The capture still validates on its own and its projected
        # result is identical, but its full record no longer binds the final.
        lines = archive.read_bytes().splitlines(keepends=True)
        first_reconcile = 1 + len(plan['batches'])
        record = replay['reconcile_records'][0]
        request = calls[first_reconcile - 1], record['binding'], record['originals']
        capture = transport._restore_archive_capture(json.loads(lines[first_reconcile]), request)._capture
        capture = replace(capture, stderr=b'changed fixture diagnostics')
        envelope = transport._execution_envelope(capture, *request, transport._schema(False), False)
        execution = transport.ExecutionEvidence(transport._wire(envelope), capture)
        updated = PLAN._native_plan_record(transport, execution, request)
        self.assertEqual(updated['result'], record['result'])
        self.assertNotEqual(updated['execution_evidence_sha256'], record['execution_evidence_sha256'])
        lines[first_reconcile] = PLAN._archive_line(transport._archive_capture(execution))
        tampered = b''.join(lines)
        archive.write_bytes(tampered)
        with self.assertRaisesRegex(ValueError, 'cross-batch review failed'):
            self.gate['check'](**(check | dict(archive_sha256=PLAN.DIGEST(tampered))))

        # A clean final result cannot drop a limitation found at a source seam.
        calls.clear()
        omit_reconcile_limit = True
        refused = archive.with_name('omitted-reconcile-limit.jsonl')
        with patch.object(subprocess, 'run', side_effect=intercept):
            with self.assertRaisesRegex(PLAN.Blocked, 'omitted disclosed reconcile limitations'):
                self.gate['generate'](**(args | {'archive': refused}), scratch=f.root, authorize_native=True)
        self.assertEqual(len(calls), count + 1)
        self.assertFalse(refused.exists())

        # A reconcile reviewer that cannot judge its cut point blocks the whole
        # run; it is never integrated as an approval.
        asked = []

        def blocking(prompt):
            asked.append(len(prompt))
            if len(asked) == len(plan['batches']) + 1:
                return json.dumps(dict(good, verdict='BLOCKED', coverage_complete=False,
                                       evidence_missing=['synthetic unresolved cut point'])).encode()
            return json.dumps(good).encode()

        blocked = PLAN.execute_plan(packet=packet, obligations=obligations, obligations_sha256=sha,
                                    plan_dir=plan_dir, plan_sha256=plan_sha, reviewer=blocking)
        self.assertEqual(blocked['status'], 'BLOCKED')
        self.assertIn('cross-batch reconcile 1', blocked['reason'])
        self.assertEqual(len(asked), len(plan['batches']) + 1)

    def test_session_08_size_hunk_is_split_into_bounded_paired_reconciles(self):
        # The real session-08 packet format produces a single ~279.7 kB hunk.
        # It must be reviewed as complete, ordered slices with every cut point
        # shown to one request as a pair, never as a digest or an excerpt.
        f, PLAN, formal, obligations, plan_dir, diff, hunk_at, hunk = self.cross_fixture(606, 78000)
        self.assertGreaterEqual(len(hunk), 279000)
        sha = hashlib.sha256(obligations.read_bytes()).hexdigest()
        packet = f.out / 'packet.json'
        plan, plan_sha = PLAN.run('prepare', packet, obligations, sha, plan_dir, 192000)
        report = PLAN.preflight_formal_plan(packet=packet, obligations=obligations, obligations_sha256=sha,
                                            plan_dir=plan_dir, plan_sha256=plan_sha,
                                            review_mode='candidate', formal=formal)
        self.assertEqual(report['status'], 'CAPACITY_PREFLIGHT_OK', report.get('reason'))
        requests = report['capacity']['requests']
        self.assertTrue(all(item['fits_byte_cap'] for item in requests), requests)
        self.assertEqual(len(requests), len(plan['batches']) + len(plan['reconciles']) + 1)
        # Every byte of the hunk is delivered once, in order, in complete slices.
        covered = []
        for entry in plan['reconciles']:
            meta, body = (plan_dir / entry['payload']['file']).read_bytes().split(b'\n', 1)
            for ref in json.loads(meta)['reads']:
                original = diff[ref['offset']:ref['offset'] + ref['bytes']]
                self.assertEqual(body[ref['payload_offset']:ref['payload_offset'] + ref['bytes']], original)
                covered.append((ref['offset'], ref['offset'] + ref['bytes']))
        tiled = sorted((item['offset'], item['offset'] + item['bytes']) for item in plan['dependency_slices'])
        self.assertEqual(sum(end - start for start, end in tiled), len(hunk))
        self.assertEqual((tiled[0][0], tiled[-1][1]), (hunk_at, hunk_at + len(hunk)))
        self.assertTrue(all(a[1] == b[0] for a, b in zip(tiled, tiled[1:])))
        self.assertEqual(sorted(set(covered)), tiled)
        # Each cut point is inside one request, as a complete pair.
        for cut in plan['reconcile_cuts']:
            entry = next(item for item in plan['reconciles'] if item['cut'] == cut['index'])
            self.assertEqual(entry['slices'][:2], [cut['left'], cut['right']])
        # A batch seam is a cut point too: the last slice of one batch and the
        # first slice of the next are byte-contiguous in the same original, and
        # exactly one reconcile request carries both sides in its body.
        slices = plan['dependency_slices']
        seams = [(a['index'], b['index']) for a, b in zip(slices, slices[1:])
                 if a['batch'] != b['batch'] and a['offset'] + a['bytes'] == b['offset']]
        self.assertTrue(seams)
        cut_pairs = {(cut['left'], cut['right']) for cut in plan['reconcile_cuts']}
        self.assertTrue(set(seams) <= cut_pairs, (seams, sorted(cut_pairs)))
        for left, right in seams:
            cut = next(c for c in plan['reconcile_cuts'] if (c['left'], c['right']) == (left, right))
            entry = next(item for item in plan['reconciles'] if item['cut'] == cut['index'])
            meta, body = (plan_dir / entry['payload']['file']).read_bytes().split(b'\n', 1)
            reads = json.loads(meta)['reads']
            seam = slices[right - 1]['offset']

            def carried(at):
                for ref in reads:
                    if ref['offset'] <= at < ref['offset'] + ref['bytes']:
                        return body[ref['payload_offset'] + (at - ref['offset'])] == diff[at]
                return False

            self.assertTrue(carried(seam - 1) and carried(seam),
                            f'seam {seam} is not carried in the body of reconcile {entry["index"]}')
        cross = (plan_dir / plan['cross_batch']['file']).read_bytes()
        self.assertNotIn(hunk, cross)
        self.assertLess(len(cross), 192000)

    def test_reconcile_requests_never_resend_cross_owned_evidence(self):
        # Reading-audit units are split across the batch requests and the final
        # cross request only; a reconcile request reviews dependency originals
        # and must not be handed the same units again.
        PLAN = self.gate['PLAN']
        raw = ('synthetic audit line about adjacent boundaries\n' * 5000).encode()
        tests = [dict(name='reading-quality', kind='complete_log', text=raw.decode('utf-8'),
                      log_sha256=PLAN.DIGEST(raw), log_bytes=len(raw))]
        batches, reconciles = 3, 2
        budgets = [120000, 120000, 120000, 0, 0, 150000]
        evidence = PLAN._plan_evidence(tests, budgets)
        units = evidence['units']['reading-quality']
        self.assertGreater(len(units), 1)
        owners = evidence['owners']['reading-quality']
        self.assertNotIn(batches + 1, owners)
        self.assertNotIn(batches + reconciles, owners)
        cross_owner = batches + reconciles + 1
        self.assertIn(cross_owner, owners)
        for owner in (batches + 1, batches + reconciles):
            view = PLAN._evidence_view(tests, evidence, owner)
            self.assertEqual([item['assigned_units'] for item in view], [[]])
            self.assertEqual(view[0]['unit_manifest']['unit_count'], len(units))
        view = PLAN._evidence_view(tests, evidence, cross_owner)
        self.assertTrue(view[0]['assigned_units'])
        self.assertLess(sum(unit['bytes'] for unit in view[0]['assigned_units']), len(raw))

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


    def long_line_fixture(self, shard_bytes=24000, chars=66000, step=20000):
        """Stage one minified line far longer than a shard, then pack it."""
        f = self.fixture
        derivative = f.course + '/synthetic-long-line.txt'
        f.stage_extra(derivative, '{"rows":"' + '漢' * chars + '"}')
        private = f.root / 'private-long'
        private.mkdir(mode=0o700)
        f.cp, f.mp, f.out = (private / name for name in ('contract.json', 'tests.json', 'attempt'))
        f.plan(allow_path=[derivative])
        tests = fixtures.w.load(f.root / 'tests.json')
        for entry in tests['tests']:
            log = Path(entry['log'])
            log.chmod(0o600)
            log.rename(private / log.name)
            entry['log'] = log.name
        fixtures.w.save(f.mp, tests)
        f.context = private / 'source.md'
        f.context.write_text('Complete generated source context.\n')
        f.context.chmod(0o600)
        diff = f.pin_sharded_evidence()
        f.formal_test_logs()
        packed = f.shard_cli('pack', '--sharded', '--max-shard-bytes', str(shard_bytes))
        self.assertEqual(packed.returncode, 0, packed.stdout + packed.stderr)
        shards = json.loads((f.out / 'shards' / 'manifest.json').read_bytes())['shards']
        return f, derivative, diff, shards, step

    def test_single_line_longer_than_a_shard_is_sliced_and_reconciled(self):
        # A minified source line is longer than any shard cap. The shard splitter
        # cuts inside that line at a code point boundary, and the obligations
        # describe the changed section and the source with explicit byte ranges
        # bound by offset, length and SHA-256 instead of line numbers.
        f, derivative, diff, shards, step = self.long_line_fixture()
        self.assertGreater(len(shards), 3)
        self.assertTrue(any(not shard['ends_line'] for shard in shards))
        self.assertTrue(any(not shard['starts_line'] for shard in shards))
        for shard in shards:
            raw = (f.out / 'shards' / shard['file']).read_bytes()
            raw.decode('utf-8')  # no shard holds half a code point
            self.assertEqual(shard['sha256'], hashlib.sha256(raw).hexdigest())
        self.assertEqual(b''.join((f.out / 'shards' / shard['file']).read_bytes() for shard in shards), diff)
        sections = {}
        starts = [m.start() for m in re.finditer(rb'^diff --git ', diff, re.MULTILINE)]
        for a, b in zip(starts, starts[1:] + [len(diff)]):
            path = re.match(rb'diff --git a/(.+?) b/', diff[a:a + 500]).group(1).decode()
            sections[path] = (a, b)
        origin, end = sections[derivative]
        self.assertEqual(end, len(diff))
        patch_spans = []
        for i, shard in enumerate(shards, 1):
            a, b = max(origin, shard['offset']), min(end, shard['offset'] + shard['bytes'])
            if a < b:
                patch_spans.append(dict(source='patch', path=derivative, batch=i,
                                        byte_offset=a - origin, byte_bytes=b - a,
                                        sha256=hashlib.sha256(diff[a:b]).hexdigest()))
        self.assertGreater(len(patch_spans), 3)
        raw = (f.repo / derivative).read_bytes()

        def cut(offset):
            # Ranges must start and end on a code point boundary of the original.
            while offset > 0 and (raw[offset] & 0xC0) == 0x80:
                offset -= 1
            return offset

        edges = [0]
        for a in range(step, len(raw), step):
            edges.append(cut(a))
        edges.append(len(raw))
        self.assertTrue(all(a < b for a, b in zip(edges, edges[1:])))
        ranges = [dict(byte_offset=a, byte_bytes=b - a, sha256=hashlib.sha256(raw[a:b]).hexdigest(),
                       batches=[min(i + 1, len(shards))])
                  for i, (a, b) in enumerate(zip(edges, edges[1:]))]
        self.assertGreater(len(ranges), 3)
        index_spans = [dict(source='index', path=derivative, batch=item['batches'][0],
                            byte_offset=item['byte_offset'], byte_bytes=item['byte_bytes'],
                            sha256=item['sha256']) for item in ranges]
        obligations = dict(version=1, unresolved=[], files=[
            dict(path=f.relative, role='session', ranges=[dict(first_line=1, last_line=1, batches=[1])]),
            dict(path=f.course + '/course.json', role='publication',
                 ranges=[dict(first_line=1, last_line=1, batches=[1])]),
            dict(path=derivative, role='evidence', ranges=ranges)],
            dependencies=[dict(id='long-line-patch', spans=patch_spans),
                          dict(id='long-line-source', spans=index_spans)])
        path = f.out.parent / 'obligations.json'
        fixtures.w.save(path, obligations)
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        PLAN = self.gate['PLAN']
        formal = self.gate['_target'](f.repo, f.course, 'sessions/session_01.json')
        packet = f.out / 'packet.json'
        plan_dir = f.out.parent / 'long-line-plan'
        plan, plan_sha = PLAN.run('prepare', packet, path, sha, plan_dir, 192000)
        self.assertEqual(plan['status'], 'prepared_not_reviewed')
        self.assertEqual(len(plan['batches']), len(shards))
        self.assertTrue(all(item['bytes'] <= 192000 for item in plan['batches']))
        # The long original cannot be shown in one cross-batch request, so every
        # cut point between adjacent complete slices is adjudicated by exactly
        # one reconcile request that carries both sides in full.
        self.assertTrue(plan['reconciles'])
        self.assertEqual([entry['cut'] for entry in plan['reconciles'] if entry['cut'] is not None],
                         [cut['index'] for cut in plan['reconcile_cuts']])
        self.assertTrue(all(entry['payload']['bytes'] <= 192000 for entry in plan['reconciles']))
        for entry in plan['reconciles']:
            meta, body = (plan_dir / entry['payload']['file']).read_bytes().split(b'\n', 1)
            for ref in json.loads(meta)['reads']:
                self.assertEqual(body[ref['payload_offset']:ref['payload_offset'] + ref['bytes']],
                                 (diff if ref['source'] == 'patch' else raw)[ref['offset']:ref['offset'] + ref['bytes']])
        slices = plan['dependency_slices']
        self.assertTrue(all(item['bytes'] <= PLAN.RECONCILE_SLICE_CAP for item in slices))
        for dependency in ('long-line-patch', 'long-line-source'):
            tiled = sorted((item['offset'], item['offset'] + item['bytes'])
                           for item in slices if item['dependency'] == dependency)
            self.assertTrue(all(a[1] == b[0] for a, b in zip(tiled, tiled[1:])))
        report = PLAN.preflight_formal_plan(packet=packet, obligations=path, obligations_sha256=sha,
                                            plan_dir=plan_dir, plan_sha256=plan_sha,
                                            review_mode='candidate', formal=formal)
        self.assertEqual(report['status'], 'CAPACITY_PREFLIGHT_OK', report.get('reason'))
        self.assertTrue(all(item['fits_byte_cap'] for item in report['capacity']['requests']))
        self.assertEqual(PLAN.run('check', packet, path, sha, plan_dir, 192000)[1], plan_sha)

        def mutate(change):
            mutated = json.loads(path.read_bytes())
            change(mutated)
            fixtures.w.save(path, mutated)
            try:
                PLAN._material(packet, path, hashlib.sha256(path.read_bytes()).hexdigest(), plan_dir,
                               192000, formal=formal)
            except ValueError as exc:
                return str(exc)
            self.fail('mutated obligations were accepted')

        def shift(mutated):
            mutated['dependencies'][0]['spans'][1]['byte_offset'] += 1

        def drop(mutated):
            mutated['dependencies'][0]['spans'].pop(1)

        def resize(mutated):
            mutated['dependencies'][0]['spans'][1]['byte_bytes'] -= 1

        def contradict(mutated):
            mutated['dependencies'][0]['spans'][1]['sha256'] = '0' * 64

        def gap(mutated):
            mutated['files'][-1]['ranges'].pop(1)

        def reorder(mutated):
            mutated['files'][-1]['ranges'].reverse()

        def split_source(mutated):
            mutated['dependencies'] = [d for d in mutated['dependencies'] if d['id'] != 'long-line-source']

        for change, message in ((shift, 'digest'), (drop, 'tile'), (resize, 'digest'),
                                (contradict, 'digest'), (gap, 'unordered'), (reorder, 'unordered'),
                                (split_source, 'source ranges')):
            with self.subTest(change=change.__name__):
                self.assertIn(message, mutate(change))
        fixtures.w.save(path, obligations)
        self.assertEqual(PLAN.run('check', packet, path, sha, plan_dir, 192000)[1], plan_sha)
        # A single changed byte in one shard invalidates the whole attempt.
        shard = f.out / 'shards' / shards[2]['file']
        original = shard.read_bytes()
        shard.write_bytes(bytes([original[0] ^ 1]) + original[1:])
        with self.assertRaises(ValueError):
            PLAN._material(packet, path, sha, plan_dir, 192000, formal=formal)
        shard.write_bytes(original)
        self.assertEqual(PLAN.run('check', packet, path, sha, plan_dir, 192000)[1], plan_sha)


if __name__ == '__main__':
    unittest.main()
