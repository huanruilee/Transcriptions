#!/usr/bin/env node
// 套用 Lee 2026-12-27 14:03 第02講校對 brief（~/brief-session02-proofread-20261227.md）。
// 逐項對應見同目錄 README.md；只做確定性文字／待核標記操作，不改 rawText、start/end
//（合併時 rawText 串接、句序與時間戳不變）。重跑前先
//   git checkout -- courses/20261129-朝聖正行開示/sessions/session_02.json
// 用法（repo 根目錄）：
//   node reviews/evidence/20261129-朝聖正行開示/session_02_proofread_20261227/apply_proofread_20261227.mjs
import fs from 'node:fs';
import path from 'node:path';
import {computeSourceDigest} from '../../../../scripts/content_overview_pipeline.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FILE = path.join(ROOT, 'courses/20261129-朝聖正行開示/sessions/session_02.json');
const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const byId = new Map();
for (const p of doc.paragraphs) for (const s of p.sentences) byId.set(s.id, s);
const get = id => {
  const s = byId.get(id);
  if (!s) throw new Error(`missing ${id}`);
  return s;
};
const changes = [];
let ss = doc.paragraphs.flatMap(p => p.sentences);
function rep(id, oldText, newText) {
  const s = get(id);
  if (!s.text.includes(oldText)) throw new Error(`missing "${oldText}" in ${id}: ${s.text.slice(0, 80)}`);
  s.text = s.text.replaceAll(oldText, newText);
  changes.push({id, at: s.start, from: oldText, to: newText});
}

// ── 1) 合併（rawText 串接不變；刪除後句）───────────────────────────────────
function merge(firstId, restIds, newText) {
  const first = get(firstId);
  let raw = first.rawText;
  let end = first.end;
  for (const id of restIds) {
    const s = get(id);
    raw += s.rawText;
    end = s.end;
    for (const q of doc.paragraphs) {
      const i = q.sentences.findIndex(x => x.id === id);
      if (i >= 0) q.sentences.splice(i, 1);
    }
  }
  first.rawText = raw;
  first.end = end;
  first.text = newText;
  first.sourceSentenceIds = [firstId, ...restIds];
  doc.paragraphs = doc.paragraphs.filter(p => p.sentences.length > 0);
  for (const p of doc.paragraphs) {
    p.start = p.sentences[0].start;
    p.end = p.sentences.at(-1).end;
  }
}
// [41:35] 口語重複：「不要老是虎頭蛇尾。」在 seg-0332／seg-0333 各出現一次，
// 音窗 z07（40:54–41:35）只講一次 → 併句、正文保留一次（raw 串接不變）。
merge(
  'seg-0332',
  ['seg-0333'],
  '不要老是虎頭蛇尾。剛開始前幾天看起來很精進。精進的沒幾天，就開始放逸。',
);

// ── 2) 文字修訂（依 brief 逐項）───────────────────────────────────────────
// 高風險 [3:20]：在佛世之後→核「佛示寂」[待待核保留]（音窗 w03/h01 作「在佛事迹之后」）
rep('seg-0008', '在佛世之後', '在佛示寂之後');
// 全域：緣起贊→緣起讚（同課他講一致、CBETA B0052）
rep('seg-0157', '《緣起贊》', '《緣起讚》');
// 高風險 [25:05]：我執堅固故→核「我見堅固故」[待聽核保留]（基準正文與 B0052 皆作我見）
rep('seg-0157', '「我執堅固故」', '「我見堅固故」');
// [24:13] 做了一臺直升機→搭了一臺（brief 指示；音窗 z11/n01 作「坐了一台直升機」）
rep('seg-0150', '做了一臺直升機', '搭了一臺直升機');
// [26:09] 問號改逗號（音窗 z05 同一氣口）
rep('seg-0169', '如果我們不瞭解真正的苦是什麼？', '如果我們不瞭解真正的苦是什麼，');
// [28:54-29:35] 數字核標點
rep('seg-0199', '七、八十分、八、九十分', '七、八十分，八、九十分');
rep('seg-0203', '考兩、三分', '考兩分、三分');
// [43:36] 苦行重複依規範：口語重複「其實這就是苦行」只保留一次
rep('seg-0339', '這就是苦行。不是嗎？其實這就是苦行。', '這就是苦行。不是嗎？');
// [46:44] 毛毛蟲譬喻移除（音窗 y06/n05 有該句，依 brief 指示移出 reader 正文）
rep('seg-0349', '就像毛毛蟲在啃桑葉一樣。', '');
// [51:42] 構集→構築（候選，待聽核保留）
rep('seg-0373', '構集', '構築');
// [57:31] 生演至明覺→生眼智明覺（待聽核保留；音窗 y07/n03 作「生眼智明覺」）
rep('seg-0411', '生演至明覺', '生眼智明覺');
// [58:36] 生演智慧明覺→生「眼、智、慧、明、覺」（待聽核保留；音窗 x02/h04b）
rep('seg-0424', '生演智慧明覺。', '生「眼、智、慧、明、覺」。');
// [62:54]「明指的是什麼」拆句（標點斷句，不改句界；音窗 r03/z08）
rep('seg-0449', '洞察之後呢，明，明指的是什麼，明指的是，', '洞察之後呢，明。明指的是什麼？明指的是，');

