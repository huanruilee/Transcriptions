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
