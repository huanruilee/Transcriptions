#!/usr/bin/env node
// 2026-12-11 一致性修正（t_3a9f7671）：
//   P1  s01 正文 5 處存疑括號外移至 sentences[].uncertainty（只移括號，不動其他文字／rawText／時間／句數）
//   P2  s01／s02 qualityReview.reviewPage
//   P3  s08 session title 補前綴（與 course.json 一致）
// 一併更新 lastUpdated、course.json.lastCorrectionDate，並以 repo 官方函式重算 contentOverview.sourceDigest。
//
// 用法（在 repo 根目錄，兩個 mode 分屬兩個 commit）：
//   node reviews/evidence/20261129-朝聖正行開示/session_01_02_build/apply_consistency_20261211.mjs a
//   node scripts/course_correction_dates.mjs            # commit A：官方產生器重生成日期表
//   node reviews/evidence/20261129-朝聖正行開示/session_01_02_build/apply_consistency_20261211.mjs b
//   node scripts/course_correction_dates.mjs            # commit B：s08 日期同步
//
// 可重現性：同一 mode 跑第二次，輸出逐字相同（lastUpdated 為本輪固定戳記，非執行時鐘）。
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {computeSourceDigest} from '../../../../scripts/content_overview_pipeline.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const COURSE = path.join(ROOT, 'courses/20261129-朝聖正行開示');
const STAMP = '2026-12-11 10:40'; // 本輪修正時間戳（Asia/Taipei）
const STAMP_DATE = '2026-12-11';
// mode a = P1＋P2（s01／s02、公開頁、校注與日期表）；mode b = P3（s08 title 一行）。
// 兩個 mode 必須分開 commit：session_08.json 是 251,304 B 單行檔，任何改動都產生約 500 KB diff，
// 超過單包 256000 B 送審上限，故 P3 不與 P1／P2 同批。
const MODE = String(process.argv[2] || '').toLowerCase();
if (MODE !== 'a' && MODE !== 'b') throw new Error('usage: node apply_consistency_20261211.mjs <a|b>');

const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const writePretty = (p, d) => fs.writeFileSync(p, `${JSON.stringify(d, null, 2)}\n`, 'utf8');
const writeMinified = (p, d) => fs.writeFileSync(p, JSON.stringify(d), 'utf8');

// P1：句 id → 要移除的括號標記、要寫入的 uncertainty、reviewNote 的措辭替換
const MARKERS = [
  {
    id: 'seg-0028',
    marker: '（肯否原音待核）',
    uncertainty:
      '肯否原音待核：Whisper 兩軌「能用／沒用」分歧；新增 native Gemini 3.6-flash（requested: gemini-3.5-flash）／3.5-transcribe 直接音訊均作「沒用」，但非人工聽核。本句正文不內嵌存疑標記，原因記於本欄。',
    noteFrom: '但非人工聽核，候選正文保留肯否待核標記；原 rawText 不改。',
    noteTo: '但非人工聽核，候選正文不內嵌存疑標記（原因見本句 uncertainty）；原 rawText 不改。',
  },
  {
    id: 'seg-0030',
    marker: '（中間語句聽不清）',
    uncertainty:
      '中間語句聽不清：既有 Whisper 對中間詞辨識互異，native transcribe 此片段未輸出可辨文字；不把「修苦流」當已確認名相，該不確定詞組未補字，原因記於本欄，非人工聽核。',
    noteFrom: '整個不確定詞組改可見標記，保留 rawText，非人工聽核。',
    noteTo: '整個不確定詞組未補字（原因見本句 uncertainty，原以正文括號標記），保留 rawText，非人工聽核。',
  },
  {
    id: 'seg-0146',
    marker: '（前綴聽不清）',
    uncertainty:
      '前綴聽不清：native transcribe 作「而不要老師都是聽我講」，配合「耳朵長繭」語境校為「老是聽我講」；該前綴未代補，原因記於本欄，非人工聽核。',
    noteFrom: null,
    noteTo: null,
  },
  {
    id: 'seg-0147',
    marker: '（「一半／一部分」原音待核）',
    uncertainty:
      '「一半／一部分」原音待核：責任比例原 ASR 作「一半」、native 作「一部分」，正文作「一半」，另一讀法與待核原因記於本欄，非人工聽核。',
    noteFrom: '責任比例原ASR作一半、native作一部分，正文並列待核；非人工聽核。',
    noteTo: '責任比例原ASR作一半、native作一部分，正文作一半，另一讀法與待核原因見本句 uncertainty；非人工聽核。',
  },
  {
    id: 'seg-0184',
    marker: '（開頭用字待核）',
    uncertainty:
      '開頭用字待核：Whisper「今天／經理」、native transcribe「清理」分歧，不把「今天」當定稿，該開頭未補字；後半只校標點。非人工聽核。',
    noteFrom: '不把今天當定稿；正文顯示開頭用字待核。後半只校標點，不更改 rawText 或時間。',
    noteTo: '不把今天當定稿；開頭未補字，原因見本句 uncertainty。後半只校標點，不更改 rawText 或時間。',
  },
];

