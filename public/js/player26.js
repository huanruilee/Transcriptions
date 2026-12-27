// 朝聖正行開示 第26講 獨立播放器（純邏輯模組，供頁面與單元測試共用）
// 規格：深連結帶 course ID + segment ID（可加 t）；播放單位＝成書段落；段落循環；段末停／回段首；變速。

import { BOOK_PARAGRAPHS } from './player26-paragraphs.js';

export const COURSE_PATH = '20261129-朝聖正行開示';
export const SESSION_ID = '26';
export const SESSION_JSON = `courses/${COURSE_PATH}/sessions/session_${SESSION_ID}.json`;

// 已核准的軟隱藏課程（與 src/utils/courseVisibility.js 的 UNLISTED 一致）
export const COURSE_ID = 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';

// 成書 Google Doc（第二十六講 H1 錨點；段落級錨點留待階段 2）
export const BOOK_DOC_ID = '1w14TNFkaiIFunemM74zzHvzjRKkAtmnP6fDO1Ke4or0';
export const BOOK_L26_HEADING = 'h.cr8w3g5k1q8a';
export const BOOK_L26_URL = `https://docs.google.com/document/d/${BOOK_DOC_ID}/edit#heading=${BOOK_L26_HEADING}`;

export const COPYRIGHT_LINE = '版權屬原作者，此處僅自學參考用，禁止轉載。';
export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5];

// 閱讀狀態語彙：逐字鏡射 src/utils/trustStatus.ts（獨立靜態頁無法匯入 TS 模組）。
// tests/unit/player26.test.js 會比對兩邊的 VALUE_MAP / FIELD_NAMES，防止漂移。
export const TRUST_TIERS = Object.freeze({
  DRAFT: '初稿',
  REVIEW: '待閱校版',
  PUBLISHED: '已發布',
  FINAL: '定稿',
});

export const TRUST_VALUE_MAP = new Map([
  ['初稿', TRUST_TIERS.DRAFT],
  ['draft', TRUST_TIERS.DRAFT],
  ['unmarked', TRUST_TIERS.DRAFT],
  ['unspecified', TRUST_TIERS.DRAFT],
  ['not-transcribed', TRUST_TIERS.DRAFT],
  ['待閱校版', TRUST_TIERS.REVIEW],
  ['待閱校', TRUST_TIERS.REVIEW],
  ['待審閱候選稿', TRUST_TIERS.REVIEW],
  ['待審閱', TRUST_TIERS.REVIEW],
  ['待聽核', TRUST_TIERS.REVIEW],
  ['待核定', TRUST_TIERS.REVIEW],
  ['候選稿', TRUST_TIERS.REVIEW],
  ['candidate', TRUST_TIERS.REVIEW],
  ['candidate-review-required', TRUST_TIERS.REVIEW],
  ['review-ready', TRUST_TIERS.REVIEW],
  ['review-required', TRUST_TIERS.REVIEW],
  ['已發布', TRUST_TIERS.PUBLISHED],
  ['published', TRUST_TIERS.PUBLISHED],
  ['定稿', TRUST_TIERS.FINAL],
  ['已校勘核定', TRUST_TIERS.FINAL],
  ['approved', TRUST_TIERS.FINAL],
  ['confirmed', TRUST_TIERS.FINAL],
  ['final', TRUST_TIERS.FINAL],
]);

export const TRUST_FIELD_NAMES = [
  'trustTier',
  'qualityTier',
  'transcriptStatus',
  'reviewStatus',
  'status',
  'transcriptPublicationState',
  'publicationState',
];

export const TRUST_METADATA = Object.freeze({
  [TRUST_TIERS.DRAFT]: { icon: '◇' },
  [TRUST_TIERS.REVIEW]: { icon: '△' },
  [TRUST_TIERS.PUBLISHED]: { icon: '●' },
  [TRUST_TIERS.FINAL]: { icon: '✓' },
});

