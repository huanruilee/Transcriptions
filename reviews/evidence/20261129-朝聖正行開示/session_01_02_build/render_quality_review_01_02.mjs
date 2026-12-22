#!/usr/bin/env node
// 產生 publications/lecture_01_quality_review.html 與 lecture_02_quality_review.html。
//
// 逐句內容（正文、reviewNote、uncertainty、時間碼、未轉寫區間）全部取自對應 session JSON 現值，
// 不手抄；頁面只做 HTML escape 與時間格式化，因此可重跑且輸出逐字相同。
// 樣式沿用已審過的 lecture_03/04 品質頁（audited presentation stylesheet）。
//
// 用法（在 repo 根目錄）：
//   node reviews/evidence/20261129-朝聖正行開示/session_01_02_build/render_quality_review_01_02.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const COURSE = path.join(ROOT, 'courses/20261129-朝聖正行開示');
const COURSE_ID = 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
const AUDITED_STYLE =
  'body{font:18px/1.8 system-ui;max-width:900px;margin:2rem auto;padding:0 1rem;' +
  'color:#25312c;background:#faf9f5}article{border-top:1px solid #bbb;padding:1rem 0}' +
  'h1{font-size:1.4rem}h2{font-size:1.05rem}a{color:#285f4a}';

const esc = s =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const mmss = sec => {
  const total = Math.trunc(Number(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
const num = v => {
  const f = Number(v);
  return Number.isInteger(f) ? String(f) : String(f);
};

function render(id, course) {
  const session = JSON.parse(fs.readFileSync(path.join(COURSE, `sessions/session_${id}.json`), 'utf8'));
  const entry = course.sessions.find(s => s.sessionId === id);
  const audio = session.audioUrl
    || session._meta?.audioSource?.url
    || session._meta?.audioSource?.publishedUrl;
  if (!audio) throw new Error(`session_${id}: no audio URL`);
  const sentences = session.paragraphs.flatMap(p => p.sentences);
  const flagged = sentences.filter(s => s.reviewNeeded === true);
  const gaps = session._meta?.speakerMarking?.untranscribedGaps ?? [];
  const qr = session.qualityReview ?? {};

  const parts = [];
  parts.push(
    '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
  );
  parts.push(`<title>第${id}講 ${esc(entry.title)}｜待聽核清單</title>`);
  parts.push(`<style>${AUDITED_STYLE}</style>`);
  parts.push(`<h1>第${id}講｜${esc(entry.title)}待聽核清單</h1>`);
  parts.push(
    `<p><a href="../../../?course=${esc(COURSE_ID)}#session-${esc(id)}">返回第${id}講閱讀頁</a>`
    + ` · <a href="${esc(audio)}">開啟原音</a></p>`
  );
  parts.push(
    `<p>本頁列出本講正文標記為「待聽核」的 ${flagged.length} 句（全講 ${sentences.length} 句）：`
    + '所列文字是<strong>候選轉寫文字（待閱校版）</strong>，由 ASR 初稿經音窗核音與校字而成，'
    + '<strong>不是課堂講述的定稿文字</strong>；句中的法相用字、來源分歧與無音窗直證的推定處仍待人工聽核，'
    + '附原音連結可回聽核對。這是供讀者驗收的清單，<strong>不是已完成人工聽核的證書</strong>；'
    + `本講<strong>尚未逐句人工聽核</strong>（humanListened=${esc(JSON.stringify(qr.humanListened))}、`
    + `humanProofread=${esc(JSON.stringify(qr.humanProofread))}），`
    + '未做聲紋分離，正文不逐句標示發言者，輪次需回原音辨認。</p>'
  );
  parts.push(
    '<p>說明欄記錄每句的校訂依據、來源音窗與仍待人工確認之處；「存疑原因」欄即該句 '
    + '<code>uncertainty</code>，與讀者頁存疑徽章的 tooltip 同源。時間碼為 ASR 時間錨點，'
    + '供回聽定位使用，非人工對時。</p>'
  );
  for (const s of flagged) {
    const sid = esc(s.id);
    parts.push(
      `<article id="${sid}" data-review-id="${sid}">`
      + `<h2>${sid} · ${mmss(s.start)}–${mmss(s.end)} 待聽核</h2>`
      + `<p><a href="${esc(audio)}#t=${Math.trunc(Number(s.start))}" target="_blank" rel="noopener">`
      + `播放原音（自 ${mmss(s.start)} 起）</a></p>`
      + `<p><strong>正文：</strong>${esc(s.text)}</p>`
    );
    if (s.reviewNote) parts.push(`<p><strong>待覆核說明：</strong>${esc(s.reviewNote)}</p>`);
    if (s.uncertainty) parts.push(`<p><strong>存疑原因（uncertainty）：</strong>${esc(s.uncertainty)}</p>`);
    parts.push('</article>');
  }
  if (gaps.length) {
    parts.push('<h2>未轉寫區間（缺文，非靜音證明）</h2>');
    parts.push(
      `<p>下列 ${gaps.length} 個區間在 raw ASR 沒有輸出；本頁照實公開，不補文、不宣稱為靜音。`
      + '模型音窗檢核未取得可補文內容（部分輸出為不可辨殘句或 Whisper 典型幻覺句），'
      + '該等窗口的聲音性質未經人工確認；逐項說明見 <code>PENDING_REVIEW.md</code> §B。</p>'
    );
    for (const g of gaps) {
      parts.push(
        `<article><h2>${esc(num(g.start))}–${esc(num(g.end))}s 未轉寫（${esc(num(g.seconds))} 秒）</h2>`
        + `<p><a href="${esc(audio)}#t=${Math.trunc(Number(g.start))}" target="_blank" rel="noopener">`
        + `播放原音（自 ${mmss(g.start)} 起）</a></p>`
        + '<p><strong>待覆核說明：</strong>raw ASR 無輸出，模型音窗檢核未取得可補文內容；'
        + '不補文、不宣稱為靜音，待人工聽核。</p>'
        + '</article>'
      );
    }
  } else {
    const gapNote = session._meta?.speakerMarking?.gapVerification;
    if (gapNote) {
      parts.push('<h2>未轉寫區間（缺文，非靜音證明）</h2>');
      parts.push(`<p>${esc(gapNote)}本頁不列舉空隙，亦不宣稱為靜音。</p>`);
    }
  }
  if (qr.readerNotice) parts.push(`<h2>讀者須知</h2><p>${esc(qr.readerNotice)}</p>`);
  parts.push(
    '<p>本頁由 <code>sessions/session_'
    + `${esc(id)}.json</code> 直接衍生（產生器 <code>reviews/<wbr>evidence/<wbr>`
    + '20261129-朝聖正行開示/<wbr>session_01_02_build/<wbr>'
    + 'render_<wbr>quality_<wbr>review_<wbr>01_<wbr>02.mjs</code>）；'
    + '正文任何變動都應重新產生本頁，不可手改。</p>'
  );
  parts.push('</html>');
  const html = `${parts.join('\n')}\n`;
  const out = path.join(COURSE, `publications/lecture_${id}_quality_review.html`);
  fs.writeFileSync(out, html, 'utf8');
  return {id, out: path.relative(ROOT, out), bytes: Buffer.byteLength(html), flagged: flagged.length, gaps: gaps.length};
}

const course = JSON.parse(fs.readFileSync(path.join(COURSE, 'course.json'), 'utf8'));
console.log(JSON.stringify(['01', '02'].map(id => render(id, course)), null, 2));
