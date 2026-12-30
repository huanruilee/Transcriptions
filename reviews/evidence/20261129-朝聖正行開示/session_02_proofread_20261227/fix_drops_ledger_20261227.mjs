#!/usr/bin/env node
// 回應 Codex 第三輪 P2（78c41071）：drops ledger 補 seg-0339「其實這就是苦行。」與
// seg-0349「就像毛毛蟲在啃桑葉一樣。」，同步合計與公開揭露（readerNotice／
// readerBodyDrops／PENDING_REVIEW §D-2／quality page）。
import fs from 'node:fs';
import path from 'node:path';
import {computeSourceDigest} from '../../../../scripts/content_overview_pipeline.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FILE = path.join(ROOT, 'courses/20261129-朝聖正行開示/sessions/session_02.json');
const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const drops = doc._meta.sentenceSplit.textRawTextChunkDrops;
const has = id => drops.items.some(x => x.sentenceId === id);
if (!has('seg-0339')) {
  drops.items.push({
    sentenceId: 'seg-0339',
    chunk: '其實這就是苦行。',
    class: '刪重複（raw 內重複、正文保留一次）',
  });
}
if (!has('seg-0349')) {
  drops.items.push({
    sentenceId: 'seg-0349',
    chunk: '就像毛毛蟲在啃桑葉一樣。',
    class: '編輯刪除（依 Lee 校對 brief [46:44] 移除譬喻句、rawText 保留）',
  });
}
const dup = drops.items.filter(x => x.class.startsWith('刪重複')).length;
const ed = drops.items.filter(x => x.class.startsWith('編輯刪除')).length;
drops.sentencesWithDrop = drops.items.length;
drops.chunks.duplicateRemoval = dup;
drops.chunks.editorialRemoval = ed;

const oldN = '另實測 3 句的 rawText 有片段未出現於 reader 正文（句界搬移 0 段、壓縮刪除 0 段、刪重複 3 段、兩軌措辭差 0 段）';
const newN = `另實測 ${drops.items.length} 句的 rawText 有片段未出現於 reader 正文（句界搬移 0 段、壓縮刪除 0 段、刪重複 ${dup} 段、編輯刪除 ${ed} 段、兩軌措辭差 0 段）`;
const oldList = '本批逐筆為 seg-0017（刪重複（raw 內重複、正文保留一次））、seg-0139（刪重複（raw 內重複、正文保留一次））、seg-0332（刪重複（raw 內重複、正文保留一次）；合併 seg-0333）';
const newList = '本批逐筆為 seg-0017（刪重複（raw 內重複、正文保留一次））、seg-0139（刪重複（raw 內重複、正文保留一次））、seg-0332（刪重複（raw 內重複、正文保留一次）；合併 seg-0333）、seg-0339（刪重複（raw 內重複、正文保留一次））、seg-0349（編輯刪除（依 Lee 校對 brief [46:44] 移除譬喻句、rawText 保留））';
const qr = doc.qualityReview;
for (const [o, n] of [[oldN, newN], [oldList, newList]]) {
  if (!qr.readerNotice.includes(o)) throw new Error(`readerNotice clause missing: ${o.slice(0, 24)}`);
  qr.readerNotice = qr.readerNotice.replace(o, n);
}
doc._meta.editorialChanges.readerBodyDrops =
  `reader 正文相對 rawText 有 ${drops.items.length} 句出現片段未呈現（句界搬移 0 段、壓縮刪除 0 段、刪重複 ${dup} 段、編輯刪除 ${ed} 段、兩軌措辭差 0 段）；Codex 終審點名且語意受影響者已標 reviewNeeded。逐筆分類見本檔 _meta.sentenceSplit.textRawTextChunkDrops 的 items 陣列；公開頁 PENDING_REVIEW.md §D-2 已同步全稿 326 句／62 段／15 句待核。`;
doc.lastUpdated = '2026-12-27 18:35';
doc.contentOverview.sourceDigest = computeSourceDigest(doc);
fs.writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
console.log(JSON.stringify(drops, null, 1));
