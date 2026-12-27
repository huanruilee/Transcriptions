#!/usr/bin/env node
// 套用 Lee 2026-12-27 13:22 第26講校對 brief（~/brief-session26-proofread-20261227.md）。
// 逐項對應見同目錄 README.md；只做確定性文字／待核標記操作，不改 rawText/start/end。
// 重跑前先 `git checkout -- courses/20261129-朝聖正行開示/sessions/session_26.json`。
// 用法（repo 根目錄）：
//   node reviews/evidence/20261129-朝聖正行開示/session_26_proofread_20261227/apply_proofread_20261227.mjs
import fs from 'node:fs';
import path from 'node:path';
import {computeSourceDigest} from '../../../../scripts/content_overview_pipeline.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FILE = path.join(ROOT, 'courses/20261129-朝聖正行開示/sessions/session_26.json');
const doc = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const byId = new Map();
for (const p of doc.paragraphs) for (const s of p.sentences) byId.set(s.id, s);
const get = id => {
  const s = byId.get(id);
  if (!s) throw new Error(`missing ${id}`);
  return s;
};
const changes = [];
const ss = doc.paragraphs.flatMap(p => p.sentences);
function rep(id, oldText, newText, {all = true} = {}) {
  const s = get(id);
  if (!s.text.includes(oldText)) throw new Error(`missing "${oldText}" in ${id}: ${s.text.slice(0, 80)}`);
  const before = s.text;
  s.text = all ? s.text.replaceAll(oldText, newText) : s.text.replace(oldText, newText);
  if (s.text === before) throw new Error(`no-op ${id} ${oldText}`);
  changes.push({id, at: s.start, from: oldText, to: newText});
}

// ── §1 全域替換規則（語境閘門）────────────────────────────────────────────
// 釋量論（課程論典語境）
rep('seg-0505', '適量論班', '釋量論班');
rep('seg-0508', '適量論班', '釋量論班');
rep('seg-1638', '思量課程', '釋量論課程');
rep('seg-1843', '施量論', '釋量論');
// 緣起讚（讚頌語境）
rep('seg-0717', '緣起贊班', '緣起讚班');
rep('seg-1839', '緣起站班', '緣起讚班');
rep('seg-1849', '緣起站', '緣起讚');
// 七支供養（儀軌實修語境）
for (const id of ['seg-1149', 'seg-1159', 'seg-3020']) rep(id, '妻子供養', '七支供養');
for (const id of ['seg-3595', 'seg-3613']) rep(id, '氣質供養', '七支供養');
rep('seg-1998', '休息枝', '修七支');
// 苦諦／四諦（四聖諦語境）
rep('seg-0557', '苦地', '苦諦');
rep('seg-2701', '因果是地', '因果、四諦');
rep('seg-2975', '世地', '四諦');
for (const id of ['seg-1843', 'seg-3114']) rep(id, '四聖地', '四聖諦');
// 行苦（與苦苦、壞苦並列或三苦次第語境）
rep('seg-0557', '辛苦', '行苦');
rep('seg-0601', '心腹', '行苦');
rep('seg-0631', '離辛苦', '離行苦');
// 分別假立
rep('seg-1948', '分別賈力', '分別假立');
rep('seg-3741', '分別加厲', '分別假立');
// 供僧（菩提伽耶佈施供養語境）
for (const id of ['seg-0872', 'seg-0897', 'seg-0912', 'seg-1967', 'seg-1998', 'seg-2892']) rep(id, '共生', '供僧');
// 大乘／小乘（阿羅漢佛果對比語境；八大聖地不動）
rep('seg-1916', '小聖', '小乘');
rep('seg-2531', '小聖', '小乘');
rep('seg-2534', '小聖', '小乘');
rep('seg-2534', '大聖佛谷', '大乘佛果');
rep('seg-2544', '大聖小聖', '大乘小乘');
// 法義
rep('seg-1457', '法意', '法義');
rep('seg-2331', '法意', '法義');
rep('seg-3205', '法醫', '法義');
// 菩提邦（承辦團隊語境）
rep('seg-0705', '菩提包含', '菩提邦');
rep('seg-3216', '菩提班', '菩提邦');
// 對象（皈依祈求感謝觀察對象）
for (const id of ['seg-0483', 'seg-0895', 'seg-1814', 'seg-1831', 'seg-1862', 'seg-2546', 'seg-3956']) rep(id, '物件', '對象');
// 只（副詞）
rep('seg-1659', '不是隻', '不是只');
rep('seg-1831', '不是隻', '不是只');
rep('seg-2586', '不是隻是', '不是只是');
rep('seg-2687', '是不是隻有', '是不是只有');
rep('seg-2739', '不是隻是', '不是只是');
rep('seg-3836', '那隻要', '那只要');
rep('seg-4016', '不是隻', '不是只');
// 透由
for (const id of ['seg-1569', 'seg-1843', 'seg-1849', 'seg-3166', 'seg-3205']) rep(id, '透遊', '透由');
// 生戀慕心
rep('seg-0014', '生烈木心', '生戀慕心');
rep('seg-0669', '憶戀不忘、生戀不新', '憶念不忘、生戀慕心');

