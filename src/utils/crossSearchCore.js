import {safeProjection,sanitizeQuoteText} from './quoteSanitizer.js';
// Stage 5a cross-lecture search core: course-sharded 2-gram inverted index.
// Shared by the build-time generator (scripts/search_index.mjs) and the
// reader UI (CrossSearchPanel.vue). Semantics follow the Stage 5 PoC
// (PR #645): normalize, intersect bigram postings, verify by substring.

const VARIANTS = Object.freeze({ '裏': '裡', '麼': '么', '裡': '裡' });

export function normalizeSearchText(text) {
  return [...String(text ?? '').normalize('NFKC').toLowerCase()]
    .map((c) => VARIANTS[c] ?? c)
    .join('')
    .replace(/[\p{P}\p{Z}\p{S}\s]/gu, '');
}

/**
 * Project one session paragraph into a search record. Returns null for
 * paragraphs with no searchable text. Never reads or writes rawText.
 */
export function paragraphRecord({ sessionId, sessionTitle, paragraph }) {
  const sentences = paragraph?.sentences ?? [];
  const raw = sentences.map((s) => s.text ?? '').join('');
  const projection = safeProjection(raw);
  const originalText = projection.text;
  const text = normalizeSearchText(originalText);
  if (!text) return null;
  if (!Number.isFinite(paragraph.start) || paragraph.start < 0) return null;
  // Normalized-char offset of each sentence, so a match can resolve to the
  // sentence (and second) where it starts for the ?t= deep link.
  const sentenceIndex = [];
  let offset = 0, rawOffset = 0;
  for (const s of sentences) {
    const rawEnd = rawOffset + String(s.text ?? '').length;
    const clean = projection.offsets.flatMap((o,i)=>o>=rawOffset && o<rawEnd ? [originalText[i]] : []).join('');
    const length = [...normalizeSearchText(clean)].length;
    rawOffset = rawEnd;
    if (length > 0 && s.id && Number.isFinite(s.start)) {
      sentenceIndex.push([offset, Math.floor(s.start), String(s.id)]);
    }
    offset += length;
  }
  return {
    sessionId: String(sessionId),
    sessionTitle: sanitizeQuoteText(sessionTitle ?? ''),
    segId: paragraph.id ?? '',
    startSec: Math.floor(paragraph.start),
    text,
    offsets: normalizedOffsets(originalText),
    heading: sanitizeQuoteText(paragraph.heading ?? ''),
    nodeIds: paragraph.nodeIds ?? [],
    outline: sanitizeQuoteText(paragraph.outline ?? ''),
    originalText,
    sentences: sentenceIndex,
  };
}

export function normalizedOffsets(text) {
  const offsets = []; let index = 0;
  for (const char of text) {
    for (const _ of normalizeSearchText(char)) offsets.push([index,index + char.length]);
    index += char.length;
  }
  return offsets;
}

const fields = {body: r => r.text, title: r => normalizeSearchText(r.sessionTitle), heading: r => normalizeSearchText(r.heading), outline: r => normalizeSearchText(r.outline)};
export function buildShard({courseId,courseTitle,records}) {
  const fieldPostings = {};
  for (const [field, project] of Object.entries(fields)) {
    const postings = {};
    records.forEach((record,i) => {
      const chars = [...project(record)];
      const grams = new Set(chars.length === 1 ? chars : chars.slice(0,-1).map((c,j)=>c+chars[j+1]));
      for (const gram of grams) (postings[gram] ??= []).push(i);
    });
    fieldPostings[field] = postings;
  }
  return {version:2,courseId,courseTitle,records,fieldPostings};
}

// Version 1 body postings remain readable; version 2 adds explicit field semantics.
export function queryShard(shard,term,filters = {}) {
  const query = normalizeSearchText(term), chars = [...query];
  if (!chars.length) return [];
  const selected = filters.field === 'all' ? Object.keys(fields) : [filters.field || 'body'];
  const hits = new Map();
  for (const field of selected) {
    const project = fields[field];
    if (!project) continue;
    const postings = shard.fieldPostings?.[field] ?? (field === 'body' ? shard.postings : {});
    let candidates;
    if (chars.length === 1) candidates = shard.records.map((_,i)=>i);
    else {
      const lists = [...new Set(chars.slice(0,-1).map((c,j)=>c+chars[j+1]))]
        .map(gram=>postings[gram] ?? []).sort((a,b)=>a.length-b.length);
      const rest = lists.slice(1).map(list=>new Set(list));
      candidates = (lists[0] || []).filter(i=>rest.every(set=>set.has(i)));
    }
    for (const i of candidates) {
      const record = shard.records[i];
      if (filters.sessionId && record.sessionId !== filters.sessionId) continue;
      if (filters.nodeId && !record.nodeIds?.includes(filters.nodeId)) continue;
      const text = project(record), at = text.indexOf(query);
      if (at >= 0 && !hits.has(i)) hits.set(i,{record,field,matchIndex:[...text.slice(0,at)].length});
    }
  }
  return [...hits.values()];
}

export function resolveMatchSentence(record, matchIndex) {
  let current = null;
  for (const [offset, startSec, sentenceId] of record.sentences ?? []) {
    if (offset > matchIndex) break;
    current = { startSec, sentenceId };
  }
  return current ?? { startSec: record.startSec, sentenceId: null };
}

export function buildResultUrl(basePath, shard, record, sentence) {
  const params = new URLSearchParams({
    course: shard.courseId,
    t: String(Math.max(0, Math.floor(sentence?.startSec ?? record.startSec))),
  });
  if (sentence?.sentenceId) params.set('segId', sentence.sentenceId);
  const base = basePath.endsWith('/') ? basePath : `${basePath}/`;
  return `${base}?${params}#session-${encodeURIComponent(record.sessionId)}`;
}

export function formatSearchTime(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m).padStart(2, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** Split original text into before/match/after around the first loose match. */
export function snippetParts(originalText, term, radius = 42) {
  const text = String(originalText ?? '');
  const needle = String(term ?? '').trim();
  // Build the normalized text with a map back to original offsets, so a
  // match that only exists after punctuation removal / variant folding
  // highlights the actual matched span, not a first-character anchor.
  const query = normalizeSearchText(needle);
  let at = -1;
  let length = 0;
  if (query) {
    let normalized = '';
    const origins = []; // per normalized code point: [origStart, origEnd]
    let origIndex = 0;
    for (const ch of text) {
      const folded = normalizeSearchText(ch);
      for (const _ of folded) origins.push([origIndex, origIndex + ch.length]);
      normalized += folded;
      origIndex += ch.length;
    }
    const hit = normalized.indexOf(query);
    if (hit >= 0) {
      const hitCp = [...normalized.slice(0, hit)].length;
      const queryCp = [...query].length;
      at = origins[hitCp][0];
      length = origins[hitCp + queryCp - 1][1] - at;
    }
  }
  if (at < 0) return { before: text.slice(0, radius * 2), match: '', after: text.length > radius * 2 ? '…' : '' };
  const start = Math.max(0, at - radius);
  const end = Math.min(text.length, at + length + radius);
  return {
    before: `${start > 0 ? '…' : ''}${text.slice(start, at)}`,
    match: text.slice(at, at + length),
    after: `${text.slice(at + length, end)}${end < text.length ? '…' : ''}`,
  };
}
