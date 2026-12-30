#!/usr/bin/env node
// 套用 reader 裁決匯出 JSON 到 session 檔（機械套用，需先人工開 PR 審閱）。
// 安全規則：rawText 唯讀；hash 不符即中止；offsets 與 wrong 必須吻合；同句所有命中位置皆套用；
// 重疊（單筆內或跨筆）整筆跳過；寫檔前再次比對 rawText 不變量。只寫 text 欄位；輸出報告。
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

// 每筆裁決展開為所有 offsets 的 span；任一段不吻合或重疊則整筆跳過。
const bySentence = new Map();
for (const d of accepted) {
  const s = byId.get(d.sentenceId);
  if (!s) { report.skipped.push({id: d.suggestionId, why: 'sentence-not-found'}); continue; }
  if (typeof s.rawText === 'string' && s.rawText !== originalRaw.get(s.id)) { report.skipped.push({id: d.suggestionId, why: 'rawText-guard'}); continue; }
  const hash = createHash('sha256').update(s.text).digest('hex');
  if (hash !== d.expectedTextHash) { report.skipped.push({id: d.suggestionId, why: 'hash-mismatch'}); continue; }
  const offsets = Array.isArray(d.offsets) ? d.offsets : [];
  if (!offsets.length || typeof d.wrong !== 'string' || !d.wrong || typeof d.correct !== 'string' || d.wrong === d.correct) {
    report.skipped.push({id: d.suggestionId, why: 'offsets-mismatch'});
    continue;
  }
  if (!offsets.every((o) => Number.isInteger(o) && o >= 0 && s.text.slice(o, o + d.wrong.length) === d.wrong)) {
    report.skipped.push({id: d.suggestionId, why: 'offsets-mismatch'});
    continue;
  }
  const spans = offsets.map((o) => ({start: o, end: o + d.wrong.length}));
  const list = bySentence.get(s.id) || [];
  list.push({sentence: s, d, spans});
  bySentence.set(s.id, list);
}

for (const [sentenceId, entries] of bySentence) {
  // 同句所有 span 重疊檢查（含同筆內多 offset 與跨筆）
  const all = [];
  for (const e of entries) for (const span of e.spans) all.push({...span, id: e.d.suggestionId});
  const overlapped = new Set();
  const sortedSpans = [...all].sort((a, b) => a.start - b.start || a.end - b.end);
  let maxEnd = -1;
  let maxEndId = '';
  for (const span of sortedSpans) {
    if (span.start < maxEnd) {
      overlapped.add(span.id);
      overlapped.add(maxEndId);
    } else if (span.end > maxEnd) {
      maxEnd = span.end;
      maxEndId = span.id;
    }
  }
  const s = byId.get(sentenceId);
  let text = s.text;
  const acceptedEntries = entries.filter((e) => {
    if (overlapped.has(e.d.suggestionId)) {
      report.skipped.push({id: e.d.suggestionId, why: 'overlap'});
      return false;
    }
    return true;
  });
  // 由後往前套用所有 offset
  const edits = [];
  for (const e of acceptedEntries) for (const span of e.spans) edits.push({...span, e});
  edits.sort((a, b) => b.start - a.start);
  for (const edit of edits) {
    text = text.slice(0, edit.start) + edit.e.d.correct + text.slice(edit.end);
    report.applied += 1;
    report.appliedRows.push({
      sentenceId,
      suggestionId: edit.e.d.suggestionId,
      wrong: edit.e.d.wrong,
      correct: edit.e.d.correct,
      offset: edit.start,
    });
  }
  s.text = text;
}

// 寫檔前 rawText 不變量（比照 apply_transcript_decisions 的寫前檢查）
for (const s of sentences) {
  if (s.rawText !== originalRaw.get(s.id)) {
    console.error(`rawText 不變量失敗：${s.id}`);
    process.exit(4);
  }
}

const reportPath = args.report || path.join(repoRoot, `adjudication-apply-report-${courseId}-session_${exp.sessionId}.json`);
if (args.write) {
  await writeFile(sessionPath, `${JSON.stringify(session, null, 2)}\n`);
}
await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({applied: report.applied, skipped: report.skipped.length, write: Boolean(args.write), reportPath}));
