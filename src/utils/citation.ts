import { resolveTrustTier, TRUST_TIERS, type TrustTier } from './trustStatus';

export function formatCitationTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60).toString().padStart(2, '0');
  const s = (safe % 60).toString().padStart(2, '0');
  return h ? `${h}:${m}:${s}` : `${Number(m)}:${s}`;
}


export const COPYRIGHT_LINE = '版權屬原作者，此處僅自學參考用，禁止轉載。';

// Retain original UTF-16 offsets while removing complete annotation ranges.
// No DOM input or entity decoding: callers pass structured sentence text.
function safeProjection(text: string) {
  const notes: {start:number;end:number;note:string}[] = [];
  const removed = new Uint8Array(text.length);
  const remove = (start: number, end: number) => removed.fill(1, start, end);
  for (const pattern of [/<[^>]*>/g, /\s*data-note\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi]) {
    for (const match of text.matchAll(pattern)) remove(match.index!, match.index! + match[0].length);
  }
  const openings: Record<string,string> = {'[':']','［':'］','【':'】'};
  for (let i = 0; i < text.length; i++) {
    const close = openings[text[i]];
    if (removed[i] || !close || !/^(?:疑|存疑|待定|旁註|註)[：:]/.test(text.slice(i+1))) continue;
    let depth = 1, end = i + 1;
    for (; end < text.length; end++) {
      if (text[end] === text[i]) depth++;
      if (text[end] === close && --depth === 0) { end++; break; }

    }
    notes.push({start:i,end,note:text.slice(i,end)});
    remove(i, end); i = end - 1;
  }
  const offsets: number[] = []; let clean = '';
  for (let i=0;i<text.length;i++) if (!removed[i]) {clean += text[i]; offsets.push(i);}
  return {text:clean, offsets, notes};
}

export function sanitizeQuoteText(text: string): string { return safeProjection(text).text; }
export const buildBookmarkExcerpt = sanitizeQuoteText;

/** Annotation content is rendered only via nonselectable CSS pseudo content. */
export function splitQuoteAnnotations(text: string): {text:string;note:string}[] {
  const {notes} = safeProjection(text);
  const parts: {text:string;note:string}[] = []; let offset = 0;
  for (const note of notes) {
    parts.push({text:sanitizeQuoteText(text.slice(offset,note.start)),note:''}, {text:'',note:note.note});
    offset = note.end;
  }
  parts.push({text:sanitizeQuoteText(text.slice(offset)),note:''});
  return parts;
}

export function buildSearchContext(structuredText: string, matchStart: number, matchEnd: number, radius = 40): string {
  const safe = safeProjection(structuredText);
  const start = Math.max(0, Number.isFinite(matchStart) ? Math.floor(matchStart) : 0);
  const end = Math.max(start, Number.isFinite(matchEnd) ? Math.floor(matchEnd) : start);
  const left = safe.offsets.filter(offset => offset < start).length;
  const right = safe.offsets.filter(offset => offset < end).length;
  const padding = Math.max(0, Number.isFinite(radius) ? Math.floor(radius) : 40);
  return safe.text.slice(Math.max(0,left-padding),right+padding);
}

export function quoteTimestampUrl(url = '', time = 0): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(time) ? time : 0));
  const [base, hash] = url.split('#', 2);
  const [path, query] = base.split('?', 2);
  const params = new URLSearchParams(query); params.delete('t');
  const rest = params.toString();
  return `${path}?t=${seconds}${rest ? `&${rest}` : ''}${hash !== undefined ? `#${hash}` : ''}`;
}

export interface SafeQuoteInput {
  course: string; session: string; title?: string; speaker?: string;
  time: number; text: string; url?: string; trustTier?: TrustTier;
}
export function formatSafeQuote(input: SafeQuoteInput): string {
  const tier = resolveTrustTier(input.trustTier);
  const lines = [`${input.course}｜${input.session}${input.title ? ` ${input.title}` : ''}`];
  if (input.speaker) lines.push(`講者：${input.speaker}`);
  if (tier === TRUST_TIERS.REVIEW || tier === TRUST_TIERS.DRAFT) lines.push(`（${tier}，文字未定稿）`);
  lines.push(`時間：${formatCitationTime(input.time)}`, `「${sanitizeQuoteText(input.text)}」`, `連結：${quoteTimestampUrl(input.url,input.time)}`, COPYRIGHT_LINE);
  return sanitizeQuoteText(lines.join('\n'));
}

// Compatibility API for existing callers; all output uses the same sanitizer.
export function stripCitationAnnotations(text: string): string {
  return sanitizeQuoteText(text.replace(/\s+(?=\[(?:疑|存疑|待定|旁註|註)[：:])/g, '')).replace(/\s+/g, ' ').trim();
}
export function buildCitationText(input: SafeQuoteInput): string {
  return formatSafeQuote({...input,text:stripCitationAnnotations(input.text)});
}
