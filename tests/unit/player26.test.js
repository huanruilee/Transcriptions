// 播放器純邏輯單元測試（第26講 獨立播放器）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  parsePlayerParams, flattenSegments, resolveSegmentIndex, buildPlayerUrl,
  segmentProgress, formatTime, COURSE_PATH, SESSION_ID, SESSION_JSON,
  COPYRIGHT_LINE, BOOK_L26_URL, PLAYBACK_RATES,
  resolveTrustTier, resolveSessionDisclosure, trustStatusLabel,
  TRUST_TIERS, TRUST_VALUE_MAP, TRUST_FIELD_NAMES, TRUST_METADATA,
  isInteractiveTarget, buildParagraphUnits, resolveParagraphIndex,
  sentenceIndexInParagraph,
} from '../../public/js/player26.js';
import { BOOK_PARAGRAPHS } from '../../public/js/player26-paragraphs.js';

const SESSION_FILE = path.join('courses', COURSE_PATH, 'sessions', `session_${SESSION_ID}.json`);

test('session_26.json 存在且可展開既有 segment ID', () => {
  assert.ok(fs.existsSync(SESSION_FILE), `缺少 ${SESSION_FILE}`);
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const segments = flattenSegments(session);
  assert.ok(segments.length > 0, '應有 segment');
  assert.match(segments[0].id, /^seg-\d+$/u, '應沿用既有 segment ID');
  assert.ok(segments.every((s) => Number.isFinite(s.start) && Number.isFinite(s.end)));
  for (let i = 1; i < segments.length; i += 1) {
    assert.ok(segments[i].start >= segments[i - 1].start, 'segment 應依時間排序');
  }
});

test('深連結解析：course + segId + t', () => {
  const p = parsePlayerParams('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&segId=seg-0123&t=1453', '#session-26');
  assert.equal(p.courseId, 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770');
  assert.equal(p.sessionId, '26');
  assert.equal(p.segId, 'seg-0123');
  assert.equal(p.time, 1453);
});

test('深連結解析：t 非法值視為無', () => {
  const p = parsePlayerParams('?t=abc&segId=seg-0001');
  assert.equal(p.time, null);
  assert.equal(p.segId, 'seg-0001');
});

test('段落定位：segId 優先，其次 t', () => {
  const segments = [
    { id: 'seg-0001', start: 0, end: 10 },
    { id: 'seg-0002', start: 10, end: 20 },
    { id: 'seg-0003', start: 20, end: 30 },
  ];
  assert.equal(resolveSegmentIndex(segments, { segId: 'seg-0003', time: 0 }), 2);
  assert.equal(resolveSegmentIndex(segments, { time: 12 }), 1);
  assert.equal(resolveSegmentIndex(segments, { time: 999 }), 2);
  assert.equal(resolveSegmentIndex(segments, {}), 0);
  assert.equal(resolveSegmentIndex([], { time: 1 }), -1);
});

test('播放器自己的深連結含 course、segId、t 與 #session-26', () => {
  const url = buildPlayerUrl('/Transcriptions/player.html', { segId: 'seg-0123', time: 1453.5 });
  assert.ok(url.includes('course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'));
  assert.ok(url.includes('segId=seg-0123'));
  assert.ok(url.includes('t=1453'));
  assert.ok(url.endsWith('#session-26'));
});

test('段內進度與時間格式', () => {
  const seg = { start: 100, end: 110 };
  assert.equal(segmentProgress(seg, 100), 0);
  assert.equal(segmentProgress(seg, 105), 0.5);
  assert.equal(segmentProgress(seg, 110), 1);
  assert.equal(segmentProgress(seg, 999), 1);
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(1453), '24:13');
});

test('版權行逐字相符', () => {
  assert.equal(COPYRIGHT_LINE, '版權屬原作者，此處僅自學參考用，禁止轉載。');
});