// ── 3) 待核標記 ────────────────────────────────────────────────────────────
function clearFlag(id) {
  const s = get(id);
  if (!s.reviewNeeded) throw new Error(`not flagged ${id}`);
  s.reviewNeeded = false;
  delete s.reviewNote;
  delete s.uncertainty;
}
function flag(id, uncertainty, reviewNote) {
  const s = get(id);
  s.reviewNeeded = true;
  s.uncertainty = uncertainty;
  s.reviewNote = reviewNote;
}
// 音窗確認無誤／依 brief 確認移除
clearFlag('seg-0010'); // [3:32] 身/生核底本：底本《初轉法輪經》偈作「懺悔此身多業障」（q02）
clearFlag('seg-0082'); // [14:35] 正答：音窗 w07/z02 作「都沒有正答」
clearFlag('seg-0139'); // [20:43] 音窗 q03/z03 確認肯否「如果連這件事情都沒有放在心上」
clearFlag('seg-0144'); // [22:45] 音窗 z04 確認 committed raw 軌措辭
clearFlag('seg-0265'); // [36:12] 音窗 q04 作「菩薩經常在苦尋」
clearFlag('seg-0284'); // [37:49] 音窗 q05 作「我們也不是當時佛陀發願的對象」
clearFlag('seg-0396'); // [56:03] 獨覺：音窗 y05 兩度作「獨覺」
clearFlag('seg-0456'); // [64:20] 漸次：音窗 q08/z09 「見次」同音；依《轉法輪經》三轉十二行相作「漸次」
clearFlag('seg-0462'); // [65:07] 音窗 n06/r04 作「實實地」；依 brief 移除待核，正文維持「時時地」

