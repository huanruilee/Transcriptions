import json
from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch

runner = Path(__file__).resolve().parents[2] / 'scripts/transcription-checks.py'


class Checks(unittest.TestCase):
    def setUp(self):
        self.tools = runpy.run_path(str(runner))
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        self.git('init', '-q')
        self.source = self.repo / 'courses/c/sessions/session_01.json'
        self.source.parent.mkdir(parents=True)
        self.source.write_text('{}')
        self.git('add', '.')
        self.git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'base')
        self.base = self.git('rev-parse', 'HEAD')
        self.contract = self.root / 'plan.json'
        self.out = self.root / 'results'
        self.tools['release']['plan'](self.repo, 'courses/c', 'sessions/session_01.json',
                                      'candidate', 'test', self.contract)
        self.stage('{"text":"sample"}')
        self.calls = []

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.repo).decode().strip()

    def stage(self, text):
        self.source.write_text(text)
        self.git('add', '.')

    def check(self, resume=False, fail=None, mutate=False):
        def execute(argv, **kwargs):
            self.calls.append(argv)
            if argv[-1] == 'build:v2':
                build = Path(kwargs['cwd'])
                self.assertNotEqual(build, self.repo)
                self.assertEqual((build / self.source.relative_to(self.repo)).read_bytes(), self.source.read_bytes())
                (build / 'correction-dates.html').write_text('generated')
            kwargs['stdout'].write(b'test fixture\n')
            if mutate:
                self.source.write_text('dirty')
            return subprocess.CompletedProcess(argv, int(fail in argv if fail else False))
        self.tools['run_checks'](self.repo, self.contract, self.base, self.out, resume, execute)

    def test_resume_keeps_successful_steps_and_retries_failure_then_noops(self):
        with self.assertRaisesRegex(ValueError, 'summaries'):
            self.check(fail='summaries:audit')
        self.assertFalse((self.out / 'tests.json').exists())
        self.assertEqual(self.calls[0][-5:], ['--base', self.base, '--head', 'INDEX', '--strict-sessions'])
        self.assertNotIn(['npm', 'test'], self.calls)
        self.check(True)
        self.assertEqual(len(self.calls), 10)
        self.assertEqual(self.calls.count(['npm', 'run', 'build:v2']), 1)
        self.assertEqual(self.calls.count(['npm', 'run', 'summaries:audit']), 2)
        r = self.tools['release']
        state, _ = r['gate'].state(self.repo)
        self.assertEqual(len(r['test_evidence'](self.out / 'tests.json', state)), 8)
        self.check(True)
        self.assertEqual(len(self.calls), 10)
        log = json.loads((self.out / 'tests.json').read_text())['tests'][0]['log']
        (self.out / log).write_text('changed')
        with self.assertRaisesRegex(ValueError, 'changed test log'):
            r['test_evidence'](self.out / 'tests.json', state)
        with self.assertRaises(ValueError):
            self.check(True)

    def test_changed_tree_and_contract_cannot_resume(self):
        with self.assertRaises(ValueError):
            self.check(fail='summaries:audit')
        n = len(self.calls)
        self.stage('{}\n')
        with self.assertRaises(ValueError):
            self.check(True)
        self.stage('{"text":"sample"}')
        self.tools['release']['plan'](self.repo, 'courses/c', 'sessions/session_01.json',
                                      'strict', 'test', self.root / 'strict.json')
        self.contract = self.root / 'strict.json'
        with self.assertRaises(ValueError):
            self.check(True)
        self.assertEqual(len(self.calls), n)

    def test_dirty_during_execution_stops_before_next_step(self):
        with self.assertRaises(ValueError):
            self.check(mutate=True)
        self.assertEqual(len(self.calls), 1)
        self.assertFalse((self.out / 'tests.json').exists())

    def test_old_git_stops_before_first_check(self):
        gate = self.tools['release']['gate']
        real = gate.git

        def old_git(repo, *args):
            if args[0].startswith('--attr-source='):
                raise subprocess.CalledProcessError(129, 'git')
            return real(repo, *args)

        with patch.object(gate, 'git', old_git), self.assertRaisesRegex(ValueError, 'attr-source'):
            self.check()
        self.assertEqual(self.calls, [])
        self.assertFalse(self.out.exists())

    def test_out_of_scope_does_not_execute(self):
        (self.repo / 'unrelated').write_text('outside scope')
        self.git('add', '.')
        with self.assertRaises(ValueError):
            self.check()
        self.assertEqual(self.calls, [])


class ReadingQualityPolicy(unittest.TestCase):
    def setUp(self):
        self.policy = runpy.run_path(str(runner))['reading_quality_policy']

    def report(self, **values):
        return {'errors': [], 'sourceTexts': [], 'sessions': [
            {'file': f'session_{key}.json', 'ok': value} for key, value in values.items()]}

    def test_touched_fail_blocks(self):
        result = self.policy(self.report(old=False), self.report(old=False), ['session_old.json'])
        self.assertFalse(result['ok'])
        self.assertEqual(result['blocking'], ['touched session must PASS: session_old.json'])

    def test_pass_to_fail_blocks(self):
        result = self.policy(self.report(old=True), self.report(old=False), [])
        self.assertFalse(result['ok'])
        self.assertIn('PASS to FAIL: session_old.json', result['blocking'])

    def test_untouched_legacy_is_disclosed(self):
        result = self.policy(self.report(old=False, target=True), self.report(old=False, target=True), ['session_target.json'])
        self.assertTrue(result['ok'])
        self.assertEqual(result['legacyDebt'], ['session_old.json'])

    def test_missing_session_and_source_failure_block(self):
        with self.assertRaises(ValueError):
            self.policy(self.report(old=True), self.report(), [])
        bad = self.report(old=True)
        bad['sourceTexts'] = [{'file': 'bad.txt', 'ok': False}]
        self.assertFalse(self.policy(self.report(old=True), bad, [])['ok'])