test('回書連結指向成書 Doc 第26講', () => {
  assert.ok(BOOK_L26_URL.includes('1w14TNFkaiIFunemM74zzHvzjRKkAtmnP6fDO1Ke4or0'));
  assert.ok(BOOK_L26_URL.includes('#heading=h.'));
});

test('變速選項為 0.75 / 1 / 1.25 / 1.5', () => {
  assert.deepEqual(PLAYBACK_RATES, [0.75, 1, 1.25, 1.5]);
});

test('閱讀狀態語彙與 src/utils/trustStatus.ts 完全一致（防漂移）', () => {
  const source = fs.readFileSync(path.join('src', 'utils', 'trustStatus.ts'), 'utf8');

  const tsTiers = {};
  for (const m of source.matchAll(/^\s*(\w+):\s*'([^']+)',$/gmu)) tsTiers[m[1]] = m[2];
  for (const [key, label] of Object.entries(TRUST_TIERS)) {
    assert.equal(tsTiers[key], label, `TRUST_TIERS.${key} 應與 trustStatus.ts 相同`);
  }

  const tsMap = new Map();
  for (const m of source.matchAll(/\[\s*'([^']+)'\s*,\s*TRUST_TIERS\.(\w+)\s*\]/gu)) {
    tsMap.set(m[1], TRUST_TIERS[m[2]]);
  }
  assert.ok(tsMap.size > 0, '應解析到 trustStatus.ts 的 VALUE_MAP');
  assert.deepEqual([...TRUST_VALUE_MAP.entries()].sort(), [...tsMap.entries()].sort(),
    'VALUE_MAP 應逐項相同');

  const fieldBlock = source.match(/const FIELD_NAMES = \[([\s\S]*?)\] as const;/u)?.[1] ?? '';
  const tsFields = [...fieldBlock.matchAll(/'([^']+)'/gu)].map((m) => m[1]);
  assert.deepEqual(TRUST_FIELD_NAMES, tsFields, 'FIELD_NAMES 順序應相同');

  for (const m of source.matchAll(/\[TRUST_TIERS\.(\w+)\]:\s*\{[^}]*icon:\s*'([^']+)'/gu)) {
    assert.equal(TRUST_METADATA[TRUST_TIERS[m[1]]].icon, m[2], `icon 應相同：${m[1]}`);
  }
});

test('閱讀狀態 fail closed：未知或缺失一律初稿', () => {
  assert.equal(resolveTrustTier({ publicationState: 'candidate-review-required' }), TRUST_TIERS.REVIEW);
  assert.equal(resolveTrustTier({ transcriptStatus: '待閱校版' }), TRUST_TIERS.REVIEW);
  assert.equal(resolveTrustTier({ status: 'bogus-status', publicationState: 'published' }), TRUST_TIERS.DRAFT);
  assert.equal(resolveTrustTier(null), TRUST_TIERS.DRAFT);
  assert.equal(resolveTrustTier(''), TRUST_TIERS.DRAFT);
  assert.equal(trustStatusLabel({ transcriptStatus: 'not-transcribed' }), '🎬 逐字稿待製作');
});

test('閱讀狀態雙態邊界：published 與 candidate 欄位並存時依欄位優先序，候選不會被洗成已發布', () => {
  // 真實資料上 transcriptStatus=published 與 publicationState=candidate-review-required 可以並存，
  // 讀 publicationState 的分支不聽 tier；標籤一律走 resolveTrustTier 的欄位優先序。
  const published = { transcriptStatus: 'published', publicationState: 'candidate-review-required' };
  assert.equal(resolveTrustTier(published), TRUST_TIERS.PUBLISHED);
  assert.equal(trustStatusLabel(published), '文字狀態：已發布');
  const candidate = { transcriptStatus: 'candidate-review-required', publicationState: 'published' };
  assert.equal(resolveTrustTier(candidate), TRUST_TIERS.REVIEW);
  assert.equal(trustStatusLabel(candidate), '文字狀態：待閱校版');
  // 已發布講次沒有品質審查頁時不得亂生連結；tier／icon／label 仍要正確
  const d = resolveSessionDisclosure({ publicationState: 'published', qualityReview: { readerNotice: '已發布講次' } });
  assert.equal(d.tier, TRUST_TIERS.PUBLISHED);
  assert.equal(d.icon, '●');
  assert.equal(d.label, '文字狀態：已發布');
  assert.equal(d.reviewPath, '');
  assert.equal(d.notice, '已發布講次');
});

