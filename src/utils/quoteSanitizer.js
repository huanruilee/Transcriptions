// Retain original UTF-16 offsets while removing complete annotation ranges.
// No DOM input or entity decoding: callers pass structured sentence text.
export function safeProjection(text) {
  const notes = [];
  const removed = new Uint8Array(text.length);
  const remove = (start, end) => removed.fill(1, start, end);
  for (const pattern of [/<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^'">])*>/g, /\s*data-note\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi]) {
    for (const match of text.matchAll(pattern)) remove(match.index, match.index + match[0].length);
  }
  // First project markup away, retaining clean-index -> original UTF-16 offsets.
  const projectedOffsets = []; let projected = '';
  for (let i = 0; i < text.length; i++) if (!removed[i]) {
    projected += text[i]; projectedOffsets.push(i);
  }
  // 【存疑】/【待定】 body flags and 【編者註：…】 source disclosures stay:
  // they are established body warnings, not colon-prefixed transition notes.
  const openings = {'[':']','［':'］','【':'】'};
  for (let i = 0; i < projected.length; i++) {
    const close = openings[projected[i]];
    if (!close || !/^\s*(?:疑|存疑|待定|旁註|註)\s*[：:]/.test(projected.slice(i+1))) continue;
    let depth = 1, end = i + 1;
    for (; end < projected.length; end++) {
      if (projected[end] === projected[i]) depth++;
      if (projected[end] === close && --depth === 0) { end++; break; }
    }
    const start = projectedOffsets[i];
    const originalEnd = end === projected.length ? text.length : projectedOffsets[end - 1] + 1;
    notes.push({start,end:originalEnd,note:text.slice(start,originalEnd)});
    remove(start, originalEnd); i = end - 1;
  }
  const offsets = []; let clean = '';
  for (let i=0;i<text.length;i++) if (!removed[i]) {clean += text[i]; offsets.push(i);}
  return {text:clean, offsets, notes};
}

export function sanitizeQuoteText(text) { return safeProjection(text).text; }
