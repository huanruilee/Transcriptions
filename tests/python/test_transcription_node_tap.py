"""Formal release evidence tests; all generated TAP content is synthetic."""
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = runpy.run_path(str(ROOT / 'scripts/transcription-release-workflow.py'))
PARSE = WORKFLOW['node_tap_totals']
TOTALS = {'tests': 4, 'suites': 3, 'pass': 3, 'fail': 0, 'cancelled': 0, 'skipped': 1, 'todo': 0}


def row(number, title, kind='test', directive=''):
    return (f'ok {number} - {title}{directive}\n'
            f"  ---\n  duration_ms: 0.125\n  type: '{kind}'\n  ...\n")


def leaf(number, title, kind='test', directive=''):
    return f'# Subtest: {title}\n' + row(number, title, kind, directive)


def nested(text):
    return ''.join('    ' + line for line in text.splitlines(keepends=True))


TAP = (
    'TAP version 13\n# Subtest: parent\n'
    + nested(leaf(1, r'literal \# SKIP') + leaf(2, 'skip child', directive=' # SKIP synthetic') + '1..2\n')
    + row(1, 'parent')
    + '# Subtest: outer suite\n'
    + nested('# Subtest: inner suite\n' + nested(leaf(1, 'grandchild') + '1..1\n')
             + row(1, 'inner suite', 'suite') + '1..1\n')
    + row(2, 'outer suite', 'suite')
    + leaf(3, 'skipped suite', 'suite', ' # SKIP')
    + '1..3\n' + ''.join(f'# {key} {value}\n' for key, value in TOTALS.items())
    + '# duration_ms 42\n'
)


class NodeTapEvidenceTests(unittest.TestCase):
    def test_deep_scopes_skip_and_escaped_hash(self):
        self.assertEqual(PARSE(TAP, 'golden'), TOTALS)
        npm = '\n> fixture@1.0.0 test\n> node --test fixture.cjs\n\n' + TAP + 'EXIT_CODE=0\n'
        self.assertEqual(PARSE(npm.replace('\n', '\r\n'), 'npm-test'), TOTALS)

    def test_rejects_each_missing_or_wrong_scope_plan(self):
        for plan in ('    1..2\n', '        1..1\n', '    1..1\n', '1..3\n'):
            at = TAP.index('\n' + plan) + 1
            for replacement in ('', plan + plan, plan[:plan.index('..') + 2] + '7\n'):
                with self.subTest(plan=plan, replacement=replacement):
                    with self.assertRaisesRegex(ValueError, 'invalid Node TAP'):
                        PARSE(TAP[:at] + replacement + TAP[at + len(plan):], 'golden')

    def test_rejects_contradictory_or_misplaced_controls(self):
        for old, new in (
            (' # SKIP synthetic', ''),  # Summary still claims a skip.
            ('ok 1 - parent', 'ok 1 - parent # SKIP'),  # Summary still claims a pass.
            (' # SKIP synthetic', ' # TODO synthetic'),
            ('ok 1 - grandchild', 'not ok 1 - grandchild'),
            ('ok 2 - skip child', 'ok 1 - skip child'),
            ('ok 2 - skip child', 'ok 2 - other title'),
            ("type: 'suite'", "type: 'test'"),
            ("type: 'suite'\n", ''),
            ('# fail 0', '# fail 1'),
            ('# suites 3\n', '# suites 3\n# suites 3\n'),
            ('    1..2\n', '    1..2\n' + nested(leaf(3, 'post-plan child'))),
            ('1..3\n', '1..3\n' + leaf(4, 'post-plan test')),
            ('1..3\n', '# pass 3\n1..3\n'),
            ('# duration_ms 42\n', ''),
        ):
            with self.subTest(old=old, new=new):
                self.assertIn(old, TAP)
                with self.assertRaisesRegex(ValueError, 'invalid Node TAP'):
                    PARSE(TAP.replace(old, new, 1), 'golden')
        for suffix in (leaf(4, 'post-summary test'), nested(leaf(1, 'stranded nested test')),
                       '1..3\n', 'Bail out!\n', 'EXIT_CODE=1\n', 'EXIT_CODE=0\nEXIT_CODE=0\n'):
            with self.subTest(suffix=suffix), self.assertRaisesRegex(ValueError, 'after final summary'):
                PARSE(TAP + suffix, 'golden')

    def test_does_not_derive_process_exit_from_tap(self):
        path = Path('/synthetic-golden.log')
        bound = dict(path=str(path), sha256='synthetic')
        entry = dict(name='golden', command=['node', '--test', 'tests/acceptance/goldenStandard.test.js'], log=bound)
        contract = dict(course='courses/synthetic', session='sessions/session_01.json')
        validate = WORKFLOW['formal_test_evidence']
        for tail in ('', 'EXIT_CODE=0\n'):
            inputs = {path: (TAP + tail).encode()}
            for extra in ({}, {'exit_code': 1}, {'exit_code': False}, {'exit_code': '0'}):
                with self.subTest(tail=tail, extra=extra), self.assertRaisesRegex(ValueError, 'recorded exit code'):
                    validate({'test_evidence': [entry | extra]}, contract, inputs, None, 4096)
            accepted = validate({'test_evidence': [entry | {'exit_code': 0}]}, contract, inputs, None, 4096)
            self.assertEqual(accepted[0]['totals'], TOTALS)

    @unittest.skipUnless(shutil.which('node'), 'local Node unavailable')
    def test_real_node_reporter_with_synthetic_tests(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'fixture.test.cjs'
            path.write_text(r"""
const { test, describe, it } = require('node:test');
console.log('synthetic diagnostic');
console.log('tests are starting');
console.log('fail is a diagnostic word here');
test('parent', async (t) => {
    await t.test('literal # SKIP', () => {});
    await t.test('skip child', {skip: 'synthetic # reason'}, () => {});
});
describe('outer suite', () => describe('inner suite', () => it('grandchild', () => {})));
describe('skipped suite', {skip: true}, () => it('never runs', () => {}));
""", encoding='utf-8')
            # The GitHub npm gate invokes this suite from a Node test worker.
            # Without clearing its worker marker the nested Node executable emits
            # the parent's binary protocol instead of the requested TAP reporter.
            env = os.environ.copy()
            env.pop('NODE_TEST_CONTEXT', None)
            result = subprocess.run(['node', '--test', '--test-reporter=tap', str(path)],
                                    env=env, capture_output=True, text=True, check=True, timeout=15)
        self.assertEqual(PARSE(result.stdout, 'golden'), TOTALS)


if __name__ == '__main__':
    unittest.main()
