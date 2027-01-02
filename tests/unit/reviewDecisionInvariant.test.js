// reviewDecisionInvariant: 無狀態不變量（pending-closeout-flow-20270102 共識 R1/R2）。
// 任何改 session_*.json 的 PR 都必須維持：reviewDecision* 欄位與 reviewNeeded 互相一致。
// 這支測試不讀 verdict 檔、不依賴任何生產資料的具體句數 —— 只檢查結構不變量。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.env.REVIEW_DECISION_TEST_ROOT || process.cwd();
const DECISIONS = new Set(['cleared', 'fixed', 'keep_pending']);

function sessionFiles() {
  const out = [];
  const coursesDir = path.join(root, 'courses');
  for (const course of fs.readdirSync(coursesDir)) {
    const sessionsDir = path.join(coursesDir, course, 'sessions');
    if (!fs.existsSync(sessionsDir) || !fs.statSync(sessionsDir).isDirectory()) continue;
    for (const f of fs.readdirSync(sessionsDir)) {
      if (/^session_.*\.json$/.test(f)) out.push(path.join(sessionsDir, f));
    }
  }
  return out;
}

function* sentencesOf(session) {
  for (const para of session.paragraphs || []) {
    for (const s of para.sentences || []) yield s;
  }
}

test('reviewDecision fields are consistent with reviewNeeded across all sessions', () => {
  const files = sessionFiles();
  assert.ok(files.length > 0, 'no session files found under courses/*/sessions');
  const problems = [];
  for (const file of files) {
    const rel = path.relative(root, file);
    const session = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const s of sentencesOf(session)) {
      const dec = s.reviewDecision;
      if (dec === undefined) {
        for (const orphan of ['reviewDecidedAt', 'reviewDecisionRef', 'reviewNoteHistory'])
          if (s[orphan] !== undefined)
            problems.push(`${rel} ${s.id}: orphan ${orphan} without reviewDecision`);
        continue;
      }
      if (!DECISIONS.has(dec)) { problems.push(`${rel} ${s.id}: bad reviewDecision=${dec}`); continue; }
      if (typeof s.reviewDecidedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.reviewDecidedAt))
        problems.push(`${rel} ${s.id}: reviewDecidedAt missing/bad`);
      if (typeof s.reviewDecisionRef !== 'string' || !s.reviewDecisionRef.trim())
        problems.push(`${rel} ${s.id}: reviewDecisionRef missing`);
      else if (/(^\/|^~\/|\/home\/|\/Users\/|:\\|\.gx10\/)/.test(s.reviewDecisionRef))
        problems.push(`${rel} ${s.id}: reviewDecisionRef must be a portable id, got ${s.reviewDecisionRef}`);
      const flag = Boolean(s.reviewNeeded);
      if ((dec === 'cleared' || dec === 'fixed') && flag)
        problems.push(`${rel} ${s.id}: reviewDecision=${dec} but reviewNeeded=true`);
      if (dec === 'keep_pending' && !flag)
        problems.push(`${rel} ${s.id}: reviewDecision=keep_pending but reviewNeeded=false`);
      if (s.reviewNoteHistory !== undefined &&
          !(Array.isArray(s.reviewNoteHistory) && s.reviewNoteHistory.every(x => typeof x === 'string')))
        problems.push(`${rel} ${s.id}: reviewNoteHistory must be a string array`);
    }
  }
  assert.deepEqual(problems.slice(0, 20), [], `${problems.length} invariant violations`);
});