// s01 readerNotice 中兩處「已在正文標示」的措辭改指向 uncertainty
const NOTICE_EDITS = [
  [
    '否定詞有模型分歧的 seg-0028 已在正文標示肯否待核。',
    '否定詞有模型分歧的 seg-0028 的肯否待核原因記於該句 uncertainty，正文不內嵌標記。',
  ],
  [
    'seg-0028（421.5–423.24秒）能用／沒用肯否分歧；正文已標待核；',
    'seg-0028（421.5–423.24秒）能用／沒用肯否分歧，原因記於該句 uncertainty；',
  ],
  [
    'seg-0184（3462.85–3468.07秒）開頭今天／經理／清理分歧，已可見標記。',
    'seg-0184（3462.85–3468.07秒）開頭今天／經理／清理分歧，原因記於該句 uncertainty。',
  ],
];
const NOTICE_APPEND =
  ' 2026-12-11 正文一致性修正：原本寫在正文括號內的 5 處存疑標記（seg-0028、seg-0030、seg-0146、seg-0147、seg-0184）已外移至該句 uncertainty（讀者頁以存疑徽章 tooltip 顯示），正文不再內嵌標記；reviewNeeded 與 reviewNote 均保留，待聽核句數仍為 14。逐句待聽核清單見 publications/lecture_01_quality_review.html（qualityReview.reviewPage）。';

const REVISION = {
  revision: '2026-12-11 正文存疑標記外移至 uncertainty（t_3a9f7671）',
  reason:
    '全課程 19 講只有本講 5 句把存疑標記寫進正文括號，污染朗讀、複製與原話抽屜；其餘講次的不確定性一律寫 reviewNeeded／reviewNote／uncertainty。',
  scope:
    '5 句（seg-0028、seg-0030、seg-0146、seg-0147、seg-0184）只移除正文括號標記並改寫該句 uncertainty；同句其他文字、rawText、start／end、524 句、段落結構均未變；reviewNeeded 維持 14 句。另新增 qualityReview.reviewPage 與 publications/lecture_01_quality_review.html。',
  removedSentenceIds: [],
  changedSentenceIds: ['seg-0028', 'seg-0030', 'seg-0146', 'seg-0147', 'seg-0184'],
};

const TUPLE_SHA = '18d695ad2d98a5194a70a7a71dec5230190248dbedc68ff9247d3cfa84131ac5';
const tupleSha = ss =>
  createHash('sha256').update(JSON.stringify(ss.map(s => [s.id, s.rawText, s.start, s.end]))).digest('hex');
const flat = d => d.paragraphs.flatMap(p => p.sentences);

