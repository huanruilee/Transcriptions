export interface TranscriptOverview {
  mainPoints: Array<string | OverviewItem>;
  discussionTopics: Array<string | OverviewItem>;
  referenceViews: Array<string | OverviewItem>;
  source: 'reviewed' | 'ai-reviewed' | 'derived';
  evidenceByText?: Record<string, { sentenceId?: string; quote?: string }>;
}

export interface OverviewItem {
  text: string;
  sentenceId?: string;
  quote?: string;
}
const evidenceRegistry = new WeakMap<object, Record<string, { sentenceId?: string; quote?: string }>>();
export function getOverviewEvidence(overview: TranscriptOverview, text: string) { return evidenceRegistry.get(toRaw(overview))?.[text]; }

interface EvidenceBearingOverviewItem {
  text?: string;
  evidence?: Array<{ sentenceId?: string; quote?: string }>;
}

interface OverviewInput {
  contentOverview?: {
    schemaVersion?: number;
    status?: string;
    sourceTranscriptId?: string;
    sourceDigest?: string;
    generatedBy?: string;
    coveragePolicy?: string;
    aiGenerated?: boolean;
    humanReviewed?: boolean;
    review?: {
      reviewedBy?: string;
      sourceDigest?: string;
      fully_read?: boolean;
      receiptSha256?: string;
      items?: Array<{ group?: string; index?: number; verdict?: string }>;
    };
    mainPoints?: Array<string | EvidenceBearingOverviewItem>;
    discussionTopics?: Array<string | EvidenceBearingOverviewItem>;
    referenceViews?: Array<string | EvidenceBearingOverviewItem>;
  };
  discussionQuestions?: Array<{
    displayQuestion?: string;
    rawQuestion?: string;
    teacherSummary?: { items?: string[] };
  }>;
  paragraphs?: Array<{
    heading?: string | null;
    teacherSummary?: { items?: string[] } | null;
  }>;
  summary?: string;
}

interface SessionOverviewMeta {
  title?: string;
  summary?: string;
}

const MAX_ITEMS = 5;
const MAX_MAIN_POINTS = 4;

function isReviewedCodexLecture(overview: OverviewInput['contentOverview']): boolean {
  if (!overview || overview.generatedBy !== 'Codex-source-bound'
    || overview.status !== 'ai-reviewed' || overview.coveragePolicy !== 'lecture-complete'
    || overview.aiGenerated !== true || overview.humanReviewed !== false
    || overview.review?.reviewedBy !== 'Independent-Codex-content-QA'
    || overview.review.fully_read !== true
    || !/^sha256:[a-f0-9]{64}$/.test(overview.sourceDigest || '')
    || overview.review.sourceDigest !== overview.sourceDigest
    || !/^sha256:[a-f0-9]{64}$/.test(overview.review.receiptSha256 || '')) return false;
  const groups = ['mainPoints', 'discussionTopics', 'referenceViews'] as const;
  const limits = [[2, 7], [3, 7], [1, 4]];
  if (groups.some((group, i) => !Array.isArray(overview[group])
    || overview[group]!.length < limits[i][0] || overview[group]!.length > limits[i][1])) return false;
  const expected = groups.flatMap(group => overview[group]!.map((_, index) => `${group}:${index}`));
  const items = overview.review.items;
  if (!Array.isArray(items) || items.some(item => !item || typeof item !== 'object')) return false;
  const keys = items.map(item => `${item.group}:${item.index}`);
  // The release audit verifies the digest against source text. These bindings
  // retain its reviewed display extent; neither digest is a human approval.
  return expected.length <= 18 && keys.length === expected.length
    && new Set(keys).size === expected.length
    && items.every(item => Number.isInteger(item.index)
      && expected.includes(`${item.group}:${item.index}`) && item.verdict === 'supported');
}

function normalizeItems(values: unknown[], limit = MAX_ITEMS, evidenceByText?: Record<string, { sentenceId?: string; quote?: string }>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const value of values) {
    const rawText = typeof value === 'string'
      ? value
      : (value && typeof value === 'object' && 'text' in value ? value.text : '');
    if (typeof rawText !== 'string') continue;
    const text = rawText.replace(/\s+/g, ' ').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    const evidence = value && typeof value === 'object' ? value as EvidenceBearingOverviewItem : {};
    const sentenceId = evidence.evidence?.[0]?.sentenceId;
    const quote = evidence.evidence?.[0]?.quote;
    if (sentenceId || quote) evidenceByText && (evidenceByText[text] = { sentenceId, quote });
    result.push(text);
    if (result.length >= limit) break;
  }

  return result;
}