// ── §2 逐段校對清單（0:03–150:20）────────────────────────────────────────
rep('seg-0073', '為先', '會先');
rep('seg-0074', '糟糕天下', '昭告天下');
rep('seg-0104', '正悟', '證悟');
rep('seg-0151', '我具足弟子相？', '我具足弟子相嗎？');
rep('seg-0171', '成事一起', '曾是一起');
rep('seg-0176', '共學陰境', '共學應盡');
rep('seg-0183', '那些蝦', '那當下');
rep('seg-0189', '事法有', '師法友');
rep('seg-0207', '來收拾', '來總攝');
rep('seg-0209', '調整新的方向', '調整心的方向');
rep('seg-0264', '師尊呢', '世尊呢');
rep('seg-0290', '總設到', '總攝到');
rep('seg-0290', '左手開始', '著手開始');
rep('seg-0293', '苦惱知道的一個地方', '苦惱之道的一個地方');
rep('seg-0314', '草生過程', '朝聖過程');
rep('seg-0347', '程式', '誠實');
rep('seg-0363', '前後事', '前後世');
rep('seg-0363', '苦力', '苦諦');
rep('seg-0371', '用起一身', '用其一生');
rep('seg-0525', '這行部分', '正行部分');
rep('seg-0608', '行郎', '行囊');
rep('seg-0654', '傳過這些地，這些博物', '穿過這些地、這些薄霧');
rep('seg-0688', '更決定世尊', '更貼近世尊');
rep('seg-0700', '生生尊上', '生生增上');
rep('seg-0701', '感謝眾多的姻緣', '感謝眾多的因緣');
rep('seg-0711', '向世界釋放大家、愛和', '向世界釋放大愛和');
rep('seg-0735', '此形', '此行');
rep('seg-0872', '醍醐貫', '醍醐灌頂');
rep('seg-0901', '設立是真的', '舍利是真的');
rep('seg-0901', '升級的皈依', '生起的皈依');
rep('seg-0907', '體悟灌頂', '醍醐灌頂');
rep('seg-0949', '毗婆舍那般', '毗婆舍那班');
rep('seg-1003', '現場開始有提到', '現場開示有提到');
rep('seg-1016', '法秀提醒', '法師提醒');
rep('seg-1050', '現實安落', '現世安樂');
rep('seg-1116', '滑走勁', '滑手機');
rep('seg-1138', '講司法友的時候，法才是正軌，否則是主辦', '講師法友的時候，法才是正皈依，佛則是助伴');
rep('seg-1169', '四規一，跟三規一', '四皈依，跟三皈依');
rep('seg-1171', '知識沒做好', '姿勢沒做好');
rep('seg-1175', '頂級會長歪', '頂禮會長歪');
rep('seg-1268', '時俗時圈', '舒適圈');
rep('seg-1268', '回到加萊', '回到家來');
rep('seg-1353', '被激下心來', '能靜下心來');
rep('seg-1466', '增上身', '增上生');
rep('seg-1545', '歡喜遇見、一念不忘', '歡喜欲見、意念不忘');
rep('seg-1569', '想滿意大', '暇滿義大');
rep('seg-1592', '成正本覺', '成正等覺');
rep('seg-1626', '苦心', '苦行');
rep('seg-1855', '長斷耳邊', '常斷二邊');
rep('seg-1872', '南平尼園', '藍毗尼園');
rep('seg-1872', '奇樹及孤獨園', '祇樹給孤獨園');
rep('seg-1926', '金律論', '經律論');
rep('seg-1930', '平伯蘇羅王、徐達長者', '頻婆娑羅王、須達長者');
rep('seg-1951', '樂瘦', '樂受');
rep('seg-1963', '如何安利', '如何安立');
rep('seg-2323', '安利角度', '安立角度');
rep('seg-1967', '藍燈節', '燃燈節');
rep('seg-2100', '施捨處', '施設處');
rep('seg-2108', '幼幼般', '幼幼班');
rep('seg-2135', '提告', '提綱');
rep('seg-2141', '清明師尊', '親臨世尊');
for (const id of ['seg-2174', 'seg-2183', 'seg-2186', 'seg-2194']) rep(id, '納蘭陀大學', '那爛陀大學');
rep('seg-2203', '經社', '精舍');
rep('seg-2209', '搬三月裡', '跋山涉水');
rep('seg-2232', '古如影水形', '苦如影隨形');
rep('seg-2238', '金社', '精舍');
rep('seg-2239', '金社', '精舍');
rep('seg-2263', '三種元旗', '三種緣起');
rep('seg-2265', '農洞', '龍洞');
rep('seg-3703', '農洞', '龍洞');
rep('seg-2299', '元氣', '緣起');
rep('seg-2342', '不中亂', '不中斷');
rep('seg-2380', '波羅法會', '般若法會');
rep('seg-2480', '歸一所', '皈依處');
rep('seg-2509', '臨終歸一', '臨終皈依');
for (const id of ['seg-2639', 'seg-2642']) rep(id, '拘屍那羅', '拘尸那羅');
rep('seg-3036', '基斯納羅', '拘尸那羅');
rep('seg-2821', '離策主人', '離車族人');
rep('seg-2875', '深深色力跟法深色力', '生身舍利跟法身舍利');
rep('seg-3008', '出傳法輪', '初轉法輪');
rep('seg-3021', '正學大塔', '正覺大塔');
rep('seg-3038', '送那個奇宴祭', '誦那個祈願偈');
rep('seg-3103', '來生最部位', '來生最怖畏');
rep('seg-3103', '佛法以墨', '佛法隱沒');
rep('seg-3166', '緣起、淨空', '緣起性空');
rep('seg-3247', '醫護', '依怙');
rep('seg-3309', '生生舍利', '生身舍利');
rep('seg-3312', '法生設立', '法身舍利');
for (const id of ['seg-3413', 'seg-3419']) rep(id, '加比羅未成', '迦毗羅衛城');
rep('seg-3423', '希臘多太子', '悉達多太子');
rep('seg-3481', '羞恥', '修持');
rep('seg-3502', '坐監修', '座間修');
rep('seg-3556', '共養法師', '供養法師');
rep('seg-3620', '七處級孤獨園', '祇樹給孤獨園');
rep('seg-3625', '七處孤獨園', '祇樹給孤獨園');
rep('seg-3632', '範食器收衣波，喜足以夫作而作', '飯食訖，收衣缽，洗足已，敷座而坐');
rep('seg-3647', '起訴起孤獨園', '祇樹給孤獨園');
rep('seg-3649', '瑕滿意大', '暇滿義大');
rep('seg-3688', '七數級孤獨元', '祇樹給孤獨園');
rep('seg-3691', '一切有違法', '一切有為法');
rep('seg-3716', '不假思。', '不假思索。');

