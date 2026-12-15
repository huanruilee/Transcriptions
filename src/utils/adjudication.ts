import {sanitizeQuoteText} from './citation';
import { resolveTrustTier, TRUST_TIERS, type TrustStatusInput } from './trustStatus';

export interface Candidate {
  courseId: string; sessionId: string; sentenceId: string;
  start: number; end: number; text: string; offsets: number[];
  wrong: string; correct: string; confidence: 'unambiguous' | 'context-guarded'; source: string;
  expectedTextHash: string; context: {before: string; after: string};
}
export type Decision = 'change' | 'keep' | 'pending-listen';
export type Basis = 'listened' | 'lexicon' | 'text';
export interface Verdict {candidate: Candidate; decision: Decision; basis: Basis}
export interface CorrectionEvent {
  eventId: string; courseId: string; sessionId: string; sentenceId: string; start: number;
  wrong: string; correct: string; expectedTextHash: string; decision: Decision; basis: Basis;
  decidedBy: string; decidedAt: string;
}
export function candidateKey(c: Candidate): string {
  return JSON.stringify([c.courseId,c.sessionId,c.sentenceId,c.wrong,c.correct]);
}
export function showTransitionNotes(status: TrustStatusInput, hidden: boolean): boolean {
  return !hidden && resolveTrustTier(status) === TRUST_TIERS.REVIEW;
}
export function cleanSelectionCopy(text: string): string {
  return sanitizeQuoteText(text);
}
export function handleTransitionCopy(event: ClipboardEvent) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !event.clipboardData) return;
  // Limit interception to the transcript; editable fields and panel JSON keep native copy.
  const node = selection.anchorNode?.parentElement;
  if (!node?.closest('.transcript-article')) return;
  event.clipboardData.setData('text/plain',cleanSelectionCopy(selection.toString()));
  event.preventDefault();
}
export function auditionWindow(start: number): {start: number; end: number} {
  if (!Number.isFinite(start) || start < 0) throw new Error('Invalid audition time');
  return {start:Math.max(0,start-1),end:start+2};
}
export function createCorrectionEvents(verdicts: Verdict[], decidedBy: string): CorrectionEvent[] {
  if (!decidedBy.trim()) throw new Error('請填寫裁決者');
  const decidedAt = new Date().toISOString();
  return verdicts.map(({candidate:c,decision,basis}) => ({
    eventId:crypto.randomUUID(),courseId:c.courseId,sessionId:c.sessionId,sentenceId:c.sentenceId,
    start:c.start,wrong:c.wrong,correct:c.correct,expectedTextHash:c.expectedTextHash,
    decision,basis,decidedBy:decidedBy.trim(),decidedAt,
  }));
}
export function issueLink(events: CorrectionEvent[]): string | null {
  const url = new URL('https://github.com/huanruilee/Transcriptions/issues/new');
  url.searchParams.set('title', '逐字稿裁決事件（待處理，未回寫）');
  url.searchParams.set('body', '僅匯出裁決事件，尚未回寫正文。\n\n```json\n'+JSON.stringify(events,null,2)+'\n```');
  // Browser/proxy URL limits vary. Large batches must be attached as downloaded JSON.
  return url.href.length <= 7500 ? url.href : null;
}
