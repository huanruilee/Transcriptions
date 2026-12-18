import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSession } from '../../scripts/audit_reading_quality.mjs';
import { timelineReport } from '../../scripts/check_sentence_timeline.mjs';
function fixture(notice='迴圈、時間重疊與倒退待聽核', flagged=true) {
 return {qualityReview:{readerNotice:notice},paragraphs:[{id:'p1',start:0,end:4,sentences:[0,2,1,3].map((start,i)=>({id:`s${i}`,start,end:start+1,text:'我們應當認真修學佛法。',rawText:'我們應當認真修學佛法。',reviewNeeded:flagged}))}]};
}
test('disclosed fully flagged loop warns; incomplete flags or disclosure still block',()=>{
 const good=auditSession(fixture());
 assert.ok(!good.violations.some(v=>v.code==='WHISPER_HALLUCINATION'));
 assert.ok(good.warnings.some(v=>v.message.includes('disclosed-loop')));
 for(const s of [fixture('',true),fixture(undefined,false)]) assert.ok(auditSession(s).violations.some(v=>v.code==='WHISPER_HALLUCINATION'));
 const partial=fixture();partial.paragraphs[0].sentences[0].reviewNeeded=false;
 assert.ok(auditSession(partial).violations.some(v=>v.code==='WHISPER_HALLUCINATION'));
 const phrase=fixture();phrase.paragraphs[0].sentences.forEach(s=>s.text='明鏡與點點欄目。');
 assert.ok(auditSession(phrase).violations.some(v=>v.code==='WHISPER_HALLUCINATION'));
});
test('disclosed fully flagged reversal warns; incomplete flags or disclosure still fail',()=>{
 const good=timelineReport(fixture());assert.equal(good.pass,true);assert.equal(good.nonMonotonicStarts,1);assert.equal(good.disclosedNonMonotonicStarts.length,1);
 for(const s of [fixture('',true),fixture(undefined,false)]) assert.equal(timelineReport(s).pass,false);
 const partial=fixture();partial.paragraphs[0].sentences[1].reviewNeeded=false;assert.equal(timelineReport(partial).pass,false);
 const shared=fixture();shared.paragraphs[0].sentences[2].start=2;assert.equal(timelineReport(shared).pass,false);
});
