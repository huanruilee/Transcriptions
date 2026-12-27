#!/usr/bin/env node
// 套用 Lee 2026-12-27 13:25 第01講校對 brief（~/brief-session01-proofread-20261227.md）。
// 逐項對應見同目錄 README.md；本腳本只做確定性文字／待核標記操作，可重跑（幂等：先讀 HEAD 檔）。
// 用法（repo 根目錄）：
//   node reviews/evidence/20261129-朝聖正行開示/session_01_proofread_20261227/apply_proofread_20261227.mjs
import fs from 'node:fs';
import path from 'node:path';
import {computeSourceDigest} from '../../../../scripts/content_overview_pipeline.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FILE = path.join(ROOT, 'courses/20261129-朝聖正行開示/sessions/session_01.json');
const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const byId = new Map();
for (const p of doc.paragraphs) for (const s of p.sentences) byId.set(s.id, s);
const get = id => {
  const s = byId.get(id);
  if (!s) throw new Error(`missing ${id}`);
  return s;
};

// ── 1) 單句文字修訂（rawText／start／end 不動） ────────────────────────────
const textEdits = {
  // [0:56] 菩提幫→菩提邦（音窗 w01：模型作「菩提邦」；同課第08/25/26講作菩提邦）
  'seg-0002': s => s.text.replaceAll('菩提幫', '菩提邦'),
  // [2:20] 拆句＋引號標學員提問（w02：還有嗎？各位有想到什麼問題嗎？法師請說。/ …／還有嗎？還有什麼問題嗎？請說。／…）
  'seg-0003': () =>
    '各位有想到什麼問題嗎？法師請說。「佛經說，未請不應說，但五比丘見到佛陀的時候，似乎沒有請法，佛陀也為他們說法。」'
    + '還有嗎？還有什麼問題嗎？請說。「既然佛陀的修行這麼好，那當佛陀放棄苦行時，為什麼五比丘不追隨他？」'
    + '這個應該很容易理解吧？',
  // [6:07] 關鍵自己→關鍵在自己（w03/x01 僅得「關鍵自己成為修行者」，為候選校讀，列待核）
  'seg-0012': () => '關鍵在自己成為修行者。',
  // [6:17] 補逗號
  'seg-0016': () => '我對照五比丘，我自己會覺得我算是幸運的。',
  // [6:20] 因為當時現在的學的法→因為當時跟現在所學的法（音窗未得「跟」字，列待核）
  'seg-0017': () => '因為當時跟現在所學的法。',
  // [6:30] 重複「對法」刪除
  'seg-0020': () => '現在的學法對我來說相對比較容易。',
  // [7:03] 那剛才禪定→那光修禪定（w04/x02 模型作「那剛才」／「那光修」，仍待核）
  'seg-0028': () => '那光修禪定肯定沒用。',
  // [9:20] 問號漏失
  'seg-0072': () => '請問為什麼他不先想到自己的家人？',
  'seg-0073': () => '為什麼？',
  // [11:44] 補逗號停頓（w06 模型無停頓；依 brief 補句讀）
  'seg-0088': s => s.text.replace('我記得我曾經', '我記得，我曾經'),
  // [13:41] 尾音核：w07 模型作「應該也不會」（無尾助詞），依 brief 作「吧」
  'seg-0091': s => s.text.replace('應該也不會嗎？', '應該也不會吧？'),
  // [39:53] 刪「佛教徒」殘留（w15 模型作「他們是對佛陀生起了信心而證悟燈嗎」，無「佛教徒」）
  'seg-0152': () => '他們是對佛陀生起了信心而證悟的嗎？',
  // [28:24] 他→它（w12：先讓它過去一會兒）
  'seg-0134': s => s.text.replace('先讓他過去好了', '先讓它過去好了'),
  // [57:10] 問號漏失（w19）
  'seg-0180': () => '順序是這樣的嗎？是先相信法才相信人，是不是？',
  // [62:17] 剛好相反過了→剛好相反過來了（w20/x06 模型作「剛好相反過來」）
  'seg-0222': s => s.text.replace('剛好相反過了', '剛好相反過來了'),
  // [66:52] 「它」指五比丘（人）→「他」（w21）
  'seg-0246': s => s.text.replace('我應該會把它放在', '我應該會把他放在'),
  // [73:36] 感到產生興趣→產生興趣（w23）
  'seg-0281': s => s.text.replace('感到產生興趣', '產生興趣'),
  // [81:01] 因為五比丘跟他們之前→因為五比丘他們之前（w25 模型有「跟他們」，依 brief 刪冗）
  'seg-0374': s => s.text.replace('因為五比丘跟他們之前在修苦行', '因為五比丘他們之前在修苦行'),
  // [83:33] 補逗號
  'seg-0396': s => s.text.replace('做了什麼事情又生起了', '做了什麼事情，又生起了'),
  // [89:35] 反問句尾標點（w27 語句為反問；移除待核）
  'seg-0481': s => s.text.replace(/。$/, '？'),
  // [91:49] 補逗號銜接（w28 同一氣口）
  'seg-0494': s => s.text
    .replace('這不是問題。這根本就不需要拿出來討論。也不需要因此而感到困擾。', '這不是問題，這根本就不需要拿出來討論，也不需要因此而感到困擾。'),
};
for (const [id, fn] of Object.entries(textEdits)) {
  const s = get(id);
  const before = s.text;
  s.text = fn(s);
  if (s.text === before) throw new Error(`no-op text edit ${id}`);
}

