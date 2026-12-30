import json,html
from pathlib import Path
H=Path(__file__).resolve().parent;R=H.parents[3];C=R/'courses/20261129-朝聖正行開示';s=json.loads((C/'sessions/session_25.json').read_text());e=html.escape
idx={x['id']:x for p in s['paragraphs'] for x in p['sentences']};q=s['_meta']['reviewFlags'];ledger=json.loads((H/'correction_ledger.json').read_text())
rows=''.join(f'<tr><td>{e(x["sentenceId"])}</td><td>{x["start"]:.3f}–{x["end"]:.3f}</td><td>{e(idx[x["sentenceId"]]["text"])}</td><td>{e(x["reason"])}</td></tr>' for x in q['reviewNeeded'])
changes=''.join('<tr><td>'+e(str(x.get('sentenceId',x.get('sourceId',''))))+'</td><td>'+e(x['before'])+'</td><td>'+e(x['after'])+'</td><td>'+e(x['basis'])+'</td></tr>' for x in ledger)
gaps=''.join(f'<li>{g["start"]:.3f}–{g["end"]:.3f} 秒：{e(g["reason"])}</li>' for g in s['_meta']['untranscribedGaps'])
page=f'''<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>第25講待聽核清單</title><style>body{{max-width:1100px;margin:auto;padding:24px;font:17px/1.8 serif;color:#28352b;background:#f8f4ec}}table{{border-collapse:collapse;width:100%;font-size:15px}}td,th{{border:1px solid #d8cdb8;padding:8px;vertical-align:top}}h1,h2{{color:#8b351d}}</style><main>
<h1>第25講｜法師指導與結行心得分享-1 待聽核清單</h1><p><a href="../../../?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-25">返回第25講讀者頁</a> · <a href="{s['audioUrl']}">開啟原音</a></p>
<h2>候選版揭露</h2><p>{e(s['qualityReview']['readerNotice'])}</p>
<p>音檔 {s['_meta']['audioSource']['bytes']} bytes／{s['durationSec']}秒；SHA256 {s['_meta']['audioSource']['sha256']}。ASR SHA256 {s['_meta']['asrRaw']['sha256']}。原始辨識 2429 段完整保存；rawText 是未繁化、未覆寫的原始字串串接，繁化只作用於 text。本課無同講官方定稿。未做人工逐句聽核；未知分享者留空，不推定真名或把整講歸屬如性法師。</p>
<h2>缺文與未驗證時間窗</h2><ul>{gaps}</ul><p>其中2168.690–3000.007秒（約13分51秒）因原ASR大段迴圈而缺文；不以機器草稿猜補。seg-2110 的包字迴圈已切除，前半保留但時間對應待聽核。詩偈段及長低密度窗仍待原音核對。</p>
<h2>待聽核 {len(q['reviewNeeded'])}／{len(idx)} 句（{len(q['reviewNeeded'])/len(idx)*100:.2f}%）</h2><table><tr><th>句</th><th>時間（秒）</th><th>候選正文</th><th>理由</th></tr>{rows}</table>
<h2>逐項校字、併句、去冗詞與隱私處理</h2><p>以下 before 是繁化後來源，原始 rawText 及 raw_asr.json 全保留；文字變更依據逐項列示。語意不明處未猜補，仍須回聽。</p><table><tr><th>來源／句</th><th>before</th><th>after</th><th>依據</th></tr>{changes}</table>
<h2>來源與再現</h2><p>本機 faster-whisper-large-v3-turbo，13 chunks；同講 whisper.cpp 機器 md 僅作交叉核對及確定性標點參考。build_session_25.py → apply_standard_25.py（版控標準onepass提案逐項覆核，保留待核與來源）→ apply_overview_25.py → register_session_25.py → render_quality_page_25.py。導讀由 eNeural DeepSeek-V4.1-Flash-1214 (GBX-01) 依已去姓名的候選正文生成並審核，逐項回查引文，每條最多三個 evidence；這不是獨立終審或人工核定。</p></main></html>'''
(C/'publications/lecture_25_quality_review.html').write_text(page);print('quality',len(page.encode()))
