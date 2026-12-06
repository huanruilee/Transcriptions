"""Synthetic fixture tests, never real transcripts or vendor inference."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'scripts/transcription-codex-review.py'
spec = importlib.util.spec_from_file_location('transcription_gate', SCRIPT)
assert spec is not None and spec.loader is not None
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)
PASS = {'verdict':'PASS','coverage_complete':True,'findings':[],'uncertainties':[],
        'accepted_limitations':[],'evidence_missing':[]}
LIMITATION = {'source_gap':'Synthetic passage 1 is inaudible',
              'public_disclosure':'readerNotice: passage 1 [inaudible; awaiting listening review]'}


class GateTests(unittest.TestCase):
    def setUp(self):
        self.prompt = ''
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve();self.repo=self.root/'repo';self.repo.mkdir()
        self.cmd('init','-q');self.cmd('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-qm','synthetic baseline')
        (self.repo/'session.json').write_text('{"rawText":"你好","text":"你好"}')
        self.cmd('add','session.json')
        self.context=self.root/'context.md';self.context.write_text('Synthetic fixture only; rawText/text match. No real audio, course or transcription claim.')
        self.report=self.root/'receipt.json'

    def cmd(self,*args):
        return subprocess.check_output(['git','-C',str(self.repo),*args],stderr=subprocess.DEVNULL)

    def runner(self, result=PASS, code=0, after=None):
        def run(command,**kwargs):
            self.prompt = kwargs['input'].decode()
            self.assertIn('--ignore-user-config',command)
            self.assertIn('read-only',command)
            self.assertIn(g.MODEL,command)
            Path(command[command.index('--output-last-message')+1]).write_text(json.dumps(result))
            if after:after()
            return SimpleNamespace(returncode=code)
        return run

    def review(self,review_mode='strict',**kwargs):
        return g.review(self.repo,self.context,self.report,runner=self.runner(**kwargs),review_mode=review_mode)

    def candidate_fixture(self):
        # Synthetic disclosure only: no real source/audio verification is performed.
        (self.repo/'session.json').write_text(json.dumps({
            'publicationState':'candidate', 'text':'[inaudible; awaiting listening review]',
            'readerNotice':'Candidate awaiting review; passage 1 inaudible. Not human verified.'}))
        self.cmd('add','session.json')
        self.context.write_text('Synthetic candidate fixture; public readerNotice discloses source gap. '
                                'Fixture checks only; no real audio test or listening claim.')

    def test_pass_and_exact_check(self):
        self.assertTrue(self.review())
        self.assertTrue(g.check(self.repo,self.context,self.report))
        self.assertEqual(self.report.stat().st_mode & 0o777,0o600)

    def test_new_staged_content_invalidates(self):
        self.assertTrue(self.review())
        (self.repo/'session.json').write_text('{"text":"changed"}');self.cmd('add','session.json')
        self.assertFalse(g.check(self.repo,self.context,self.report))

    def test_context_change_invalidates(self):
        self.assertTrue(self.review());self.context.write_text('changed context')
        self.assertFalse(g.check(self.repo,self.context,self.report))

    def test_head_change_invalidates(self):
        self.assertTrue(self.review());self.cmd('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','synthetic change')
        with self.assertRaises(ValueError):g.check(self.repo,self.context,self.report)

    def test_pass_word_with_findings_rejected(self):
        self.assertFalse(self.review(result=dict(PASS,findings=['negation changed'])))

    def test_missing_audio_or_uncertainty_rejected(self):
        for key in ('uncertainties','evidence_missing'):
            self.assertFalse(self.review(result=dict(PASS,**{key:['audio proof needed']})))

    def test_incomplete_or_failure_rejected(self):
        self.assertFalse(self.review(result=dict(PASS,coverage_complete=False)))
        self.assertFalse(self.review(code=1))

    def test_changed_during_review_rejected(self):
        self.assertFalse(self.review(after=lambda:self.context.write_text('changed while reviewing')))

    def test_secret_filename_blocked(self):
        (self.repo/'.env').write_text('SYNTHETIC=1');self.cmd('add','.env')
        with self.assertRaises(ValueError):g.state(self.repo)

    def test_sensitive_rename_source_blocked_before_reviewer(self):
        # Only synthetic fixture data; no real credential file is inspected.
        (self.repo/'.env').write_text('SYNTHETIC=1\n')
        self.cmd('add','.env')
        self.cmd('-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
                 'commit','-qm','synthetic sensitive-name baseline')
        self.cmd('mv','.env','ordinary.txt')
        self.assertIn(b'R100', self.cmd('diff','--cached','--name-status','-M'))
        with self.assertRaisesRegex(ValueError, 'sensitive filename'):
            self.review()
        self.assertEqual(self.prompt, '')

    def test_payload_secret_rejected(self):
        with self.assertRaises(ValueError):g.assert_safe(b'sk-'+b'A'*30)

    def test_binary_marker_in_source_text_is_not_a_binary_diff(self):
        (self.repo/'tool.py').write_text("marker = 'GIT binary patch'\n")
        self.cmd('add', 'tool.py')
        state, diff = g.state(self.repo)
        self.assertIn(b'GIT binary patch', diff)
        self.assertIn('tree', state)

    def test_actual_binary_diff_remains_blocked(self):
        (self.repo/'blob.bin').write_bytes(b'\x00\xff' * 40)
        self.cmd('add', 'blob.bin')
        with self.assertRaisesRegex(ValueError, 'binary'):
            g.state(self.repo)

    def test_oversize_not_truncated(self):
        (self.repo/'session.json').write_text('A'*260000);self.cmd('add','session.json')
        with self.assertRaises(ValueError):g.state(self.repo)

    def test_capacity_cli_reports_actual_bytes_and_blocks_oversize_without_review(self):
        command = [sys.executable, str(SCRIPT), '--repo', str(self.repo), '--measure-capacity']
        measured = subprocess.run(command, capture_output=True, text=True, check=True)
        result = json.loads(measured.stdout)
        self.assertEqual(result['staged_diff_bytes'], len(g.state(self.repo)[1]))
        self.assertIsNone(result['context_bytes'])
        self.context.write_text('字' * 22000, encoding='utf-8')
        measured = subprocess.run(command + ['--context', str(self.context)], capture_output=True, text=True)
        self.assertEqual(measured.returncode, 2)
        self.assertEqual(json.loads(measured.stdout)['context_bytes'], 66000)
        (self.repo/'session.json').write_text('A' * 260000)
        self.cmd('add', 'session.json')
        measured = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(measured.returncode, 2)
        self.assertEqual(json.loads(measured.stdout)['status'], 'BLOCKED_CAPACITY')
        self.assertFalse(self.report.exists())

    def test_invalid_schema_and_no_gate_commit_side_effect(self):
        head=self.cmd('rev-parse','HEAD')
        self.assertFalse(self.review(result={'verdict':'PASS'}))
        self.assertEqual(head,self.cmd('rev-parse','HEAD'))

    def test_strict_rejects_accepted_limitations(self):
        self.assertFalse(self.review(result=dict(PASS,accepted_limitations=[LIMITATION])))

    def test_candidate_disclosed_limitations_and_exact_check(self):
        self.candidate_fixture()
        self.assertTrue(self.review(review_mode='candidate',result=dict(PASS,accepted_limitations=[LIMITATION])))
        self.assertTrue(g.check(self.repo,self.context,self.report,review_mode='candidate'))
        receipt = json.loads(self.report.read_text())
        self.assertEqual(receipt['review_mode'],'candidate')
        self.assertEqual(receipt['policy_version'],g.POLICY_VERSION)
        self.assertEqual(receipt['result']['accepted_limitations'],[LIMITATION])

    def test_receipt_cannot_cross_modes_even_without_limitations(self):
        for mode, other in [('strict','candidate'),('candidate','strict')]:
            with self.subTest(mode=mode):
                self.assertTrue(self.review(review_mode=mode))
                self.assertFalse(g.check(self.repo,self.context,self.report,review_mode=other))

    def test_old_or_wrong_policy_receipt_rejected(self):
        self.assertTrue(self.review())
        original = json.loads(self.report.read_text())
        for key,value in [('version',1),('policy_version','old'),('review_mode',None)]:
            with self.subTest(key=key):
                self.report.write_text(json.dumps(dict(original,**{key:value})))
                self.assertFalse(g.check(self.repo,self.context,self.report))

    def test_candidate_blocking_differences_and_missing_evidence_rejected(self):
        self.candidate_fixture()
        for key in ('findings','uncertainties','evidence_missing'):
            with self.subTest(key=key):
                result = dict(PASS,accepted_limitations=[LIMITATION],**{key:['negation conflict or required evidence missing']})
                self.assertFalse(self.review(review_mode='candidate',result=result))
                self.assertFalse(g.check(self.repo,self.context,self.report,review_mode='candidate'))

    def test_candidate_red_false_listening_confirmed_and_unmarked_conflict_rejected(self):
        for finding in ('hard reading-quality RED','false human listening claim',
                        'publicationState claimed-confirmed','unmarked affirmative/negative disagreement',
                        'source gap only disclosed in private context'):
            with self.subTest(finding=finding):
                self.assertFalse(self.review(review_mode='candidate',result=dict(PASS,findings=[finding])))

    def test_candidate_incomplete_failed_codex_or_missing_schema_rejected(self):
        self.assertFalse(self.review(review_mode='candidate',result=dict(PASS,coverage_complete=False)))
        self.assertFalse(self.review(review_mode='candidate',code=1))
        old = dict(PASS);old.pop('accepted_limitations')
        self.assertFalse(self.review(review_mode='candidate',result=old))

    def test_invalid_limitation_shape_rejected(self):
        for limitations in (None,['source gap'],[{}],[dict(LIMITATION,public_disclosure='')],
                            [dict(LIMITATION,source_gap=7)],[dict(LIMITATION,extra='hidden')]):
            with self.subTest(limitations=limitations):
                self.assertFalse(self.review(review_mode='candidate',result=dict(PASS,accepted_limitations=limitations)))

    def test_candidate_revision_and_context_changes_invalidate(self):
        for target in ('index','head','context'):
            with self.subTest(target=target):
                self.assertTrue(self.review(review_mode='candidate'))
                if target == 'context':
                    self.context.write_text('changed candidate notice evidence')
                else:
                    (self.repo/'new.txt').write_text(target);self.cmd('add','new.txt')
                    if target == 'head':
                        self.cmd('-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
                                 'commit','--only','-qm','new synthetic HEAD','--','new.txt')
                self.assertFalse(g.check(self.repo,self.context,self.report,review_mode='candidate'))

    def test_candidate_change_during_review_invalidates(self):
        self.assertFalse(self.review(review_mode='candidate',after=lambda:self.context.write_text('changed')))

    def test_reviewer_prompt_contains_candidate_policy(self):
        self.assertTrue(self.review(review_mode='candidate'))
        for text in ('REVIEW_MODE=candidate','publicationState','readerNotice','public marks/notes',
                     'claimed-confirmed','reading-quality RED','human listening',
                     'affirmative/negative','Synthetic fixture tests are NOT real audio tests',
                     'evidence_missing','accepted_limitations'):
            self.assertIn(text,self.prompt)

    def test_strict_prompt_requires_scoped_confirmation_provenance(self):
        self.assertTrue(self.review())
        for text in ('confirmer', 'date, corresponding version',
                     'user-confirmed reading/listening scope',
                     'Missing required confirmation evidence blocks',
                     'accepted_limitations MUST be empty'):
            self.assertIn(text, self.prompt)
        self.assertFalse(self.review(result=dict(PASS, evidence_missing=['confirmation provenance'])))
        self.assertFalse(g.check(self.repo, self.context, self.report))

    def test_cli_help_from_unrelated_directory(self):
        result = subprocess.run([sys.executable, str(SCRIPT), '--help'], cwd=self.root,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('--review-mode {strict,candidate}', result.stdout)
        self.assertIn('--check', result.stdout)

    def test_cli_defaults_strict_and_rejects_invalid_mode(self):
        self.assertTrue(self.review())
        command = ['python3',str(SCRIPT),'--repo',str(self.repo),
                   '--context',str(self.context),'--report',str(self.report),'--check']
        self.assertEqual(subprocess.run(command,capture_output=True).returncode,0)
        self.assertEqual(subprocess.run(command+['--review-mode','candidate'],capture_output=True).returncode,2)
        self.assertEqual(subprocess.run(command+['--review-mode','waive'],capture_output=True).returncode,2)
        self.assertTrue(self.review(review_mode='candidate'))
        self.assertEqual(subprocess.run(command+['--review-mode','candidate'],capture_output=True).returncode,0)
        self.assertEqual(subprocess.run(command,capture_output=True).returncode,2)


if __name__=='__main__':unittest.main()