// ── §2/§0 待聽核：保留原字或已校字，補待核標記 ──────────────────────────────
function flag(id, uncertainty, reviewNote) {
  const s = get(id);
  s.reviewNeeded = true;
  s.uncertainty = uncertainty;
  s.reviewNote = reviewNote;
}
flag('seg-0183', '「那當下」為校讀候選：原轉寫作「那些蝦」，語意不合；未經人工聽核，待聽核。',
  '2026-12-27 校讀 brief [10:58]：那些蝦→那當下 [待聽核]。');
flag('seg-0196', '學員姓名「藥婷」保留原字：brief 指示人名保留原字加待聽核（對照 [19:44] 耀廷）；未經人工聽核。',
  '2026-12-27 校讀 brief [11:36]：藥婷→藥婷 [待聽核]，不猜測改寫。');
flag('seg-0688', '「更貼近世尊的心」為校讀候選：原轉寫作「更決定世尊的心」；未經人工聽核，待聽核。',
  '2026-12-27 校讀 brief [31:51]：更決定→更貼近 [待聽核]。');
flag('seg-1065', '「今晚你輪到做搜社」保留原字：語意未明，brief 指示保留原字加待聽核，不猜測改寫。',
  '2026-12-27 校讀 brief [49:29]：今晚你輪到做搜社→保留 [待聽核]。');