test('第26講 session JSON 的待核揭露資料完整（同 reader 欄位）', () => {
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const d = resolveSessionDisclosure(session);
  assert.equal(session.publicationState, 'candidate-review-required');
  assert.equal(session.qualityReview?.humanProofread, false);
  assert.equal(d.publicationState, 'candidate-review-required');
  assert.equal(d.humanProofread, false);
  assert.equal(d.tier, TRUST_TIERS.PUBLISHED);
  assert.equal(d.icon, '●');
  assert.equal(d.label, '文字狀態：已發布');
  assert.ok(d.notice.length > 20, '應帶出 reader 的 qualityReview.readerNotice');
  assert.equal(d.notice, session.qualityReview.readerNotice.trim());
  assert.equal(d.reviewPath, `courses/${COURSE_PATH}/publications/lecture_26_quality_review.html`);
  assert.ok(fs.existsSync(d.reviewPath), `品質頁應存在：${d.reviewPath}`);
});

test('揭露資料：沒有 readerNotice / 非法 reviewPage 時不亂生連結', () => {
  const d = resolveSessionDisclosure({ publicationState: 'draft', qualityReview: { reviewPage: '../evil.html' } });
  assert.equal(d.notice, '');
  assert.equal(d.reviewPath, '');
  assert.equal(d.tier, TRUST_TIERS.DRAFT);
});

test('深連結 session 參數：只做第26講，非 26 標記為不支援', () => {
  const ok = parsePlayerParams('?segId=seg-0001', '#session-26');
  assert.equal(ok.sessionId, '26');
  assert.equal(ok.requestedSession, '26');
  assert.equal(ok.sessionSupported, true);

  const bare = parsePlayerParams('?segId=seg-0001', '#session');
  assert.equal(bare.sessionId, '26');
  assert.equal(bare.requestedSession, null);
  assert.equal(bare.sessionSupported, true);

  const other = parsePlayerParams('?session=27&segId=seg-0001');
  assert.equal(other.sessionId, '26', '頁面仍載入第26講');
  assert.equal(other.requestedSession, '27');
  assert.equal(other.sessionSupported, false);

  const otherHash = parsePlayerParams('', '#session-27');
  assert.equal(otherHash.sessionId, '26');
  assert.equal(otherHash.requestedSession, '27');
  assert.equal(otherHash.sessionSupported, false);
});

test('全域快捷鍵讓給已聚焦的互動元素（Space 不再搶按鈕）', () => {
  const el = (tagName, role) => ({ tagName, getAttribute: (name) => (name === 'role' ? role : null) });
  assert.equal(isInteractiveTarget(el('BUTTON')), true);
  assert.equal(isInteractiveTarget(el('A')), true);
  assert.equal(isInteractiveTarget(el('INPUT')), true);
  assert.equal(isInteractiveTarget(el('TEXTAREA')), true);
  assert.equal(isInteractiveTarget(el('SELECT')), true);
  assert.equal(isInteractiveTarget(el('SPAN', 'button')), true);
  assert.equal(isInteractiveTarget({ isContentEditable: true, tagName: 'DIV' }), true);
  assert.equal(isInteractiveTarget(el('BODY')), false);
  assert.equal(isInteractiveTarget(el('DIV')), false);
  assert.equal(isInteractiveTarget(null), false);
});