function cleanHeading(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/^【(?:科判導讀|科判)】\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSummary(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  const separator = text.indexOf('・');
  return separator >= 0 ? text.slice(separator + 1).trim() : text;
}

function questionContext(value: string): string {
  const text = value.replace(/^第[一二三四五六七八九十\d]+題[：:、]?\s*/, '').trim();
  const marker = text.search(/[，。；]?請問/);
  if (marker >= 10) return text.slice(0, marker).replace(/[，。；\s]+$/, '');
  return text;
}

function mainPointFromHeading(value: string): string {
  const looksLikeQuestion = /[？?]|請問|^(?:為何|如何|是否)/.test(value);
  if (!looksLikeQuestion) return value;
  const context = questionContext(value);
  if (context.length <= 52) return context;
  return `${context.slice(0, 51).replace(/[，。；、\s]+$/, '')}…`;
}

export function buildTranscriptOverview(
  data: OverviewInput,
  session: SessionOverviewMeta = {},
): TranscriptOverview | null {
  const explicit = data.contentOverview;
  const evidenceByText: Record<string, { sentenceId?: string; quote?: string }> = {};
  const questions = Array.isArray(data.discussionQuestions) ? data.discussionQuestions : [];
  const paragraphs = Array.isArray(data.paragraphs) ? data.paragraphs : [];
  const headings = normalizeItems(
    paragraphs.map((paragraph) => mainPointFromHeading(cleanHeading(paragraph.heading))),
    MAX_MAIN_POINTS,
  );
  const questionTexts = normalizeItems(questions.map((question) => (
    question.displayQuestion || question.rawQuestion || ''
  )));
  const questionContexts = normalizeItems(
    questionTexts.map((question) => mainPointFromHeading(question)),
    MAX_MAIN_POINTS,
  );
  const teacherViews = normalizeItems([
    ...questions.flatMap((question) => question.teacherSummary?.items || []),
    ...paragraphs.flatMap((paragraph) => paragraph.teacherSummary?.items || []),
  ]);
  const summary = cleanSummary(data.summary || session.summary || '');

  // Published full-lecture coverage has already passed source-bound review;
  // do not clip its closing topics using the derived-suggestion limit.
  const explicitLimit = (explicit?.generatedBy === 'Xiaofa-auto-smart'
    && explicit.status === 'ai-reviewed'
    && explicit.coveragePolicy === 'lecture-complete') || isReviewedCodexLecture(explicit) ? 7 : MAX_ITEMS;
  const explicitMain = normalizeItems(explicit?.mainPoints || [], explicitLimit, evidenceByText);
  const explicitTopics = normalizeItems(explicit?.discussionTopics || [], explicitLimit, evidenceByText);
  const explicitViews = normalizeItems(explicit?.referenceViews || [], MAX_ITEMS, evidenceByText);
  const hasCompleteExplicit = explicitMain.length > 0
    && explicitTopics.length > 0
    && explicitViews.length > 0;

  const mainPoints = explicitMain.length
    ? explicitMain
    : (headings.length ? headings : (questionContexts.length ? questionContexts : normalizeItems([summary])));
  const discussionTopics = explicitTopics.length
    ? explicitTopics
    : (questionTexts.length ? questionTexts : (summary ? [summary] : headings));
  const referenceViews = explicitViews.length
    ? explicitViews
    : (teacherViews.length ? teacherViews : (summary ? [summary] : headings));

  if (mainPoints.length + discussionTopics.length + referenceViews.length === 0) return null;

  const result: TranscriptOverview = {
    mainPoints,
    discussionTopics,
    referenceViews,
    source: hasCompleteExplicit
      ? (explicit?.status === 'ai-reviewed' ? 'ai-reviewed' : 'reviewed')
      : 'derived',
  };
  evidenceRegistry.set(result, evidenceByText);
  return result;
}
import { toRaw } from 'vue';
