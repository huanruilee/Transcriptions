import {describe, expect, it} from 'vitest';
import {
  buildAdjudicationExport,
  decisionKey,
  groupSuggestions,
  parseDecisions,
  parseSuggestionSidecar,
  serializeDecisions,
  visibleSuggestions,
  type Suggestion,
} from '../../src/utils/suggestionSidecar';
import {COPYRIGHT_LINE} from '../../src/utils/citation';

const text = '般若波羅蜜多即是空性，此處誤作般若波羅密多。';
const wrong = '般若波羅密多';
const offset = text.indexOf(wrong);

function sidecar(suggestions: unknown[]) {
  return {
    schema: 'reader-suggestion-sidecar/v1',
    version: 1,
    courseId: 'cs-test',
    sessionId: '26',
    generatedAt: '2026-12-27T00:00:00.000Z',
    generator: {model: 'auto-fast', batchSize: 30, calls: 1},
    suggestions,
  };
}

const valid = {
  id: 'sg-1',
  sentenceId: 'seg-0001',
  start: 12,
  end: 20,
  originalText: text,
  expectedTextHash: 'a'.repeat(64),
  wrong,
  correct: '般若波羅蜜多',
  offsets: [offset],
  type: 'typo',
  reason: '術語用字',
  confidence: 'unambiguous',
  source: 'auto-fast:auto-fast',
  batchId: 'batch-1',
};

describe('parseSuggestionSidecar', () => {
  it('接受合法 sidecar 並保留欄位', () => {
    const rows = parseSuggestionSidecar(sidecar([valid]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({id: 'sg-1', wrong, correct: '般若波羅蜜多', type: 'typo', confidence: 'unambiguous'});
  });

  it('schema 不符或 version 錯誤回傳空陣列', () => {
    expect(parseSuggestionSidecar({...sidecar([valid]), schema: 'x'})).toEqual([]);
    expect(parseSuggestionSidecar({...sidecar([valid]), version: 2})).toEqual([]);
    expect(parseSuggestionSidecar(null)).toEqual([]);
  });

  it('缺欄位、型別不符、before=after、offsets 不吻合者丟棄', () => {
    const rows = parseSuggestionSidecar(
      sidecar([
        {...valid, id: ''},
        {...valid, id: 'sg-2', wrong: ''},
        {...valid, id: 'sg-3', correct: wrong},
        {...valid, id: 'sg-4', type: 'style'},
        {...valid, id: 'sg-5', confidence: 'medium'},
        {...valid, id: 'sg-6', offsets: [0]},
        {...valid, id: 'sg-7', offsets: []},
        {...valid, id: 'sg-8', originalText: undefined},
        {...valid, id: 'sg-9', reason: '  '},
      ]),
    );
    expect(rows).toEqual([]);
  });

  it('保留同句多筆建議', () => {
    const rows = parseSuggestionSidecar(sidecar([valid, {...valid, id: 'sg-2', wrong: '空性', correct: '空性（緣起）', offsets: [text.indexOf('空性')]}]));
    expect(rows).toHaveLength(2);
  });
});

describe('visibleSuggestions', () => {
  it('正文被改動（hash/原文不符）的建議不顯示', () => {
    const rows = parseSuggestionSidecar(sidecar([valid]));
    const map = new Map([['seg-0001', text]]);
    expect(visibleSuggestions(rows, map)).toHaveLength(1);
    expect(visibleSuggestions(rows, new Map([['seg-0001', '已改動的句子']]))).toEqual([]);
    expect(visibleSuggestions(rows, new Map())).toEqual([]);
  });
});

describe('裁決狀態與匯出', () => {
  it('decisionKey 依課程與講次分檔，既有 proofread key 不受影響', () => {
    expect(decisionKey('cs-a', '26')).toBe('reader-adjudication:v1:cs-a:26');
    expect(decisionKey('cs-a', '26')).not.toBe('reader-proofread:v1:cs-a');
  });

  it('decisions 序列化/解析 roundtrip，壞資料回空', () => {
    const stored = {'sg-1': {suggestionId: 'sg-1', sentenceId: 'seg-0001', decision: 'accept' as const, decidedAt: '2026-12-27T00:00:00.000Z', decidedBy: 'lee', expectedTextHash: 'h'}};
    expect(parseDecisions(serializeDecisions(stored))).toEqual(stored);
    expect(parseDecisions('not json')).toEqual({});
    expect(parseDecisions('[{"suggestionId":"sg-1","decision":"maybe","decidedAt":"x","expectedTextHash":"h"}]')).toEqual({});
  });

  it('groupSuggestions 依 wrong→correct 分組', () => {
    const rows = parseSuggestionSidecar(sidecar([valid, {...valid, id: 'sg-2', sentenceId: 'seg-0002'}]));
    const groups = groupSuggestions(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].rows).toHaveLength(2);
  });

  it('buildAdjudicationExport 只輸出已裁決且存在於 sidecar 的建議，附版權行', () => {
    const rows = parseSuggestionSidecar(sidecar([valid]));
    const exp = buildAdjudicationExport({
      courseId: 'cs-test',
      sessionId: '26',
      decidedBy: 'lee',
      sidecarGeneratedAt: '2026-12-27T00:00:00.000Z',
      suggestions: rows,
      decisions: {
        'sg-1': {suggestionId: 'sg-1', sentenceId: 'seg-0001', decision: 'accept', decidedAt: '2026-12-27T01:00:00.000Z', decidedBy: 'lee', expectedTextHash: 'a'.repeat(64)},
        'sg-unknown': {suggestionId: 'sg-unknown', sentenceId: 'seg-9', decision: 'reject', decidedAt: '2026-12-27T01:00:00.000Z', decidedBy: 'lee', expectedTextHash: 'h'},
      },
    });
    expect(exp.schema).toBe('reader-adjudication-export/v1');
    expect(exp.copyright).toBe(COPYRIGHT_LINE);
    expect(exp.copyright).toBe('版權屬原作者，此處僅自學參考用，禁止轉載。');
    expect(exp.decisions).toHaveLength(1);
    expect(exp.decisions[0]).toMatchObject({suggestionId: 'sg-1', decision: 'accept', wrong, correct: '般若波羅蜜多', offsets: [offset]});
  });
});

describe('Suggestion 型別', () => {
  it('五類建議與兩級信心皆可表示', () => {
    const types: Suggestion['type'][] = ['typo', 'terminology', 'punctuation', 'filler', 'homophone'];
    const conf: Suggestion['confidence'][] = ['unambiguous', 'context-guarded'];
    expect(new Set(types).size).toBe(5);
    expect(new Set(conf).size).toBe(2);
  });
});