// ── 2) 合併（rawText 串接不變；刪除後句並移除空段落） ──────────────────────
function merge(firstId, restIds, newText) {
  const first = get(firstId);
  let raw = first.rawText;
  let end = first.end;
  let lastId = restIds.at(-1);
  for (const id of restIds) {
    const s = get(id);
    raw += s.rawText;
    end = s.end;
    for (const p of doc.paragraphs) {
      const i = p.sentences.findIndex(x => x.id === id);
      if (i >= 0) p.sentences.splice(i, 1);
    }
  }
  first.rawText = raw;
  first.end = end;
  if (typeof first.srcs !== 'undefined' && restIds.map(id => byId.get(id).srcs).some(Boolean)) {
    first.srcs = [first.srcs, ...restIds.map(id => byId.get(id).srcs)].flat().filter(x => x !== undefined);
  }
  first.text = newText;
  first.sourceSentenceIds = [firstId, ...restIds];
  if (lastId) first.end = end;
  doc.paragraphs = doc.paragraphs.filter(p => p.sentences.length > 0);
  for (const p of doc.paragraphs) {
    p.start = p.sentences[0].start;
    p.end = p.sentences.at(-1).end;
  }
}

// [8:15] 我想要得到的反應是…一次。/ 一次講給成千上萬的人聽。合併完整句（w05/w08）
merge('seg-0057', ['seg-0058'], '我想要得到的反應是，看完這個公案，難道各位都不會冒出很多個問號嗎？');
// [15:19] 一次。/ 一次講給成千上萬的人聽。合併（w08/x12）
merge('seg-0092', ['seg-0093'], `${get('seg-0092').text.replace(/一次。$/, '')}${get('seg-0093').text}`);
// [20:00] 句末不完整，核接下段（w09）
merge('seg-0100', ['seg-0101'], `${get('seg-0100').text}${get('seg-0101').text}`.replace('所以如果沒有前面的內心。最初', '所以如果沒有前面的內心，最初'));
// [35:19] 句首「你們」為前句誤接；合併並刪重複主詞（w13 音窗無第二個「你們」）
merge(
  'seg-0145',
  ['seg-0146'],
  `${get('seg-0145').text.replace(/。$/, '')}${get('seg-0146').text.replace(/^你們/, '')}`,
);
// [56:10] 「我們就一起」核他們/五比丘（y05 音窗：當時佛陀跟五比丘一起在一個洞窟）
merge(
  'seg-0175',
  ['seg-0176'],
  `${get('seg-0175').text.replace(/但是當時佛陀跟…$/, '')}`
  + `${get('seg-0176').text.replace(/^我們就一起在一個洞窟裡面好幾天。/, '但是當時佛陀跟五比丘一起在一個洞窟裡面好幾天。')}`,
);
// [69:58] 句尾核接[70:00]（w22/x10 音窗：或者說在還沒有學習《釋量論》之前，跟學習《釋量論》之後…）
merge(
  'seg-0273',
  ['seg-0274'],
  '或者說，在還沒有學習《釋量論》之前，跟學習《釋量論》之後，'
  + get('seg-0274').text.replace(/^如果你還沒有學習《釋量論》之前，跟學習《釋量論》之後，/, ''),
);
// [79:52]/[80:00] 大巨蛋口語重複合併潤飾（w24：我們只想要在大巨蛋講法…）
merge(
  'seg-0370',
  ['seg-0371'],
  `${get('seg-0370').text.replace(/我們只想要在大巨蛋上。$/, '我們只想要在大巨蛋講法，')}${get('seg-0371').text}`,
);