// [0:01] 三稱統一[待聽核]：正文三稱一致作「南無本師釋迦牟尼佛」（raw 作摩尼，同音）
flag(
  'seg-0001',
  '三稱統一：正文三稱一致作「南無本師釋迦牟尼佛」（rawText 作「釋迦摩尼佛」，同音異寫）。2026-12-27 音窗 x01（0–45s）、z01（0–30s）作「南無本師釋迦摩尼佛」三次後接開經偈；音檔無「本禮敬法師」一語。未人工聽核。',
  '2026-12-27 校讀 brief [0:01]：三稱統一[待聽核]；全域所問「本禮敬法師」在正文、rawText 與音窗皆無此語。',
);
// 保留待核但更新證據
{
  const s = get('seg-0008');
  s.uncertainty = '「佛示寂」：2026-12-27 音窗 w03（3:00–3:55）、h01（3:00–3:55）、h01b 窄窗（3:12–3:25）皆作「在佛事迹之後」；「事迹」與「示寂」同音，基準正文作「佛示寂」，2026-12-27 依 brief 改回「在佛示寂之後」，非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief 高風險 [3:20]：在佛世之後→核「佛示寂」[待聽核]；原註（Codex 終審 2026-12-16 F5）保留於 uncertainty。';
}
{
  const s = get('seg-0023');
  s.uncertainty = '「正量／證量」：2026-12-27 音窗 w04（5:30–6:15）與 h02（350s）皆作「那應該要五個同時生起正量」；「證量」不成詞，正文維持「正量」，依 brief 保留待聽核。';
  s.reviewNote = '2026-12-27 校讀 brief 高風險 [5:53]：正量→核「證量」[待聽核]；音窗兩窗皆作「正量」，未改字。';
}
{
  const s = get('seg-0069');
  s.uncertainty = '偈文出處：2026-12-27 線上查核，此偈傳統歸稱《般若經》，《菩提道次第廣論》P26,L2 引「如經所說」作「諸佛非以水洗罪，非以手除眾生苦，非移自證於餘者，示法性諦令解脫」；CBETA 經卷仍未定位，經證待核。音窗 w06/z12 作「非以自證於於者」，未見「移」字。';
  s.reviewNote = '2026-12-27 校讀 brief [12:25]：諸佛非以水洗罪偈核出處；已確認廣論 P26,L2 引文與正文一致（非移自證於餘者），出處經卷保留待核。';
}
{
  const s = get('seg-0119');
  s.uncertainty = '「被同行」：2026-12-27 音窗 w09（1075–1110s）與 y01（1080s）皆作「我的意见有没有被同行／有没有被法师采纳」，未聞「被認同」或「被聽見」；正文維持「被同行」，依 brief 保留待聽核。';
  s.reviewNote = '2026-12-27 校讀 brief [18:09]：我的意見有沒有被同行，似認同/聽見[待聽核]；音窗僅支持「被同行」。';
}
{
  const s = get('seg-0150');
  s.uncertainty = '「搭了一臺直升機」：2026-12-27 依 brief [24:13] 將「做」改為「搭」；音窗 z11 與 n01 皆作「坐了一台直升機」（「坐／搭」同義），講者原字未能定，非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief [24:13]：做了一臺直升機→搭了一臺；音窗作「坐」，保留待聽核。';
}
{
  const s = get('seg-0157');
  s.uncertainty = '《緣起讚》書名依同課他講統一（讚），《緣起讚》「我見堅固故」依基準正文與 CBETA B0052 改回；2026-12-27 音窗 h03b/x01_yanqizan（1458–1500s）作「元啟讚」「我值兼顾骨」，我見／我執、讚／贊皆無法以音窗分辨，非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief 高風險 [25:05]：我執堅固故→核「我見堅固故」[待聽核]；全域緣起贊→緣起讚（同課他講一致）。';
}
{
  const s = get('seg-0330');
  s.uncertainty = `「把我們放在其中」：2026-12-27 音窗 q06（2400s 起）作「那把我们放在信中」，「其中／信中」同音難分；正文維持「其中」，未人工聽核。（前註）${s.uncertainty ?? ''}`.slice(0, 400);
  s.reviewNote = `2026-12-27 校讀 brief [40:54] 複核：音窗作「信中」，正文維持「其中」，保留待聽核。（原註）${s.reviewNote ?? ''}`;
}
{
  const s = get('seg-0331');
  s.uncertainty = '「親聞佛陀說法」：2026-12-27 音窗 q06 作「親吻佛陀說法」（同音誤轉），語意應為親聞 / 是否親耳聽佛說法，未經人工聽核；「認真執行」「這羨慕了之後」兩處經 z07/q06 音窗確認，已非疑點。';
  s.reviewNote = '2026-12-27 校讀 brief [40:54]與[41:35]合併複核：音窗 q06/z07 確認「認真執行」「這羨慕了之後」；「親聞／親吻」同音未定，一句保留待聽核。';
}
{
  const s = get('seg-0349');
  s.uncertainty = '「把書合上」：2026-12-27 音窗 n05（2775–2820s）作「法書和尚讓自己休息」（turbo），large-v3 早期音窗作「把書合上讓自己修習」；正文依 large-v3 作「把書合上」，未人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief [46:44]：毛毛蟲譬喻「就像毛毛蟲在啃桑葉一樣。」已自 reader 正文移除（rawText 保留）；「把書合上」用字維持待聽核。';
}
{
  const s = get('seg-0373');
  s.uncertainty = '「構築應成派的見解」：2026-12-27 依 brief [51:42] 由「構集」改為候選「構築」；音窗 y03（3095s）作「构集印城派的见解」，「構集」是否為講者原詞、或應作「構築／具足」未能定，非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief [51:42]：構集→構築/具足[待聽核]，本稿取「構築」。';
}
{
  const s = get('seg-0411');
  s.uncertainty = '「生眼智明覺」：2026-12-27 依 brief [57:31] 由「生演至明覺」改為「生眼智明覺」；音窗 y07/n03/x03 作「生眼智明觉／生演至明觉」，四字或五字仍有疑，非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief [57:31]：生眼智明覺保留待核，正文據音窗改字。';
}
{
  const s = get('seg-0424');
  s.uncertainty = '生「眼、智、慧、明、覺」：2026-12-27 依 brief [58:36] 改寫為五字列舉；音窗 x02/h04b/n02 作「生眼智慧明覺」（巴利文、藏文五字，中文精煉為四字），五字列舉形式為校讀候選，非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief 高風險 [58:36]：生眼智慧明覺→核生「眼、智、慧、明、覺」[待聽核]。';
}
{
  const s = get('seg-0449');
  s.uncertainty = '「眼、智、慧、明、覺」第三、四字仍有疑：《雜阿含》379 經作「生眼、智、明、覺」；2026-12-27 音窗 r03/z08 作「眼智慧洞察一切／洞察之後／明／明指的是什麼／明指的是」；已依 brief [62:54] 將「明指的是什麼」以標點拆句，未改句界，非人工聽核。';
  s.reviewNote = `2026-12-27 校讀 brief [62:54]：「明指的是什麼」拆句（標點斷句，不改句界）。${s.reviewNote ?? ''}`;
}
{
  const s = get('seg-0471');
  s.uncertainty = '「打禪七」：turbo『打荊棘』、large-v3『打經期』皆不成詞；2026-12-27 音窗 n04、y04（3935s）作「打荆棋」，正文依上下文暫定「打禪七」，無音窗直證可定講者原詞，非人工聽核。';
  s.reviewNote = `2026-12-27 校讀 brief [65:49]：打荊棘／打經期→暫定「打禪七」[待聽核]；依 n04、y04 音窗保留待核。${s.reviewNote ?? ''}`;
}

