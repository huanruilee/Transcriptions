import {COPYRIGHT_LINE} from './citation';

export type SuggestionType = 'typo' | 'terminology' | 'punctuation' | 'filler' | 'homophone';
export type Confidence = 'unambiguous' | 'context-guarded';
export const SUGGESTION_TYPES: SuggestionType[] = ['typo', 'terminology', 'punctuation', 'filler', 'homophone'];

export interface Suggestion {
  id: string;
  sentenceId: string;
  start: number;
  end: number;
  originalText: string;
  expectedTextHash: string;
  wrong: string;
  correct: string;
  offsets: number[];
  type: SuggestionType;
  reason: string;
  confidence: Confidence;
  source: string;
  batchId?: string;
}

export interface SuggestionSidecar {
  schema: 'reader-suggestion-sidecar/v1';
  version: 1;
  courseId: string;
  sessionId: string;
  generatedAt: string;
  generator: {model: string; batchSize: number; calls: number};
  suggestions: Suggestion[];
}

export type DecisionValue = 'accept' | 'reject';

export interface AdjudicationDecision {
  suggestionId: string;
  sentenceId: string;
  decision: DecisionValue;
  decidedAt: string;
  decidedBy: string;
  expectedTextHash: string;
}

export interface AdjudicationExport {
  schema: 'reader-adjudication-export/v1';
  version: 1;
  courseId: string;
  sessionId: string;
  exportedAt: string;
  decidedBy: string;
  sidecarGeneratedAt: string;
  copyright: string;
  decisions: Array<{
    suggestionId: string;
    sentenceId: string;
    decision: DecisionValue;
    wrong: string;
    correct: string;
    offsets: number[];
    expectedTextHash: string;
    decidedAt: string;
  }>;
}

/** 只顯示欄位齊全且型別合法的建议；缺欄位、型別不符、before≠after 一律丟棄。 */
export function parseSuggestionSidecar(data: unknown): Suggestion[] {
  if (!data || typeof data !== 'object') return [];
  const raw = data as Record<string, unknown>;
  if (raw.schema !== 'reader-suggestion-sidecar/v1' || raw.version !== 1) return [];
  if (!Array.isArray(raw.suggestions)) return [];
  const rows: Suggestion[] = [];
  for (const item of raw.suggestions) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const text = typeof s.originalText === 'string' ? s.originalText : null;
    const hash = typeof s.expectedTextHash === 'string' && /^[0-9a-f]{64}$/i.test(s.expectedTextHash) ? s.expectedTextHash : null;
    if (
      typeof s.id !== 'string' || !s.id ||
      typeof s.sentenceId !== 'string' || !s.sentenceId ||
      !Number.isFinite(s.start) || !Number.isFinite(s.end) ||
      (s.start as number) < 0 || (s.end as number) < (s.start as number) ||
      text === null || hash === null ||
      typeof s.wrong !== 'string' || !s.wrong ||
      typeof s.correct !== 'string' || !s.correct ||
      s.wrong === s.correct ||
      !Array.isArray(s.offsets) || !(s.offsets as number[]).length || !(s.offsets as number[]).every((o) => Number.isInteger(o) && o >= 0) ||
      !SUGGESTION_TYPES.includes(s.type as SuggestionType) ||
      typeof s.reason !== 'string' || !s.reason.trim() ||
      (s.confidence !== 'unambiguous' && s.confidence !== 'context-guarded') ||
      typeof s.source !== 'string' || !s.source
    ) continue;
    // 原文比對：offsets 指向的字串必須真的是 wrong，否則不顯示。
    if (!(s.offsets as number[]).every((o) => text!.slice(o, o + (s.wrong as string).length) === s.wrong)) continue;
    rows.push({
      id: s.id as string,
      sentenceId: s.sentenceId as string,
      start: s.start as number,
      end: s.end as number,
      originalText: text as string,
      expectedTextHash: hash as string,
      wrong: s.wrong as string,
      correct: s.correct as string,
      offsets: s.offsets as number[],
      type: s.type as SuggestionType,
      reason: s.reason as string,
      confidence: s.confidence as Confidence,
      source: s.source as string,
      batchId: typeof s.batchId === 'string' ? s.batchId : undefined,
    });
  }
  return rows;
}

/** 正文已被改動（hash 不符）的建議不顯示。 */
export function visibleSuggestions(
  suggestions: Suggestion[],
  sentenceTextById: Map<string, string>,
): Suggestion[] {
  return suggestions.filter((s) => {
    const text = sentenceTextById.get(s.sentenceId);
    return text !== undefined && text === s.originalText;
  });
}

export function decisionKey(courseId: string, sessionId: string): string {
  return `reader-adjudication:v1:${courseId}:${sessionId}`;
}

export function parseDecisions(raw: string | null): Record<string, AdjudicationDecision> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return {};
    const out: Record<string, AdjudicationDecision> = {};
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const d = item as Record<string, unknown>;
      if (typeof d.suggestionId !== 'string' || !d.suggestionId) continue;
      if (d.decision !== 'accept' && d.decision !== 'reject') continue;
      if (typeof d.decidedAt !== 'string' || typeof d.expectedTextHash !== 'string') continue;
      out[d.suggestionId] = {
        suggestionId: d.suggestionId,
        sentenceId: typeof d.sentenceId === 'string' ? d.sentenceId : '',
        decision: d.decision,
        decidedAt: d.decidedAt,
        decidedBy: typeof d.decidedBy === 'string' ? d.decidedBy : '',
        expectedTextHash: d.expectedTextHash,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeDecisions(decisions: Record<string, AdjudicationDecision>): string {
  return JSON.stringify(Object.values(decisions));
}

export interface SuggestionGroup {
  key: string;
  wrong: string;
  correct: string;
  rows: Suggestion[];
}

/** 分組沿用 wrong→correct（AdjudicationPanel 的 groups 做法），供批次接受同型。 */
export function groupSuggestions(suggestions: Suggestion[]): SuggestionGroup[] {
  const map = new Map<string, SuggestionGroup>();
  for (const s of suggestions) {
    const key = JSON.stringify([s.wrong, s.correct]);
    if (!map.has(key)) map.set(key, {key, wrong: s.wrong, correct: s.correct, rows: []});
    map.get(key)!.rows.push(s);
  }
  return [...map.values()];
}

export function buildAdjudicationExport(input: {
  courseId: string;
  sessionId: string;
  decidedBy: string;
  sidecarGeneratedAt: string;
  suggestions: Suggestion[];
  decisions: Record<string, AdjudicationDecision>;
}): AdjudicationExport {
  const decisions = Object.values(input.decisions)
    .map((d) => {
      const s = input.suggestions.find((row) => row.id === d.suggestionId);
      if (!s) return null;
      return {
        suggestionId: s.id,
        sentenceId: s.sentenceId,
        decision: d.decision,
        wrong: s.wrong,
        correct: s.correct,
        offsets: s.offsets,
        expectedTextHash: s.expectedTextHash,
        decidedAt: d.decidedAt,
      };
    })
    .filter((d): d is AdjudicationExport['decisions'][number] => d !== null);
  return {
    schema: 'reader-adjudication-export/v1',
    version: 1,
    courseId: input.courseId,
    sessionId: input.sessionId,
    exportedAt: new Date().toISOString(),
    decidedBy: input.decidedBy,
    sidecarGeneratedAt: input.sidecarGeneratedAt,
    copyright: COPYRIGHT_LINE,
    decisions,
  };
}
