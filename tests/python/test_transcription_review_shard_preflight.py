"""Synthetic CLI/Git regressions; no transcript data or provider calls."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts/transcription-review-shard-preflight.py'
DIFF_ARGS = ('diff', '--cached', '--binary', '--no-ext-diff', '--no-textconv', '--full-index')


class ShardPreflightTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        self.bundle = self.root / 'bundle'
        self.env = dict(os.environ, GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull,
                        GIT_NO_REPLACE_OBJECTS='1', LC_ALL='C')
        self.git('init', '-q')
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('commit', '-qm', 'base', '--allow-empty')

    def git(self, *args):
        return subprocess.check_output(['git', '-C', self.repo, *args], env=self.env)

    def stage(self, path, data):
        (self.repo / path).write_bytes(data)
        self.git('add', '--', path)

    def cli(self, command, *args, cap=None, bundle=None, expected=0):
        argv = [sys.executable, SCRIPT, command, '--repo', self.repo,
                '--bundle', bundle if bundle is not None else self.bundle, *args]
        if cap is not None:
            argv += ['--max-shard-bytes', str(cap)]
        run = subprocess.run(argv, env=self.env, capture_output=True, text=True, timeout=15)
        self.assertEqual(run.returncode, expected, run.stdout + run.stderr)
        if expected:
            self.assertIn('BLOCKED:', run.stderr)
            self.assertEqual(run.stdout, '')
        return run

    def manifest(self):
        return json.loads((self.bundle / 'manifest.json').read_bytes())

    def write_manifest(self, value):
        (self.bundle / 'manifest.json').write_bytes(
            (json.dumps(value, indent=2, sort_keys=True) + '\n').encode('ascii'))

    def test_plan_and_verify_refuse_changed_diff_even_when_pins_match(self):
        self.stage('fixture.txt', b'synthetic fixture\n')
        namespace = runpy.run_path(str(SCRIPT))
        plan, verify = namespace['plan'], namespace['verify']
        pins = namespace['pins'](self.repo)
        diff = namespace['staged_diff'](self.repo)
        manifest, canonical = namespace['describe'](pins, diff, 256000)
        with patch.dict(plan.__globals__, {'staged_diff': lambda repo: diff + b'changed\n'}):
            with self.assertRaisesRegex(ValueError, 'full staged diff changed'):
                plan(self.repo, self.bundle, diff, manifest, canonical)
        self.assertFalse(self.bundle.exists())
        self.cli('plan')
        with patch.dict(verify.__globals__, {'staged_diff': lambda repo: diff + b'changed\n'}):
            with self.assertRaisesRegex(ValueError, 'full staged diff changed'):
                verify(self.repo, self.bundle, diff, manifest, canonical)
        self.assertEqual(namespace['pins'](self.repo), pins)

    def test_large_raw_diff_roundtrips_and_is_deterministic(self):
        # Include non-UTF8 names/content, CRLF, Git binary patch and no final LF.
        marker = b'SYNTHETIC_PAYLOAD_ONLY'
        # macOS cannot create this filename. Exercise the same raw bytes in the Git index.
        path = b'\xff odd\nname'
        data = (marker + '漢字'.encode() + b'\xff\r\n') * 10000 + b'tail'
        blob = subprocess.check_output(['git', '-C', self.repo, 'hash-object', '-w', '--stdin'],
                                       input=data, env=self.env).strip()
        subprocess.run(['git', '-C', self.repo, 'update-index', '-z', '--index-info'],
                       input=b'100644 ' + blob + b'\t' + path + b'\0', env=self.env, check=True)
        self.assertEqual(self.git('ls-files', '-z'), path + b'\0')
        self.stage('binary.dat', bytes(range(256)))
        full = self.git(*DIFF_ARGS)
        self.assertGreater(len(full), 256000)
        self.assertIn(b'GIT binary patch\n', full)
        self.cli('plan')
        m = self.manifest()
        self.assertEqual(m['head'], self.git('rev-parse', 'HEAD').strip().decode('ascii'))
        self.assertEqual(m['tree'], self.git('write-tree').strip().decode('ascii'))
        self.assertEqual(m['diff_sha256'], hashlib.sha256(full).hexdigest())
        self.assertEqual(m['diff_bytes'], len(full))
        self.assertGreater(len(m['shards']), 1)
        self.assertNotIn(marker, (self.bundle / 'manifest.json').read_bytes())
        self.assertNotIn(b'odd', (self.bundle / 'manifest.json').read_bytes())
        self.assertEqual(self.bundle.stat().st_mode & 0o777, 0o700)
        reassembled = bytearray()
        for i, shard in enumerate(m['shards']):
            path = self.bundle / shard['file']
            raw = path.read_bytes()
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertLessEqual(len(raw), 256000)
            self.assertEqual(shard['offset'], len(reassembled))
            self.assertEqual(shard['bytes'], len(raw))
            self.assertEqual(shard['sha256'], hashlib.sha256(raw).hexdigest())
            if i < len(m['shards']) - 1:
                self.assertTrue(raw.endswith(b'\n'))
            reassembled.extend(raw)
        self.assertEqual(reassembled, full)
        self.cli('verify')
        second = self.root / 'second'
        self.cli('plan', bundle=second)
        self.assertEqual((second / 'manifest.json').read_bytes(), (self.bundle / 'manifest.json').read_bytes())

    def test_cap_is_inclusive_and_an_oversize_line_is_cut_without_losing_bytes(self):
        self.stage('fixture.txt', b'x' * 198 + b'\n')
        # A single diff line longer than the cap is cut inside the line at a
        # code point boundary: every shard is still an exact, contiguous byte
        # range of the original diff and nothing is truncated or repeated.
        self.cli('plan', cap=199)
        full = self.git(*DIFF_ARGS)
        manifest = self.manifest()
        rebuilt = bytearray()
        for shard in manifest['shards']:
            raw = (self.bundle / shard['file']).read_bytes()
            self.assertLessEqual(len(raw), 199)
            self.assertEqual(shard['offset'], len(rebuilt))
            self.assertEqual(shard['bytes'], len(raw))
            self.assertEqual(shard['sha256'], hashlib.sha256(raw).hexdigest())
            self.assertEqual(shard['starts_line'], shard['offset'] == 0 or full[shard['offset'] - 1] == 0x0A)
            self.assertEqual(shard['ends_line'], raw.endswith(b'\n') or shard['offset'] + len(raw) == len(full))
            rebuilt.extend(raw)
        self.assertEqual(bytes(rebuilt), full)
        self.assertGreater(len(manifest['shards']), 2)
        self.assertTrue(any(not s['ends_line'] for s in manifest['shards']))
        self.cli('verify', cap=199)
        self.cli('verify', expected=2)  # verifier requires the independently supplied cap
        for cap in (0, -1, 256001):
            self.cli('plan', cap=cap, expected=2, bundle=self.root / f'never-{cap}')

    def test_multibyte_line_is_cut_only_at_code_point_boundaries(self):
        self.stage('fixture.txt', '漢字'.encode() * 100)
        self.cli('plan', cap=100)  # 100 is not a multiple of 3: cuts land mid-character
        full = self.git(*DIFF_ARGS)
        manifest = self.manifest()
        rebuilt = bytearray()
        for shard in manifest['shards']:
            raw = (self.bundle / shard['file']).read_bytes()
            raw.decode('utf-8')  # no shard holds half a code point
            self.assertLessEqual(len(raw), 100)
            rebuilt.extend(raw)
        self.assertEqual(bytes(rebuilt), full)
        self.assertTrue(any(not s['starts_line'] for s in manifest['shards']))
        self.cli('verify', cap=100)
        # A cap that cannot hold one three-byte code point fails closed instead
        # of looping or emitting invalid text.
        self.cli('plan', cap=2, expected=2, bundle=self.root / 'tiny')
        self.assertFalse((self.root / 'tiny').exists())

    def test_manifest_tampering_and_coverage_fail_closed(self):
        self.stage('fixture.txt', b'a synthetic line\n' * 80)
        self.cli('plan', cap=200)
        manifest = self.bundle / 'manifest.json'
        intact = manifest.read_bytes()
        for field, value in (('head', '0' * 40), ('tree', '0' * 40),
                             ('diff_sha256', '0' * 64), ('diff_bytes', -1)):
            with self.subTest(field=field):
                m = json.loads(intact)
                m[field] = value
                self.write_manifest(m)
                self.cli('verify', cap=200, expected=2)
        for change in (
            lambda s: s.pop(), lambda s: s.reverse(), lambda s: s.append(s[0]),
            lambda s: s[1].update(offset=s[1]['offset'] + 1),
            lambda s: s[1].update(offset=s[1]['offset'] - 1),
            lambda s: s[0].update(sha256='0' * 64),
            lambda s: s[0].update(file='../outside'),
        ):
            m = json.loads(intact)
            change(m['shards'])
            self.write_manifest(m)
            self.cli('verify', cap=200, expected=2)
        manifest.write_bytes(intact.replace(b'"version": 1', b'"version": 1, "version": 1'))
        self.cli('verify', cap=200, expected=2)
        manifest.write_bytes(intact)
        self.cli('verify', cap=200)

    def test_payload_tampering_missing_extras_symlinks_and_fifo(self):
        self.stage('fixture.txt', b'a synthetic line\n' * 80)
        self.cli('plan', cap=200)
        first, second = [self.bundle / x['file'] for x in self.manifest()['shards'][:2]]
        raw, next_raw = first.read_bytes(), second.read_bytes()
        first.write_bytes(bytes([raw[0] ^ 1]) + raw[1:])
        self.cli('verify', cap=200, expected=2)
        first.write_bytes(next_raw)
        second.write_bytes(raw)
        self.cli('verify', cap=200, expected=2)
        second.write_bytes(next_raw)
        first.unlink()
        self.cli('verify', cap=200, expected=2)
        outside = self.root / 'outside'
        outside.write_bytes(raw)
        first.symlink_to(outside)
        self.cli('verify', cap=200, expected=2)
        first.unlink()
        os.mkfifo(first)
        self.cli('verify', cap=200, expected=2)
        first.unlink()
        first.write_bytes(raw)
        extra = self.bundle / 'extra'
        extra.touch()
        self.cli('verify', cap=200, expected=2)
        extra.unlink()
        self.cli('verify', cap=200)

    def test_live_head_and_index_are_pinned_but_unstaged_bytes_are_not_used(self):
        self.stage('fixture.txt', b'staged\n')
        self.cli('plan')
        (self.repo / 'fixture.txt').write_bytes(b'unstaged\n')
        self.cli('verify')
        self.stage('fixture.txt', b'restaged\n')
        self.cli('verify', expected=2)
        self.stage('fixture.txt', b'staged\n')
        self.cli('verify')
        # Commit an identical base tree without consuming the staged fixture.
        commit = self.git('commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'new base').strip()
        self.git('update-ref', 'HEAD', commit)
        self.cli('verify', expected=2)

    def test_git_config_must_not_hide_a_staged_gitlink(self):
        self.stage('fixture.txt', b'fixture\n')
        head = self.git('rev-parse', 'HEAD').strip().decode('ascii')
        self.git('update-index', '--add', '--cacheinfo', f'160000,{head},fixture-link')
        self.cli('plan')
        self.cli('verify')
        self.git('config', 'diff.ignoreSubmodules', 'all')
        suppressed = self.git(*DIFF_ARGS)
        self.assertNotIn(b'fixture-link', suppressed)
        self.assertIn(b'fixture.txt', suppressed)
        self.cli('plan', bundle=self.root / 'hidden', expected=2)
        self.assertFalse((self.root / 'hidden').exists())
        self.cli('verify', expected=2)

    def test_empty_unmerged_and_unsafe_output_path_fail_closed(self):
        self.cli('plan', expected=2)
        self.assertFalse(self.bundle.exists())
        self.stage('fixture.txt', b'fixture\n')
        self.cli('plan', bundle=self.repo / 'bundle', expected=2)
        alias = self.root / 'repo-link'
        alias.symlink_to(self.repo, target_is_directory=True)
        self.cli('plan', bundle=alias / 'bundle', expected=2)
        self.cli('plan', bundle=self.repo / '.git' / 'bundle', expected=2)
        self.cli('plan')
        self.cli('plan', expected=2)  # never overwrite the previous plan
        self.cli('verify')
        oid = self.git('rev-parse', ':fixture.txt').strip().decode('ascii')
        self.git('update-index', '--force-remove', 'fixture.txt')
        subprocess.run(['git', '-C', self.repo, 'update-index', '--index-info'], check=True,
                       env=self.env, input=f'100644 {oid} 1\tfixture.txt\n'.encode())
        self.cli('plan', bundle=self.root / 'unmerged', expected=2)
        self.cli('verify', expected=2)


if __name__ == '__main__':
    unittest.main()
