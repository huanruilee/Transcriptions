// 播放器純邏輯單元測試（第26講 獨立播放器）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  parsePlayerParams, flattenSegments, resolveSegmentIndex, buildPlayerUrl,
  segmentProgress, formatTime, COURSE_PATH, SESSION_ID, SESSION_JSON,
  COPYRIGHT_LINE, BOOK_L26_URL, PLAYBACK_RATES,
} from '../../public/js/player26.js';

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
