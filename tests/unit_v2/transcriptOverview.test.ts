import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildTranscriptOverview } from '../../src/composables/useTranscriptOverview';

describe('transcript overview contract', () => {
  it('prefers an explicitly reviewed overview and removes duplicate or blank bullets', () => {
    const overview = buildTranscriptOverview(
      {
        contentOverview: {
          mainPoints: [' 量與所量的關係 ', '量與所量的關係', ''],
          discussionTopics: ['現量是否必須離分別？'],
          referenceViews: ['現量離分別，且不錯亂。'],
        },
        paragraphs: [{ heading: '不應覆蓋人工摘要', sentences: [] }],
      },
      { title: '第 32 講', summary: '課程層級摘要' },
    );

    expect(overview).toEqual({
      mainPoints: ['量與所量的關係'],
      discussionTopics: ['現量是否必須離分別？'],
      referenceViews: ['現量離分別，且不錯亂。'],
      source: 'reviewed',
    });
  });

  it('renders evidence-bearing MiniMax summaries only as AI reviewed after pipeline review', () => {
    const overview = buildTranscriptOverview({
      contentOverview: {
        schemaVersion: 1,
        status: 'ai-reviewed',
        sourceTranscriptId: 'si-nian-zhu/session_01',
        sourceDigest: 'sha256:test',
        generatedBy: 'MiniMax-M3',
        mainPoints: [
          {
            text: '本講說明念是明記不忘，慧是如實觀察。',
            evidence: [{ sentenceId: 'seg-014', quote: '慧是觀察的意思。' }],
          },
        ],
        discussionTopics: [
          {
            text: '念與慧在修習四念住時如何配合？',
            evidence: [{ sentenceId: 'seg-015', quote: '念是明記不忘的意思。' }],
          },
        ],
        referenceViews: [
          {
            text: '以念令所緣不忘，再由慧加以觀察。',
            evidence: [{ sentenceId: 'seg-015', quote: '念是明記不忘的意思。' }],
          },
        ],
      },
    });

    expect(overview).toEqual({
      mainPoints: ['本講說明念是明記不忘，慧是如實觀察。'],
      discussionTopics: ['念與慧在修習四念住時如何配合？'],
      referenceViews: ['以念令所緣不忘，再由慧加以觀察。'],
      source: 'ai-reviewed',
    });
  });

  it('builds a source-grounded overview from headings, questions, and teacher summaries', () => {
    const overview = buildTranscriptOverview(
      {
        discussionQuestions: [
          {
            displayQuestion: '本講以森林譬喻說明依蘊假立的我。請問森林在何種意義下存在？',
            teacherSummary: {
              items: [
                '森林需要支分聚合與分別假立，兩個條件缺一不可。',
                '「找不到」不等於世俗名言中的不存在。',
              ],
            },
          },
        ],
        paragraphs: [
          { heading: '【科判導讀】依蘊假立', sentences: [] },
          { heading: '【科判導讀】森林譬喻', sentences: [] },
        ],
      },
      { title: '第 27 講（下）' },
    );

    expect(overview.mainPoints).toEqual(['依蘊假立', '森林譬喻']);
    expect(overview.discussionTopics).toEqual([
      '本講以森林譬喻說明依蘊假立的我。請問森林在何種意義下存在？',
    ]);
    expect(overview.referenceViews).toEqual([
      '森林需要支分聚合與分別假立，兩個條件缺一不可。',
      '「找不到」不等於世俗名言中的不存在。',
    ]);
    expect(overview.source).toBe('derived');
  });

  it('uses existing session metadata as the safe fallback for lecture transcripts', () => {
    const overview = buildTranscriptOverview(
      {
        paragraphs: [
          { heading: '【科判導讀】第六現前地概覽', sentences: [] },
          { heading: '般若波羅蜜多增勝', sentences: [] },
        ],
      },
      {
        title: '第 2A 堂',
        summary: '甲二 釋禮敬 ・ 本講解釋第六現前地的名稱由來、般若波羅蜜多的重要性，以及緣起真實性的現見。',
      },
    );

    expect(overview.mainPoints).toEqual(['第六現前地概覽', '般若波羅蜜多增勝']);
    expect(overview.discussionTopics).toEqual([
      '本講解釋第六現前地的名稱由來、般若波羅蜜多的重要性，以及緣起真實性的現見。',
    ]);
    expect(overview.referenceViews).toEqual([
      '本講解釋第六現前地的名稱由來、般若波羅蜜多的重要性，以及緣起真實性的現見。',
    ]);
  });

  it('returns no overview for a pending transcript with no grounded content', () => {
    expect(buildTranscriptOverview({ paragraphs: [] }, { title: '影片待轉錄' })).toBeNull();
  });

  it('provides all three overview groups for every published transcript', () => {
    const coursesRoot = path.resolve('courses');
    const failures: string[] = [];

    for (const courseDirectory of fs.readdirSync(coursesRoot)) {
      const coursePath = path.join(coursesRoot, courseDirectory, 'course.json');
      if (!fs.existsSync(coursePath)) continue;
      const course = JSON.parse(fs.readFileSync(coursePath, 'utf8'));

      for (const session of course.sessions || []) {
        if (session.transcriptStatus === 'not-transcribed') continue;
        const transcriptPath = path.join(
          coursesRoot,
          courseDirectory,
          'sessions',
          `session_${session.sessionId}.json`,
        );
        if (!fs.existsSync(transcriptPath)) continue;
        const transcript = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
        const overview = buildTranscriptOverview(transcript, session);
        if (!overview
          || overview.mainPoints.length === 0
          || overview.discussionTopics.length === 0
          || overview.referenceViews.length === 0) {
          failures.push(`${courseDirectory}/${session.sessionId}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });
});

it('shows the complete reviewed Xiaofa lecture guide including its final topics', () => {
  const data = { contentOverview: {
    generatedBy: 'Xiaofa-auto-smart', status: 'ai-reviewed', coveragePolicy: 'lecture-complete',
    mainPoints: ['僧團', '苦諦', '前後世', '暇滿', '找出問題', '聞法觸動', '證悟條件'].map((text, i) => ({ text, evidence: [{ sentenceId: `s-${i}`, quote: text }] })),
    discussionTopics: ['避苦？', '無常？', '障礙？', '假立？', '串習？', '啟發？'],
    referenceViews: ['洗碗譬喻', '比價譬喻', '佛像譬喻'],
  } };
  const overview = buildTranscriptOverview(data, {});
  expect(overview?.mainPoints).toEqual(data.contentOverview.mainPoints.map(i => i.text));
  expect(overview?.discussionTopics).toEqual(data.contentOverview.discussionTopics);
  expect(overview?.source).toBe('ai-reviewed');
  const legacy = structuredClone(data); legacy.contentOverview.generatedBy = 'MiniMax-M3';
  expect(buildTranscriptOverview(legacy, {})?.mainPoints).toHaveLength(5);
  const noCoverage = structuredClone(data); noCoverage.contentOverview.coveragePolicy = '';
  expect(buildTranscriptOverview(noCoverage, {})?.mainPoints).toHaveLength(5);
});

it('shows all seven source-bound Codex main points only with complete independent review evidence', () => {
  const sourceDigest = `sha256:${'a'.repeat(64)}`;
  const mainPoints = ['僧團', '苦諦', '前後世', '暇滿', '找出問題', '聞法觸動', '證悟條件'].map((text, i) => ({ text, evidence: [{ sentenceId: `s-${i}`, quote: text }] }));
  const discussionTopics = ['避苦？', '無常？', '障礙？'].map(text => ({ text }));
  const referenceViews = [{ text: '譬喻' }];
  const review = {
    reviewedBy: 'Independent-Codex-content-QA', fully_read: true,
    sourceDigest, receiptSha256: `sha256:${'b'.repeat(64)}`,
    items: Object.entries({ mainPoints, discussionTopics, referenceViews }).flatMap(([group, items]) => items.map((_, index) => ({ group, index, verdict: 'supported' }))),
  };
  const data = { contentOverview: {
    generatedBy: 'Codex-source-bound', status: 'ai-reviewed', coveragePolicy: 'lecture-complete',
    aiGenerated: true, humanReviewed: false, sourceDigest, review,
    mainPoints, discussionTopics, referenceViews,
  } };
  expect(buildTranscriptOverview(data, {})?.mainPoints).toEqual(mainPoints.map(i => i.text));
  const mutations: Array<(o: typeof data.contentOverview) => void> = [
    o => { o.review.fully_read = false; },
    o => { o.review.sourceDigest = `sha256:${'0'.repeat(64)}`; },
    o => { o.review.items.pop(); },
    o => { o.review.receiptSha256 = ''; },
    o => { o.review.reviewedBy = 'Codex-source-bound'; },
    o => { o.humanReviewed = true; },
    o => { o.aiGenerated = false; },
    o => { o.review.items[0].verdict = 'unsupported'; },
    o => { o.sourceDigest = 'invalid'; },
    o => { o.review.items = undefined as never; },
    o => { o.mainPoints.push({ text: '第八點', evidence: [] }); },
  ];
  for (const mutate of mutations) {
    const invalid = structuredClone(data); mutate(invalid.contentOverview);
    expect(buildTranscriptOverview(invalid, {})?.mainPoints).toHaveLength(5);
  }
});
