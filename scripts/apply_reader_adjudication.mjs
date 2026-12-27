#!/usr/bin/env node
// 套用 reader 裁決匯出 JSON 到 session 檔（機械套用，需先人工開 PR 審閱）。
// 安全規則：rawText 唯讀；hash 不符即中止；offsets 與 wrong 必須吻合；只寫 text 欄位；輸出報告。
// 用法：node scripts/apply_reader_adjudication.mjs --export <file.json> [--course <id>] [--write] [--report <file>]
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true] : null).filter(Boolean));
if (!args.export) {
  console.error('需要 --export <file.json>');
  process.exit(2);
}
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const exp = JSON.parse(await readFile(args.export, 'utf8'));
if (exp.schema !== 'reader-adjudication-export/v1' || exp.version !== 1) {
  console.error('不是 reader-adjudication-export/v1');
  process.exit(2);
}
const courseId = args.course || exp.courseId;
const catalog = JSON.parse(await readFile(path.join(repoRoot, 'courses', 'catalog.json'), 'utf8'));
const catalogEntry = (catalog.courses || []).find((c) => c.id === courseId);
if (!catalogEntry?.path) {
  console.error(`找不到課程 ${courseId}`);
  process.exit(2);
}
const sessionPath = path.join(repoRoot, catalogEntry.path, 'sessions', `session_${exp.sessionId}.json`);
const session = JSON.parse(await readFile(sessionPath, 'utf8'));
const sentences = [];
for (const p of session.paragraphs || []) for (const s of p.sentences || []) sentences.push(s);
const byId = new Map(sentences.map((s) => [s.id, s]));
const originalRaw = new Map(sentences.map((s) => [s.id, s.rawText]));

const accepted = (exp.decisions || []).filter((d) => d.decision === 'accept');
const report = {courseId, sessionId: exp.sessionId, accepted: accepted.length, applied: 0, skipped: [], appliedRows: []};
const edits = [];
for (const d of accepted) {
  const s = byId.get(d.sentenceId);
  if (!s) { report.skipped.push({id: d.suggestionId, why: 'sentence-not-found'}); continue; }
  if (typeof s.rawText === 'string' && s.rawText !== originalRaw.get(s.id)) { report.skipped.push({id: d.suggestionId, why: 'rawText-guard'}); continue; }
  const hash = createHash('sha256').update(s.text).digest('hex');
  if (hash !== d.expectedTextHash) { report.skipped.push({id: d.suggestionId, why: 'hash-mismatch'}); continue; }
  const offsets = Array.isArray(d.offsets) ? d.offsets : [];
  if (!offsets.length || !offsets.every((o) => s.text.slice(o, o + d.wrong.length) === d.wrong)) {
    report.skipped.push({id: d.suggestionId, why: 'offsets-mismatch'});
    continue;
  }
  edits.push({sentence: s, d, offsets});
}

// 同句多筆：由後往前套用，避免 offset 位移；重疊則跳過。
const bySentence = new Map();
for (const e of edits) {
  const list = bySentence.get(e.sentence.id) || [];
  list.push(e);
  bySentence.set(e.sentence.id, list);
}
for (const [sentenceId, list] of bySentence) {
  const s = byId.get(sentenceId);
  let text = s.text;
  const sorted = [...list].sort((a, b) => b.offsets[0] - a.offsets[0]);
  let lastStart = Infinity;
  for (const e of sorted) {
    if (e.offsets[0] + e.d.wrong.length > lastStart) {
      report.skipped.push({id: e.d.suggestionId, why: 'overlap'});
      continue;
    }
    const o = e.offsets[0];
    text = text.slice(0, o) + e.d.correct + text.slice(o + e.d.wrong.length);
    lastStart = o;
    report.applied += 1;
    report.appliedRows.push({sentenceId, suggestionId: e.d.suggestionId, wrong: e.d.wrong, correct: e.d.correct, offset: o});
  }
  s.text = text;
}

const reportPath = args.report || path.join(repoRoot, `adjudication-apply-report-${courseId}-session_${exp.sessionId}.json`);
if (args.write) {
  await writeFile(sessionPath, `${JSON.stringify(session, null, 2)}\n`);
}
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({applied: report.applied, skipped: report.skipped.length, write: Boolean(args.write), reportPath}));
