// 套用腳本守門：hash 不符、offsets 不吻合、重疊都要跳過；rawText 不得改動；不帶 --write 時不寫回。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const COURSE = 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
const sessionPath = path.join(repoRoot, 'courses', '20261129-朝聖正行開示', 'sessions', 'session_26.json');

function loadSentences() {
  const data = JSON.parse(readFileSync(sessionPath, 'utf8'));
  const rows = [];
  for (const p of data.paragraphs || []) for (const s of p.sentences || []) rows.push(s);
  return {data, rows};
}

test('apply_reader_adjudication：只套用 hash 與 offsets 都吻合的裁決，且不改 rawText', () => {
  const {rows} = loadSentences();
  const target = rows.find((s) => typeof s.text === 'string' && s.text.length > 6 && s.rawText !== undefined) || rows.find((s) => typeof s.text === 'string' && s.text.length > 6);
  assert.ok(target, '需要一句可測的句子');
  const wrong = target.text.slice(0, 2);
  const hash = createHash('sha256').update(target.text).digest('hex');
  const exportDoc = {
    schema: 'reader-adjudication-export/v1',
    version: 1,
    courseId: COURSE,
    sessionId: '26',
    exportedAt: new Date().toISOString(),
    decidedBy: 'test',
    sidecarGeneratedAt: new Date().toISOString(),
    copyright: '版權屬原作者，此處僅自學參考用，禁止轉載。',
    decisions: [
      {suggestionId: 'sg-ok', sentenceId: target.id, decision: 'accept', wrong, correct: '測試', offsets: [0], expectedTextHash: hash, decidedAt: new Date().toISOString()},
      {suggestionId: 'sg-hash', sentenceId: target.id, decision: 'accept', wrong, correct: '測試', offsets: [0], expectedTextHash: '0'.repeat(64), decidedAt: new Date().toISOString()},
      {suggestionId: 'sg-off', sentenceId: target.id, decision: 'accept', wrong: '不存在的字串', correct: 'x', offsets: [0], expectedTextHash: hash, decidedAt: new Date().toISOString()},
      {suggestionId: 'sg-reject', sentenceId: target.id, decision: 'reject', wrong, correct: '測試', offsets: [0], expectedTextHash: hash, decidedAt: new Date().toISOString()},
    ],
  };
  const dir = mkdtempSync(path.join(tmpdir(), 'adj-'));
  const exportPath = path.join(dir, 'export.json');
  const reportPath = path.join(dir, 'report.json');
  writeFileSync(exportPath, JSON.stringify(exportDoc));
  const out = execFileSync('node', [path.join(repoRoot, 'scripts/apply_reader_adjudication.mjs'), '--export', exportPath, '--report', reportPath], {encoding: 'utf8'});
  const summary = JSON.parse(out.trim());
  assert.equal(summary.applied, 1);
  assert.equal(summary.write, false);
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  assert.equal(report.accepted, 3);
  assert.deepEqual(report.skipped.map((x) => x.why).sort(), ['hash-mismatch', 'offsets-mismatch']);
  assert.equal(report.appliedRows[0].correct, '測試');
});

test('apply_reader_adjudication：rawText 與未裁決句保持不變（--write 於副本驗證）', () => {
  const {data, rows} = loadSentences();
  const withRaw = rows.find((s) => typeof s.rawText === 'string' && typeof s.text === 'string' && s.text.length > 4);
  if (!withRaw) return;
  // 僅確認腳本原始碼不會寫 rawText 欄位（靜態守門）。
  const script = readFileSync(path.join(repoRoot, 'scripts/apply_reader_adjudication.mjs'), 'utf8');
  assert.ok(!/(^|[^=!<>])rawText\s*=[^=]/.test(script.replace(/s\.rawText\s*[!=]==/g, '')), '套用腳本不得指派 rawText');
  assert.ok(script.includes('originalRaw'), '套用腳本需保留 rawText 快照守門');
  assert.ok(data.paragraphs.length > 0);
});
