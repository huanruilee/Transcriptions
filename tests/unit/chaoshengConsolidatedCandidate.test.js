import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {computeSourceDigest} from '../../scripts/content_overview_pipeline.mjs';
const d=JSON.parse(fs.readFileSync(new URL('../../courses/20261129-朝聖正行開示/sessions/session_01.json',import.meta.url),'utf8'));
const ss=d.paragraphs.flatMap(p=>p.sentences), ix=new Map(ss.map(s=>[s.id,s]));
test('chaosheng consolidated candidate preserves every source ID/rawText/time tuple',()=>{
 // 2026-12-27 第01講校讀：7 組跨句合併（seg-0057/0058、0092/0093、0100/0101、0145/0146、0175/0176、0273/0274、0370/0371），
 // 524→517 句；rawText 逐字串接與合併前完全相同（concat sha256 不變），時間起訖覆蓋範圍不變。
 assert.equal(ss.length,517);
 assert.equal(createHash('sha256').update(ss.map(s=>s.rawText).join('')).digest('hex'),'2ffd354f64afa4e70812bc878d3c56b76cf593a8947b120091002e27e71eac93');
 assert.equal(createHash('sha256').update(JSON.stringify(ss.map(s=>[s.id,s.rawText,s.start,s.end]))).digest('hex'),'2b4151a4839ee3380b169e648c8de0bd8846c7bcccf73429fe172a646b567e94');
 for(const id of ['seg-0057','seg-0092','seg-0100','seg-0145','seg-0175','seg-0273','seg-0370']) assert.ok(Array.isArray(ix.get(id).sourceSentenceIds)&&ix.get(id).sourceSentenceIds.length===2,id);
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
 // 2026-12-29 新共識流程（候選→guardrail→獨立 review→裁決→agy）再校：新增 6 句待核
 // （seg-0002 菩提邦、seg-0273/0278/0280/0306/0370），原 12 句全部保留。
 // 2026-12-30 v2 全量重跑（18 批／517 句）：review 未達共識且裁決未翻正 2 句留待核
 // （seg-0145「讓你們自己用功啊」句號／問號、seg-0491「一個祖師大德們」衍字），18→20。
 // 2026-12-31 badge 共識覆核（Lee 裁示：無異議拿掉、裁決不了標待核）：seg-0145（句號／問號偏好）
 // 與 seg-0370（逗號／句號偏好）經 A/B 裁決一致判無實質未決疑義而解除，20→18；其餘 18 句皆仍有音訊類未決疑義。
 // 2027-01-02 flag_closeout 批次收尾：5 句 v1/v2 rejected_final 誤升待核
 // （seg-0273/0278/0280/0306/0491）標記 reviewDecision='cleared' 解除，18→13。
 for(const id of ['seg-0002','seg-0012','seg-0013','seg-0017','seg-0023','seg-0024','seg-0028','seg-0029','seg-0030','seg-0057','seg-0134','seg-0171','seg-0173']) assert.equal(ix.get(id).reviewNeeded,true,id);
 assert.equal(ss.filter(s=>s.reviewNeeded).length,13);
 for(const id of ['seg-0273','seg-0278','seg-0280','seg-0306','seg-0491']){assert.equal(ix.get(id).reviewNeeded,false,id);assert.equal(ix.get(id).reviewDecision,'cleared',id);}
 for(const id of ['seg-0112','seg-0147','seg-0148','seg-0159','seg-0184','seg-0481']) assert.equal(ix.get(id).reviewNeeded,false,id);
 assert.match(ix.get('seg-0013').text,/因緣具體/);assert.match(ix.get('seg-0159').text,/拿來的供養/);
 assert.ok(ix.get('seg-0481').text.endsWith('？'));assert.match(ix.get('seg-0171').text,/生起證量。$/);
});
test('spelling and overview evidence match current candidate',()=>{
 for(const [id,term] of [['seg-0002','菩提邦'],['seg-0097','心裡話'],['seg-0114','類型'],['seg-0201','希求解脫'],['seg-0202','希求解脫'],['seg-0388','只是']]) assert.ok(ix.get(id).text.includes(term),id);
 assert.equal(d.contentOverview.sourceDigest,computeSourceDigest(d));
 for(const group of ['mainPoints','discussionTopics','sections','referenceViews']) for(const item of d.contentOverview[group]??[]) for(const e of item.evidence??[]) assert.equal(e.quote,ix.get(e.sentenceId).text);
});