test('成書段落對照表：94 段、連續覆蓋全講 1357 句、無重疊無遺漏', () => {
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const flat = flattenSegments(session);
  assert.equal(flat.length, 1357);
  assert.equal(BOOK_PARAGRAPHS.length, 94);
  const byId = new Map(flat.map((s, i) => [s.id, i]));
  let expected = 0;
  for (const entry of BOOK_PARAGRAPHS) {
    assert.ok(byId.has(entry.from), `from 應存在：${entry.from}`);
    assert.ok(byId.has(entry.to), `to 應存在：${entry.to}`);
    assert.equal(byId.get(entry.from), expected, `${entry.bookmark} 應緊接上一段`);
    assert.ok(byId.get(entry.to) >= byId.get(entry.from));
    expected = byId.get(entry.to) + 1;
  }
  assert.equal(expected, flat.length, '應覆蓋到最後一句');
});

test('段落清單：播放範圍＝段落第一句 start 到最後一句 end，每段多句', () => {
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const units = buildParagraphUnits(session);
  assert.equal(units.length, 94);
  const first = units[0];
  assert.equal(first.id, 'ch26_p001');
  assert.equal(first.fromId, 'seg-0001');
  assert.equal(first.start, 3.54);
  assert.ok(first.sentences.length >= 2, '一段應含多句');
  assert.ok(first.end > first.start);
  assert.equal(first.start, first.sentences[0].start);
  assert.equal(first.end, first.sentences[first.sentences.length - 1].end);
  for (let i = 1; i < units.length; i += 1) {
    assert.ok(units[i].start >= units[i - 1].end, '段落區間應依時間遞增且不重疊');
  }
  const last = units[units.length - 1];
  assert.equal(last.toId, 'seg-4079');
  assert.equal(last.end, 9893.46);
});

test('段落反查：segId 可反查所屬段落（含段中句），t 亦可；既有 Doc 94 個 segId 全部命中段首', () => {
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const units = buildParagraphUnits(session);
  assert.equal(resolveParagraphIndex(units, { segId: 'seg-0001' }), 0);
  // 段中句也屬於同一段
  assert.equal(resolveParagraphIndex(units, { segId: 'seg-0005' }), 0);
  // 每個成書連結 segId（= 段落第一句）都命中該段段首
  BOOK_PARAGRAPHS.forEach((entry, i) => {
    const idx = resolveParagraphIndex(units, { segId: entry.from });
    assert.equal(idx, i, `${entry.bookmark} ${entry.from} 應反查到第 ${i} 段`);
    assert.equal(units[idx].fromId, entry.from);
  });
  const mid = units[50];
  assert.equal(resolveParagraphIndex(units, { time: mid.start + 1 }), 50);
  assert.equal(resolveParagraphIndex(units, { time: 999999 }), units.length - 1);
  assert.equal(resolveParagraphIndex(units, {}), 0);
  assert.equal(resolveParagraphIndex([], { time: 1 }), -1);
});

test('段內逐句定位：timeupdate 落在哪一句', () => {
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const units = buildParagraphUnits(session);
  const unit = units[0];
  assert.ok(unit.sentences.length >= 3);
  assert.equal(sentenceIndexInParagraph(unit, unit.sentences[0].start), 0);
  assert.equal(sentenceIndexInParagraph(unit, unit.sentences[1].start + 0.01), 1);
  assert.equal(sentenceIndexInParagraph(unit, unit.end - 0.01), unit.sentences.length - 1);
  assert.equal(sentenceIndexInParagraph(unit, unit.end + 5), unit.sentences.length - 1);
  assert.equal(sentenceIndexInParagraph(null, 0), 0);
});

test('buildParagraphUnits 跳過壞資料，不猜範圍', () => {
  const session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
  const units = buildParagraphUnits(session, [
    { bookmark: 'bad1', from: 'seg-9999', to: 'seg-9999' },
    { bookmark: 'bad2', from: 'seg-0033', to: 'seg-0001' },
    { bookmark: 'ok', from: 'seg-0001', to: 'seg-0005' },
  ]);
  assert.equal(units.length, 1);
  assert.equal(units[0].id, 'ok');
});
