"""Stdlib regressions. All synthetic inputs remain in profile scratch."""
import contextlib
import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('checkpoint', ROOT / 'scripts/transcription_checkpoint.py')
assert spec is not None and spec.loader is not None
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)


class CheckpointTests(unittest.TestCase):
    def setUp(self):
        # Respect TMPDIR, including Hermes' prohibition on system /tmp.
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR', str(Path.home())))
        self.addCleanup(self.tmp.cleanup)
        self.d = Path(self.tmp.name)
        self.audio = self.d / 'audio.mp3'; self.audio.write_bytes(b'test-fixture-not-real-audio')
        self.raw = self.d / 'raw.json'; self.raw.write_text('{"segments":[{"text":"甲乙"}]}')
        self.spec = self.put('spec.json', {'taskId': 'task', 'sessionId': 'session_03',
            'origin': 'mac-fallback', 'engine': 'fixture-local-engine', 'params': {'language': 'zh'},
            'chunks': [{'start': 0, 'end': 2, 'rawIndex': 0}], 'audio': 'audio.mp3', 'rawAsr': ['raw.json']})
        self.session = {'sessionId': 'session_03', 'paragraphs': [{'id': 'p1', 'sentences': [
            {'id': 's1', 'text': '甲乙。', 'rawText': '甲乙', 'start': 0, 'end': 2,
             'reviewNeeded': True, 'reviewNote': '待核', 'uncertainty': '待核'}]}],
            'qualityReview': {'humanListened': None, 'humanProofread': False, 'consolidatedReview': {
                'reviewNeededCount': 999, 'sourceDivergences': [
                    {'start': 0, 'end': 2, 'asr': '甲乙', 'body': '甲乙。', 'note': '分歧'}]}}}
        self.sp = self.put('session.json', self.session)
        self.lp = self.put('ledger.json', {'entries': [], 'claim': 'fixture'})
        self.ev = self.d / 'evidence.txt'; self.ev.write_text('Fixture evidence; not an actual review.')

    def put(self, name, obj):
        p = self.d / name
        p.write_text(json.dumps(obj, ensure_ascii=False), encoding='utf-8')
        return p

    def source(self):
        return self.put('source.json', {'schema': cp.SCHEMA, 'phase': 'source-ready',
                                       'source': cp.source_manifest(self.spec)})

    def freeze(self):
        previous = self.source()
        for phase in ('asr-usable', 'edited', 'body-frozen'):
            previous = self.put(phase + '.json', cp.advance(previous, phase, self.sp, self.lp, [self.ev]))
        return previous

    def test_missing_raw_and_empty_audio_fail_closed(self):
        self.raw.unlink()
        with self.assertRaises(OSError): cp.source_manifest(self.spec)
        self.raw.write_text('raw')
        self.audio.write_bytes(b'')
        with self.assertRaises(cp.Blocked): cp.source_manifest(self.spec)

    def test_mac_fallback_cannot_use_draft_without_raw(self):
        data = cp.load(self.spec); data['rawAsr'] = []
        self.put('spec.json', data)
        with self.assertRaises(cp.Blocked): cp.source_manifest(self.spec)

    def test_whitespace_raw_and_metadata_required(self):
        self.raw.write_text(' \n')
        with self.assertRaises(cp.Blocked): cp.source_manifest(self.spec)
        self.raw.write_text('raw')
        for key in ('engine', 'params', 'chunks'):
            data = cp.load(self.spec); data.pop(key)
            path = self.put('bad.json', data)
            with self.assertRaises((cp.Blocked, KeyError)): cp.source_manifest(path)

    def test_raw_unicode_whitespace_and_encoding_fail_cleanly(self):
        for value in ('\u3000', '\u00a0\u2003\n', '\ufeff\u3000'):
            self.raw.write_text(value, encoding='utf-8')
            with self.assertRaises(cp.Blocked): cp.source_manifest(self.spec)
        self.raw.write_bytes(b'\xff\xfeinvalid')
        with self.assertRaises(cp.Blocked): cp.source_manifest(self.spec)
        self.raw.write_text('\ufeff甲乙', encoding='utf-8')
        cp.source_manifest(self.spec)

    def test_audio_raw_and_params_mutation_invalidates_source(self):
        for path in (self.audio, self.raw, self.spec):
            old = path.read_bytes(); manifest = cp.source_manifest(self.spec)
            path.write_bytes(old + b' ')
            with self.assertRaises(cp.Blocked): cp.verify_source(manifest)
            path.write_bytes(old)

    def test_phase_sequence_and_real_evidence_required(self):
        s = self.source()
        with self.assertRaises(cp.Blocked): cp.advance(s, 'body-frozen', self.sp, self.lp)
        with self.assertRaises(cp.Blocked): cp.advance(s, 'asr-usable')
        f = self.freeze()
        r = self.put('review.json', cp.advance(f, 'review-ready', evidence=[self.ev]))
        released = self.put('released.json', cp.advance(r, 'released', evidence=[self.ev]))
        self.assertEqual(cp.verify_checkpoint(released)['phase'], 'released')

    def test_body_ledger_and_summary_mutation_stales_freeze(self):
        f = self.freeze()
        for path, mutated in ((self.sp, dict(self.session, title='改')),
                              (self.sp, dict(self.session, contentOverview={'summary': '新摘要'})),
                              (self.lp, {'entries': ['改']})):
            old = path.read_bytes(); path.write_text(json.dumps(mutated))
            with self.assertRaises(cp.Blocked): cp.verify_checkpoint(f)
            path.write_bytes(old)
        self.assertEqual(cp.verify_checkpoint(f)['phase'], 'body-frozen')

    def test_canonical_freeze_allows_format_only_change(self):
        f = self.freeze(); self.sp.write_text(json.dumps(self.session, indent=4, sort_keys=True))
        cp.verify_checkpoint(f)

    def test_freeze_scope(self):
        s = self.source()
        a = self.put('a.json', cp.advance(s, 'asr-usable', evidence=[self.ev]))
        e = self.put('e.json', cp.advance(a, 'edited', evidence=[self.ev]))
        self.session['sessionId'] = 'other'; self.put('session.json', self.session)
        with self.assertRaises(cp.Blocked): cp.advance(e, 'body-frozen', self.sp, self.lp)

    def test_pending_actual_schema_and_no_inferred_human_flags(self):
        report = cp.pending(self.session)
        self.assertEqual(report['pendingCount'], 1)  # Never use cached 999.
        self.assertEqual(report['pending'][0], {'id': 's1', 'start': 0, 'end': 2, 'notes': ['待核']})
        self.assertEqual(report['sourceDivergenceCount'], 1)
        self.assertIsNone(report['humanFlags']['humanListened'])
        self.assertFalse(report['humanFlags']['humanProofread'])
        self.assertIn('待核句數：1', cp.markdown(report))
        self.assertEqual(cp.load(self.sp), self.session)

    def test_nested_flat_schema_and_unflagged_uncertainty(self):
        row = copy.deepcopy(self.session['paragraphs'][0]['sentences'][0])
        row['reviewNeeded'] = False
        for s in ({'sentences': [row]}, {'transcript': {'paragraphs': [{'sentences': [row]}]}}):
            r = cp.pending(s); self.assertEqual(r['pendingCount'], 0)
            self.assertEqual(len(r['unflaggedUncertainty']), 1)
        row['reviewRequired'] = True
        self.assertEqual(cp.pending({'sentences': [row]})['pendingCount'], 1)

    def test_unsupported_ambiguous_duplicate_and_nonboolean_fail(self):
        for s in ({'transcript': []}, dict(self.session, sentences=[])):
            with self.assertRaises(cp.Blocked): cp.pending(s)
        s = copy.deepcopy(self.session); rows = s['paragraphs'][0]['sentences']; rows.append(rows[0])
        with self.assertRaises(cp.Blocked): cp.pending(s)
        s = copy.deepcopy(self.session); s['paragraphs'][0]['sentences'][0]['reviewNeeded'] = 'false'
        with self.assertRaises(cp.Blocked): cp.pending(s)

    def test_split_raw_preservation(self):
        track = cp.raw_track(self.session)
        split = copy.deepcopy(self.session)
        split['paragraphs'][0]['sentences'] = [
            {'id': 's1a', 'text': '甲', 'rawText': '甲', 'start': 0, 'end': 1},
            {'id': 's1b', 'text': '乙', 'rawText': '乙', 'start': 1, 'end': 2}]
        cp.verify_raw(track, split, allow_resegment=True)
        with self.assertRaises(cp.Blocked): cp.verify_raw(track, split)
        split['paragraphs'][0]['sentences'][1]['rawText'] = ''
        with self.assertRaises(cp.Blocked): cp.verify_raw(track, split, True)

    def test_attempt_escalation_not_waiver(self):
        f = self.freeze(); revision = 'fixture-revision'
        findings = self.put('findings.json', {'revision': revision,
            'session_sha256': cp.digest(self.session), 'findings': ['fixture defect']})
        h1 = self.put('h1.json', cp.review_attempt(f, revision, findings, 'failed'))
        h2 = self.put('h2.json', cp.review_attempt(f, revision, findings, 'failed', h1))
        with self.assertRaises(cp.Blocked): cp.review_attempt(f, revision, findings, 'passed', h2)
        self.assertEqual(self.run_cli('attempt-ready', '--freeze', f, '--revision', revision, '--history', h2), 2)
        rc = self.put('rc.json', {'revision': revision, 'failureIds': [1, 2], 'cause': '原因',
            'action': '增加 regression 並修正欄位', 'resolution': '已修正，證據另附', 'evidence': ['evidence.txt']})
        self.assertEqual(self.run_cli('attempt-ready', '--freeze', f, '--revision', revision,
                                     '--history', h2, '--root-cause', rc), 0)
        h3 = cp.review_attempt(f, revision, findings, 'failed', h2, rc)
        hp3 = self.put('h3.json', h3)
        cp.verify_history(hp3)
        old = h1.read_bytes(); h1.write_bytes(old + b' ')
        with self.assertRaises(cp.Blocked): cp.verify_history(hp3)
        h1.write_bytes(old)
        self.assertEqual(len(h3['attempts']), 3)
        self.assertEqual(h3['attempts'][-1]['outcome'], 'failed')
        self.assertIn('never-waives', h3['claim'])
        bad = cp.load(rc); bad['evidence'] = []; self.put('rc.json', bad)
        with self.assertRaises(cp.Blocked): cp.review_attempt(f, revision, findings, 'failed', h2, rc)

    def test_findings_scope_and_mutation(self):
        f = self.freeze()
        findings = self.put('findings.json', {'revision': 'old', 'findings': ['defect']})
        with self.assertRaises(cp.Blocked): cp.review_attempt(f, 'new', findings, 'failed')
        findings = self.put('findings.json', {'revision': 'new', 'session_sha256': 'bad', 'findings': ['defect']})
        with self.assertRaises(cp.Blocked): cp.review_attempt(f, 'new', findings, 'failed')

    def run_cli(self, *args):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return cp.main(list(map(str, args)))

    def test_safe_outputs_and_stale_derivative_receipt(self):
        f = self.freeze(); out = self.d / 'pending.md'
        args = ('pending', '--session', self.sp, '--freeze', f, '--format', 'markdown', '--out', out)
        self.assertEqual(self.run_cli(*args), 0)
        receipt = str(out) + '.receipt.json'
        self.assertEqual(self.run_cli('verify-derivative', '--receipt', receipt), 0)
        self.assertEqual(self.run_cli(*args), 2)
        self.lp.write_text('{"changed":true}')
        self.assertEqual(self.run_cli('verify-derivative', '--receipt', receipt), 2)
        with self.assertRaises(FileExistsError): cp.write_new(self.sp, {})
        link = self.d / 'link'; link.symlink_to(self.sp)
        with self.assertRaises(FileExistsError): cp.write_new(link, {})

    def test_derivative_rejects_other_session(self):
        f = self.freeze(); other = self.put('other.json', self.session)
        self.assertEqual(self.run_cli('pending', '--session', other, '--freeze', f,
                                     '--out', self.d / 'no.json'), 2)
        self.assertFalse((self.d / 'no.json').exists())

    def test_checkpoint_missing_snapshot_and_changed_evidence_rejected(self):
        freeze = self.freeze()
        invalid = cp.load(freeze); invalid.pop('snapshot')
        broken = self.put('broken-freeze.json', invalid)
        with self.assertRaises(cp.Blocked): cp.verify_checkpoint(broken)
        self.ev.write_text('changed evidence')
        with self.assertRaises(cp.Blocked): cp.verify_checkpoint(freeze)

    def test_json_duplicate_keys_and_invalid_range_rejected(self):
        bad = self.d / 'duplicate.json'; bad.write_text('{"id":1,"id":2}')
        with self.assertRaises(cp.Blocked): cp.load(bad)
        for start, end in ((3, 2), (-1, 1), (False, 1), (0, float('inf'))):
            session = copy.deepcopy(self.session)
            session['paragraphs'][0]['sentences'][0].update(start=start, end=end)
            with self.assertRaises(cp.Blocked): cp.pending(session)
        malformed = dict(self.session, qualityReview=[])
        with self.assertRaises(cp.Blocked): cp.pending(malformed)

    def test_real_repo_session_readonly(self):
        p = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_03.json'
        before = cp.file_ref(p)
        s = cp.load(p); report = cp.pending(s)
        expected = [r for r in cp.sentences(s) if r.get('reviewNeeded') is True or r.get('reviewRequired') is True]
        self.assertEqual(report['pendingCount'], len(expected))
        self.assertEqual(report['sourceDivergenceCount'], len(s['qualityReview']['consolidatedReview']['sourceDivergences']))
        out = self.d / 'real.json'
        self.assertEqual(self.run_cli('pending', '--session', p, '--out', out), 0)
        self.assertEqual(cp.file_ref(p), before)


if __name__ == '__main__':
    unittest.main()
