import {spawnSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

// session_07（龍洞）重建回歸（PR #654）：切點優先序、缺 OpenCC fail-closed、heading 持久化；本輪新增校字錨定／待核與工作樹路由兩項。
const result = spawnSync('python3', ['-m', 'unittest', 'discover', '-s', 'tests/python', '-p', 'test_session07*.py'], {encoding: 'utf8'});

test('session_07 build regressions pass', () => {
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /Ran 9 tests/);
});
