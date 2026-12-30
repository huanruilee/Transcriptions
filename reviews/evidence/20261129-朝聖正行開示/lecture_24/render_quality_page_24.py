#!/usr/bin/env python3
"""產出 publications/lecture_24_quality_review.html（比照 lecture_22 品質頁形式）。"""
import json, html, datetime, os

import os as _os
REPO = _os.environ.get('TRANSCRIPTIONS_REPO', str(__import__('pathlib').Path(__file__).resolve().parents[4]))
CD = f'{REPO}/courses/20261129-朝聖正行開示'
S = json.load(open(f'{CD}/sessions/session_24.json', encoding='utf-8'))
OUT = f'{CD}/publications/lecture_24_quality_review.html'
e = html.escape

sents = [x for p in S['paragraphs'] for x in p['sentences']]
rn = [x for x in sents if x['reviewNeeded']]
flags = S['_meta']['reviewFlags']
qc = S['qualityReview']['typoCorrections']
gaps = S['_meta']['untranscribedGaps']
fm_txt = '；'.join(
    f"{d['span'][0]:.2f}–{d['span'][1]:.2f} 秒 " + '／'.join(f"seg-{i:04d}" for i in d['mergedSegmentSrcs']) +
    f" 為同一句 ASR 碎片，依併句原則併為 1 句 {d['sentenceId']}（時間取首末、rawText 為各段原文串接）"
    for d in flags['fragmentMerge'])
frag_note = '另 ' + '；'.join(
    f"{'／'.join('seg-%04d' % i for i in d['mergedSegmentSrcs'])} 已併為 1 句 {d['sentenceId']}"
    for d in flags['fragmentMerge']) + '（見第一節）。'
merge_summary = '、'.join(
    [f"{len(d['mergedSegmentSrcs'])} 段同句重複輸出併 1 句 {d['sentenceId']}" for d in flags['duplicateEmissionMerge']] +
    [f"{len(d['mergedSegmentSrcs'])} 段 ASR 碎片併 1 句 {d['sentenceId']}" for d in flags['fragmentMerge']])

def ts(sec):
    m, s = divmod(sec, 60)
    return f'{int(m)}:{s:05.2f}'

rows_rn = ''.join(
    f"<tr><td><code>{e(x['id'])}</code></td><td>{ts(x['start'])}–{ts(x['end'])}</td>"
    f"<td>{e(x['text'])}</td><td>{e(flags['reviewNeeded'][[y['sentenceId'] for y in flags['reviewNeeded']].index(x['id'])]['reason'])}</td></tr>"
    for x in rn)

rows_rules = ''.join(
    f"<tr><td>{e(r['id'])}</td><td><code>{e(r['before'])}</code></td><td><code>{e(r['after'])}</code></td>"
    f"<td>{r['hits']}</td><td>{e('、'.join(r['sentences'][:6]) + ('…' if len(r['sentences']) > 6 else ''))}</td>"
    f"<td>{e(r['basis'])}</td></tr>"
    for r in qc['rules'])

rows_gaps = ''.join(
    f"<tr><td>{ts(g['start'])}–{ts(g['end'])}</td><td>{g['seconds']:.2f}</td></tr>" for g in gaps)

