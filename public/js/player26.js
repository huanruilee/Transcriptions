// 朝聖正行開示 第26講 獨立播放器（純邏輯模組，供頁面與單元測試共用）
// 規格：深連結帶 course ID + segment ID（可加 t）；單段循環；段末停／重播；變速。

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

/** 解析深連結參數：course / segId / t / #session-26 */
export function parsePlayerParams(search = '', hash = '') {
  const params = new URLSearchParams(search);
  const rawTime = params.get('t');
  const parsedTime = rawTime !== null && /^\d+(\.\d+)?$/.test(rawTime) ? Number(rawTime) : null;
  const time = parsedTime !== null && Number.isFinite(parsedTime) && parsedTime >= 0 ? parsedTime : null;
  const hashSession = (hash || '').replace(/^#session-/, '').replace(/^#/, '');
  const segId = params.get('segId') || params.get('sentence') || params.get('segment');
  const session = params.get('session') || (hashSession && /^session$/i.test(hashSession) ? '' : hashSession) || SESSION_ID;
  return {
    courseId: params.get('course') || COURSE_ID,
    sessionId: session,
    segId: segId || null,
    time,
  };
}

/** 展開 session JSON 為扁平 segment 清單（沿用既有 segment ID 與時間） */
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
