import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSessionCandidates, ruleMatches } from '../../scripts/adjudication_sidecar.mjs';
const rule = { wrong: '樂壽', correct: '樂受', confidence: 'unambiguous', source: 'fixture' };
const doc = { sentences: [{ id: 's1', start: 0, end: 5, text: '樂壽與樂壽', rawText: '不可改' }] };
test('sidecar preserves source, captures occurrences, context and SHA256 of exact text', () => {
 const before = JSON.stringify(doc);
 const rows = buildSessionCandidates({courseId:'c',sessionId:'01',status:'candidate',document:doc,rules:[rule]});
 assert.equal(rows.length, 1); assert.deepEqual(rows[0].offsets,[0,3]);
 assert.match(rows[0].expectedTextHash,/^[a-f0-9]{64}$/);
 assert.equal(rows[0].text,'樂壽與樂壽'); assert.equal(JSON.stringify(doc),before);
});
test('published/final excluded unless sentence explicitly requires review; unknown is eligible for adjudication only', () => {
 for (const status of ['published','confirmed','final']) assert.equal(buildSessionCandidates({courseId:'c',sessionId:'01',status,document:doc,rules:[rule]}).length,0);
 assert.equal(buildSessionCandidates({courseId:'c',sessionId:'01',status:'unknown',document:doc,rules:[rule]}).length,1);
});
test('context guards are mandatory and negatives veto even positive contexts', () => {
 const guarded={wrong:'醫師',correct:'依止',confidence:'context-guarded',guardKeywords:['師長'],negativeExamples:['看醫師'],source:'fixture'};
 assert.equal(ruleMatches(guarded,'醫師'),false);
 assert.equal(ruleMatches(guarded,'依靠師長而非看醫師'),false);
 assert.equal(ruleMatches(guarded,'對師長的醫師'),true);
});
import fs from 'node:fs';
import {generateSidecars} from '../../scripts/adjudication_sidecar.mjs';
test('production lexicon vetoes all doctrinal negative examples and is deterministic',()=>{
 const rules=JSON.parse(fs.readFileSync('config/adjudication-lexicon.json','utf8')).courses['20261129-chaosheng-zhengxing'];
 const negatives=JSON.parse(fs.readFileSync('config/doctrinal-disambiguation-rules.json','utf8')).rules.map(r=>r.negative_example);
 for(const rule of rules)for(const negative of [...negatives,...(rule.negativeExamples||[])])assert.equal(ruleMatches(rule,negative),false,negative);
 const first=generateSidecars();assert.deepEqual(generateSidecars(),first);
 const rows=first['20261129-chaosheng-zhengxing'].candidates;assert.ok(rows.length>0);
 assert.ok(rows.every(r=>['unambiguous','context-guarded'].includes(r.confidence)));
 assert.ok(rows.some(r=>r.confidence==='context-guarded'));
 // 2026-12-16 session_07（龍洞）修復：樂壽→樂受、苦壽→苦受等 unambiguous 規則已套用於正文，
 // 該講不再留有 unambiguous 候選（sidecar 收斂為待裁決的 context-guarded 殘項）。
 // 詞庫本身仍須保有 unambiguous 規則，且 ruleMatches 的 unambiguous 行為由上方 fixture 測試驗證。
 assert.ok(rules.some(r=>r.confidence==='unambiguous'));
 assert.ok(rules.filter(r=>r.confidence==='unambiguous').every(r=>ruleMatches(r,r.wrong)));
});