// ── 4) readerNotice／來源揭露同步 ──────────────────────────────────────────
ss = doc.paragraphs.flatMap(p => p.sentences);
const qr = doc.qualityReview;
const oldA = '另有 3 處改字取自 onepass 模型而非音窗直證（佛示寂→在佛世之後、我見堅固故→我執堅固故、證量→正量），一併列為新增待核風險。';
const newA = '另有 3 處 onepass 改字（在佛世之後、我執堅固故、正量）已於 2026-12-27 校讀依 brief 與音窗重辨識改回「在佛示寂之後」「我見堅固故」，正量維持原字；三句均保留待聽核。';
const oldB = '全稿 redo 另有 4 處同類改字（把書合上→法書合上、生演至明覺→生眼智明覺、生演智慧明覺→生「眼、智、慧、明、覺」、打禪七→打精進七）位於本批保留之基準段，本批正文尚未帶入。';
const newB = '全稿 redo 另有 4 處同類改字（把書合上→法書合上、生演至明覺→生眼智明覺、生演智慧明覺→生「眼、智、慧、明、覺」、打禪七→打精進七）：2026-12-27 校讀已帶入「生眼智明覺」「生「眼、智、慧、明、覺」」兩處並保留待聽核，另正文維持「把書合上」「打禪七」並保留待聽核。';
for (const [o, n] of [[oldA, newA], [oldB, newB]]) {
  if (!qr.readerNotice.includes(o)) throw new Error(`readerNotice clause missing: ${o.slice(0, 30)}`);
  qr.readerNotice = qr.readerNotice.replace(o, n);
}
// rawText 重複刪除清單補 seg-0332（合併 dedupe）
const drops = doc._meta.sentenceSplit?.textRawTextChunkDrops;
if (!drops || !Array.isArray(drops.items)) throw new Error('textRawTextChunkDrops missing');
if (!drops.items.some(x => x.sentenceId === 'seg-0332')) {
  drops.items.push({
    sentenceId: 'seg-0332',
    chunk: '不要老是虎頭蛇尾。',
    class: '刪重複（raw 內重複、正文保留一次）',
  });
  drops.sentencesWithDrop = drops.items.length;
  drops.chunks.duplicateRemoval = drops.items.length;
}
if (qr.readerNotice.includes('另實測 2 句的 rawText 有片段')) {
  qr.readerNotice = qr.readerNotice
    .replace('另實測 2 句的 rawText 有片段', '另實測 3 句的 rawText 有片段')
    .replace('刪重複 2 段、兩軌措辭差 0 段）', '刪重複 3 段、兩軌措辭差 0 段）')
    .replace('seg-0017（刪重複（raw 內重複、正文保留一次））、seg-0139（刪重複（raw 內重複、正文保留一次））',
      'seg-0017（刪重複（raw 內重複、正文保留一次））、seg-0139（刪重複（raw 內重複、正文保留一次））、seg-0332（刪重複（raw 內重複、正文保留一次）；合併 seg-0333）');
}
doc._meta.sentenceSplit.sentences = ss.length;
// _meta 舊數字同步（P2）：readerBodyDrops 摘要、Dice measured、reanchor 句數
doc._meta.editorialChanges.readerBodyDrops =
  'reader 正文相對 rawText 有 3 句出現片段未呈現（句界搬移 0 段、壓縮刪除 0 段、刪重複 3 段、兩軌措辭差 0 段）；Codex 終審點名且語意受影響者已標 reviewNeeded。逐筆分類見本檔 _meta.sentenceSplit.textRawTextChunkDrops 的 items 陣列；公開頁 PENDING_REVIEW.md §D-2 已同步全稿 326 句／62 段／15 句待核。';
