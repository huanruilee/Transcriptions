import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));

test('portable transcription release tools: synthetic Python regressions (no vendor calls)', () => {
  const result = spawnSync('python3', [
    '-m', 'unittest', 'discover', '-s', 'tests/python',
    '-p', 'test_transcription_*.py', '-v',
  ], {
    cwd: root,
    encoding: 'utf8',
    // macOS process startup across the Git-heavy synthetic suite can exceed 120s.
    // Keep the Linux CI budget unchanged and bound local execution as well.
    timeout: process.platform === 'darwin' ? 360_000 : 120_000,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  if (result.error?.code === 'ETIMEDOUT') {
    const last = result.stderr?.trim().split('\n').at(-1);
    assert.fail(`Python regression suite timed out. Last diagnostic: ${last || 'no output'}`);
  }
  assert.ifError(result.error);
  assert.equal(result.signal, null, `Python interrupted: ${result.signal}`);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran \d+ tests/);
  assert.match(result.stderr, /\nOK\s*$/);
});
