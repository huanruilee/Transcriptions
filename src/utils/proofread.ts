export type ProofreadAction = 'accept' | 'edit' | 'awaiting';
export interface ProofreadSentence {
  id: string; text: string; rawText?: string; reviewNeeded?: boolean; uncertainty?: unknown;
  awaiting?: boolean; reviewStatus?: string; agentReviewStatus?: string;
  start_time: number; end_time: number; playbackBlockedReason?: string;
}
export interface ProofreadCorrection {
  course: string; session: string; segId: string; originalText: string;
  correctedText: string; action: ProofreadAction; time: string;
}
export const proofreadKey = (course: string, session: string, id: string) =>
  'reader-proofread:v1:' + JSON.stringify([course, session, id]);
export function isAwaiting(s: ProofreadSentence): boolean {
  return Boolean(s.awaiting || s.reviewNeeded || s.uncertainty ||
    s.reviewStatus === 'awaiting' || s.agentReviewStatus === 'awaiting' ||
    /【存疑】|【待定】|\[(?:疑|待定)[:：]/.test(s.text));
}
export function loadCorrection(storage: Storage, course: string, session: string, s: ProofreadSentence): ProofreadCorrection | null {
  try {
    const value = JSON.parse(storage.getItem(proofreadKey(course, session, s.id)) || 'null');
    return value && value.course === course && value.session === session && value.segId === s.id &&
      value.originalText === s.text && typeof value.correctedText === 'string' && value.correctedText.trim() &&
      ['accept','edit','awaiting'].includes(value.action) && typeof value.time === 'string' && Number.isFinite(Date.parse(value.time))
      ? value : null;
  } catch { return null; }
}