/** 與 reader 的 resolveTrustTier 相同：未知或缺失一律 fail closed 為初稿 */
export function resolveTrustTier(input = null) {
  if (typeof input === 'string') {
    return TRUST_VALUE_MAP.get(input.trim()) ?? TRUST_TIERS.DRAFT;
  }
  if (input && typeof input === 'object') {
    for (const field of TRUST_FIELD_NAMES) {
      const value = input[field];
      if (typeof value === 'string' && value.trim()) {
        return TRUST_VALUE_MAP.get(value.trim()) ?? TRUST_TIERS.DRAFT;
      }
    }
  }
  return TRUST_TIERS.DRAFT;
}

/** 與 reader 相同的文字狀態標籤（not-transcribed 保留事實標籤） */
export function trustStatusLabel(session) {
  const raw = session?.transcriptStatus || session?.status || session?.publicationState || 'unmarked';
  if (raw === 'not-transcribed') return '🎬 逐字稿待製作';
  return `文字狀態：${resolveTrustTier(session ?? raw)}`;
}

/** 待核揭露資料：reader 的 TrustStatusLabel + ReaderNotice 同一份來源欄位 */
export function resolveSessionDisclosure(session) {
  const notice = typeof session?.qualityReview?.readerNotice === 'string'
    ? session.qualityReview.readerNotice.trim()
    : '';
  const reviewPage = session?.qualityReview?.reviewPage;
  const reviewPath = typeof reviewPage === 'string'
    && /^lecture_[0-9]+[AB]?_quality_review\.html$/.test(reviewPage)
    ? `courses/${COURSE_PATH}/publications/${reviewPage}`
    : '';
  const tier = resolveTrustTier(session ?? null);
  return {
    tier,
    icon: TRUST_METADATA[tier].icon,
    label: trustStatusLabel(session),
    notice,
    reviewPath,
    humanProofread: session?.qualityReview?.humanProofread === true,
    publicationState: typeof session?.publicationState === 'string' ? session.publicationState : '',
  };
}

/** 解析深連結參數：course / segId / t / #session-26 */
export function parsePlayerParams(search = '', hash = '') {
  const params = new URLSearchParams(search);
  const rawTime = params.get('t');
  const parsedTime = rawTime !== null && /^\d+(\.\d+)?$/.test(rawTime) ? Number(rawTime) : null;
  const time = parsedTime !== null && Number.isFinite(parsedTime) && parsedTime >= 0 ? parsedTime : null;
  const hashSession = (hash || '').replace(/^#session-/, '').replace(/^#/, '').trim();
  const segId = params.get('segId') || params.get('sentence') || params.get('segment');
  const rawSession = (params.get('session') || hashSession || '').trim();
  // 裸 '#session' 沒有講次編號，視為未指定
  const requestedSession = rawSession && !/^session$/i.test(rawSession) ? rawSession : null;
  return {
    courseId: params.get('course') || COURSE_ID,
    // 本頁目前只製作第26講：非 26 的 session 參數記下來源，由頁面顯示提示
    sessionId: SESSION_ID,
    requestedSession,
    sessionSupported: !requestedSession || requestedSession === SESSION_ID,
    segId: segId || null,
    time,
  };
}

/** 全域鍵盤快捷鍵是否應讓給已聚焦的互動元素（按鈕、連結、表單欄位） */
export function isInteractiveTarget(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.isContentEditable) return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'OPTION', 'SUMMARY'].includes(tag)) return true;
  const role = typeof target.getAttribute === 'function' ? target.getAttribute('role') : null;
  return role === 'button' || role === 'link' || role === 'checkbox';
}