page = f"""<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>第24講待聽核清單</title><style>body{{max-width:900px;margin:auto;padding:24px 18px 80px;font:17px/1.85 Georgia,"Noto Serif TC",serif;background:#f8f4ec;color:#28352b}}h1,h2{{color:#8b351d}}li{{margin:0 0 14px}}.t{{color:#555;font-size:15px}}a{{color:#6c3e22}}table{{border-collapse:collapse;width:100%;font-size:15px}}td,th{{border:1px solid #d8cdb8;padding:6px 8px;text-align:left;vertical-align:top}}code{{font-size:14px}}</style><main>
<h1>第24講｜朝聖正行開示（臥佛殿迴向）待聽核清單</h1>
<p><a href="../../../?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-24">返回第24講讀者頁</a> · <a href="https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_24.mp3">開啟原音</a></p>

<h2>一、本版怎麼來的（揭露）</h2>
<ul>
<li class="t">音檔：<code>2026.12.07 印度朝聖法師開示（臥佛殿迴向）.mp3</code>（{S['_meta']['audioSource']['bytes']} bytes，sha256 <code>{S['_meta']['audioSource']['sha256'][:16]}…</code>，時長 {S['durationSec']:.1f} 秒）。</li>
<li class="t">ASR：本機 <code>whisper.cpp large-v3-turbo-q5_0-metal</code>（chunk_000.json，共 64 段、0–413.4 秒，sha256 <code>{S['_meta']['asrRaw']['sha256'][:16]}…</code>）。原始 64 段<strong>全數保留、未刪除</strong>；其中 362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒，物理上不可能為完整一句）判為 ASR 重複輸出，併為 1 句（時間取首末、原段全數保留於 srcs 與 <code>_meta.reviewFlags.duplicateEmissionMerge</code>），讀者正文 {len(sents)} 句／{len(S['paragraphs'])} 段。</li>
<li class="t">繁化：OpenCC <code>s2twp</code>（逐段轉換；<code>rawText</code> 即轉換後原文，100% 保留不改）。</li>
<li class="t"><strong>碎片併句</strong>：{e(fm_txt)}；text 依語意加逗號與句末標點，原段全數記於 <code>_meta.reviewFlags.fragmentMerge</code>。</li>
<li class="t">校字：<strong>未使用模型改寫</strong>；僅套用 {qc['ruleCount']} 條具公開可查錨點的名相／同音誤辨規則（{qc['ruleHits']} 處），逐條列於下方「名相校訂紀錄」。</li>
<li class="t"><strong>未經人工逐句聽核</strong>：本頁為待閱校候選稿，請以原音為準。本課無同講官方講記可對校；偈頌以 CBETA B0052《緣起讚》第56頌對校。</li>
<li class="t">待聽核 <strong>{len(rn)}／{len(sents)} 句（{len(rn)/len(sents)*100:.2f}%</strong>）：逐句理由見第二節。</li>
</ul>

<h2>二、待聽核清單（{len(rn)} 句）</h2>
<table><thead><tr><th>句</th><th>時間</th><th>正文（text）</th><th>待聽核理由</th></tr></thead><tbody>{rows_rn}</tbody></table>
<p class="t">註：重複段（seg-0037／seg-0038、seg-0046／seg-0047）與併句段（seg-0052／seg-0059）<strong>保留 ASR 輸出次數與段界</strong>，不拆不併；<strong>實際念誦遍數未經聽核</strong>，逐句說明如上。{frag_note}</p>

<h2>三、偈頌底本對校（CBETA B0052《緣起讚》第56頌）</h2>
<p class="t">底本：「願一切生捨身命，住持能仁妙教法，光顯甚深緣起性，雖剎那頃不慢緩。」</p>
<p class="t">ASR 原聽（seg-0008）：「願一切生捨生命，助持能人妙教法，光顯甚深緣起信，雖剎那請不慢緩。」</p>
<p class="t">依底本套用：剎那請→剎那頃、緣起信→緣起性、聖生→甚深、能人→能仁、助持→住持（V1–V5，逐處見下表）。</p>
<p class="t"><strong>未改字並揭露</strong>：底本作「捨身命」，ASR 一律作「捨生命」（seg-0008 及重複段 seg-0019–seg-0059）；未依底本改字（不猜補），列為待人工聽核事項。seg-0008 已標 reviewNeeded。</p>

<h2>四、名相校訂紀錄（{qc['ruleCount']} 條／{qc['ruleHits']} 處，只改 text、rawText 全保留）</h2>
<table><thead><tr><th>規則</th><th>原（before）</th><th>改（after）</th><th>處數</th><th>命中句（前 6）</th><th>依據</th></tr></thead><tbody>{rows_rules}</tbody></table>

<h2>五、原始 ASR 時間軸空隙（≥3 秒，共 {len(gaps)} 處）</h2>
<table><thead><tr><th>區間</th><th>秒數</th></tr></thead><tbody>{rows_gaps}</tbody></table>
<p class="t">這些區間的聲音性質未經人工確認，不補文；逐句時間軸照原始 ASR 段界，未等比插補。</p>

<h2>六、方法與再現</h2>
<ul>
<li class="t">組裝腳本：<code>reviews/evidence/20261129-朝聖正行開示/lecture_24/build_session_24.py</code>（讀 chunk_000.json → OpenCC s2twp → 具錨點規則 → {len(sents)} 句（64 段：{merge_summary}），自檢句數／時間軸單調／rawText 逐段可回溯：一般句 rawText＝s2twp(segment)，碎片併句為各段 s2twp 原文串接，重複輸出併句 seg-0053 四段原文逐字相同、rawText 取一份）。</li>
<li class="t">註冊腳本：<code>reviews/evidence/20261129-朝聖正行開示/lecture_24/register_session_24.py</code>（course.json／catalog.json／course.ts）。</li>
<li class="t">原始 ASR 與 OpenCC 輸出：<code>reviews/evidence/20261129-朝聖正行開示/lecture_24/</code>。</li>
<li class="t">導讀（contentOverview）：由 eNeural DeepSeek-V4.1-Flash-1017 依候選正文起草（pipeline MiniMax-M3 初稿僅供參考、未採用），逐項回查 sentenceId 原文，引文與正文逐字相符；未經人工聽核。</li>
</ul>
<p class="t">本頁生成時間：{datetime.datetime.now().strftime('%Y-%m-%d %H:%M')}。本頁不代表已人工聽核、已定稿或已發布。</p>
<p><a href="../../../?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-24">返回第24講讀者頁</a></p>
</main></html>
"""
open(OUT, 'w', encoding='utf-8').write(page)
print('wrote', OUT, os.path.getsize(OUT), 'bytes')
