import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, paragraphRecords, score, buildGrams, queryGrams } from '../../scripts/lib/stage5_search.mjs';

test('variants, punctuation, whitespace and compatibility forms share search keys', () => {
  assert.equal(normalize('裏 裡，甚麼？么 Ａ'), '裡裡甚么么a');
});
test('records preserve display text, stable identity and integer seek time', () => {
  const records = paragraphRecords('c', {sessionId:'s',title:'title',paragraphs:[
    {id:'p1',start:1.9,end:5.2,sentences:[{id:'s1',text:'菩提，心。',rawText:'RAW'}]},
    {id:'p2',start:1.9,end:6,sentences:[{id:'s2',text:'裏面'}]}
  ]});
  assert.equal(records[0].text,'菩提心');
  assert.equal(records[0].originalText,'菩提，心。');
  assert.equal(records[0].startSec,1);
  assert.equal(new URL(records[0].url,'https://example.org').searchParams.get('t'),'1');
  assert.notEqual(records[0].id,records[1].id);
  assert.equal(new URL(records[0].url,'https://example.org').hash,'#session-s');
  assert.throws(()=>paragraphRecords('c',{sessionId:'s',paragraphs:[{id:'p',start:null,end:3,sentences:[{text:'有字'}]}]}));
});
test('recall counts intersection, deduplicates, exposes false positives and absent terms', () => {
  assert.deepEqual(score(['a','b'],['b','b','c']),{expected:2,returned:2,truePositive:1,falsePositive:1,recall:0.5});
  assert.equal(score([],[]).recall,null);
});
test('bigram intersection verifies substring, variants and single-character queries', () => {
  const rows=[{text:normalize('菩提，心裏')},{text:'菩提與提心'},{text:'菩提心'}];
  const grams=buildGrams(rows);
  assert.deepEqual(queryGrams(rows,grams,'菩提心'),[0,2]);
  assert.deepEqual(queryGrams(rows,grams,'心裡'),[0]);
  assert.deepEqual(queryGrams(rows,grams,'心'),[0,1,2]);
});

test('persisted course shards retain exact recall without cross-gram false positives', async () => {
  const { mkdtemp,rm }=await import('node:fs/promises');
  const { tmpdir }=await import('node:os');
  const { join }=await import('node:path');
  const { evaluateFallback }=await import('../../scripts/lib/stage5_fallback.mjs');
  const out=await mkdtemp(join(tmpdir(),'stage5-search-'));
  try {
    const rows=[{id:'a',course:'c1',text:'菩提心'},{id:'b',course:'c1',text:'菩提與提心'},{id:'c',course:'c2',text:'菩提心'}];
    const result=await evaluateFallback(rows,['菩提心'],out);
    assert.equal(result.shards.length,2);
    assert.equal(result.recall,1);
    assert.equal(result.falsePositive,0);
    assert.equal(result.details[0].truePositive,2);
    assert.ok(result.totalBytes>0);
  } finally {await rm(out,{recursive:true,force:true});}
});
