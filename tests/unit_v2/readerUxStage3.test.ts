import { describe, expect, it } from 'vitest';
import { buildCitationText, formatCitationTime, stripCitationAnnotations } from '../../src/utils/citation';
import { buildDeepLink, parseDeepLink, resolveSegmentAtTime } from '../../src/utils/deepLink';
import { buildTranscriptOverview, getOverviewEvidence } from '../../src/composables/useTranscriptOverview';

describe('Reader UX Stage 3 contracts', () => {
  it('parses integer timestamp and resolves containing, gap, and end segments', () => {
    expect(parseDeepLink('?t=600&segId=sent-2')).toEqual({ time: 600, sentenceId: 'sent-2' });
    const segments = [{ id: 'a', start: 10, end: 20 }, { id: 'b', start: 30, end: 40 }];
    expect(resolveSegmentAtTime(segments, 15)?.id).toBe('a');
    expect(resolveSegmentAtTime(segments, 25)?.id).toBe('a');
    expect(resolveSegmentAtTime(segments, 99)?.id).toBe('b');
    expect(parseDeepLink('?t=-1').time).toBeNull();
    expect(parseDeepLink('?t=1.5').time).toBeNull();
  });

  it('builds stable deep links with t as primary anchor', () => {
    expect(buildDeepLink('/Transcriptions/?course=x#session-22', 600, 'sent-2')).toBe('/Transcriptions/?course=x&t=600&segId=sent-2#session-22');
  });

  it('formats citations without uncertainty annotations or altered body text', () => {
    expect(formatCitationTime(3661)).toBe('1:01:01');
    expect(stripCitationAnnotations('正文 [疑:請聽] 保留')).toBe('正文 保留');
    expect(buildCitationText({ course: '朝聖正行', session: '第22講', title: '標題', speaker: '如性法師', time: 600, text: '正文 [待定:需聽]。', url: '/?t=600' })).toContain('「正文。」');
  });

  it('preserves structured overview evidence without changing the legacy text API', () => {
    const overview = buildTranscriptOverview({ contentOverview: { status: 'ai-reviewed', mainPoints: [{ text: '主旨', evidence: [{ sentenceId: 'seg-1', quote: '引文' }] }], discussionTopics: ['問題'], referenceViews: ['觀點'] } });
    expect(overview?.mainPoints).toEqual(['主旨']);
    expect(getOverviewEvidence(overview!, '主旨')).toEqual({ sentenceId: 'seg-1', quote: '引文' });
  });
});