flag('seg-1171', '「姿勢沒做好」為校讀候選：原轉寫作「知識沒做好」，與下句「頂禮會長歪」相承；未經人工聽核，待聽核。',
  '2026-12-27 校讀 brief [53:23]：知識→姿勢 [待聽核]。');
flag('seg-1175', '「頂禮會長歪」為校讀候選：原轉寫作「頂級會長歪」；未經人工聽核，待聽核。',
  '2026-12-27 校讀 brief [53:23]：頂級→頂禮 [待聽核]。');
flag('seg-1353', '「能靜下心來」為校讀候選：原轉寫作「被激下心來」；未經人工聽核，待聽核。',
  '2026-12-27 校讀 brief [57:25]：被激下→能靜下 [待聽核]。');
flag('seg-0407', '學員姓名「耀廷」保留原字：brief §0 指示人名保留原字加待聽核；未經人工聽核。',
  '2026-12-27 校讀 brief §0：人名（如藥婷／耀廷、小語）保留原字加 [待聽核]。');
flag('seg-2757', '「辛苦」在此疑指行苦（上文 seg-2739 正在解說行苦），但 brief §1 的「辛苦→行苦」門檻為「僅與苦苦、壞苦並列」，此句未並列，依 brief 保留原文待聽核。',
  '2026-12-27 校讀 brief §1 門檻外：辛苦疑為行苦，保留原字待聽核。');
flag('seg-2209', '「跋山涉水」為候選之一：brief 列「跋山涉水/翻山越嶺」二選，音窗未定；未經人工聽核，待聽核。',
  '2026-12-27 校讀 brief [88:41]：搬三月裡→跋山涉水/翻山越嶺 [待聽核]，本稿取前者。');