// ---------- mode a：s01／s02（P1＋P2）----------
let summaryA = null;
if (MODE === 'a') {
const s1Path = path.join(COURSE, 'sessions/session_01.json');
const s1 = read(s1Path);
const ss1 = flat(s1);
if (ss1.length !== 524) throw new Error(`s01 sentences ${ss1.length} !== 524`);
if (tupleSha(ss1) !== TUPLE_SHA) throw new Error('s01 [id,rawText,start,end] digest mismatch before edit');
if (ss1.filter(s => s.reviewNeeded).length !== 14) throw new Error('s01 reviewNeeded count !== 14 before edit');

const byId = new Map(ss1.map(s => [s.id, s]));
for (const m of MARKERS) {
  const s = byId.get(m.id);
  if (!s) throw new Error(`missing ${m.id}`);
  const hits = s.text.split(m.marker).length - 1;
  if (hits === 1) {
    const next = s.text.replace(m.marker, '');
    if (next.includes(m.marker)) throw new Error(`${m.id} marker survived`);
    s.text = next;
  } else if (hits === 0) {
    // 已套用過：只允許在 uncertainty 已是本輪值時重跑
    if (s.uncertainty !== m.uncertainty) throw new Error(`${m.id} marker absent but uncertainty differs`);
  } else {
    throw new Error(`${m.id} marker occurrences ${hits} !== 1`);
  }
  s.uncertainty = m.uncertainty;
  if (m.noteFrom) {
    if (s.reviewNote.includes(m.noteFrom)) s.reviewNote = s.reviewNote.replace(m.noteFrom, m.noteTo);
    else if (!s.reviewNote.includes(m.noteTo)) throw new Error(`${m.id} reviewNote phrase not found`);
  }
  if (s.reviewNeeded !== true) throw new Error(`${m.id} lost reviewNeeded`);
}

const qr1 = s1.qualityReview;
for (const [from, to] of NOTICE_EDITS) {
  if (qr1.readerNotice.includes(from)) qr1.readerNotice = qr1.readerNotice.replace(from, to);
  else if (!qr1.readerNotice.includes(to)) throw new Error(`readerNotice phrase not found: ${from}`);
}
if (!qr1.readerNotice.includes('2026-12-11 正文一致性修正')) qr1.readerNotice += NOTICE_APPEND;
qr1.reviewPage = 'lecture_01_quality_review.html';

s1.lastUpdated = STAMP;
s1._meta.revisions = Array.isArray(s1._meta.revisions) ? s1._meta.revisions : [];
if (!s1._meta.revisions.some(r => r.revision === REVISION.revision)) s1._meta.revisions.push(REVISION);
s1.contentOverview.sourceDigest = computeSourceDigest(s1);

// 改後不變量
if (flat(s1).length !== 524) throw new Error('s01 sentence count changed');
if (tupleSha(flat(s1)) !== TUPLE_SHA) throw new Error('s01 rawText/time tuple changed');
if (flat(s1).filter(s => s.reviewNeeded).length !== 14) throw new Error('s01 reviewNeeded count changed');
if (s1.contentOverview.sourceDigest !== computeSourceDigest(s1)) throw new Error('s01 sourceDigest mismatch');
for (const group of ['mainPoints', 'discussionTopics', 'sections', 'referenceViews']) {
  for (const item of s1.contentOverview[group] ?? []) {
    for (const e of item.evidence ?? []) {
      const s = byId.get(e.sentenceId);
      if (!s) throw new Error(`evidence sentence missing: ${e.sentenceId}`);
      if (e.quote !== s.text) throw new Error(`evidence quote mismatch: ${e.sentenceId}`);
    }
  }
}
writePretty(s1Path, s1);

// ---------- s02 ----------
const s2Path = path.join(COURSE, 'sessions/session_02.json');
const s2 = read(s2Path);
s2.qualityReview.reviewPage = 'lecture_02_quality_review.html';
s2.lastUpdated = STAMP;
writePretty(s2Path, s2);

summaryA = {
  s01: {
    sentences: flat(s1).length,
    reviewNeeded: flat(s1).filter(s => s.reviewNeeded).length,
    uncertainty: flat(s1).filter(s => s.uncertainty).length,
    sourceDigest: s1.contentOverview.sourceDigest,
    reviewPage: s1.qualityReview.reviewPage,
  },
  s02: {reviewPage: s2.qualityReview.reviewPage},
};
}

// ---------- s08（P3，minified 單行，只改 title／lastUpdated）----------
// 只在本腳本 mode b 執行：該檔 251,304 B 單行，改一行即約 500 KB diff，超過單包 256000 B 上限，
// 因此 P3 另成一個 commit，不與 P1／P2 同批送審。
const OLD_TITLE = '第三次問答';
const NEW_TITLE = '2026.12.03 印度朝聖法師開示（第三次問答）';
if (MODE === 'b') {
  const s8Path = path.join(COURSE, 'sessions/session_08.json');
  const s8 = read(s8Path);
  if (s8.title !== OLD_TITLE && s8.title !== NEW_TITLE) throw new Error(`s08 title unexpected: ${s8.title}`);
  s8.title = NEW_TITLE;
  s8.lastUpdated = STAMP;
  writeMinified(s8Path, s8);
}

// ---------- course.json ----------
const cPath = path.join(COURSE, 'course.json');
const course = read(cPath);
const s8Entry = course.sessions.find(s => s.sessionId === '08');
if (s8Entry.title !== NEW_TITLE) throw new Error('course.json s08 title mismatch');
if (MODE === 'a') {
  course.lastCorrectionDate = STAMP_DATE;
  for (const id of ['01', '02']) {
    const entry = course.sessions.find(s => s.sessionId === id);
    if (!entry) throw new Error(`course.json missing session ${id}`);
    entry.lastUpdated = STAMP;
  }
} else {
  // mode b：只同步 s08 的 course.json 時間，不動 lastCorrectionDate 與其他講次
  s8Entry.lastUpdated = STAMP;
}
writePretty(cPath, course);

console.log(JSON.stringify({
  mode: MODE,
  stamp: STAMP,
  s01: summaryA ? summaryA.s01 : 'skipped (mode b 不讀寫 s01)',
  s02: summaryA ? summaryA.s02 : 'skipped (mode b 不讀寫 s02)',
  s08: MODE === 'b' ? {title: s8Entry.title, sessionTitle: read(path.join(COURSE, 'sessions/session_08.json')).title} : 'skipped (mode a 不讀寫 s08)',
  course: {lastCorrectionDate: course.lastCorrectionDate, s08LastUpdated: s8Entry.lastUpdated},
  next: '接著執行 node scripts/course_correction_dates.mjs 重生成 correction-dates.html（官方產生器）',
}, null, 2));