// ── 3) 待核標記：移除已依音窗核對者（模型重辨識，非人工聽核）、新增音窗未定者 ──
function clearFlag(id) {
  const s = get(id);
  s.reviewNeeded = false;
  delete s.reviewNote;
  delete s.uncertainty;
}
for (const id of ['seg-0112', 'seg-0147', 'seg-0148', 'seg-0159', 'seg-0184', 'seg-0481']) clearFlag(id);
clearFlag('seg-0145'); // 合併自 seg-0146
clearFlag('seg-0146'); // 已併入 seg-0145（若殘留）
function flag(id, uncertainty, reviewNote) {
  const s = get(id);
  s.reviewNeeded = true;
  s.uncertainty = uncertainty;
  s.reviewNote = reviewNote;
}
flag(
  'seg-0057',
  '句尾語氣待聽核：2026-12-27 音窗 w05（8:10–8:40）作「難道各位都不會冒出很多個問號嗎」（模型未輸出句末標點）；正文依校讀 brief 作問句，非人工聽核。',
  '2026-12-27 校讀 brief [8:15]：合併 seg-0058 並補句讀「我想要得到的反應是，看完這個公案，」；句末問號待聽核。',
);
flag(
  'seg-0012',
  '「在」字待聽核：2026-12-27 以 session_01.mp3 6:00–6:12（x01）及 5:58–6:45（w03）重轉，兩窗皆作「關鍵自己成為修行者」，音訊未明確出現「在」；正文依校讀 brief 作「關鍵在自己成為修行者」，為候選校字，非人工聽核。',
  '2026-12-27 校讀 brief [6:07]：關鍵自己→關鍵在自己；音窗僅得「關鍵自己成為修行者」，「在」屬校讀候選，保留待核。',
);
flag(
  'seg-0017',
  '「跟」字待聽核：2026-12-27 音窗 w03（5:58–6:45）作「因為當時現在的學的法」，未輸出「跟」；正文依校讀 brief 作「因為當時跟現在所學的法」，為候選校字，非人工聽核。',
  '2026-12-27 校讀 brief [6:20]：補「跟」並改「所學的法」；音窗未得「跟」字，保留待核。',
);
flag(
  'seg-0029',
  '「究竟」二字待聽核：2026-12-27 音窗 w04（6:35–7:12）、x02（6:58–7:12）皆作「就不是修行」未見「究竟」；正文依 brief 不代補，保留原句待核。非人工聽核。',
  '2026-12-27 校讀 brief [7:05]：因為修禪定就不是修行，核是否究竟修行；音窗未得「究竟」，依 brief 保留待聽核，正文不改，原 rawText 不改。',
);
{
  const s = get('seg-0028');
  s.uncertainty = '2026-12-27 更新：音窗 w04（6:35–7:12）與 x02（6:58–7:12）皆作「那剛才禪定肯定沒用」，肯否作「沒用」（large-v3 為「能用」，仍為模型分歧）；「剛才／光修」兩窗亦不一致，正文依校讀 brief 作「光修」。非人工聽核。';
  s.reviewNote = '2026-12-27 校讀 brief [7:03]：剛才→光修（似那光修禪定肯定沒用）；兩窗作「剛才／光修」不一致，肯否與用字均保留待核；原 rawText 不改。';
}
flag(
  'seg-0134',
  '句尾待聽核：2026-12-27 音窗 w12（28:15–28:32）作「會嗎 應該會吧 先讓它過去一會兒」；「它」已依音窗校正，句尾「好了」與音窗「一會兒」不一致，保留待人工聽核。',
  '2026-12-27 校讀 brief [28:24]：他→它、好了／一會兒待核；音窗作「先讓它過去一會兒」，正文保留「好了」待核。',
);

