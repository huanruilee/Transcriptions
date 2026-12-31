import fs from 'node:fs';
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

test('generator: manifest and shards cover reader courses deterministically', async () => {
  const first = await generateSearchIndex(process.cwd());
  const second = await generateSearchIndex(process.cwd());
  assert.deepEqual(first.manifest, second.manifest);
  const excluded = new Set(['cs-31a390d2b7f08ec2edb01da1b97e4b314d997111', 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770']);
  const catalog = JSON.parse(fs.readFileSync('courses/catalog.json', 'utf8')).courses;
  assert.deepEqual(new Set(first.manifest.courses.map(c => c.courseId)), new Set(catalog.filter(c => !excluded.has(c.id)).map(c => c.id)));
  for (const shard of first.shards.values()) assert.ok(!excluded.has(shard.courseId));
  for (const course of first.manifest.courses) {
    const shard = {records: course.shards.flatMap(part=>first.shards.get(part.path.split("/").pop().replace(".json", "")).records)};
    assert.ok(shard, course.courseId);
    assert.equal(shard.records.length, course.paragraphs);
    assert.ok(course.bytes > 0 && course.gzipBytes > 0);
    assert.equal(course.path, `search-index/${course.courseId}.json`);
  }
  const terms='緣起性空 菩提心 空正見 道次第 出離心 菩薩行 六度 般若 唯識 中觀 應成派 自續派 量論 現量 比量 自利 利他 迴向 皈依 業果 輪迴 涅槃 煩惱 無明 我執 法執 二諦 勝義諦 世俗諦 依他起 遍計所執 圓成實'.split(' ');
  let expectedTotal=0,actualTotal=0;
  for(const shard of first.shards.values())for(const term of terms){
    const expected=shard.records.filter(r=>r.text.includes(normalizeSearchText(term)));
    const hits=queryShard(shard,term).map(h=>h.record);
    assert.deepEqual(hits,expected,`${shard.courseId}:${term}`);
    expectedTotal+=expected.length;actualTotal+=hits.length;
  }
  for(const course of first.manifest.courses)for(const part of course.shards)assert.ok(part.gzipBytes<=2*1024*1024);
  console.log(JSON.stringify({terms:terms.length,expected:expectedTotal,actual:actualTotal,falsePositives:0}));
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

test('bundle emits only manifest and cached gzip; session metadata is a safe whitelist',async()=>{
 const {searchIndexPlugin}=await import('../../scripts/search_index.mjs');
 const allAssets=[];await searchIndexPlugin().generateBundle.call({emitFile:a=>allAssets.push(a)});
 // 公開產物沿用原斷言；獨立驗證新增的隱藏產物，不混入公開 manifest。
 const assets=allAssets.filter(a=>!a.fileName.startsWith('search-index/hidden/'));
 const hiddenAssets=allAssets.filter(a=>a.fileName.startsWith('search-index/hidden/'));
 assert.deepEqual(hiddenAssets.filter(a=>a.fileName.endsWith('.json')).map(a=>a.fileName),['search-index/hidden/manifest.json']);
 const hiddenManifest=JSON.parse(hiddenAssets.find(a=>a.fileName==='search-index/hidden/manifest.json').source);
 assert.equal(hiddenManifest.scope,'hidden');assert.equal(hiddenManifest.courses.length,2);
 for(const c of hiddenManifest.courses)for(const part of c.shards){
  assert.ok(part.path.startsWith('search-index/hidden/'));
  assert.equal(hiddenAssets.find(a=>a.fileName===part.path+'.gz.bin').source.length,part.gzipBytes);
 }
 assert.deepEqual(assets.filter(a=>a.fileName.endsWith('.json')).map(a=>a.fileName),['search-index/manifest.json']);
 const manifest=JSON.parse(assets.find(a=>a.fileName.endsWith('manifest.json')).source);
 const allowed=['sessionId','title','trustTier','qualityTier','transcriptStatus','reviewStatus','status','transcriptPublicationState','publicationState'];
 for(const c of manifest.courses){
  for(const s of c.sessionList)for(const key of Object.keys(s))assert.ok(allowed.includes(key),key);
  for(const part of c.shards)assert.equal(assets.find(a=>a.fileName===part.path+'.gz.bin').source.length,part.gzipBytes);
 }
 const {projectSearchSession}=await import('../../scripts/search_index.mjs');
 assert.deepEqual(projectSearchSession({sessionId:'01',title:'甲[旁註:秘密]',summary:'秘密',dateBasis:'秘密',extra:{secret:true},status:'candidate'},{}),{sessionId:'01',title:'甲',status:'candidate'});
});
