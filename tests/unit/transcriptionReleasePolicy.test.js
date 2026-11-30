import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = name => readFileSync(path.join(root, name), 'utf8');
const entrances = ['AGENTS.md', 'START_HERE.md', 'PIPELINE.md', 'docs/TRANSCRIPTION_WORKFLOW.md', 'docs/AGENT_COMMANDS.md', 'docs/AGENT_HANDOFF_PLAYBOOK.md'];

for (const name of entrances) {
  test(`${name} routes every agent to the same existing release standard`, () => {
    const text = read(name);
    const matches = [...text.matchAll(/\]\(([^\s)]+RELEASE_ACCEPTANCE\.md|RELEASE_ACCEPTANCE\.md)\)/g)];
    assert.ok(matches.length > 0, 'missing normative release route');
    for (const [, target] of matches) assert.ok(existsSync(path.resolve(root, path.dirname(name), target)), target);
    assert.doesNotMatch(text, /256k context|64k output|禁止開瀏覽器截圖|交由 \*\*AGY 做最後一次獨立 Review/);
  });
}

test('release standard points to portable tracked tools, not a private profile', () => {
  const text = read('docs/RELEASE_ACCEPTANCE.md');
  for (const name of ['scripts/transcription-release-workflow.py', 'scripts/transcription-codex-review.py', 'tests/unit/transcriptionReleaseTools.test.js']) {
    assert.ok(text.includes(name));
    assert.ok(existsSync(path.join(root, name)));
  }
  for (const name of ['scripts/transcription-release-workflow.py', 'scripts/transcription-codex-review.py']) {
    assert.doesNotMatch(read(name), /\/home\/henry|~\/scripts|scripts\/core/);
  }
  assert.match(text, /256000 bytes/);
  assert.match(text, /64000 bytes/);
  assert.match(text, /--all-sentences/);
  assert.match(text, /不證明捕捉來源/);
  assert.match(text, /沒有全域 Git hook/);
});

test('completion and PR evidence distinguish approval, deployment and real reader acceptance', () => {
  const text = read('docs/RELEASE_ACCEPTANCE.md');
  for (const required of ['原生下載', '同一 main SHA', 'exact-head', 'content', 'evidence', 'reader', 'BLOCKED', 'monitor_error', 'candidate', 'strict']) assert.ok(text.includes(required), required);
  const pr = read('.github/PULL_REQUEST_TEMPLATE.md');
  for (const required of ['RELEASE_ACCEPTANCE.md', 'Before merge', 'After merge', 'context SHA256', 'main SHA', 'native TXT', 'NOT_RUN']) assert.ok(pr.includes(required), required);
  assert.match(read('docs/AGENT_COMMANDS.md'), /終審與 `--check` 成功才 commit/);
});

test('existing required CI continues to run release regressions through npm test', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts.test.includes('tests/unit/*.test.js'));
  assert.match(read('.github/workflows/acceptance.yml'), /run: npm test/);
  assert.match(read('tests/unit/transcriptionReleaseTools.test.js'), /unittest/);
});
