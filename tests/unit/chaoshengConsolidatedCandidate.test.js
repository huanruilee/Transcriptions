import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {computeSourceDigest} from '../../scripts/content_overview_pipeline.mjs';
const d=JSON.parse(fs.readFileSync(new URL('../../courses/20261129-朝聖正行開示/sessions/session_01.json',import.meta.url),'utf8'));
const ss=d.paragraphs.flatMap(p=>p.sentences), ix=new Map(ss.map(s=>[s.id,s]));
test('chaosheng consolidated candidate preserves every source ID/rawText/time tuple',()=>{
 assert.equal(ss.length,524);
 assert.equal(createHash('sha256').update(JSON.stringify(ss.map(s=>[s.id,s.rawText,s.start,s.end]))).digest('hex'),'18d695ad2d98a5194a70a7a71dec5230190248dbedc68ff9247d3cfa84131ac5');
});
test('nine scoped 依師 corrections preserve legitimate 師長',()=>{
 for(const [id,n] of [['seg-0150',2],['seg-0151',1],['seg-0157',1],['seg-0165',4],['seg-0394',1]]) assert.equal(ix.get(id).text.split('依師').length-1,n,id);
 assert.equal(ix.get('seg-0151').text.split('師長').length-1,2);
 assert.match(ix.get('seg-0098').text,/他第一念想到的是師長/);
});
test('single model-supported repetition removed without losing genuine 畢竟 transition',()=>{
 assert.equal(ix.get('seg-0098').text.split('所以先想到師長，這是很合理的。').length-1,1);
 assert.ok(ix.get('seg-0098').text.endsWith('所以先想到師長，這是很合理的。'));
 assert.ok(ix.get('seg-0099').text.startsWith('畢竟，他出家'));
});
test('candidate stays unconfirmed and all old/new unresolved sentences remain flagged',()=>{
 assert.equal(d.publicationState,'candidate-review-required');
 assert.equal(d.qualityReview.humanProofread,false);assert.equal(d.qualityReview.humanListened,null);
 for(const id of ['seg-0023','seg-0024','seg-0028','seg-0030','seg-0112','seg-0146','seg-0147','seg-0148','seg-0171','seg-0173','seg-0184','seg-0013','seg-0159','seg-0481']) assert.equal(ix.get(id).reviewNeeded,true,id);
 assert.equal(ss.filter(s=>s.reviewNeeded).length,14);
 assert.match(ix.get('seg-0013').text,/因緣具體/);assert.match(ix.get('seg-0159').text,/拿來的供養/);
 assert.ok(ix.get('seg-0481').text.endsWith('。'));assert.match(ix.get('seg-0171').text,/生起證量。$/);
});
test('spelling and overview evidence match current candidate',()=>{
 for(const [id,term] of [['seg-0002','菩提幫'],['seg-0097','心裡話'],['seg-0114','類型'],['seg-0201','希求解脫'],['seg-0202','希求解脫'],['seg-0388','只是']]) assert.ok(ix.get(id).text.includes(term),id);
 assert.equal(d.contentOverview.sourceDigest,computeSourceDigest(d));
 for(const group of ['mainPoints','discussionTopics','sections','referenceViews']) for(const item of d.contentOverview[group]??[]) for(const e of item.evidence??[]) assert.equal(e.quote,ix.get(e.sentenceId).text);
});
