import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSearchText,
  buildShard,
  queryShard,
  paragraphRecord,
  resolveMatchSentence,
  buildResultUrl,
  formatSearchTime,
  snippetParts,
} from '../../src/utils/crossSearchCore.js';
import { generateSearchIndex } from '../../scripts/search_index.mjs';

test('normalize: NFKC, variants, punctuation and spaces removed', () => {
  assert.equal(normalizeSearchText('緣起，性空。 裏面麼'), '緣起性空裡面么');
  assert.equal(normalizeSearchText('ＡＢＣ'), 'abc');
});

function fixtureShard() {
  const records = [
    paragraphRecord({
      sessionId: '01', sessionTitle: '第一講',
      paragraph: { id: 'p-1', start: 10, end: 60, sentences: [
        { id: 'seg-1', start: 10, text: '今天談緣起' },
        { id: 'seg-2', start: 20, text: '性空的道理，裡面有麼？' },
      ] },
    }),
    paragraphRecord({
      sessionId: '02', sessionTitle: '第二講',
      paragraph: { id: 'p-1', start: 0, end: 30, sentences: [
        { id: 'seg-1', start: 0, text: '空性與緣起互相成立' },
      ] },
    }),
  ];
  return buildShard({ courseId: 'demo', courseTitle: '示範課程', records });
}

test('query: cross-sentence term recalled, wrong order not matched', () => {
  const shard = fixtureShard();
  const hits = queryShard(shard, '緣起性空');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].record.sessionId, '01');
  assert.equal(queryShard(shard, '性空緣起').length, 0);
});

test('query: variant characters and single character', () => {
  const shard = fixtureShard();
  assert.equal(queryShard(shard, '裏面').length, 1);
  assert.equal(queryShard(shard, '麼').length, 1);
  assert.equal(queryShard(shard, '空').length, 2);
  assert.equal(queryShard(shard, '不存在的詞').length, 0);
  assert.equal(queryShard(shard, '，。').length, 0);
});

test('match resolves to the sentence containing the match start', () => {
  const shard = fixtureShard();
  const [hit] = queryShard(shard, '性空');
  const sentence = resolveMatchSentence(hit.record, hit.matchIndex);
  assert.equal(sentence.sentenceId, 'seg-2');
  assert.equal(sentence.startSec, 20);
});

test('result url carries course, t, segId and session hash', () => {
  const shard = fixtureShard();
  const [hit] = queryShard(shard, '緣起性空');
  const sentence = resolveMatchSentence(hit.record, hit.matchIndex);
  const url = buildResultUrl('/Transcriptions/', shard, hit.record, sentence);
  assert.equal(url, '/Transcriptions/?course=demo&t=10&segId=seg-1#session-01');
  assert.equal(formatSearchTime(20), '00:20');
  assert.equal(formatSearchTime(3725), '1:02:05');
});

test('generator: manifest and shards cover reader courses deterministically', () => {
  const first = generateSearchIndex(process.cwd());
  const second = generateSearchIndex(process.cwd());
  assert.deepEqual(first.manifest, second.manifest);
  assert.ok(first.manifest.courses.length >= 10);
  for (const course of first.manifest.courses) {
    const shard = first.shards.get(course.courseId);
    assert.ok(shard, course.courseId);
    assert.equal(shard.records.length, course.paragraphs);
    assert.ok(course.bytes > 0 && course.gzipBytes > 0);
    assert.equal(course.path, `search-index/${course.courseId}.json`);
  }
  // Spot-check recall against substring ground truth on one real shard.
  const shard = [...first.shards.values()].find(s => s.records.some(r => r.text.includes('菩提心')));
  assert.ok(shard);
  const expected = shard.records.filter(r => r.text.includes('菩提心')).length;
  assert.equal(queryShard(shard, '菩提心').length, expected);
});

test('snippet: normalized match highlights the actual span in original text', () => {
  // Punctuation inside the phrase: first-char anchor would highlight 無
  // in 勝義無 instead of the matching 無、自性 span.
  const parts = snippetParts('於勝義無及自性非有，故說無、自性。', '無自性');
  assert.equal(parts.match, '無、自性');
  // Variant folding: query 裏面 matches 裡面 in the original.
  assert.equal(snippetParts('這裡面有道理', '裏面').match, '裡面');
  // No normalized match: no highlight.
  assert.equal(snippetParts('緣起性空', '不存在').match, '');
});