class ReadingQualitySnapshots(Checks):
    def test_real_snapshot_audits_ignore_unstaged_content_and_disclose_legacy(self):
        audit = self.repo / 'scripts/audit_reading_quality.mjs'
        audit.parent.mkdir()
        audit.write_text("""import fs from 'node:fs';
import path from 'node:path';
const dir = process.argv[2];
const sessions = fs.readdirSync(path.join(dir, 'sessions')).sort().map(file => ({file,
 ok: JSON.parse(fs.readFileSync(path.join(dir, 'sessions', file))).pass === true}));
const report = {ok:sessions.every(s => s.ok),errors:[],sourceTexts:[],sessions};
console.log(JSON.stringify(report)); process.exit(report.ok ? 0 : 1);
""")
        self.source.write_text('{"pass":true}')
        legacy = self.source.with_name('session_02.json')
        legacy.write_text('{"pass":false}')
        self.git('add', '.')
        self.git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'auditor')
        self.base = self.git('rev-parse', 'HEAD')
        self.stage('{"pass":true,"changed":true}')
        self.source.write_text('{"pass":false}')  # Never audit unstaged bytes.
        index_before = self.git('write-tree')
        result = self.tools['reading_quality'](self.repo, 'courses/c', self.base)
        self.assertEqual(self.git('write-tree'), index_before)
        self.assertTrue(result['ok'])
        self.assertEqual(result['legacyDebt'], ['session_02.json'])
        self.assertEqual(result['touchedSessions'], ['session_01.json'])
        self.assertEqual(result['audits']['staged']['exit_code'], 1)
        self.git('add', '.')
        self.assertFalse(self.tools['reading_quality'](self.repo, 'courses/c', self.base)['ok'])

    def test_audit_process_error_does_not_become_legacy(self):
        def execute(argv, **kwargs):
            return subprocess.CompletedProcess(argv, 2, b'', b'broken auditor')
        with self.assertRaisesRegex(ValueError, 'auditor failed'):
            self.tools['reading_quality'](self.repo, 'courses/c', self.base, execute)

    def test_first_session_has_empty_git_baseline(self):
        self.git('reset', '--hard', self.base)
        self.git('rm', str(self.source.relative_to(self.repo)))
        self.git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'no course sessions')
        self.base = self.git('rev-parse', 'HEAD')
        self.source.parent.mkdir(parents=True, exist_ok=True)
        self.source.write_text('{"pass":true}')
        self.git('add', '.')
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        (scripts / 'audit_reading_quality.mjs').write_text("""import fs from 'node:fs'; import path from 'node:path';
const dir=process.argv[2]; const sessions=fs.existsSync(path.join(dir,'sessions')) ? fs.readdirSync(path.join(dir,'sessions')).map(file=>({file,ok:true})) : [];
const errors=sessions.length ? [] : [{code:'NO_SESSIONS_FOUND',message:'No sessions'}];
const sourceTexts=fs.existsSync(path.join(dir,'source_text')) ? fs.readdirSync(path.join(dir,'source_text')).map(file=>({file,ok:fs.readFileSync(path.join(dir,'source_text',file),'utf8')!=='bad'})) : [];
const report={ok:!errors.length && sourceTexts.every(s=>s.ok),courseDir:dir,errors,sourceTexts,sessions}; console.log(JSON.stringify(report)); process.exit(report.ok?0:1);
""")
        self.git('add', '.')
        result = self.tools['reading_quality'](self.repo, 'courses/c', self.base)
        self.assertTrue(result['ok'])
        self.assertTrue(result['audits']['base']['empty_session_inventory'])
        self.assertEqual(result['audits']['base']['report']['errors'][0]['code'], 'NO_SESSIONS_FOUND')

        # A Step-0 metadata-only base is also valid; source checks still run.
        self.source.unlink()
        (self.repo / 'courses/c/course.json').write_text('{}')
        source = self.repo / 'courses/c/source_text/reference.txt'
        source.parent.mkdir()
        source.write_text('valid')
        self.git('add', '-A')
        self.git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'grounding before first session')
        self.base = self.git('rev-parse', 'HEAD')
        self.source.write_text('{"pass":true}')
        self.git('add', '.')
        self.assertTrue(self.tools['reading_quality'](self.repo, 'courses/c', self.base)['ok'])
        source.write_text('bad')
        self.git('add', '.')
        result = self.tools['reading_quality'](self.repo, 'courses/c', self.base)
        self.assertFalse(result['ok'])
        self.assertIn('source text must PASS: reference.txt', result['blocking'])

    def test_parallel_jobs_2_produces_identical_valid_manifest(self):
        calls = []

        def execute(argv, cwd, env, stdout, stderr):
            calls.append(argv)
            stdout.write(b"ok\n")
            return type("R", (), {"returncode": 0})()

        self.tools["run_checks"](self.repo, self.contract, self.base, self.out, False, execute, jobs=2)
        manifest = json.loads((self.out / "tests.json").read_text(encoding="utf-8"))
        names = [t["name"] for t in manifest["tests"]]
        self.assertEqual(len(calls), 9)
        self.assertEqual(names, ["reading-quality", "strict", "summaries", "npm-test", "v2", "golden", "build", "human-review-package"])