// ── 4) readerNotice／_meta.revisions ──────────────────────────────────────
const qr = doc.qualityReview;
const notice = qr.readerNotice;
const oldListStart = notice.indexOf('待核逐項清單：');
const oldListEnd = notice.indexOf('另11個缺文窗');
if (oldListStart < 0 || oldListEnd < 0) throw new Error('readerNotice structure changed');
const newList = '待核逐項清單（2026-12-27 校讀後 12 句）：'
  + 'seg-0057（495.02–507.69秒）「我想要得到的反應是，看完這個公案，難道各位都不會冒出很多個問號嗎」句末問號待聽核；'
  + 'seg-0012（365.20–367.48秒）「關鍵在自己成為修行者」，「在」字為校讀候選、音窗未見，待聽核；'
  + 'seg-0013（367.48–370.18秒）具體／具足用字待核，保留具體；'
  + 'seg-0017（377.90–380.40秒）「因為當時跟現在所學的法」，「跟」字為校讀候選、音窗未見，待聽核；'
  + 'seg-0023（401.57–405.13秒）、seg-0024（405.13–409.83秒）偈頌依底本核字，實際誦讀待核；'
  + 'seg-0028（421.50–423.24秒）光修／剛才與能用／沒用模型分歧，原因記於該句 uncertainty；'
  + 'seg-0029（423.24–425.57秒）「因為修禪定就不是修行」，音窗未得「究竟」二字，依 brief 保留待聽核；'
  + 'seg-0030（425.57–428.84秒）中間語句聽不清，未猜補名相；'
  + 'seg-0134（1692.60–1704.30秒）「它」已依音窗校正，句尾好了／一會兒待聽核；'
  + 'seg-0171（3098.52–3157.47秒）正量／證量同音，依語境用證量；'
  + 'seg-0173（3209.88–3275.42秒）跨下一句承接，邊界仍待人工核對。';
let newNotice = notice.slice(0, oldListStart) + newList + ' ' + notice.slice(oldListEnd);
const tailStart = newNotice.indexOf('2026-12-11 正文一致性修正：');
if (tailStart < 0) throw new Error('readerNotice tail changed');
newNotice = newNotice.slice(0, tailStart)
  + '2026-12-27 校讀（Lee 13:25 brief）：七處跨句合併（seg-0057/0058、seg-0092/0093、seg-0100/0101、seg-0145/0146、seg-0175/0176、seg-0273/0274、seg-0370/0371）保留 rawText 串接；稱謂「菩提幫」統一為「菩提邦」；依音窗核對（模型重辨識，非人工聽核）移除待核 7 句（seg-0112、seg-0147、seg-0148、seg-0159、seg-0184、seg-0481，及因合併消失的 seg-0146），新增 5 句待核（seg-0057、seg-0012、seg-0017、seg-0134、seg-0029）；現為 517 句／122 段／待核 12 句。所有音窗判讀均為 Whisper 模型重辨識，非人工聽核；「師父」依其他講次慣例保留（講者為法師、學員稱「師父」亦見第09、16講），不統一改「法師」。'
  + newNotice.slice(tailStart).replace('待聽核句數仍為 14。', '待聽核句數於該日後為 14，2026-12-27 校讀後為 12。');
qr.readerNotice = newNotice;
qr.editorialNotes = qr.editorialNotes ?? {};
qr.editorialNotes.updatedAt = '2026-12-27';
doc._meta.revisions = doc._meta.revisions ?? [];
doc._meta.revisions.push({
  revision: '2026-12-27 第01講校讀（Lee brief 13:25）',
  reason: '套用 Lee 逐項校讀 brief：稱謂統一、同音誤字、斷句標點、待核清理與新增待核；逐項依據見 reviews/evidence/20261129-朝聖正行開示/session_01_proofread_20261227/README.md。',
  scope: '7 組跨句合併（rawText 串接不變，524→517 句，123→122 段）；依音窗核對（模型重辨識，非人工聽核）移除待核 7 句（含因合併消失的 seg-0146）；新增待核 5 句（seg-0057、seg-0012、seg-0017、seg-0134、seg-0029）；待核 14→12。',
  nonGoals: '不改 rawText、start/end 以外的段落結構與 heading；不宣稱人工聽核；humanListened 維持 null。',
  evidence: 'reviews/evidence/20261129-朝聖正行開示/session_01_proofread_20261227/',
});
doc.lastUpdated = '2026-12-27 14:10';
doc.contentOverview.sourceDigest = computeSourceDigest(doc);

fs.writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
const ss = doc.paragraphs.flatMap(p => p.sentences);
console.log(JSON.stringify({
  sentences: ss.length,
  paragraphs: doc.paragraphs.length,
  pending: ss.filter(s => s.reviewNeeded).length,
  pendingIds: ss.filter(s => s.reviewNeeded).map(s => s.id),
  emptyParagraphs: doc.paragraphs.filter(p => !p.sentences.length).length,
}, null, 2));