doc._meta.sentenceSplit.textRawTextDice.measured = ss.length;
doc._meta.editorialChanges.reanchor = doc._meta.editorialChanges.reanchor.replace(/共 \d+ 句有 rawText/, `共 ${ss.length} 句有 rawText`);
doc._meta.sentenceSplit.paragraphs = doc.paragraphs.length;

const pendingIds = ss.filter(s => s.reviewNeeded === true).map(s => s.id);
const stamp = `2026-12-27 校讀（Lee 14:03 brief）：依逐段清單與音窗重辨識修訂名相、標點與口語重複（共 ${changes.length} 處字面修訂）並合併 seg-0332／seg-0333 口語重複句；移除 9 句待核（seg-0010、seg-0082、seg-0139、seg-0144、seg-0265、seg-0284、seg-0396、seg-0456、seg-0462），新增 seg-0001 三稱統一待聽核；現為 ${ss.length} 句／${doc.paragraphs.length} 段／待核 ${pendingIds.length} 句。所有音窗證據皆為 faster-whisper large-v3-turbo 模型重辨識，非人工聽核；humanListened 維持 null。`;
if (!qr.readerNotice.includes('2026-12-27 校讀（Lee 14:03 brief）')) {
  qr.readerNotice = qr.readerNotice.replace(/\s*$/, '\n\n') + stamp;
}
const cr = qr.consolidatedReview;
if (cr && typeof cr === 'object') {
  cr.reviewNeededCount = pendingIds.length;
  cr.changes = String(cr.changes).replace(/\d+\s*句／\d+\s*段／\d+\s*句待核/g, `${ss.length} 句／${doc.paragraphs.length} 段／${pendingIds.length} 句待核`);
}
doc.lastUpdated = '2026-12-27 17:56';
doc.contentOverview.sourceDigest = computeSourceDigest(doc);

fs.writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
fs.writeFileSync(
  path.join(import.meta.dirname, 'applied_changes.json'),
  JSON.stringify({
    appliedAt: '2026-12-27',
    count: changes.length,
    changes,
    merged: [{from: 'seg-0332+seg-0333', to: 'seg-0332'}],
    clearedFlags: ['seg-0010', 'seg-0082', 'seg-0139', 'seg-0144', 'seg-0265', 'seg-0284', 'seg-0396', 'seg-0456', 'seg-0462'],
    addedFlags: ['seg-0001'],
  }, null, 2) + '\n',
);
console.log(JSON.stringify({
  sentences: ss.length,
  paragraphs: doc.paragraphs.length,
  pending: pendingIds.length,
  pendingIds,
  changes: changes.length,
}, null, 2));