/** 展開 session JSON 為扁平句子清單（沿用既有 segment ID 與時間） */
export function flattenSegments(session) {
  const out = [];
  const paragraphs = Array.isArray(session?.paragraphs) ? session.paragraphs : [];
  for (const p of paragraphs) {
    const sentences = Array.isArray(p?.sentences) ? p.sentences : [];
    for (const s of sentences) {
      if (!s || typeof s.id !== 'string') continue;
      const start = Number(s.start);
      const end = Number(s.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      out.push({
        id: s.id,
        start,
        end,
        text: typeof s.text === 'string' ? s.text : '',
        rawText: typeof s.rawText === 'string' ? s.rawText : '',
        reviewNeeded: Boolean(s.reviewNeeded),
        paragraphId: p.id,
        heading: typeof p.heading === 'string' ? p.heading : null,
        speaker: typeof s.speaker === 'string' ? s.speaker : '',
      });
    }
  }
  out.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

/**
 * 播放單位＝成書段落（第26講 94 段）。
 * 段落範圍由 BOOK_PARAGRAPHS 對照表給定（成書 Doc 段落 → 句子 ID 範圍），
 * 時間與文字仍取自 session JSON 的句子，因此深連結 segId＋t 格式完全不用改。
 * 對照表缺項或時間不合法時跳過該筆，不憑空猜範圍。
 */
export function buildParagraphUnits(session, table = BOOK_PARAGRAPHS) {
  const flat = flattenSegments(session);
  const byId = new Map();
  for (let i = 0; i < flat.length; i += 1) byId.set(flat[i].id, i);
  const units = [];
  let prevEnd = -1;
  for (const entry of table) {
    const from = byId.get(entry.from);
    const to = byId.get(entry.to);
    if (from === undefined || to === undefined || from > to) continue;
    const sentences = flat.slice(from, to + 1);
    const start = sentences[0].start;
    const end = sentences[sentences.length - 1].end;
    if (!(start >= prevEnd) || !(end > start)) continue;
    prevEnd = end;
    units.push({
      id: entry.bookmark,
      fromId: entry.from,
      toId: entry.to,
      start,
      end,
      heading: sentences[0].heading,
      sentences,
    });
  }
  return units;
}

/** 段落內目前的句子索引（播放中高亮用）；不在段內時回傳 0 */
export function sentenceIndexInParagraph(unit, currentTime) {
  if (!unit || !Number.isFinite(currentTime)) return 0;
  const sentences = unit.sentences || [];
  for (let i = 0; i < sentences.length; i += 1) {
    if (currentTime < sentences[i].end) return i;
  }
  return sentences.length - 1;
}

/** 依段落內第一句 ID（或任何段內句子 ID）或秒數定位段落索引；無效時回傳第一段 */
export function resolveParagraphIndex(units, { segId = null, time = null } = {}) {
  if (!units.length) return -1;
  if (segId) {
    const byId = units.findIndex((u) => u.fromId === segId || u.toId === segId
      || u.sentences.some((s) => s.id === segId));
    if (byId >= 0) return byId;
  }
  if (time !== null && Number.isFinite(time)) {
    const containing = units.findIndex((u) => u.start <= time && time < u.end);
    if (containing >= 0) return containing;
    let nearest = 0;
    for (let i = 0; i < units.length; i += 1) {
      if (units[i].start <= time) nearest = i;
    }
    return nearest;
  }
  return 0;
}

/** 依 segment ID 或秒數定位索引；皆無效時回傳第一段 */
export function resolveSegmentIndex(segments, { segId = null, time = null } = {}) {
  if (!segments.length) return -1;
  if (segId) {
    const byId = segments.findIndex((s) => s.id === segId);
    if (byId >= 0) return byId;
  }
  if (time !== null && Number.isFinite(time)) {
    const containing = segments.findIndex((s) => s.start <= time && time < s.end);
    if (containing >= 0) return containing;
    let nearest = 0;
    for (let i = 0; i < segments.length; i += 1) {
      if (segments[i].start <= time) nearest = i;
    }
    return nearest;
  }
  return 0;
}

/** 產生播放器自己的深連結（含 course ID、segment ID、秒數、#session-26） */
export function buildPlayerUrl(basePath, { segId, time, session = SESSION_ID, courseId = COURSE_ID } = {}) {
  const url = new URL(basePath, 'https://player.invalid');
  url.searchParams.set('course', courseId);
  url.searchParams.set('session', session);
  if (segId) url.searchParams.set('segId', segId);
  if (time !== null && time !== undefined && Number.isFinite(time)) {
    url.searchParams.set('t', String(Math.max(0, Number(time))));
  }
  url.hash = `session-${session}`;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** 段內進度 0..1 */
export function segmentProgress(segment, currentTime) {
  if (!segment || !Number.isFinite(currentTime)) return 0;
  const span = segment.end - segment.start;
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (currentTime - segment.start) / span));
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '00:00';
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
