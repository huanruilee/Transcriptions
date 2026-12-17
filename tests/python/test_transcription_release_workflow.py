"""Synthetic local repositories only; no provider/browser/publication calls."""
from bisect import bisect_right
import copy
from dataclasses import replace
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace
from typing import Any
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'scripts/transcription-release-workflow.py'
REVIEW_PLAN = ROOT / 'scripts/transcription-review-plan.py'
FORMAL_BATCH = ROOT / 'scripts/transcription-review-batch-gate.py'
spec = importlib.util.spec_from_file_location('release_workflow', SCRIPT)
assert spec is not None and spec.loader is not None
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='release-workflow-test-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.init_repo('courses/synthetic', 'session_01.json')

    def init_repo(self, course, file):
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        self.git('init', '-q')
        self.git('config', 'user.name', 'Synthetic Fixture')
        self.git('config', 'user.email', 'synthetic@example.invalid')
        self.course = course
        self.relative = f'{course}/sessions/{file}'
        self.src = self.repo / self.relative
        self.src.parent.mkdir(parents=True)
        self.src.write_text('{}')
        self.git('add', '.')
        self.git('commit', '-qm', 'synthetic baseline')
        gaps = [{'start': 119, 'end': 126}, {'start': 253.123, 'end': 259.99}]
        notice = 'Candidate transcript; not human verified. Pending s1. ' + ' '.join(w.gap_ranges(gaps))
        self.source = {'publicationState': {'transcriptStatus': 'candidate-review-required'},
                       'lastUpdated': '2026-11-30 21:39', 'sourceDigest': 'synthetic-source',
                       'qualityReview': {'humanProofread': False, 'readerNotice': notice},
                       '_meta': {'speakerMarking': {'untranscribedGaps': gaps, 'untranscribedGapCount': 2}},
                       'paragraphs': [{'sentences': [{'id': 's1', 'text': 'Actual synthetic sentence.',
                                                      'start': 1, 'end': 2, 'reviewNeeded': True,
                                                      'reviewNote': 'Pending model disagreement; not listened.'}]}]}
        self.stage_source()
        self.cp = self.root / 'contract.json'
        self.mp = self.root / 'tests.json'
        self.out = self.root / 'attempt'
        self.plan()
        self.manifest()

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.PIPE)

    def stage_source(self):
        self.src.write_text(json.dumps(self.source, ensure_ascii=False))
        self.git('add', self.relative)
        course = self.repo / self.course / 'course.json'
        course.write_text(json.dumps({k: self.source[k] for k in ('publicationState', 'qualityReview') if k in self.source}))
        self.git('add', str(course))

    def plan(self, mode='candidate', allow_path=None):
        return w.plan(self.repo, self.course, self.relative.removeprefix(self.course + '/'), mode,
                      'synthetic-test-user-authorization-NOT-real', self.cp, allow_path=allow_path)

    def manifest(self):
        obj, _ = w.gate.state(self.repo)
        obj['tests'] = []
        for name in w.REQUIRED:
            log = self.root / (name + '.log')
            log.write_text('Synthetic fixture test ' + name + ': 1 check passed\n')
            obj['tests'].append({'name': name, 'command': ['python', 'synthetic.py', name],
                                 'exit_code': 0, 'log': str(log), 'seconds': 0.1})
        w.save(self.mp, obj)
        return obj

    def pack(self, **kwargs):
        return w.pack(self.repo, self.cp, self.mp, self.out, **kwargs)

    def artifacts(self):
        text = self.source['qualityReview']['readerNotice'] + '\n' + self.source['lastUpdated']
        self.page = self.root / 'dom.txt'
        self.txt = self.root / 'native.txt'
        self.page.write_text(text)
        body = []
        for paragraph in self.source['paragraphs']:
            if paragraph.get('heading', '').strip():
                body.extend([paragraph['heading'].strip(), ''])
            for sentence in paragraph['sentences']:
                start = sentence.get('start_time')
                if start is None:
                    start = sentence.get('start') or 0
                seconds = max(0, int(start))
                timestamp = f'{seconds // 3600:02}:{seconds // 60 % 60:02}:{seconds % 60:02}'
                speaker = sentence.get('speaker') or paragraph.get('speaker') or ''
                prefix = f'【{speaker.strip()}】' if speaker.strip() else ''
                body.append(f'[{timestamp}] {prefix}{sentence["text"].strip()}')
            body.append('')
        self.txt.write_text(text + '\n---\n\n' + '\n'.join(body))
        self.receipt = self.root / 'reader.json'

    def verify(self, **kwargs):
        return w.verify_reader(self.out / 'packet.json', self.page, self.txt,
                               'https://reader.example.invalid/#session-01', 'preview', self.receipt, **kwargs)

    def test_outside_to_course_rename_is_not_scope_bypass(self):
        original = self.repo / 'outside-course.txt'
        original.write_text('outside baseline file')
        self.git('add', 'outside-course.txt')
        self.git('commit', '-qm', 'outside fixture with candidate staged')
        original.rename(self.repo / self.course / 'moved.txt')
        self.git('add', '-A')
        self.manifest()
        with self.assertRaisesRegex(ValueError, 'scope'):
            self.pack()

    def test_same_course_other_session_requires_explicit_authorization(self):
        extra = self.course + '/sessions/session_02.json'
        (self.repo / extra).write_text(json.dumps(self.source))
        self.git('add', extra)
        self.manifest()
        with self.assertRaisesRegex(ValueError, 'scope'):
            self.pack()

    def test_same_course_derivative_requires_explicit_authorization(self):
        extra = self.course + '/unrelated-notes.md'
        (self.repo / extra).write_text('unrelated course notes')
        self.git('add', extra)
        self.manifest()
        with self.assertRaisesRegex(ValueError, 'scope'):
            self.pack()

    def test_same_course_derivative_is_allowed_only_when_enumerated(self):
        extra = self.course + '/authorized-notes.md'
        (self.repo / extra).write_text('authorized derivative')
        self.git('add', extra)
        self.plan(allow_path=[extra])
        self.manifest()
        self.assertEqual(self.pack()['status'], 'prepared_not_reviewed')

    def test_candidate_packet_exact_index_and_permissions(self):
        self.src.write_text('{"wrong": "working copy must never be used"}')
        p = self.pack()
        self.assertEqual(p['session']['sentences'][0]['text'], 'Actual synthetic sentence.')
        self.assertEqual(p['status'], 'prepared_not_reviewed')
        self.assertEqual(p['session']['counts'], {'sentences': 1, 'pending': 1, 'gaps': 2})
        self.assertEqual(p['session']['gap_ranges'][1], '4:13.123–4:19.99')
        self.assertIn(self.source['qualityReview']['readerNotice'], (self.out / 'context.md').read_text())
        self.assertIn('not supplied; not verified', (self.out / 'context.md').read_text())
        w.validate_packet(self.out / 'packet.json')
        for path in (self.cp, self.out / 'packet.json', self.out / 'context.md'):
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def stage_extra(self, name, text='// regression fixture'):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        self.git('add', name)
        return path

    def sharded_fixture(self):
        name = self.course + '/synthetic-derivative.txt'
        # Generated, line-delimited data; drive a real ~570 KB Git diff.
        self.stage_extra(name, ''.join(f'{i:06d} generated row ' + 'x' * 390 + '\n'
                                       for i in range(1375)))
        private = self.root / 'private'
        private.mkdir(mode=0o700)
        self.cp, self.mp, self.out = (private / name for name in ('contract.json', 'tests.json', 'attempt'))
        self.plan(allow_path=[name])
        tests = w.load(self.root / 'tests.json')
        for entry in tests['tests']:
            log = Path(entry['log'])
            log.chmod(0o600)
            log.rename(private / log.name)
            entry['log'] = log.name
        w.save(self.mp, tests)
        self.context = private / 'source.md'
        self.context.write_text('Complete generated source context.\n')
        self.context.chmod(0o600)
        diff = self.pin_sharded_evidence()
        self.assertGreater(len(diff), 565000)
        self.assertLess(len(diff), 575000)
        return diff

    def pin_sharded_evidence(self):
        diff = self.git('diff', '--cached', '--binary', '--no-ext-diff', '--no-textconv', '--full-index')
        tests = w.load(self.mp)
        tests.update(head=self.git('rev-parse', 'HEAD').decode().strip(),
                     tree=self.git('write-tree').decode().strip(), diff_sha256=hashlib.sha256(diff).hexdigest())
        w.save(self.mp, tests)
        return diff

    def shard_cli(self, action, *args):
        if action == 'pack':
            args = ('--repo', self.repo, '--contract', self.cp, '--tests', self.mp,
                    '--source-context', self.context, '--out-dir', self.out, *args)
        else:
            args = ('--packet', self.out / 'packet.json', *args)
        return subprocess.run([sys.executable, SCRIPT, action, *args], capture_output=True, text=True)

    def test_sharded_packet_cli_roundtrip_never_approves(self):
        diff = self.sharded_fixture()
        self.assertEqual(self.shard_cli('pack').returncode, 2)  # legacy cap
        packed = self.shard_cli('pack', '--sharded', '--max-shard-bytes', '192000')
        self.assertEqual(packed.returncode, 0, packed.stdout + packed.stderr)
        packet_path = self.out / 'packet.json'
        packet = w.load(packet_path, True)
        self.assertEqual((packet['version'], packet['type'], packet['status']),
                         (1, 'sharded_release_packet', 'prepared_not_reviewed'))
        self.assertNotIn('approved', packet)
        self.assertEqual(set(p.name for p in self.out.iterdir()), {'packet.json', 'context.md', 'shards'})
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o700)
        bundle = self.out / 'shards'
        manifest = w.load(bundle / 'manifest.json')
        self.assertEqual(packet['state'], {k: manifest[k] for k in ('head', 'tree', 'diff_sha256')})
        self.assertEqual(len(manifest['shards']), 3)
        self.assertEqual(b''.join((bundle / s['file']).read_bytes() for s in manifest['shards']), diff)
        self.assertEqual(self.shard_cli('check-packet').returncode, 2)
        checked = self.shard_cli('check-packet', '--sharded')
        self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)
        self.assertEqual(json.loads(checked.stdout)['status'], 'prepared_not_reviewed')
        self.assertIn(self.context.read_bytes(), (self.out / 'context.md').read_bytes())
        with self.assertRaisesRegex(ValueError, 'invalid packet'):
            w.validate_packet(packet_path)  # also the verify-reader input gate
        with self.assertRaisesRegex(ValueError, 'oversize'):
            w.gate.check(self.repo, self.out / 'context.md', packet_path, review_mode='candidate')

    def test_sharded_packet_rejects_exact_byte_tamper_missing_bundle_and_stale_index(self):
        self.sharded_fixture()
        self.assertEqual(self.shard_cli('pack', '--sharded').returncode, 0)
        bundle = self.out / 'shards'
        for path in (bundle / 'shard-000002.diff', bundle / 'manifest.json',
                     self.out / 'context.md', self.context, self.mp.parent / 'golden.log'):
            with self.subTest(path=path.name):
                original = path.read_bytes()
                path.write_bytes(bytes([original[0] ^ 1]) + original[1:])
                self.assertEqual(self.shard_cli('check-packet', '--sharded').returncode, 2)
                path.write_bytes(original)
        bundle.rename(bundle.with_name('withheld'))
        self.assertEqual(self.shard_cli('check-packet', '--sharded').returncode, 2)
        bundle.with_name('withheld').rename(bundle)
        self.assertEqual(self.shard_cli('check-packet', '--sharded').returncode, 0)
        packet = self.out / 'packet.json'
        original = packet.read_bytes()
        changed = w.load(packet, True)
        changed['approved'] = True
        w.save(packet, w.seal({k: v for k, v in changed.items() if k != 'integrity_sha256'}))
        self.assertEqual(self.shard_cli('check-packet', '--sharded').returncode, 2)
        packet.write_bytes(original)
        self.source['lastUpdated'] = '2026-12-01 12:00'
        self.stage_source()
        self.assertEqual(self.shard_cli('check-packet', '--sharded').returncode, 2)

    def test_sharded_packet_checks_scope_safety_and_private_paths_before_writing(self):
        self.sharded_fixture()
        original = self.context.read_bytes()
        self.context.write_bytes(original + b'sk-' + b'x' * 20)
        self.assertEqual(self.shard_cli('pack', '--sharded').returncode, 2)
        self.assertFalse(self.out.exists())
        self.context.write_bytes(original)
        self.context.chmod(0o666)
        self.assertEqual(self.shard_cli('pack', '--sharded').returncode, 2)
        self.context.chmod(0o600)
        linked = self.context.with_name('linked.md')
        self.context.rename(linked)
        self.context.symlink_to(linked)
        self.assertEqual(self.shard_cli('pack', '--sharded').returncode, 2)
        self.context.unlink()
        linked.rename(self.context)
        self.out.parent.chmod(0o755)
        self.assertEqual(self.shard_cli('pack', '--sharded').returncode, 2)
        self.out.parent.chmod(0o700)
        self.stage_extra(self.course + '/not-authorized.txt')
        self.pin_sharded_evidence()
        with self.assertRaisesRegex(ValueError, 'staged paths exceed'):
            self.pack_sharded_direct()
        self.assertFalse(self.out.exists())

    def pack_sharded_direct(self):
        return w.pack_sharded(self.repo, self.cp, self.mp, self.out, self.context)

    def local_review_fixture(self, *, formal=False):
        self.sharded_fixture()
        evidence = self.course + '/synthetic-derivative.txt'
        raw = b'FIRST\r\n' + '原始 evidence with no final newline'.encode()
        (self.repo / evidence).write_bytes(raw)
        self.git('add', evidence)
        session = json.dumps(self.source, indent=2).encode() + b'\n'
        self.src.write_bytes(session)
        self.git('add', self.relative)
        diff = self.pin_sharded_evidence()
        if formal:
            self.formal_test_logs()
        # Use the exact course section size to put course and session in separate
        # batches, with the short evidence file in the last batch.
        start = diff.index(f'diff --git a/{self.course}/sessions/'.encode())
        last = diff.index(f'diff --git a/{evidence}'.encode())
        self.assertLessEqual(len(diff) - last, start)
        self.assertEqual(self.shard_cli('pack', '--sharded', '--max-shard-bytes', str(start)).returncode, 0)
        shards = w.load(self.out / 'shards/manifest.json')['shards']
        lines = lambda chunk: chunk.count(b'\n') + int(not chunk.endswith(b'\n'))
        obligations = {'version': 1, 'unresolved': [], 'files': [], 'dependencies': []}
        course = self.course + '/course.json'
        for name, role, count, lo, hi in ((course, 'publication', 1, 0, start),
                                          (self.relative, 'session', lines(session), start, last),
                                          (evidence, 'evidence', 2, last, len(diff))):
            spans = []
            for i, s in enumerate(shards, 1):
                a, b = max(lo, s['offset']), min(hi, s['offset'] + s['bytes'])
                if a < b:
                    spans.append({'source': 'patch', 'path': name, 'batch': i,
                                  'first_line': diff[lo:a].count(b'\n') + 1,
                                  'last_line': lines(diff[lo:b])})
            if len(spans) > 1:
                obligations['dependencies'].append({'id': role + '-join', 'spans': spans})
            obligations['files'].append({'path': name, 'role': role,
                'ranges': [{'first_line': 1, 'last_line': count, 'batches': [s['batch'] for s in spans]}]})
        self.assertEqual(obligations['dependencies'][0]['id'], 'session-join')
        obligations['dependencies'].append({'id': 'publication-disclosure', 'spans': [
            {'source': 'index', 'path': course, 'batch': 1, 'first_line': 1, 'last_line': 1},
            {'source': 'index', 'path': self.relative, 'batch': 2, 'first_line': 1, 'last_line': lines(session)},
        ]})
        if formal:
            shared = obligations['dependencies'][-1]['spans'][0]
            other = dict(source='index', path=evidence, batch=obligations['files'][-1]['ranges'][0]['batches'][-1],
                         first_line=1, last_line=2)
            obligations['dependencies'].append({'id': 'shared-publication-context', 'spans': [shared, other]})
        self.obligations = self.out.parent / 'obligations.json'
        self.review_dir = self.out.parent / 'local-review'
        w.save(self.obligations, obligations)
        # Tampered unstaged sources (even symlinks) must not affect exports.
        self.src.unlink()
        self.src.symlink_to('/never-read-this')
        (self.repo / evidence).write_bytes(b'UNSTAGED')
        (self.repo / '.gitattributes').write_text('*.txt -diff\n')
        return obligations, diff, raw

    def review_cli(self, action, *args):
        return subprocess.run([sys.executable, REVIEW_PLAN, action, '--packet', self.out / 'packet.json',
                               '--obligations', self.obligations, '--obligations-sha256',
                               hashlib.sha256(self.obligations.read_bytes()).hexdigest(),
                               '--plan-dir', self.review_dir, *args], capture_output=True, text=True)

    def test_local_review_plan_exact_reconstruction_and_proof(self):
        _, diff, evidence = self.local_review_fixture()
        build = self.review_cli('prepare')
        self.assertEqual(build.returncode, 0, build.stdout + build.stderr)
        plan = w.load(self.review_dir / 'plan.json')
        self.assertEqual(plan['status'], 'prepared_not_reviewed')
        self.assertNotIn('UNSTAGED', build.stdout)
        patches = []
        for artifact in plan['batches'] + [plan['cross_batch']]:
            payload = (self.review_dir / artifact['file']).read_bytes()
            self.assertEqual(hashlib.sha256(payload).hexdigest(), artifact['sha256'])
            header, body = payload.split(b'\n', 1)
            cursor = 0
            for ref in json.loads(header)['reads']:
                self.assertEqual(ref['payload_offset'], cursor)
                cursor += ref['bytes']
                raw = body[ref['payload_offset']:ref['payload_offset'] + ref['bytes']]
                self.assertEqual(hashlib.sha256(raw).hexdigest(), ref['sha256'])
                if ref['source'] == 'patch':
                    self.assertEqual(raw, diff[ref['offset']:ref['offset'] + ref['bytes']])
                    if artifact is not plan['cross_batch']:
                        patches.append(raw)
                if ref['source'] == 'index':
                    blob = self.git('cat-file', 'blob', ref['git_blob'])
                    self.assertEqual(raw, blob[ref['offset']:ref['offset'] + ref['bytes']])
                    if ref['path'].endswith('derivative.txt'):
                        self.assertEqual(raw, evidence)
                if ref['source'] == 'source_context':
                    self.assertEqual(raw, self.context.read_bytes())
            self.assertEqual(cursor, len(body))
        self.assertEqual(b''.join(patches), diff)
        checked = self.review_cli('check')
        self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)
        original = {p.name: p.read_bytes() for p in self.review_dir.iterdir()}
        self.review_dir = self.out.parent / 'rebuild'
        self.assertEqual(self.review_cli('prepare').returncode, 0)
        self.assertEqual({p.name: p.read_bytes() for p in self.review_dir.iterdir()}, original)

    def test_local_review_plan_missing_ranges_reorder_tamper_and_cap(self):
        spec, _, _ = self.local_review_fixture()
        changes = (
            lambda x: x['files'].pop(),
            lambda x: x['files'][-1]['ranges'][0].update(last_line=1),
            lambda x: x['files'][-1]['ranges'][0].update(last_line=3),
            lambda x: x['files'][-1].update(path=self.course + '/unregistered.txt'),
            lambda x: x['files'][-1].update(role='unknown'),
            lambda x: x['dependencies'].clear(),
            lambda x: x['dependencies'][0]['spans'].reverse(),
            lambda x: x['dependencies'].pop(),  # missing separate publication originals
            lambda x: x['unresolved'].append('unknown source dependency'),
        )
        for change in changes:
            mutated = copy.deepcopy(spec)
            change(mutated)
            w.save(self.obligations, mutated)
            self.assertEqual(self.review_cli('prepare').returncode, 2, mutated)
            self.assertFalse(self.review_dir.exists())
        w.save(self.obligations, spec)
        self.assertEqual(self.review_cli('prepare', '--obligations-sha256', '0' * 64).returncode, 2)
        self.assertEqual(self.review_cli('prepare', '--max-payload-bytes', '1000').returncode, 2)
        self.assertEqual(self.review_cli('prepare').returncode, 0)
        proof = self.review_dir / 'cross-batch.payload'
        original = proof.read_bytes()
        proof.write_bytes(original[:-1])
        self.assertEqual(self.review_cli('check').returncode, 2)
        proof.write_bytes(original)
        plan = w.load(self.review_dir / 'plan.json')
        plan['batches'].reverse()
        w.save(self.review_dir / 'plan.json', plan)
        self.assertEqual(self.review_cli('check').returncode, 2)

    def test_execute_checked_review_plan_offline(self):
        spec, _, _ = self.local_review_fixture()
        self.assertEqual(self.review_cli('prepare').returncode, 0)
        execute = runpy.run_path(str(REVIEW_PLAN))['execute_plan']
        plan_raw = (self.review_dir / 'plan.json').read_bytes()
        plan = json.loads(plan_raw)
        artifacts = plan['batches'] + [plan['cross_batch']]
        sha = lambda raw: hashlib.sha256(raw).hexdigest()
        task = dict(packet=self.out / 'packet.json', obligations=self.obligations,
                    obligations_sha256=sha(self.obligations.read_bytes()), plan_dir=self.review_dir,
                    plan_sha256=sha(plan_raw))
        good = dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
                    accepted_limitations=[], evidence_missing=[])
        changes = dict(good, verdict='CHANGES_REQUESTED', findings=['Synthetic originals disagree.'])
        missing = dict(good, verdict='BLOCKED', coverage_complete=False, evidence_missing=['Missing source.'])
        wire = lambda obj: (json.dumps(obj, sort_keys=True, indent=2) + '\n').encode('ascii')

        def exercise(batch=good, cross=good, mutate=lambda: None, mutate_cross=lambda: None, **kwargs):
            prompts = []

            def reviewer(prompt):
                i = len(prompts)
                prompts.append(prompt)
                prefix, payload = prompt.split(b'<PLAN_PAYLOAD>\n', 1)
                metadata = json.loads(prefix.split(b'<REVIEW_REQUEST>\n', 1)[1])
                artifact = artifacts[i]
                self.assertEqual(payload[:artifact['bytes']], (self.review_dir / artifact['file']).read_bytes())
                self.assertEqual(metadata['binding']['payload_sha256'], artifact['sha256'])
                self.assertEqual(metadata['binding']['plan_sha256'], task['plan_sha256'])
                self.assertNotIn(b'UNSTAGED', prompt)
                if i == len(plan['batches']):
                    records = metadata['batch_records']
                    self.assertEqual([r['binding']['batch'] for r in records], list(range(1, i + 1)))
                    self.assertEqual(metadata['binding']['batch_record_sha256s'], [sha(wire(r)) for r in records])
                    self.assertEqual(records[0]['result'], batch)
                    header, body = payload[:artifact['bytes']].split(b'\n', 1)
                    dependency_ids = {r['dependency'] for r in json.loads(header)['reads'] if 'dependency' in r}
                    self.assertEqual(dependency_ids, {d['id'] for d in spec['dependencies']})
                    self.assertIn(self.context.read_bytes(), body)
                    mutate_cross()
                    return wire(cross)
                if i == 0:
                    mutate()
                    return wire(batch)
                return wire(good)

            return execute(**(task | kwargs), reviewer=reviewer), prompts

        result, prompts = exercise()
        self.assertEqual(result['status'], 'SIMULATED_REVIEW_COMPLETE', result)
        self.assertEqual(len(prompts), len(artifacts))
        self.assertEqual(exercise()[1], prompts)  # deterministic stdin for identical inputs and replies
        for record, prompt in zip(result['batch_records'] + [result['cross_batch_record']], prompts, strict=True):
            self.assertEqual(record['prompt_sha256'], sha(prompt))
            self.assertEqual(record['prompt_bytes'], len(prompt))
            self.assertEqual(record['normalized_result_sha256'], sha(wire(good)))
            self.assertEqual(record['response_sha256'], sha(wire(good)))
            self.assertEqual(record['kind'], 'injected_reviewer_execution')
            for ref in record['originals']:
                start = ref['prompt_offset']
                self.assertEqual(sha(prompt[start:start + ref['bytes']]), ref['sha256'])
        self.assertEqual(exercise(max_prompt_bytes=max(map(len, prompts)))[0]['status'], 'SIMULATED_REVIEW_COMPLETE')
        over, calls = exercise(max_prompt_bytes=max(map(len, prompts)) - 1)
        self.assertEqual((over['status'], calls), ('BLOCKED', []), over)
        over, calls = exercise(batch=changes, cross=changes, max_prompt_bytes=max(map(len, prompts)))
        self.assertEqual((over['status'], len(calls)), ('BLOCKED', 1), over)

        for batch, cross, status in ((good, changes, 'CHANGES_REQUESTED'), (changes, changes, 'CHANGES_REQUESTED'),
                                     (changes, good, 'BLOCKED'), (good, missing, 'BLOCKED')):
            with self.subTest(batch=batch['verdict'], cross=cross['verdict']):
                rejected, calls = exercise(batch=batch, cross=cross)
                self.assertEqual(rejected['status'], status, rejected)
                self.assertEqual(len(calls), len(artifacts))
        malformed, calls = exercise(batch={'verdict': 'PASS'})
        self.assertEqual((malformed['status'], len(calls)), ('BLOCKED', 1), malformed)
        self.assertEqual(exercise(plan_sha256='0' * 64)[1], [])
        self.assertEqual(exercise(obligations_sha256='0' * 64)[1], [])

        cross_path = self.review_dir / plan['cross_batch']['file']
        original = cross_path.read_bytes()
        cross_path.write_bytes(original[:-1])
        blocked, calls = exercise()
        self.assertEqual((blocked['status'], calls), ('BLOCKED', []), blocked)
        cross_path.write_bytes(original)

        withheld_source = self.context.rename(self.context.with_suffix('.withheld'))
        blocked, calls = exercise()
        self.assertEqual((blocked['status'], calls), ('BLOCKED', []), blocked)
        withheld_source.rename(self.context)

        blocked, calls = exercise(mutate_cross=lambda: cross_path.write_bytes(original[:-1]))
        self.assertEqual((blocked['status'], len(calls)), ('BLOCKED', len(artifacts)), blocked)
        cross_path.write_bytes(original)

        def change_tree():
            self.git('update-index', '--force-remove', self.relative)

        blocked, calls = exercise(mutate=change_tree)
        self.assertEqual((blocked['status'], len(calls)), ('BLOCKED', 1), blocked)
        blocked, calls = exercise()
        self.assertEqual((blocked['status'], calls), ('BLOCKED', []), blocked)
        self.assertEqual(self.review_cli('execute').returncode, 2)

    def test_bind_synthetic_native_capture_to_checked_review_plan(self):
        self.local_review_fixture()
        for action in ('prepare', 'check'):
            checked = self.review_cli(action)
            self.assertEqual(checked.returncode, 0, checked.stdout + checked.stderr)
        runner = runpy.run_path(str(REVIEW_PLAN))
        t = SimpleNamespace(**runpy.run_path(str(ROOT / 'scripts/transcription_review_batch_transport.py')))
        sha = lambda raw: hashlib.sha256(raw).hexdigest()
        plan_raw = (self.review_dir / 'plan.json').read_bytes()
        plan = json.loads(plan_raw)
        task = dict(packet=self.out / 'packet.json', obligations=self.obligations,
                    obligations_sha256=sha(self.obligations.read_bytes()), plan_dir=self.review_dir,
                    plan_sha256=sha(plan_raw))
        answer = t._wire(dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
                              accepted_limitations=[], evidence_missing=[]))
        prompts = []

        def reviewer(prompt):
            prompts.append(prompt)
            return answer

        simulation = runner['execute_plan'](**task, reviewer=reviewer)
        self.assertEqual(simulation['status'], 'SIMULATED_REVIEW_COMPLETE', simulation)
        self.assertIs(simulation['simulated_only'], True)
        batches = simulation['batch_records']
        self.assertGreaterEqual(len(batches), 2)

        def request(artifact, **kwargs):
            return runner['_request'](t, plan, task['plan_sha256'], artifact,
                                      (self.review_dir / artifact['file']).read_bytes(), t.PROMPT_CAP, **kwargs)

        events = b''.join(json.dumps(event).encode('ascii') + b'\n' for event in (
            dict(type='thread.started', thread_id='fixture-thread'), dict(type='turn.started'),
            dict(type='item.completed', item=dict(id='answer', type='agent_message', text=answer.decode())),
            dict(type='turn.completed', usage=dict(input_tokens=22, cached_input_tokens=0, output_tokens=9)),
        ))
        executable = self.root / 'fixture-codex'
        executable.write_bytes(b'fixture only; never executed')
        cross = plan['cross_batch']
        bind = t._bind_simulated_plan_capture

        def verify(artifact, expected, prompt, record):
            def fake_cli(argv, **kwargs):
                self.assertEqual(kwargs['input'], prompt)
                Path(argv[argv.index('--output-last-message') + 1]).write_bytes(answer)
                return subprocess.CompletedProcess(argv, 0, events, b'')

            # Replace only the unrelated legacy preparation step and native CLI boundary.
            with patch.dict(t.execute.__globals__, prepare=lambda: (prompt, record['binding'], record['originals']),
                            _codex_path=lambda: executable, _run=fake_cli):
                execution = t.execute(self.root)
            raw_record = t._wire(record)
            bound = bind(execution, raw_record, expected)
            self.assertEqual(bound, dict(simulated_only=True, record_sha256=sha(raw_record),
                                         execution_evidence_sha256=sha(execution.canonical_json)))
            evidence = execution.as_dict()
            self.assertEqual(evidence['prompt_sha256'], sha(prompt))
            self.assertEqual(evidence['stdout_sha256'], sha(events))
            payload_at = prompt.index(b'<PLAN_PAYLOAD>\n') + len(b'<PLAN_PAYLOAD>\n')
            self.assertEqual(prompt[payload_at:payload_at + artifact['bytes']],
                             (self.review_dir / artifact['file']).read_bytes())
            body_at = prompt.index(b'\n', payload_at) + 1
            for ref in evidence['originals']:
                start = ref['prompt_offset']
                self.assertEqual(start, body_at + ref['payload_offset'])
                self.assertEqual(sha(prompt[start:start + ref['bytes']]), ref['sha256'])
            return execution, raw_record, evidence

        for i, (artifact, prompt, record) in enumerate(zip(plan['batches'], prompts[:-1], batches, strict=True), 1):
            verify(artifact, request(artifact, batch=i), prompt, record)
        expected = request(cross, batch_records=batches)
        prompt, record = prompts[-1], simulation['cross_batch_record']
        execution, raw_record, evidence = verify(cross, expected, prompt, record)
        self.assertEqual(evidence['binding']['batch_record_sha256s'], [sha(t._wire(r)) for r in batches])
        metadata = json.loads(prompt.split(b'<REVIEW_REQUEST>\n', 1)[1].split(b'<PLAN_PAYLOAD>\n', 1)[0])
        self.assertEqual(metadata['batch_records'], batches)
        self.assertEqual(metadata['binding'], evidence['binding'])
        with self.assertRaisesRegex(ValueError, 'captured stdin'):
            bind(replace(execution, _capture=replace(execution._capture, stdin=b'!' + prompt[1:])),
                 raw_record, expected)
        for change in (dict(binding=evidence['binding'] | {'plan_sha256': '0' * 64}),
                       dict(originals=[evidence['originals'][0] | {'prompt_offset': 0}, *evidence['originals'][1:]])):
            with self.subTest(evidence=change.keys()), self.assertRaisesRegex(ValueError, 'envelope does not match'):
                bind(replace(execution, canonical_json=t._wire(evidence | change)), raw_record, expected)
        for altered in (raw_record + b'\n', t._wire(record | {'response_sha256': '0' * 64})):
            with self.assertRaisesRegex(ValueError, 'record does not match'):
                bind(execution, altered, expected)
        for altered in (batches[::-1], [batches[0] | {'response_sha256': '0' * 64}, *batches[1:]]):
            with self.assertRaisesRegex(ValueError, 'captured stdin'):
                bind(execution, raw_record, request(cross, batch_records=altered))

    def formal_test_logs(self, reading_report=None):
        # Synthetic parser fixtures, not claims of test execution.
        tap = ('TAP version 13\n# Subtest: synthetic result\nok 1 - synthetic result\n'
               "  ---\n  duration_ms: 1\n  type: 'test'\n  ...\n"
               '1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n'
               '# duration_ms 1\n')
        flags = dict.fromkeys(('emptyParas', 'missingParaIds', 'missingReviewNeeded', 'simplifiedChars',
                              'curlyQuotes', 'possibleNameLeaks'), 0)
        reading = dict(courseDir=str(self.repo / self.course), ok=True, errors=[], sourceTexts=[], sessions=[
            dict(file='session_01.json', ok=True, metrics={'warningCount': 1},
                 radarCards=[dict(id='s1', ruleCode='YELLOW_FIXTURE', hint='Synthetic hint')],
                 warnings=[dict(code='YELLOW_FIXTURE', sentenceId='s1', message='字' * 750 + '完整語意提醒')],
                 violations=[])])
        data = {
            'reading-quality': (['node', 'scripts/audit_reading_quality.mjs', self.course, '--json'],
                                json.dumps(reading if reading_report is None else reading_report, ensure_ascii=False)),
            'strict': (['node', 'scripts/check_session.mjs', '--file', self.relative, '--strict'],
                       json.dumps(dict(sessionFile=self.relative, qualityFlags=flags, noEndPunctPct=0,
                                       shortFragmentPct=0, maxParaOver35=0))),
            'summaries': (['npm', 'run', 'summaries:audit'], '\n> app@1 summaries:audit\n> node scripts/content_overview_pipeline.mjs --audit\n\n' +
                          json.dumps(dict(complete=True, total=1, valid=1, missing=0, needsReview=0, invalid=0))),
            'npm-test': (['npm', 'test'], '# fixture diagnostics\n' * 50 + '# Warning: fixture stderr\n' + tap),
            'v2': (['npm', 'run', 'test:v2'], ' Test Files  1 passed (1)\n      Tests  2 passed (2)\n'),
            'golden': (['node', '--test', 'tests/acceptance/goldenStandard.test.js'], tap),
            'build': (['npm', 'run', 'build:v2'], '✓ built in 1.02s\n'),
            'human-review-package': (['python3', 'scripts/build_human_review_package.py', '--check'],
                                     '[WARN] fixture\nverified committed human-review semantics and HTML manifest\n'),
        }
        tests = w.load(self.mp)
        for entry in tests['tests']:
            entry['command'], text = data[entry['name']]
            (self.mp.parent / entry['log']).write_text(text)
        w.save(self.mp, tests)

    def test_formal_dependencies_reject_repeated_or_partial_originals(self):
        spec, _, _ = self.local_review_fixture(formal=True)
        runner = runpy.run_path(str(REVIEW_PLAN))
        formal = dict(repo=str(self.repo), source=self.relative)
        packet = self.out / 'packet.json'
        publication = next(d['spans'] for d in spec['dependencies'] if d['id'] == 'publication-disclosure')
        session = publication[1]
        patch_span = spec['dependencies'][0]['spans'][0]
        cases = (
            ([session, dict(session, batch=3)], 'repeats or overlaps'),
            ([dict(session, last_line=2), dict(session, batch=3, first_line=2)], 'not exported'),
            ([publication[0], dict(session, last_line=1)], 'not exported'),
            ([dict(patch_span, first_line=patch_span['last_line']), *spec['dependencies'][0]['spans'][1:]],
             'complete hunk/shard spans'),
        )
        for spans, error in cases:
            with self.subTest(error=error):
                mutated = spec | {'dependencies': [*spec['dependencies'], {'id': 'invalid', 'spans': spans}]}
                w.save(self.obligations, mutated)
                pins = (w.gate.digest(self.obligations.read_bytes()), self.review_dir, runner['LIMIT'])
                with self.assertRaisesRegex(ValueError, error):
                    runner['_material'](packet, self.obligations, *pins, formal=formal)
        self.assertEqual(self.review_cli('prepare').returncode, 0)  # Legacy patch subranges still work.

    def test_formal_test_evidence_validates_full_logs_and_argv(self):
        self.local_review_fixture(formal=True)
        packet, _, _, _, _, inputs, shard = w.validated_sharded_material(self.out / 'packet.json', index_attributes=True)
        contract = w.load(self.cp, True)
        logs = {e['name']: Path(e['log']['path']) for e in packet['test_evidence']}
        for name, command in (('reading-quality', ['true']),
                              ('reading-quality', ['node', 'scripts/audit_reading_quality.mjs', 'courses/other', '--json']),
                              ('strict', ['node', 'scripts/check_session.mjs', '--file', self.relative, '--strict', '--base-ref', 'HEAD'])):
            mutated = copy.deepcopy(packet)
            next(e for e in mutated['test_evidence'] if e['name'] == name)['command'] = command
            with self.subTest(command=command), self.assertRaisesRegex(ValueError, 'argv'):
                w.formal_test_evidence(mutated, contract, inputs, shard.git, 192000)
        reading = json.loads(inputs[logs['reading-quality']])
        reading['sessions'][0]['violations'].append({'code': 'LATE_FAILURE', 'message': 'late failure'})
        late = json.dumps(reading, ensure_ascii=False).encode()
        self.assertGreater(late.index(b'LATE_FAILURE'), 700)
        for name, raw in (
            ('reading-quality', inputs[logs['reading-quality']] + b'\nHARD RED\n'),
            ('reading-quality', late),
            ('reading-quality', inputs[logs['reading-quality']].replace(b'"warningCount": 1', b'"warningCount": 2')),
            ('reading-quality', inputs[logs['reading-quality']].replace(b'session_01.json', b'session_02.json')),
            ('npm-test', inputs[logs['npm-test']].replace(b'# fail 0', b'# fail 1')),
            ('npm-test', inputs[logs['npm-test']].replace(b'ok 1 - synthetic result\n', b'')),
            ('npm-test', inputs[logs['npm-test']].replace(b'1..1\n', b'1..2\n')),
            ('npm-test', inputs[logs['npm-test']].replace(b'# suites 0', b'# suites 1')),
            ('golden', inputs[logs['golden']] + b'Bail out! synthetic failure\n'),
            ('v2', b'Test Files  1 passed (1)\nTests  1 failed | 1 passed (2)\n'),
            ('v2', inputs[logs['v2']] + b'Errors  1 error\n'),
        ):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'formal test ' + name):
                w.formal_test_evidence(packet, contract, inputs | {logs[name]: raw}, shard.git, 192000)
        with self.assertRaisesRegex(ValueError, 'no truncation'):
            w.formal_test_evidence(packet, contract, inputs, shard.git, 700)

    def test_formal_structured_vitest_evidence(self):
        _, diff, _ = self.local_review_fixture(formal=True)
        manifest = w.load(self.mp)
        entry = next(e for e in manifest['tests'] if e['name'] == 'v2')
        entry['command'] = w.VITEST['ARGV']
        w.save(self.mp, manifest)
        root = self.mp.parent / entry['log']
        raw = 'browser diagnostic\r\nError: connection refused\r\n' + '診斷\n' * 400 + (
            ' Test Files  1 passed (1)\n      Tests  2 passed (2)\n')
        case = dict(status='passed', failureMessages=[], title='passes', ancestorTitles=['section'],
                    fullName='section passes')
        cases = [case, dict(case, title='other', fullName='section other')]
        file_result = dict(name='/fixture.test.ts', status='passed', message='', assertionResults=cases)
        report = dict(success=True, numTotalTestSuites=2, numPassedTestSuites=2, numFailedTestSuites=0,
                      numPendingTestSuites=0, numTotalTests=2, numPassedTests=2, numFailedTests=0,
                      numPendingTests=0, numTodoTests=0, snapshot=dict(failure=False, filesUnmatched=0, unmatched=0),
                      testResults=[file_result])
        envelope = dict(format=w.VITEST['FORMAT'], exit_code=0, raw_log=raw, report=json.dumps(report))
        log = w.encoded(envelope)
        root.write_bytes(log)
        self.out = self.out.with_name('structured-v2-attempt')
        (self.repo / '.gitattributes').unlink()  # Undo the fixture's deliberate binary-diff tamper before repack.
        limit = diff.index(b'diff --git a/courses/synthetic/sessions/')
        packed = self.shard_cli('pack', '--sharded', '--max-shard-bytes', str(limit))
        self.assertEqual(packed.returncode, 0, packed.stdout + packed.stderr)
        packet_path = self.out / 'packet.json'
        packet, _, _, _, _, inputs, shard = w.validated_sharded_material(packet_path, index_attributes=True)
        contract = w.load(self.cp, True)

        def validate(overrides=None, data=log, cap=192000):
            target = copy.deepcopy(packet)
            next(e for e in target['test_evidence'] if e['name'] == 'v2').update(overrides or {})
            return next(e for e in w.formal_test_evidence(target, contract, inputs | {root: data}, shard.git, cap)
                        if e['name'] == 'v2')

        evidence = validate()
        self.assertEqual(evidence['kind'], 'validated_vitest_report')
        self.assertEqual(evidence['tests'], dict(passed=2, skipped=0, total=2))
        self.assertEqual(evidence['log_sha256'], w.gate.digest(log))
        self.assertEqual(evidence['raw_log_sha256'], w.gate.digest(raw.encode()))
        self.assertEqual(evidence['report_sha256'], w.gate.digest(envelope['report'].encode()))
        self.assertEqual(json.loads(inputs[root])['raw_log'], raw)
        self.assertNotIn('text', evidence)
        runner = runpy.run_path(str(REVIEW_PLAN))
        formal = dict(repo=str(self.repo), source=self.relative)
        plan, payloads, _, _, _, formal_tests = runner['_material'](
            packet_path, self.obligations, w.gate.digest(self.obligations.read_bytes()), self.review_dir,
            runner['LIMIT'], formal=formal)
        first = plan['batches'][0]
        prompt, binding, _ = runner['_request'](runner['_transport'](), plan,
            w.gate.digest(payloads[runner['PLAN']]), first, payloads[first['file']], runner['LIMIT'],
            batch=1, formal_tests=formal_tests)
        self.assertEqual(binding['formal_test_evidence_sha256'], w.gate.digest(runner['WIRE'](formal_tests)))
        self.assertIn(b'validated_vitest_report means', prompt)
        self.assertNotIn(b'Error: connection refused', prompt.split(b'<PLAN_PAYLOAD>\n', 1)[0])

        skipped = dict(report, testResults=[dict(file_result, assertionResults=[dict(case, status='skipped'), cases[1]])])
        for delta, error in (
            (dict(exit_code=1), 'nested npm exit'), (dict(exit_code=False), 'nested npm exit'),
            (dict(report=None), 'missing JSON'), (dict(report='{'), 'malformed JSON'),
            (dict(report='{"success":false,' + envelope['report'][1:]), 'duplicate JSON key'),
            (dict(report=json.dumps(skipped)), 'non-passing reporter assertion'),
            (dict(report=json.dumps(dict(report, numPassedTests=3))), 'numPassedTests'),
            (dict(report=json.dumps(dict(report, numTotalTestSuites=1, numPassedTestSuites=1))), 'numTotalTestSuites'),
            (dict(report=json.dumps(dict(report, unhandledErrors=[{'message': 'late rejection'}]))), 'unhandledErrors'),
            (dict(raw_log=raw + '\x1b[31m⎯⎯ Unhandled Errors ⎯⎯\x1b[0m\n'), 'unhandled error'),
            (dict(raw_log=raw + 'Vitest caught 1 unhandled error during the test run.\n'), 'unhandled error'),
            (dict(raw_log=raw + '    Errors  1 error\n'), 'unhandled error'),
            (dict(raw_log=raw.replace('2 passed (2)', '1 passed (1)')), 'Tests summary'),
            (dict(raw_log=raw.replace('1 passed (1)', '2 passed (2)')), 'Test Files summary'),
            (dict(raw_log='x' * w.VITEST['LIMIT']), 'no truncation'),
        ):
            with self.subTest(error=error), self.assertRaisesRegex(ValueError, error):
                validate(data=w.encoded(envelope | delta))
        with self.assertRaisesRegex(ValueError, 'recorded exit code'):
            validate(dict(exit_code=1))
        with self.assertRaisesRegex(ValueError, 'argv'):
            validate(dict(command=entry['command'] + ['--watch']))
        with self.assertRaisesRegex(ValueError, 'formal test v2'):
            validate(dict(command=['npm', 'run', 'test:v2']), data=raw.encode())
        root.write_bytes(log + b'\n')
        with self.assertRaises(ValueError):
            w.validated_sharded_material(packet_path, index_attributes=True)

    def native_plan_fixture(self, *, formal=False):
        self.local_review_fixture(formal=formal)
        prepared = self.review_cli('prepare')
        self.assertEqual(prepared.returncode, 0, prepared.stdout + prepared.stderr)
        runner = runpy.run_path(str(REVIEW_PLAN))
        self.native_plan_path = self.review_dir / 'plan.json'
        self.native_plan = json.loads(self.native_plan_path.read_bytes())
        task = dict(packet=self.out / 'packet.json', obligations=self.obligations,
                    obligations_sha256=w.gate.digest(self.obligations.read_bytes()), plan_dir=self.review_dir,
                    plan_sha256=w.gate.digest(self.native_plan_path.read_bytes()))
        executable = self.root / 'fixture-codex'
        executable.write_bytes(b'\x7fELF synthetic sentinel; never execute')
        executable.chmod(0o700)
        self.native_good = dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
                                accepted_limitations=[], evidence_missing=[])
        real_run = subprocess.run

        def exercise(*, replies=None, mutate=lambda _: None, corrupt=False, cli_exit=0,
                     stderr=b'fixture diagnostics\r\n\xff', run_native=None, **override):
            calls, unexpected = [], []

            def intercept(argv, **kwargs):
                if argv[:2] == ['git', '-C'] and Path(argv[2]) in (self.repo, self.root):
                    return real_run(argv, **kwargs)
                if argv[0] != str(executable):
                    unexpected.append(argv[0])
                    raise AssertionError('unexpected subprocess')
                i = len(calls)
                calls.append((argv, kwargs['input']))
                reply = self.native_good if replies is None else replies(i)
                message = json.dumps(reply)
                output = dict(reply, verdict='CHANGES_REQUESTED', findings=['Different synthetic record.']) if corrupt else reply
                Path(argv[argv.index('--output-last-message') + 1]).write_bytes(json.dumps(output).encode())
                events = (dict(type='thread.started', thread_id=f'fixture-{i}'), dict(type='turn.started'),
                          dict(type='item.completed', item=dict(id='answer', type='agent_message', text=message)),
                          dict(type='turn.completed', usage=dict(input_tokens=22, cached_input_tokens=0,
                                                                output_tokens=9)))
                mutate(i)
                return subprocess.CompletedProcess(argv, cli_exit, b''.join(json.dumps(e).encode() + b'\n' for e in events), stderr)

            args = dict(task, scratch=self.root, review_mode='candidate') | override
            with patch.dict(os.environ, TRANSCRIPTION_CODEX_EXECUTABLE=str(executable)), patch.object(
                    subprocess, 'run', side_effect=intercept):
                result = runner['execute_native_plan'](**args) if run_native is None else run_native()
            self.assertEqual(unexpected, [])
            return result, calls

        return runner, task, exercise

    def test_lecture08_formal_transport_projects_only_target_reading_quality(self):
        # The real path selector, but all files/logs/reviewer results are synthetic.
        self.root /= 'lecture08'
        self.root.mkdir(mode=0o700)
        self.init_repo('courses/20261129-朝聖正行開示', 'session_08.json')
        self.git('config', 'core.quotePath', 'false')
        other = f'{self.course}/sessions/session_01.json'
        source = f'{self.course}/source_text/SOURCE_FILE_SENTINEL.txt'
        for path in (other, source):
            (self.repo / path).parent.mkdir(exist_ok=True)
            (self.repo / path).write_text('{}')
        self.git('add', other, source)
        self.git('commit', '-qm', 'unchanged synthetic inputs', '--only', other, source)

        def report_session(file, message, hint) -> dict[str, Any]:
            rule = 'Y2_SUSPECT_QUESTION_PERIOD'
            return dict(file=file, sessionId=file.removesuffix('.json'), ok=True,
                        metrics=dict.fromkeys(w.READING_METRICS, 0) | {'warningCount': 1},
                        violations=[], warnings=[dict(code=rule, sentenceId='s1', message=message)],
                        radarCards=[dict(id='s1', ruleCode=rule, hint=hint,
                                         prev='', cur=hint + ' raw', next='', allowedActions=['FIX', 'KEEP'])])

        sibling = report_session('session_01.json', 'SIBLING_WARNING_SENTINEL' + 'x' * 190000, 'SIBLING_RADAR_SENTINEL')
        target = report_session('session_08.json', 'TARGET_WARNING_BEGIN' + '字' * 42000 + 'TARGET_WARNING_END',
                                'TARGET_RADAR_SENTINEL')
        card = target['radarCards'][0]
        combined = dict(card, ruleCode=card['ruleCode'] + '+Y3_SUSPECT_HEADING_DRIFT',
                        heading='target heading', paragraphId='p1', allowedActions=['FIX', 'KEEP', 'RELOCATE_HEADING'])
        w.validate_target_reading_shape(dict(target, radarCards=[combined]), 'sessions/session_08.json')
        for bad in (dict(target, sessionId=None), dict(target, sessionId={'sessions': ['sibling']}),
                    dict(target, warnings=[dict(target['warnings'][0], sourceTexts=['sibling'])]),
                    dict(target, radarCards=[dict(card, sessions=['sibling'])]),
                    dict(target, radarCards=[dict(card, heading='sibling narrative')]),
                    dict(target, radarCards=[dict(card, paragraphId='unexpected paragraph')]),
                    dict(target, radarCards=[dict(card, allowedActions=['FIX', 'KEEP', 'RELOCATE_HEADING'])]),
                    dict(target, radarCards=[{k: v for k, v in combined.items() if k != 'heading'}]),
                    dict(target, radarCards=[{k: v for k, v in combined.items() if k != 'paragraphId'}]),
                    dict(target, radarCards=[{k: v for k, v in card.items() if k != 'prev'}])):
            with self.assertRaisesRegex(ValueError, 'invalid target producer schema'):
                w.validate_target_reading_shape(bad, 'sessions/session_08.json')
        sessions = [sibling, dict(target, narrative='EXTRA_TARGET_FIELD_SENTINEL')]
        report = dict(courseDir='/CHECKOUT_PATH_SENTINEL/' + self.course, ok=True, errors=[], sessions=sessions,
                      courseNarrative='COURSE_NARRATIVE_SENTINEL',
                      sourceTexts=[dict(file=Path(source).name, ok=True, nonNfkcCount=0, samples=[])])
        formal_logs = self.formal_test_logs
        with patch.object(self, 'formal_test_logs', lambda: formal_logs(report)):
            runner, task, exercise = self.native_plan_fixture(formal=True)
        formal = runpy.run_path(str(FORMAL_BATCH))
        log = self.mp.parent / 'reading-quality.log'
        original = log.read_bytes()
        archive = self.mp.parent / 'lecture08-formal.jsonl'
        exe = self.root / 'fixture-codex'
        args = dict(task, archive=archive, repo=self.repo, course=self.course, session='sessions/session_08.json',
                    review_mode='candidate', codex_executable=exe, codex_sha256=w.gate.digest(exe.read_bytes()))
        generate = lambda: formal['generate'](**args, scratch=self.root, authorize_native=True)
        sha, calls = exercise(run_native=generate)
        self.assertGreater(len(calls), 2)
        self.assertEqual(formal['check'](**args, archive_sha256=sha), len(calls) - 1)
        self.assertEqual(log.read_bytes(), original)
        self.assertGreater(len(original), runner['LIMIT'])
        packet = w.load(task['packet'], True)
        self.assertIn('SIBLING_WARNING_SENTINEL', packet['test_evidence'][0]['summary_excerpt'])
        for sentinel in (b'CHECKOUT_PATH_SENTINEL', b'SIBLING_WARNING_SENTINEL', b'SIBLING_RADAR_SENTINEL',
                         b'SOURCE_FILE_SENTINEL', b'COURSE_NARRATIVE_SENTINEL', b'EXTRA_TARGET_FIELD_SENTINEL'):
            self.assertIn(sentinel, original)
            for _, prompt in calls:
                self.assertNotIn(sentinel, prompt)
        units, projection = [], w.encoded(target)
        for _, prompt in calls:
            self.assertNotIn(os.fsencode(log), prompt)
            request = json.loads(prompt.split(b'<REVIEW_REQUEST>\n', 1)[1].split(b'<PLAN_PAYLOAD>\n', 1)[0])
            evidence = request['formal_test_evidence'][0]
            self.assertEqual(request['binding']['policy_version'], runner['LECTURE08_FORMAL_POLICY'])
            self.assertEqual(evidence['kind'], 'target_session_reading_quality')
            self.assertEqual((evidence['log_bytes'], evidence['log_sha256']), (len(original), w.gate.digest(original)))
            self.assertEqual((evidence['projection_bytes'], evidence['projection_sha256']),
                             (len(projection), w.gate.digest(projection)))
            self.assertEqual(evidence['unit_manifest']['artifact_sha256'], w.gate.digest(projection))
            self.assertNotIn('text', evidence)
            units.extend(evidence['assigned_units'])
        projected = runner['UNITS'].reassemble(sorted(units, key=lambda unit: unit['index']))
        self.assertEqual(projected, projection)
        archived = archive.read_bytes()
        old_policy = archived.replace(runner['LECTURE08_FORMAL_POLICY'].encode(), runner['FORMAL_POLICY'].encode(), 1)
        archive.write_bytes(old_policy)
        with self.assertRaisesRegex(ValueError, 'archive header'):
            formal['check'](**args, archive_sha256=w.gate.digest(old_policy))
        archive.write_bytes(archived)

        # Semantically identical bytes are still not the original pinned log.
        log.write_bytes(original + b'\n')
        with self.assertRaisesRegex(ValueError, 'plan validation failed'):
            formal['check'](**args, archive_sha256=sha)
        # A fresh packet binds the new bytes, but invalid evidence in a sibling
        # entry must still block full-report validation before any reviewer call.
        sessions[0] = dict(sibling, violations=[dict(code='SIBLING_HARD_FAILURE')])
        log.write_bytes(w.encoded(report))
        (self.repo / '.gitattributes').unlink()
        self.out = self.out.with_name('invalid-reading-attempt')
        limit = packet['sharding']['max_shard_bytes']
        packed = self.shard_cli('pack', '--sharded', '--max-shard-bytes', str(limit))
        self.assertEqual(packed.returncode, 0, packed.stderr)
        result = formal['preflight'](**{k: v for k, v in args.items()
                                       if k not in ('packet', 'archive', 'codex_executable', 'codex_sha256')},
                                      packet=self.out / 'packet.json')
        self.assertEqual(result['status'], 'BLOCKED')
        self.assertIn('incomplete or failed session report', result['reason'])

    def test_formal_batch_gate_synthetic_subprocess_regression(self):
        # Tests only the local verification logic. The sentinel and mock subprocess
        # are NOT Codex, an authenticated provider, or production approval evidence.
        runner, task, exercise = self.native_plan_fixture(formal=True)
        formal = runpy.run_path(str(FORMAL_BATCH))
        archive = task['plan_dir'].parent / 'formal.jsonl'
        exe = self.root / 'fixture-codex'
        pin = w.gate.digest(exe.read_bytes())
        args = dict(task, archive=archive, repo=self.repo, course=self.course,
                    session=self.relative.removeprefix(self.course + '/'), review_mode='candidate',
                    codex_executable=exe, codex_sha256=pin)
        generate = lambda **kw: formal['generate'](**(args | kw), scratch=self.root, authorize_native=True)
        good = self.native_good
        changes = dict(good, verdict='CHANGES_REQUESTED', findings=['Synthetic correction.'])
        incomplete = dict(good, coverage_complete=False)
        for override in ({'repo': self.root}, {'session': 'sessions/wrong.json'}, {'review_mode': 'strict'},
                         {'codex_sha256': '0' * 64}, {'max_prompt_bytes': 1}):
            with self.subTest(override=override), self.assertRaises(ValueError):
                exercise(run_native=lambda: generate(**override))
            self.assertFalse(archive.exists())
        limited = dict(good, accepted_limitations=[dict(source_gap='fixture gap', public_disclosure='fixture notice')])
        for reply, error in ((changes, 'disagrees with batch findings'), (incomplete, 'inconsistent verdict'),
                             (limited, 'omitted disclosed batch limitations')):
            with self.assertRaisesRegex(ValueError, error):
                exercise(run_native=generate, replies=lambda i: reply if i == 0 else good)
            self.assertFalse(archive.exists())
        for reply, error in ((changes, 'CHANGES_REQUESTED'), (good, 'reported a fallback')):
            with self.assertRaisesRegex(ValueError, error):
                exercise(run_native=generate, replies=lambda i: good if i < len(self.native_plan['batches']) else reply,
                         stderr=b'Falling back to another provider' if reply is good else b'')
            self.assertFalse(archive.exists())
        now = int(time.time())
        clock = [now]
        with patch.object(time, 'time', side_effect=lambda: clock[0]), self.assertRaisesRegex(ValueError, 'execution order'):
            exercise(run_native=generate, mutate=lambda i: clock.__setitem__(0, now - i))
        self.assertFalse(archive.exists())

        legacy, _ = exercise(authorize_native=True)
        legacy_path = archive.with_name('experimental.jsonl')
        legacy_sha = runner['archive_native_plan'](**task, archive=legacy_path, review_mode='candidate', execution=legacy)
        check = lambda **kw: formal['check'](**(args | {'archive_sha256': legacy_sha} | kw))
        with self.assertRaisesRegex(ValueError, 'archive header'):
            check(archive=legacy_path)

        archive_sha, calls = exercise(run_native=generate)
        check = lambda **kw: formal['check'](**(args | {'archive_sha256': archive_sha} | kw))
        self.assertEqual(archive_sha, w.gate.digest(archive.read_bytes()))
        self.assertEqual(check(), len(calls) - 1)
        self.assertIn(b'FORMAL', calls[0][1])
        self.assertIn(self.context.read_bytes(), calls[-1][1])
        for _, prompt in calls:
            request = json.loads(prompt.split(b'<REVIEW_REQUEST>\n', 1)[1].split(b'<PLAN_PAYLOAD>\n', 1)[0])
            tests = request['formal_test_evidence']
            self.assertEqual(request['binding']['formal_test_evidence_sha256'], w.gate.digest(w.encoded(tests)))
            self.assertEqual([e['name'] for e in tests], w.REQUIRED)
            for evidence in tests:
                raw_log = (self.mp.parent / (evidence['name'] + '.log')).read_bytes()
                self.assertEqual(evidence['log_sha256'], w.gate.digest(raw_log))
                if evidence['kind'] == 'complete_log':
                    self.assertEqual(evidence['text'].encode(), raw_log)
            self.assertIn('完整語意提醒', tests[0]['text'])
            self.assertEqual(tests[3]['totals']['pass'], 1)
            self.assertEqual(tests[3]['warning_lines'], ['# Warning: fixture stderr'])
        with self.assertRaisesRegex(ValueError, 'archive already exists'):
            generate()
        argv = [sys.executable, FORMAL_BATCH, 'check', *(
            str(token) for key, value in (args | {'archive_sha256': archive_sha}).items()
            for token in ('--' + key.replace('_', '-'), value))]
        passed = subprocess.run(argv, capture_output=True, text=True)
        self.assertEqual(passed.returncode, 0, passed.stderr)
        self.assertEqual(passed.stdout, f'PASS: formal batch check ({len(calls) - 1} batches and cross-batch)\n')
        for flag in ('repo', 'session', 'review-mode', 'plan-sha256', 'obligations-sha256', 'archive-sha256'):
            start = argv.index('--' + flag)
            missing = subprocess.run(argv[:start] + argv[start + 2:], capture_output=True, text=True)
            self.assertEqual((missing.returncode, missing.stdout), (2, ''))

        raw = archive.read_bytes()
        header, first, second, *tail = raw.splitlines(keepends=True)
        legacy_captures = legacy_path.read_bytes().split(b'\n', 1)[1]
        for altered in (header + second + first + b''.join(tail), header + first + b''.join(tail),
                        header + legacy_captures):
            archive.write_bytes(altered)
            with self.assertRaises(ValueError):
                check(archive_sha256=w.gate.digest(altered))
        archive.write_bytes(raw)
        for override in ({'plan_sha256': '0' * 64}, {'obligations_sha256': '0' * 64},
                         {'archive_sha256': '0' * 64}, {'codex_sha256': '0' * 64}):
            with self.subTest(override=override), self.assertRaises(ValueError):
                check(**override)
        first_completion = json.loads(first)['completed_at']
        last_completion = json.loads(tail[-1])['completed_at']
        for now in (last_completion - 1, first_completion + 86401):
            with patch.object(time, 'time', return_value=now), self.assertRaisesRegex(ValueError, 'timestamp'):
                check()
        for path in (self.context, self.review_dir / 'cross-batch.payload'):
            hidden = path.rename(path.with_suffix('.withheld'))
            with self.assertRaises(ValueError):
                check()
            hidden.rename(path)
        self.git('update-index', '--force-remove', self.relative)
        rejected = subprocess.run(argv, capture_output=True, text=True)
        self.assertEqual((rejected.returncode, rejected.stdout), (2, ''))

    def test_native_plan_opt_in_exact_stdin_and_ordered_capture(self):
        runner, task, exercise = self.native_plan_fixture()
        invalid: tuple[dict, ...] = ({}, {'authorize_native': 1}, {'authorize_native': 'yes'},
                                     {'authorize_native': True, 'review_mode': 'strict'},
                                     {'authorize_native': True, 'plan_sha256': '0' * 64},
                                     {'authorize_native': True, 'scratch': None})
        for overrides in invalid:
            out, calls = exercise(**overrides)
            self.assertEqual((out['status'], calls), ('BLOCKED', []), out)
        # Simulation without a callback cannot request a subprocess or use native mode.
        with patch.object(subprocess, 'run', side_effect=AssertionError('unexpected subprocess')) as run:
            self.assertEqual(runner['execute_plan'](**task, reviewer=None)['status'], 'BLOCKED')
            with self.assertRaises(TypeError):
                runner['execute_plan'](**task, reviewer=None, authorize_native=True)
            run.assert_not_called()

        out, calls = exercise(authorize_native=True)
        self.assertEqual(out['status'], 'NATIVE_REVIEW_CANDIDATE', out)
        self.assertIs(out['release_eligible'], False)
        self.assertIs(out['simulated_only'], False)
        transport = SimpleNamespace(**runpy.run_path(str(ROOT / 'scripts/transcription_review_batch_transport.py')))
        artifacts = [*self.native_plan['batches'], self.native_plan['cross_batch']]
        records = [*out['batch_records'], out['cross_batch_record']]
        sha = w.gate.digest
        last = len(artifacts) - 1
        for i, ((argv, prompt), record, artifact, execution) in enumerate(
                zip(calls, records, artifacts, out['executions'], strict=True)):
            self.assertEqual(argv[1:11], ['--no-daemon', '-a', 'never', 'exec', '--ignore-user-config',
                                         '--ignore-rules', '--ephemeral', '--sandbox', 'read-only', '--skip-git-repo-check'])
            self.assertEqual(argv[argv.index('-m') + 1], 'gpt-6.1-sol')
            self.assertIn('model_provider="openai"', argv)
            raw_payload = (self.review_dir / artifact['file']).read_bytes()
            request_args = dict(batch=i + 1) if i < last else dict(batch_records=out['batch_records'])
            request = runner['_request'](transport, self.native_plan, task['plan_sha256'], artifact,
                                         raw_payload, transport.PROMPT_CAP, native=True, **request_args)
            self.assertEqual(prompt, request[0])
            self.assertEqual(record['kind'], 'native_plan_execution')
            self.assertEqual(record['binding']['mode'], 'candidate')
            self.assertEqual(record['prompt_sha256'], sha(prompt))
            self.assertEqual(record['execution_evidence_sha256'], sha(execution.canonical_json))
            self.assertNotIn(b'UNSTAGED', prompt)
            meta, payload = prompt.split(b'<PLAN_PAYLOAD>\n', 1)
            self.assertEqual(payload, raw_payload + b'\n</PLAN_PAYLOAD>\n')
            metadata = json.loads(meta.split(b'<REVIEW_REQUEST>\n', 1)[1])
            self.assertEqual(metadata['binding'], record['binding'])
            for ref in record['originals']:
                start = ref['prompt_offset']
                self.assertEqual(sha(prompt[start:start + ref['bytes']]), ref['sha256'])
            if i == last:
                self.assertEqual(metadata['batch_records'], records[:-1])
                self.assertEqual(metadata['binding']['batch_record_sha256s'], [sha(transport._wire(r)) for r in records[:-1]])
                for altered in (records[:-1][::-1], [records[0] | {'response_sha256': '0' * 64}, *records[1:-1]]):
                    changed = runner['_request'](transport, self.native_plan, task['plan_sha256'], artifact,
                                                 raw_payload, transport.PROMPT_CAP, native=True, batch_records=altered)
                    with self.assertRaisesRegex(ValueError, 'captured stdin'):
                        runner['_native_plan_record'](transport, execution, changed)
        minimum = max(len(prompt) for _, prompt in calls)
        blocked, calls = exercise(authorize_native=True, max_prompt_bytes=minimum - 1)
        self.assertEqual((blocked['status'], calls), ('BLOCKED', []), blocked)
        for finding in ('expanded finding ' * 1000, 'misframed <PLAN_PAYLOAD>'):
            reply = dict(self.native_good, verdict='CHANGES_REQUESTED', findings=[finding])
            blocked, calls = exercise(authorize_native=True, max_prompt_bytes=minimum, replies=lambda _: reply)
            self.assertEqual((blocked['status'], len(calls)), ('BLOCKED', 1), blocked)

    def test_native_archive_checkpoint_and_offline_replay(self):
        import base64

        runner, task, exercise = self.native_plan_fixture()
        execution, calls = exercise(authorize_native=True)
        changes = dict(self.native_good, verdict='CHANGES_REQUESTED', findings=['Synthetic correction.'])
        alternate, _ = exercise(authorize_native=True,
                                replies=lambda i: changes if i == len(calls) - 1 else self.native_good)
        self.assertEqual(alternate['status'], 'CHANGES_REQUESTED', alternate)
        archive = task['plan_dir'].parent / 'native-evidence.jsonl'
        args = dict(task, archive=archive, review_mode='candidate')
        save = runner['archive_native_plan']
        replay = runpy.run_path(str(REVIEW_PLAN))['replay_native_archive']
        real_run = subprocess.run

        def only_fixture_git(argv, **kwargs):
            self.assertEqual(argv[:2], ['git', '-C'])
            self.assertEqual(Path(argv[2]), self.repo)
            return real_run(argv, **kwargs)

        with patch.object(subprocess, 'run', side_effect=only_fixture_git):
            pin = save(**args, execution=execution)
            raw = archive.read_bytes()
            self.assertEqual(pin, w.gate.digest(raw))
            self.assertEqual(archive.stat().st_mode & 0o777, 0o600)
            self.assertEqual(len(raw.splitlines()), len(calls) + 1)
            self.assertNotIn(b'<PLAN_PAYLOAD>', raw)
            for line, capture in zip(raw.splitlines()[1:], execution['executions'], strict=True):
                entry = json.loads(line)
                self.assertNotIn('stdin', entry)
                self.assertEqual(entry['stdin_sha256'], w.gate.digest(capture._capture.stdin))
                for field in ('stdout', 'stderr', 'response'):
                    self.assertEqual(base64.b64decode(entry[field]), getattr(capture._capture, field))
            kept = replay(**args, archive_sha256=pin)
            self.assertEqual(kept['status'], 'NATIVE_ARCHIVE_REPLAY_VERIFIED', kept)
            self.assertIs(kept['release_eligible'], False)
            self.assertEqual(kept['review_status'], execution['status'])
            self.assertEqual(kept['batch_records'], execution['batch_records'])
            self.assertEqual(kept['cross_batch_record'], execution['cross_batch_record'])
            self.assertNotIn('executions', kept)
            with self.assertRaises(FileExistsError):
                save(**args, execution=execution)
            self.assertEqual(archive.read_bytes(), raw)

            alternate_archive = archive.with_name('alternate.jsonl')
            alternate_args = args | dict(archive=alternate_archive)
            alternate_pin = save(**alternate_args, execution=alternate)
            self.assertEqual(replay(**alternate_args, archive_sha256=alternate_pin)['review_status'], 'CHANGES_REQUESTED')
            # Each cross capture was valid in its own run, but only for that run's ordered records.
            alternate_cross = alternate_archive.read_bytes().splitlines(keepends=True)[-1]
            spliced = b''.join(raw.splitlines(keepends=True)[:-1]) + alternate_cross
            archive.write_bytes(spliced)
            stopped = replay(**args, archive_sha256=w.gate.digest(spliced))
            self.assertEqual(stopped['status'], 'BLOCKED', stopped)
            self.assertIn('cross-batch review', stopped['reason'])
            archive.write_bytes(raw)

            for changed in (dict(review_mode='strict'), dict(plan_sha256='0' * 64),
                            dict(obligations_sha256='0' * 64), dict(max_prompt_bytes=1)):
                stopped = replay(**(args | changed), archive_sha256=pin)
                self.assertEqual(stopped['status'], 'BLOCKED', stopped)
                self.assertIs(stopped['release_eligible'], False)
            plan_bytes = self.native_plan_path.read_bytes()
            self.native_plan_path.write_bytes(plan_bytes + b' ')
            self.assertEqual(replay(**args, archive_sha256=pin)['status'], 'BLOCKED')
            self.native_plan_path.write_bytes(plan_bytes)

            header, first, second, *tail = raw.splitlines(keepends=True)
            for modified in (header + second + first + b''.join(tail),
                             header + first + b''.join(tail), raw + first,
                             raw[:-1]):
                archive.write_bytes(modified)
                for digest in (pin, w.gate.digest(modified)):
                    stopped = replay(**args, archive_sha256=digest)
                    self.assertEqual(stopped['status'], 'BLOCKED', stopped)
                    self.assertNotIn('cross_batch_record', stopped)
            for field in ('stdout', 'stderr', 'response', 'stdin_sha256', 'evidence_sha256'):
                entry = json.loads(first)
                entry[field] = 'AAAAAAAA' if field == 'stderr' else '0' * 64
                modified = header + json.dumps(entry, sort_keys=True, separators=(',', ':')).encode() + b'\n' + second + b''.join(tail)
                archive.write_bytes(modified)
                stopped = replay(**args, archive_sha256=w.gate.digest(modified))
                self.assertEqual(stopped['status'], 'BLOCKED', stopped)
                self.assertIn('batch 1', stopped['reason'])

            archive.write_bytes(raw)
            archive.chmod(0o644)
            self.assertEqual(replay(**args, archive_sha256=pin)['status'], 'BLOCKED')
            archive.chmod(0o600)
            linked = archive.with_name('linked.jsonl')
            linked.symlink_to(archive)
            self.assertEqual(replay(**(args | dict(archive=linked)), archive_sha256=pin)['status'], 'BLOCKED')
            with patch.dict(replay.__globals__, ARCHIVE_LIMIT=len(raw) - 1):
                self.assertEqual(replay(**args, archive_sha256=pin)['status'], 'BLOCKED')

    def test_native_archive_refuses_partial_capture(self):
        runner, task, exercise = self.native_plan_fixture()
        blocked = dict(self.native_good, verdict='BLOCKED', coverage_complete=False, evidence_missing=['fixture'])
        execution, calls = exercise(authorize_native=True, replies=lambda _: blocked)
        self.assertEqual((execution['status'], len(calls)), ('BLOCKED', 1))
        archive = task['plan_dir'].parent / 'partial.jsonl'
        with self.assertRaises(ValueError):
            runner['archive_native_plan'](**task, review_mode='candidate', archive=archive, execution=execution)
        self.assertFalse(archive.exists())
        complete, _ = exercise(authorize_native=True, stderr=b'x' * (65536 + 1))
        self.assertEqual(complete['status'], 'NATIVE_REVIEW_CANDIDATE')
        with self.assertRaisesRegex(ValueError, 'archive stream limit'):
            runner['archive_native_plan'](**task, review_mode='candidate', archive=archive, execution=complete)
        self.assertFalse(archive.exists())

    def test_native_plan_blocks_missing_conflicts_and_live_mutations(self):
        _, task, exercise = self.native_plan_fixture()
        good = self.native_good
        changes = dict(good, verdict='CHANGES_REQUESTED', findings=['Synthetic sides disagree.'])
        missing = dict(good, verdict='BLOCKED', coverage_complete=False, evidence_missing=['Missing synthetic original.'])
        limited = dict(good, accepted_limitations=[dict(source_gap='synthetic gap', public_disclosure='synthetic notice')])
        last = len(self.native_plan['batches'])
        for batch, cross, status, count in ((missing, good, 'BLOCKED', 1), (changes, good, 'BLOCKED', last + 1),
                                            (good, changes, 'CHANGES_REQUESTED', last + 1),
                                            (good, missing, 'BLOCKED', last + 1), (limited, good, 'BLOCKED', last + 1),
                                            (limited, limited, 'NATIVE_REVIEW_CANDIDATE', last + 1)):
            with self.subTest(batch=batch, cross=cross):
                out, calls = exercise(authorize_native=True, replies=lambda i: batch if i == 0 else cross if i == last else good)
                self.assertEqual((out['status'], len(calls)), (status, count), out)
        for corrupt, cli_exit in ((True, 0), (False, 1)):
            out, calls = exercise(authorize_native=True, corrupt=corrupt, cli_exit=cli_exit)
            self.assertEqual((out['status'], len(calls), out['batch_records']), ('BLOCKED', 1, []), out)
        withheld = self.context.rename(self.context.with_suffix('.withheld'))
        out, calls = exercise(authorize_native=True)
        self.assertEqual((out['status'], calls), ('BLOCKED', []), out)
        withheld.rename(self.context)
        for path in (task['packet'], self.native_plan_path):
            original = path.read_bytes()
            changed = original.replace(b'"candidate"', b'"strict"')
            self.assertNotEqual(original, changed)
            for at in (0, last):
                out, calls = exercise(authorize_native=True, mutate=lambda i: path.write_bytes(changed) if i == at else None)
                self.assertEqual((out['status'], len(calls)), ('BLOCKED', at + 1), out)
                path.write_bytes(original)
        out, calls = exercise(authorize_native=True, mutate=lambda _: self.git('update-index', '--force-remove', self.relative))
        self.assertEqual((out['status'], len(calls)), ('BLOCKED', 1), out)

    def test_local_review_plan_above_legacy_cap_with_split_source_and_quoted_path(self):
        self.sharded_fixture()
        previous = self.course + '/synthetic-derivative.txt'
        evidence = self.course + '/合成 "source".txt'
        (self.repo / previous).rename(self.repo / evidence)
        self.git('add', '-A')
        self.plan(allow_path=[evidence])
        diff = self.pin_sharded_evidence()
        self.assertGreater(len(diff), 256000)
        self.assertEqual(self.shard_cli('pack', '--sharded', '--max-shard-bytes', '72000').returncode, 0)
        shards = w.load(self.out / 'shards/manifest.json')['shards']
        offsets = [s['offset'] for s in shards]
        start = diff.rfind(b'diff --git ', 0, diff.index(b'+000000 generated row'))
        cursor = start
        patch_lines, index_lines = {}, {}
        for i, line in enumerate(diff[start:].splitlines(keepends=True), 1):
            batch = bisect_right(offsets, cursor)
            cursor += len(line)
            patch_lines.setdefault(batch, []).append(i)
            if line.startswith(b'+') and not line.startswith(b'+++'):
                index_lines.setdefault(batch, []).append(int(line[1:7]) + 1)
        self.assertEqual(cursor, len(diff))
        ranges = [{'first_line': a[0], 'last_line': a[-1], 'batches': [b]} for b, a in index_lines.items()]
        files = [{'path': path, 'role': role, 'ranges': [{'first_line': 1, 'last_line': 1, 'batches': [1]}]}
                 for path, role in ((self.course + '/course.json', 'publication'), (self.relative, 'session'))]
        files.append({'path': evidence, 'role': 'evidence', 'ranges': ranges})
        dependencies: list[dict] = []
        for source, lines in (('index', index_lines), ('patch', patch_lines)):
            for left, right in zip(lines, list(lines)[1:]):
                dependencies.append({'id': f'{source}-{left}', 'spans': [
                    {'source': source, 'path': evidence, 'batch': batch, 'first_line': line, 'last_line': line}
                    for batch, line in ((left, lines[left][-1]), (right, lines[right][0]))]})
        spec = dict(version=1, files=files, dependencies=dependencies, unresolved=[])
        self.obligations, self.review_dir = self.out.parent / 'obligations.json', self.out.parent / 'local-review'
        w.save(self.obligations, dict(spec, dependencies=[d for d in dependencies if not d['id'].startswith('index')]))
        blocked = self.review_cli('prepare')
        self.assertEqual(blocked.returncode, 2)
        self.assertIn('split source', blocked.stdout)
        oversize = copy.deepcopy(spec)
        for group in oversize['dependencies']:
            for span in group['spans']:
                if span['source'] == 'patch':
                    chunk = patch_lines[span['batch']]
                    span.update(first_line=chunk[0], last_line=chunk[-1])
        w.save(self.obligations, oversize)
        # The complete-original cross payload exceeds one request, so the same
        # originals are reviewed by ordered reconcile requests that each carry
        # complete original slices; the final request integrates those records.
        prepared = self.review_cli('prepare')
        self.assertEqual(prepared.returncode, 0, prepared.stdout + prepared.stderr)
        plan = w.load(self.review_dir / 'plan.json')
        self.assertGreaterEqual(len(plan['reconciles']), 2)
        self.assertTrue(all(entry['payload']['bytes'] <= 192000 for entry in plan['reconciles']))
        self.assertTrue(all(item['bytes'] <= 192000 for item in plan['batches']))
        covered = [item for item in plan['dependency_slices']]
        # Every cut point between two adjacent complete slices is adjudicated by
        # exactly one reconcile request that carries both sides; every slice is
        # delivered in full to at least one of them.
        self.assertEqual([cut['index'] for cut in plan['reconcile_cuts']],
                         [entry['cut'] for entry in plan['reconciles'] if entry['cut'] is not None])
        self.assertEqual({index for entry in plan['reconciles'] for index in entry['slices']},
                         set(range(1, len(covered) + 1)))
        shutil.rmtree(self.review_dir)
        w.save(self.obligations, spec)
        prepared = self.review_cli('prepare')
        self.assertEqual(prepared.returncode, 0, prepared.stdout + prepared.stderr)
        plan = w.load(self.review_dir / 'plan.json')
        self.assertEqual(sum(p['bytes'] for entry in plan['changed_paths'] for p in entry['pieces']), len(diff))
        self.assertEqual([e['path'] for e in plan['changed_paths']], [f['path'] for f in files])
        self.assertEqual(self.review_cli('check').returncode, 0)
        self.stage_extra(evidence, 'changed staged evidence')
        self.assertEqual(self.review_cli('check').returncode, 2)

    def test_sharded_packet_scans_tail_and_rejects_binary(self):
        self.sharded_fixture()
        path = self.repo / self.course / 'synthetic-derivative.txt'
        original = path.read_bytes()
        for payload, diagnostic in ((b'sk-' + b'x' * 20, 'possible secret'), (b'\0', 'text diff')):
            with self.subTest(diagnostic=diagnostic):
                path.write_bytes(original + payload + b'\n')
                self.git('add', str(path))
                self.pin_sharded_evidence()
                with self.assertRaisesRegex(ValueError, diagnostic):
                    self.pack_sharded_direct()
                self.assertFalse(self.out.exists())

    def test_exact_regression_exception_requires_explicit_authorization(self):
        name = 'tests/unit/chaoshengCandidateNotice.test.js'
        self.stage_extra(name)
        self.manifest()
        self.assertEqual(w.load(self.cp)['allowed_derivatives'], [])
        with self.assertRaises(ValueError):
            self.pack()
        c = self.plan(allow_path=[name])
        self.assertEqual(c['allowed_derivatives'], [name])
        self.assertEqual(c['authorization_ref'], 'synthetic-test-user-authorization-NOT-real')
        self.assertFalse(c['authorization_verified'])
        self.assertEqual(self.pack()['status'], 'prepared_not_reviewed')
        w.validate_packet(self.out / 'packet.json')

    def test_allowed_file_never_authorizes_sibling_or_prefix(self):
        name = 'tests/unit/chaoshengCandidateNotice.test.js'
        self.stage_extra(name)
        self.plan(allow_path=[name])
        self.stage_extra(name + '.unrelated')
        self.manifest()
        with self.assertRaises(ValueError):
            self.pack()

    def test_allowed_paths_plan_and_contract_reject_unsafe_and_nonfiles(self):
        name = 'tests/unit/chaoshengCandidateNotice.test.js'
        self.stage_extra(name)
        for values in ([name, name], ['tests'], ['tests/unit'], ['tests/unit/'],
                       ['tests/*'], ['tests/?.js'], ['tests/[ab].js'],
                       ['../outside'], ['/absolute'], ['tests/./file'],
                       ['tests/../file'], ['tests//file'], ['tests\\file'],
                       ['tests/.env'], ['tests/credentials.json'], ['tests/key.pem'],
                       ['tests/missing.js'], 'tests/unit'):
            with self.subTest(values=values):
                with self.assertRaises(ValueError):
                    self.plan(allow_path=values)
                c = w.load(self.cp)
                c.pop('integrity_sha256')
                c['allowed_derivatives'] = values
                w.save(self.cp, w.seal(c))
                with self.assertRaises(ValueError):
                    w.contract(self.cp, self.repo)
                with self.assertRaises(ValueError):
                    self.pack()
                self.plan()

    def test_allowed_symlink_rejected(self):
        target = self.repo / 'tests/link.js'
        target.parent.mkdir()
        target.symlink_to(self.src)
        self.git('add', 'tests/link.js')
        with self.assertRaises(ValueError):
            self.plan(allow_path=['tests/link.js'])

    def test_cli_repeatable_allow_path(self):
        names = ['tests/unit/chaoshengCandidateNotice.test.js', 'tests/unit/other.test.js']
        for name in names:
            self.stage_extra(name)
        argv = [sys.executable, str(SCRIPT), 'plan', '--repo', str(self.repo),
                '--course', self.course, '--session', 'sessions/session_01.json',
                '--mode', 'candidate', '--authorization-ref', 'synthetic', '--out', str(self.cp)]
        for name in names:
            argv.extend(['--allow-path', name])
        result = subprocess.run(argv, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(w.load(self.cp)['allowed_derivatives'], names)
        self.manifest()
        self.pack()

    def test_source_digest_known_locations_preserve_actual_values(self):
        del self.source['sourceDigest']
        stored = {'sha256': 'actual-stored-digest', 'note': 'operator supplied, not verified'}
        self.source['contentOverview'] = {'sourceDigest': stored}
        self.stage_source(); self.manifest()
        p = self.pack()
        self.assertEqual(p['session']['sourceDigest'], stored)
        self.assertEqual(p['session']['sourceDigestLocation'], 'contentOverview.sourceDigest')
        self.assertIn('actual-stored-digest', (self.out / 'context.md').read_text())
        del self.source['contentOverview']['sourceDigest']
        self.source['_meta']['sourceDigest'] = stored
        self.assertEqual(w.source_summary(self.source)['sourceDigest'], stored)
        self.assertEqual(w.source_summary(self.source)['sourceDigestLocation'], '_meta.sourceDigest')
        self.source['sourceDigest'] = ''
        self.assertEqual(w.source_summary(self.source)['sourceDigest'], '')
        self.assertEqual(w.source_summary(self.source)['sourceDigestLocation'], 'sourceDigest')
        del self.source['sourceDigest']; del self.source['_meta']['sourceDigest']
        self.assertIsNone(w.source_summary(self.source)['sourceDigest'])
        self.assertIsNone(w.source_summary(self.source)['sourceDigestLocation'])

    def test_unrelated_root_json_is_never_read_or_transmitted(self):
        private = self.course + '/private.json'
        self.stage_extra(private, json.dumps({'private': 'sk-' + 'A' * 25}))
        self.git('commit', '-qm', 'private baseline, must not be read')
        self.source['lastUpdated'] = '2026-11-30 22:00'
        self.stage_source(); self.manifest()
        with patch.object(w, 'indexed', wraps=w.indexed) as read:
            p = self.pack()
            self.assertEqual([call.args[2] for call in read.call_args_list],
                             [self.relative, self.course + '/course.json'])
        self.assertEqual([x['binding']['path'] for x in p['course_sources']],
                         [self.course + '/course.json'])
        self.assertNotIn('private.json', (self.out / 'context.md').read_text())
        self.assertNotIn('sk-' + 'A' * 25, (self.out / 'packet.json').read_text())
        w.validate_packet(self.out / 'packet.json')

    def test_missing_index_course_json_fails_closed(self):
        course = self.course + '/course.json'
        self.git('rm', '--cached', course)
        self.assertTrue((self.repo / course).exists())
        self.manifest()
        with self.assertRaisesRegex(ValueError, 'missing indexed source'):
            self.pack()
        self.assertFalse(self.out.exists())

    def test_candidate_course_human_flags_may_be_absent(self):
        path = self.repo / self.course / 'course.json'
        obj = json.loads(path.read_text())
        obj['qualityReview'].pop('humanProofread')
        path.write_text(json.dumps(obj))
        self.git('add', str(path)); self.manifest()
        p = self.pack()
        self.assertNotIn('humanProofread', p['course_sources'][0]['content']['qualityReview'])

    def test_cli_requires_mode(self):
        result = subprocess.run([sys.executable, str(SCRIPT), 'plan', '--repo', str(self.repo),
                                 '--course', self.course, '--session', 'sessions/session_01.json',
                                 '--authorization-ref', 'synthetic', '--out', str(self.cp)], capture_output=True)
        self.assertEqual(result.returncode, 2)
        self.assertIn(b'--mode', result.stderr)

    def test_path_rejections(self):
        for value in ('../x', '/tmp/x', 'courses//x', 'courses/./x', 'courses/x/../y',
                      'courses\\x', 'courses/.env', 'courses/credentials.json',
                      'courses/id_rsa', 'courses/.env.prod', 'courses/cert.pem'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                w.plan(self.repo, value, 'sessions/session_01.json', 'candidate', 'synthetic', self.cp)
        with self.assertRaises(ValueError):
            w.plan(self.repo, self.course, '/sessions/session_01.json', 'candidate', 'synthetic', self.cp)

    def test_no_inferred_authorization(self):
        for ref in ('', '  '):
            with self.assertRaises(ValueError):
                w.plan(self.repo, self.course, 'sessions/session_01.json', 'candidate', ref, self.cp)
        self.assertIs(w.load(self.cp)['authorization_verified'], False)

    def test_contract_tamper(self):
        c = w.load(self.cp)
        c['mode'] = 'strict'
        w.save(self.cp, c)
        with self.assertRaises(ValueError):
            self.pack()

    def test_outputs_must_be_outside_source(self):
        with self.assertRaises(ValueError):
            w.pack(self.repo, self.cp, self.mp, self.repo / 'result')
        with self.assertRaises(ValueError):
            w.plan(self.repo, self.course, 'sessions/session_01.json', 'candidate', 'synthetic', self.repo / 'contract')

    def test_stale_tests_bind_all_revision_fields(self):
        original = w.load(self.mp)
        for key in ('head', 'tree', 'diff_sha256'):
            with self.subTest(key=key):
                stale = copy.deepcopy(original)
                stale[key] = '0' * 64
                w.save(self.mp, stale)
                with self.assertRaises(ValueError):
                    self.pack()
        w.save(self.mp, original)

    def test_missing_duplicate_failed_or_bool_test(self):
        original = w.load(self.mp)
        variants = []
        a = copy.deepcopy(original); a['tests'].pop(); variants.append(a)
        a = copy.deepcopy(original); a['tests'][0] = a['tests'][1]; variants.append(a)
        for code in (1, True, False, 0.0, '0'):
            a = copy.deepcopy(original); a['tests'][0]['exit_code'] = code; variants.append(a)
        for command in ([], 'python synthetic.py', [False], ['']):
            a = copy.deepcopy(original); a['tests'][0]['command'] = command; variants.append(a)
        for a in variants:
            with self.subTest(a=a['tests'][0]):
                w.save(self.mp, a)
                with self.assertRaises(ValueError):
                    self.pack()

    def test_nonexistent_or_empty_log(self):
        original = w.load(self.mp)
        log = Path(original['tests'][0]['log'])
        log.write_text('')
        with self.assertRaises(ValueError):
            self.pack()
        log.unlink()
        with self.assertRaises(OSError):
            self.pack()

    def test_changed_log_contract_manifest_context_or_source_binding(self):
        self.pack()
        for path in (Path(w.load(self.mp)['tests'][0]['log']), self.cp, self.mp, self.out / 'context.md'):
            with self.subTest(path=path):
                old = path.read_bytes()
                path.write_bytes(old + b' ')
                with self.assertRaises(ValueError):
                    w.validate_packet(self.out / 'packet.json')
                path.write_bytes(old)
        p = w.load(self.out / 'packet.json')
        p.pop('integrity_sha256')
        p['session']['sentences'][0]['text'] = 'Altered packet, even with recomputed checksum'
        w.save(self.out / 'packet.json', w.seal(p))
        with self.assertRaises(ValueError):
            w.validate_packet(self.out / 'packet.json')

    def test_changed_stage_or_head_invalidates(self):
        self.pack()
        original = self.src.read_text()
        self.src.write_text(original + ' ')
        self.git('add', self.relative)
        with self.assertRaises(ValueError):
            w.validate_packet(self.out / 'packet.json')
        self.src.write_text(original)
        self.git('add', self.relative)
        self.git('commit', '--allow-empty', '-qm', 'synthetic head changed')
        with self.assertRaises(ValueError):
            w.validate_packet(self.out / 'packet.json')

    def test_secret_in_source_context_log_and_diff(self):
        secret = 'sk-' + 'A' * 25
        ctx = self.root / 'source.md'
        ctx.write_text(secret)
        with self.assertRaises(ValueError):
            self.pack(source_context=ctx)
        ctx.write_text('safe')
        log = Path(w.load(self.mp)['tests'][0]['log'])
        log.write_text(secret)
        with self.assertRaises(ValueError):
            self.pack()
        self.manifest()
        (self.repo / 'secret.txt').write_text(secret)
        self.git('add', 'secret.txt')
        with self.assertRaises(ValueError):
            self.pack()

    def test_sensitive_index_filename(self):
        (self.repo / '.env').write_text('not a secret but forbidden filename')
        self.git('add', '.env')
        with self.assertRaises(ValueError):
            self.pack()

    def test_sensitive_rename_into_exact_allowed_path_is_rejected(self):
        self.stage_extra('.env', 'SYNTHETIC=1\n')
        self.git('commit', '-qm', 'synthetic sensitive-name baseline')
        self.git('mv', '.env', 'ordinary.txt')
        self.plan(allow_path=['ordinary.txt'])
        with self.assertRaisesRegex(ValueError, 'sensitive filename'):
            self.pack()

    def test_cli_help_from_unrelated_directory(self):
        result = subprocess.run([sys.executable, str(SCRIPT), '--help'],
                                cwd=self.root, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        for action in ('plan', 'pack', 'verify-reader', 'check-packet', 'notification'):
            self.assertIn(action, result.stdout)

    def test_oversize_source_context_and_diff_fail_closed(self):
        ctx = self.root / 'source.md'
        ctx.write_text('x' * 64001)
        with self.assertRaises(ValueError):
            self.pack(source_context=ctx)
        self.assertFalse(self.out.exists())
        (self.repo / 'large.txt').write_text('x' * 256001)
        self.git('add', 'large.txt')
        with self.assertRaises(ValueError):
            self.pack()

    def test_supplied_source_complete_and_bound(self):
        ctx = self.root / 'source.md'
        supplied = 'START\n' + ('source evidence\n' * 50) + 'END'
        ctx.write_text(supplied)
        self.pack(source_context=ctx)
        self.assertIn(supplied, (self.out / 'context.md').read_text())
        ctx.write_text('changed')
        with self.assertRaises(ValueError):
            w.validate_packet(self.out / 'packet.json')

    def test_nonempty_attempt_never_reuses_success(self):
        self.pack()
        with self.assertRaises(ValueError):
            self.pack()
        self.assertEqual(w.load(self.out / 'packet.json')['status'], 'prepared_not_reviewed')

    def test_candidate_human_ambiguity_and_private_gaps(self):
        original = copy.deepcopy(self.source)
        variants = []
        a = copy.deepcopy(original); a['qualityReview']['humanListened'] = True; variants.append(a)
        a = copy.deepcopy(original); a['publicationState']['transcriptStatus'] = 'final'; variants.append(a)
        a = copy.deepcopy(original); del a['publicationState']; variants.append(a)
        a = copy.deepcopy(original); a['qualityReview']['readerNotice'] = 'Candidate transcript.'; variants.append(a)
        a = copy.deepcopy(original); a['qualityReview']['readerNotice'] = a['qualityReview']['readerNotice'].replace('1:59–2:06', ''); variants.append(a)
        a = copy.deepcopy(original); a['qualityReview']['readerNotice'] = a['qualityReview']['readerNotice'].replace('s1', ''); variants.append(a)
        for a in variants:
            self.source = a; self.stage_source(); self.manifest()
            with self.subTest(source=a), self.assertRaises(ValueError):
                self.pack()

    def strict_source(self):
        self.source['publicationState'] = {'transcriptStatus': 'confirmed'}
        self.source['qualityReview'] = {'humanProofread': True, 'humanListened': True,
                                        'readerNotice': 'Final transcript; human listening recorded by supplied source.'}
        self.source['_meta']['speakerMarking'] = {'untranscribedGaps': [], 'untranscribedGapCount': 0}
        self.source['paragraphs'][0]['sentences'][0]['reviewNeeded'] = False
        self.stage_source(); self.manifest(); self.plan('strict')

    def test_strict_ordinary_source_succeeds(self):
        self.strict_source()
        self.pack(); self.artifacts()
        self.verify(all_sentences=True)

    def test_strict_reading_confirmation_does_not_require_global_listening(self):
        self.strict_source()
        self.source['qualityReview'] = {
            'humanProofread': False, 'humanListened': False,
            'readerNotice': 'Reading-confirmed within the supplied user-approved scope; not fully audio-checked.'}
        self.stage_source(); self.manifest()
        context = self.root / 'confirmation.md'
        context.write_text('Synthetic fixture, NOT authentic human approval. '
                           'Confirmer: Synthetic User; date: 2026-12-01; '
                           'version: ' + w.gate.state(self.repo)[0]['tree'] + '; '
                           'scope: reading of sentence s1; remaining limitation: no full-audio listening. '
                           'No unresolved source uncertainty within this fixture scope.')
        packet = self.pack(source_context=context)
        self.assertEqual(packet['status'], 'prepared_not_reviewed')
        self.assertFalse(packet['session']['qualityReview']['humanListened'])
        self.assertIn(context.read_text(), (self.out / 'context.md').read_text())
        w.validate_packet(self.out / 'packet.json')

    def test_strict_reading_context_never_waives_source_gap(self):
        self.strict_source()
        self.source['qualityReview']['humanListened'] = False
        self.source['_meta']['speakerMarking'] = {
            'untranscribedGaps': [{'start': 1, 'end': 2}], 'untranscribedGapCount': 1}
        self.stage_source(); self.manifest()
        context = self.root / 'confirmation.md'
        context.write_text('Synthetic user reading confirmation; cannot resolve the source gap.')
        with self.assertRaisesRegex(ValueError, 'strict unresolved'):
            self.pack(source_context=context)

    def test_strict_never_relaxes_for_candidate(self):
        self.plan('strict')
        with self.assertRaises(ValueError):
            self.pack()
        self.strict_source()
        self.source['paragraphs'][0]['sentences'][0]['reviewNeeded'] = True
        self.stage_source(); self.manifest()
        with self.assertRaises(ValueError):
            self.pack()

    def test_chinese_string_publication_without_human_listened(self):
        self.source['publicationState'] = 'candidate-review-required'
        self.source['qualityReview']['readerNotice'] = '尚未經人工逐句聽核，屬待閱校正版；s1 ' + ' '.join(w.gap_ranges(self.source['_meta']['speakerMarking']['untranscribedGaps']))
        self.stage_source(); self.manifest()
        self.pack(); self.artifacts(); self.verify()

    def test_reader_both_artifacts_full_notice_fractional_windows(self):
        self.pack(); self.artifacts()
        result = self.verify(all_sentences=True)
        self.assertEqual(result['status'], 'artifact_checks_passed')
        self.assertEqual(result['state']['tree'], w.gate.state(self.repo)[0]['tree'])
        for artifact in (self.page, self.txt):
            original = artifact.read_text()
            for token in ('4:13.123–4:19.99', '2026-11-30 21:39', 'Candidate', 'not human verified', 's1'):
                with self.subTest(artifact=artifact, token=token):
                    artifact.write_text(original.replace(token, ''))
                    with self.assertRaises(ValueError):
                        self.verify()
                    self.assertEqual(w.load(self.receipt)['status'], 'failed_or_incomplete')
            artifact.write_text(original)

    def test_reader_whitespace_only_normalization_and_missing_sentence(self):
        self.pack(); self.artifacts()
        self.page.write_text(self.page.read_text().replace(' ', '\n '))
        self.verify()
        self.txt.write_text(self.txt.read_text().replace('Actual synthetic sentence.', ''))
        with self.assertRaises(ValueError):
            self.verify(all_sentences=True)
        self.verify(all_sentences=False)

    def prepare_body_fixture(self, repeated=False):
        first = self.source['paragraphs'][0]['sentences'][0]
        first['speaker'] = ' 主持 '
        second = dict(first, id='s2', start=62.9, start_time=3662.9, reviewNeeded=False,
                      speaker='法師', text=first['text'] if repeated else 'Second distinct sentence!')
        self.source['paragraphs'][0]['heading'] = 'Opening section'
        self.source['paragraphs'].append({'heading': 'Second section', 'sentences': [second]})
        self.stage_source(); self.manifest(); self.pack(); self.artifacts()
        self.verify(all_sentences=True)
        return self.txt.read_text()

    def assert_body_rejected(self, text):
        self.txt.write_text(text)
        with self.assertRaises(ValueError):
            self.verify(all_sentences=True)
        self.assertEqual(w.load(self.receipt)['status'], 'failed_or_incomplete')

    def test_reader_rejects_reversed_distinct_body_records(self):
        original = self.prepare_body_fixture()
        first = '[00:00:01] 【主持】Actual synthetic sentence.'
        second = '[01:01:02] 【法師】Second distinct sentence!'
        self.assert_body_rejected(original.replace(first, 'PLACEHOLDER').replace(second, first).replace('PLACEHOLDER', second))

    def test_reader_rejects_missing_repeated_sentence_occurrence(self):
        original = self.prepare_body_fixture(repeated=True)
        self.assert_body_rejected(original.replace('[01:01:02] 【法師】Actual synthetic sentence.', ''))

    def test_reader_rejects_summary_or_header_only_source_quotes(self):
        original = self.prepare_body_fixture()
        header, body = original.split('\n---\n', 1)
        for text in (header + '\n本講內容導讀\n' + body,
                     header + '\n本講內容導讀\n' + body + '\n---\n',
                     header + '\n本講內容導讀\n' + body + '\n---\nOpening section\nSecond section\n'):
            with self.subTest(text=text):
                self.assert_body_rejected(text)

    def test_reader_rejects_wrong_timestamp_speaker_punctuation_and_extra_body(self):
        original = self.prepare_body_fixture()
        for old, new in (('[01:01:02]', '[00:01:02]'), ('【法師】', '【主持】'),
                         ('sentence!', 'sentence?'), ('Second section', 'Unknown heading'),
                         ('[01:01:02]', 'prefix [01:01:02]')):
            with self.subTest(old=old):
                self.assert_body_rejected(original.replace(old, new))
        self.assert_body_rejected(original + '\nUnexpected body text\n')
        self.assert_body_rejected(original + '\n[00:00:01] 【主持】Actual synthetic sentence.\n')

    def test_reader_known_headings_and_whitespace_preserve_body_order(self):
        original = self.prepare_body_fixture()
        self.txt.write_text(original.replace('synthetic sentence', 'synthetic  sentence').replace('\n', '\r\n'))
        self.assertTrue(self.verify(all_sentences=True)['all_sentence_texts_checked'])
        self.assert_body_rejected(original.replace('Opening section', 'PLACEHOLDER').replace('Second section', 'Opening section').replace('PLACEHOLDER', 'Second section'))

    def test_reader_multiline_source_requires_exact_continuation(self):
        self.source['paragraphs'][0]['sentences'][0]['text'] = 'First line.\n\nSecond line!'
        self.stage_source(); self.manifest(); self.pack(); self.artifacts()
        self.verify(all_sentences=True)
        original = self.txt.read_text()
        for text in (original.replace('Second line!', ''),
                     original.replace('First line.\n\nSecond line!', 'Second line!\n\nFirst line.'),
                     original.replace('First line.\n\nSecond line!', 'First line.Second line!')):
            with self.subTest(text=text):
                self.assert_body_rejected(text)

    def test_reader_paragraph_speaker_fallback_is_bound_without_changing_source(self):
        paragraph = self.source['paragraphs'][0]
        paragraph['speaker'] = ' 學員 '
        first = paragraph['sentences'][0]
        paragraph['sentences'].append(dict(first, id='s2', start=3, speaker='法師', reviewNeeded=False))
        self.stage_source(); self.manifest()
        packet = self.pack(); self.artifacts()
        self.assertEqual(packet['session']['sentences'], paragraph['sentences'])
        self.assertEqual(packet['session']['sentence_speaker_fallbacks'], {'s1': ' 學員 '})
        self.verify(all_sentences=True)
        self.assert_body_rejected(self.txt.read_text().replace('【學員】', ''))

    def test_reader_legacy_packet_without_bound_headings_requires_repack(self):
        self.pack(); self.artifacts(); self.verify(all_sentences=True)
        path = self.out / 'packet.json'
        packet = w.load(path)
        packet.pop('integrity_sha256')
        packet['session'].pop('paragraph_headings')
        w.save(path, w.seal(packet))
        with self.assertRaisesRegex(ValueError, 'source mismatch'):
            self.verify(all_sentences=True)
        self.assertEqual(w.load(self.receipt)['status'], 'failed_or_incomplete')

    def test_native_timestamp_fallback_floor_zero_and_unsupported_values(self):
        sentence = self.source['paragraphs'][0]['sentences'][0]
        for values, timestamp in (({'start_time': None, 'start': 62.99}, '00:01:02'),
                                  ({'start_time': 0, 'start': 62}, '00:00:00'),
                                  ({'start_time': -0.5}, '00:00:00'),
                                  ({}, '00:00:00')):
            with self.subTest(values=values):
                item = dict(sentence)
                item.pop('start', None)
                item.update(values)
                summary = dict(w.source_summary(self.source), sentences=[item])
                w.verify_native_body(f'Header\n---\n[{timestamp}] {item["text"]}\n', summary)
        for value in ('1', True, float('inf'), float('nan')):
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, 'unsupported'):
                summary = dict(w.source_summary(self.source), sentences=[dict(sentence, start_time=value)])
                w.verify_native_body('---\n[00:00:01] Actual synthetic sentence.\n', summary)

    def test_duplicate_json_keys_and_nonfinite_fail(self):
        for text in ('{"version":1,"version":1}', '{"value":NaN}', '[]'):
            self.mp.write_text(text)
            with self.assertRaises(ValueError):
                w.load(self.mp)

    def test_clock_bad_endpoints_and_gap_counts(self):
        for x in (True, -1, float('inf'), '12'):
            with self.assertRaises(ValueError):
                w.clock(x)
        self.source['_meta']['speakerMarking']['untranscribedGapCount'] = 11
        self.stage_source(); self.manifest()
        with self.assertRaises(ValueError):
            self.pack()

    def test_course_metadata_is_index_bound(self):
        path = self.repo / self.course / 'course.json'
        path.write_text(json.dumps({'qualityReview': {'readerNotice': 'Public course notice. Candidate; not human verified.'}, 'publicationState': 'candidate-review-required'}))
        self.git('add', str(path)); self.manifest()
        path.write_text('{"wrong":true}')
        p = self.pack()
        self.assertEqual(p['course_sources'][0]['content']['qualityReview']['readerNotice'], 'Public course notice. Candidate; not human verified.')
        self.assertIn('Public course notice', (self.out / 'context.md').read_text())

    def test_packet_log_cannot_be_unbound_from_manifest(self):
        self.pack()
        path = self.out / 'packet.json'
        p = w.load(path)
        p.pop('integrity_sha256')
        other = self.root / 'unrelated.log'
        other.write_text('unrelated passing output')
        p['test_evidence'][0]['log'] = w.binding(other)
        w.save(path, w.seal(p))
        with self.assertRaises(ValueError):
            w.validate_packet(path)

    def test_reader_eleven_dynamic_windows_each_is_required(self):
        gaps = [{'start': 60 * n + 1.23, 'end': 60 * n + 5.67} for n in range(11)]
        self.source['_meta']['speakerMarking'] = {'untranscribedGaps': gaps, 'untranscribedGapCount': 11}
        self.source['qualityReview']['readerNotice'] = 'Candidate; not human verified; pending s1. ' + ' '.join(w.gap_ranges(gaps))
        self.stage_source(); self.manifest(); self.pack(); self.artifacts(); self.verify()
        for token in w.gap_ranges(gaps):
            original = self.txt.read_text()
            self.txt.write_text(original.replace(token, ''))
            with self.subTest(window=token), self.assertRaises(ValueError):
                self.verify()
            self.txt.write_text(original)

    def test_cross_course_stage_and_nested_repo_rejected(self):
        with self.assertRaises(ValueError):
            w.plan(self.repo / self.course, self.course, 'sessions/session_01.json', 'candidate', 'synthetic', self.cp)
        (self.repo / 'unrelated.txt').write_text('unrelated staged content')
        self.git('add', 'unrelated.txt'); self.manifest()
        with self.assertRaises(ValueError):
            self.pack()

    def test_conflicting_course_publication_rejected(self):
        path = self.repo / self.course / 'course.json'
        path.write_text(json.dumps({'publicationState': 'confirmed', 'qualityReview': {'readerNotice': 'Final'}}))
        self.git('add', str(path)); self.manifest()
        with self.assertRaises(ValueError):
            self.pack()

    def test_reader_cannot_destroy_packet_or_input(self):
        self.pack(); self.artifacts()
        original = self.cp.read_bytes()
        with self.assertRaises(ValueError):
            w.verify_reader(self.out / 'packet.json', self.page, self.txt, 'https://reader.example.invalid', 'preview', self.cp)
        self.assertEqual(self.cp.read_bytes(), original)

    def test_strict_notice_cannot_claim_candidate(self):
        self.strict_source()
        self.source['qualityReview']['readerNotice'] = 'Candidate; not human verified.'
        self.stage_source(); self.manifest()
        with self.assertRaises(ValueError):
            self.pack()

    def test_cli_pack_check_and_reader_real_execution(self):
        def run(*args):
            result = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True)
            self.assertEqual(result.returncode, 0, result.stdout.decode() + result.stderr.decode())
            return json.loads(result.stdout)
        run('pack', '--repo', self.repo, '--contract', self.cp, '--tests', self.mp, '--out-dir', self.out)
        run('check-packet', '--packet', self.out / 'packet.json')
        self.artifacts()
        run('verify-reader', '--packet', self.out / 'packet.json', '--page-text', self.page,
            '--download', self.txt, '--page-url', 'https://reader.example.invalid', '--phase', 'deployed',
            '--all-sentences', '--out', self.receipt)


class NotificationTests(unittest.TestCase):
    def setUp(self):
        self.state = {'version': 1, 'events': []}

    def event(self, kind, **kwargs):
        args = dict(task='task-a', revision='rev-new', run_id='run1', gate_name='reader',
                    kind=kind, current_revision='rev-new')
        args.update(kwargs)
        self.state, result = w.classify_event(self.state, **args)
        return result

    def test_pure_dedupe_and_stale_failure_audit(self):
        original = copy.deepcopy(self.state)
        progress = self.event('progress')
        self.assertFalse(progress['notify'])
        self.assertEqual(progress['reason'], 'current_progress_recorded')
        self.assertEqual(original, {'version': 1, 'events': []})
        self.assertFalse(self.event('progress')['notify'])
        event = self.event('blocker', revision='rev-old')
        self.assertFalse(event['notify'])
        self.assertEqual(event['reason'], 'stale_revision_recorded')
        self.assertEqual(len(self.state['events']), 3)

    def test_monitor_not_ci_failure_and_current_blocker_not_muted(self):
        e = self.event('monitor_error')
        self.assertFalse(e['notify'])
        self.assertIn('not_remote_ci_failure', e['reason'])
        self.assertTrue(self.event('blocker')['notify'])

    def test_final_across_runs_tasks_and_new_regression_after_final(self):
        self.assertTrue(self.event('final')['notify'])
        self.assertFalse(self.event('final', run_id='duplicate-card-run')['notify'])
        self.assertTrue(self.event('final', task='task-b')['notify'])
        self.assertTrue(self.event('blocker', run_id='regression')['notify'])
        self.assertFalse(self.event('blocker', run_id='regression')['notify'])
        self.assertTrue(self.event('blocker', run_id='another-real-failure')['notify'])

    def test_malformed_history_never_reset_and_cli_persistence(self):
        with tempfile.TemporaryDirectory(prefix='release-notification-test-') as temp:
            path = Path(temp) / 'events.json'
            args = dict(task='task', revision='rev', run_id='run', gate_name='build', kind='final', current_revision='rev')
            self.assertTrue(w.notify_cli(path, **args)['notify'])
            self.assertFalse(w.notify_cli(path, **args)['notify'])
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            for text in ('broken-json', '{"version":1,"events":{}}', '{"version":1,"events":[{}]}'):
                path.write_text(text)
                with self.assertRaises(ValueError):
                    w.notify_cli(path, **args)
                self.assertEqual(path.read_text(), text)

    def test_secret_and_raw_text_identifiers_rejected(self):
        for task in ('sk-' + 'A' * 25, 'raw source text with spaces', ''):
            with self.assertRaises(ValueError):
                self.event('blocker', task=task)


if __name__ == '__main__':
    unittest.main()