// ── contentOverview 引文同步（引文出自修訂句者，改為新字）──────────────────
{
  const walk = o => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    if (typeof o.quote === 'string') {
      for (const c of changes) {
        if (o.quote.includes(c.from)) o.quote = o.quote.replaceAll(c.from, c.to);
      }
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(doc.contentOverview);
}

// ── _meta.reviewFlags 同步（品質頁資料源）─────────────────────────────────
const rf = doc._meta.reviewFlags;
if (!Array.isArray(rf.reviewNeeded)) throw new Error('reviewFlags.reviewNeeded missing');
rf.reviewNeeded = ss.filter(s => s.reviewNeeded === true).map(s => {
  const old = rf.reviewNeeded.find(x => x.sentenceId === s.id);
  let reason = old ? old.reason : '';
  if (s.reviewNote && s.reviewNote.includes('2026-12-27 校讀 brief')) {
    reason = old ? `${old.reason}；${s.reviewNote}` : s.reviewNote;
  }
  return {sentenceId: s.id, start: s.start, end: s.end, reason};
});
rf.reviewNeededSentences = rf.reviewNeeded.length;
rf.reviewNeededRatio = Number((rf.reviewNeeded.length / ss.length).toFixed(4));

// ── §3 尾聲補遺（163:03–164:50）────────────────────────────────────────────
// [163:03]/[163:39] 為校對指示非文本修訂；[164:05] 菩提邦夥伴拼寫一致（本講正文已作「菩提邦」）；
// [164:32–164:50] 收尾致謝無明顯誤字，維持原句。故無文字變更。

// ── readerNotice／_meta.revisions ──────────────────────────────────────────
const pendingIds = ss.filter(s => s.reviewNeeded === true).map(s => s.id);
const qr = doc.qualityReview;
if (typeof qr.readerNotice !== 'string') throw new Error('readerNotice missing');
qr.readerNotice = qr.readerNotice
  .replace(/(讀者正文共\s*)\d+\s*句、\d+\s*段/gu, `$1${ss.length} 句、${doc.paragraphs.length} 段`)
  .replace(/(待聽核\s*)\d+\s*[／/]\s*\d+\s*句（[\d.]+%）/gu, `$1${pendingIds.length}／${ss.length} 句（${(100 * pendingIds.length / ss.length).toFixed(2)}%）`);
const stamp = '2026-12-27 校讀（Lee 13:22 brief）：依逐段清單修正佛學名相、聖地、引用經句與 OpenCC 誤轉（共 ' + changes.length + ' 處字面修訂）；另新增七句待聽核（seg-0196、seg-1065、seg-1171、seg-1175、seg-1353、seg-0407、seg-2757），並於既有待核句補註 seg-0183、seg-0688、seg-2209；現為 ' + ss.length + ' 句／' + doc.paragraphs.length + ' 段／待核 ' + pendingIds.length + ' 句。所有修訂依校讀 brief 與全域規則，非人工聽核；humanListened 維持 null。';
if (!qr.readerNotice.includes('2026-12-27 校讀（Lee 13:22 brief）')) {
  qr.readerNotice = qr.readerNotice.replace(/\s*$/, '\n\n') + stamp;
}
qr.editorialNotes = qr.editorialNotes ?? {};
qr.editorialNotes.updatedAt = '2026-12-27';
doc._meta.revisions = doc._meta.revisions ?? [];
if (!doc._meta.revisions.some(r => r.revision === '2026-12-27 第26講校讀（Lee brief 13:22）')) {
  doc._meta.revisions.push({
    revision: '2026-12-27 第26講校讀（Lee brief 13:22）',
    reason: '套用 Lee 逐項校讀 brief：佛學名相、聖地、引用經句、OpenCC 誤轉與待核標記；逐項依據見 reviews/evidence/20261129-朝聖正行開示/session_26_proofread_20261227/README.md。',
    scope: `${changes.length} 處字面修訂；另新增七句待聽核（seg-0196、seg-1065、seg-1171、seg-1175、seg-1353、seg-0407、seg-2757）；待核 ${pendingIds.length} 句。`,
    nonGoals: '不改 rawText、start/end、段落結構與 heading；不宣稱人工聽核；humanListened 維持 null。',
    evidence: 'reviews/evidence/20261129-朝聖正行開示/session_26_proofread_20261227/',
  });
}
doc.lastUpdated = '2026-12-27 15:00';
doc.contentOverview.sourceDigest = computeSourceDigest(doc);

fs.writeFileSync(FILE, JSON.stringify(doc, null, 2) + '\n');
fs.writeFileSync(
  path.join(import.meta.dirname, 'applied_changes.json'),
  JSON.stringify({appliedAt: '2026-12-27', count: changes.length, changes}, null, 2) + '\n',
);
console.log(JSON.stringify({
  sentences: ss.length,
  paragraphs: doc.paragraphs.length,
  pending: pendingIds.length,
  pendingIds,
  changes: changes.length,
}, null, 2));
