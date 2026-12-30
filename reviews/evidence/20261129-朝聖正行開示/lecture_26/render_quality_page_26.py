import json,html
from pathlib import Path
H=Path(__file__).resolve().parent;R=H.parents[3];C=R/'courses/20261129-朝聖正行開示'
s=json.loads((C/'sessions/session_26.json').read_text());e=html.escape
idx={x['id']:x for p in s['paragraphs'] for x in p['sentences']}
q=s['_meta']['reviewFlags'];ledger=json.loads((H/'correction_ledger.json').read_text())
rows=''.join(f'<tr><td>{e(x["sentenceId"])}</td><td>{x["start"]:.3f}–{x["end"]:.3f}</td><td>{e(idx[x["sentenceId"]]["text"])}</td><td>{e(x["reason"])}</td></tr>' for x in q['reviewNeeded'])
changes=''.join('<tr><td>'+e('、'.join('seg-%04d'%i for i in x['ids']))+'</td><td>'+e(x['before'])+'</td><td>'+e(x['after'])+'</td><td>'+e('；'.join(x.get('ops') or [])+(('／'+x['basis']) if x.get('basis') else ''))+'</td></tr>' for x in ledger)
gaps=''.join(f'<li>{g["start"]:.3f}–{g["end"]:.3f} 秒：{e(g["reason"])}</li>' for g in s['_meta']['untranscribedGaps'])
adj=''.join(f'<li>{a["start"]:.3f}–{a["end"]:.3f} 秒（原段 {a["srcs"][0]}–{a["srcs"][-1]}，{len(a["srcs"])} 段）：{e(a["reason"])}</li>' for a in s['_meta']['sourceAdjudication'])
page=f'''<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>第26講待聽核清單</title><style>body{{max-width:1100px;margin:auto;padding:24px;font:17px/1.8 serif;color:#28352b;background:#f8f4ec}}table{{border-collapse:collapse;width:100%;font-size:15px}}td,th{{border:1px solid #d8cdb8;padding:8px;vertical-align:top}}h1,h2{{color:#8b351d}}</style><main>
<h1>第26講｜八大聖地朝聖結行 待聽核清單</h1><p><a href="../../../?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-26">返回第26講讀者頁</a> · <a href="{s['audioUrl']}">開啟原音</a></p>
<h2>候選版揭露</h2><p>{e(s['qualityReview']['readerNotice'])}</p>
<p>音檔 {s['_meta']['audioSource']['bytes']} bytes／{s['durationSec']}秒；SHA256 {s['_meta']['audioSource']['sha256']}。ASR SHA256 {s['_meta']['asrRaw']['sha256']}。原始辨識 4080 段完整保存；rawText 是未繁化、未覆寫的原始字串串接，繁化只作用於 text。本課無同講官方定稿。未做人工逐句聽核；無 diarization，speaker 一律留空，不猜人名。</p>
<h2>缺文與未驗證時間窗</h2><ul>{gaps}</ul><p>不以機器草稿猜補；原 ASR 完整內容保留在 raw_asr.json。</p>
<h2>原始 ASR 連續重複段移除</h2><ul>{adj}</ul>
<h2>待聽核 {len(q['reviewNeeded'])}／{len(idx)} 句（{len(q['reviewNeeded'])/len(idx)*100:.2f}%）</h2><table><tr><th>句</th><th>時間（秒）</th><th>候選正文</th><th>理由</th></tr>{rows}</table>
<h2>逐項校字、標點與姓名中性化</h2><p>以下 before 是繁化後來源，原始 rawText 及 raw_asr.json 全保留；文字變更依據逐項列示。語意不明處未猜補，仍須回聽。本頁顯示之 before／after 與理由中，學員真名以「某位學員」代稱；原形保留於 rawText、raw_asr.json 與 correction_ledger.json 證據。</p><table><tr><th>來源段</th><th>before</th><th>after</th><th>依據</th></tr>{changes}</table>
<h2>來源與再現</h2><p>本機 faster-whisper-large-v3-turbo，17 chunks；本機路由器 auto-fast（模型由路由器選派）單趟標點與有限校字，建議經語料錨定過濾後套用；未使用 agy 或 gx10 Codex 帳號池。build_session_26.py → register_session_26.py → render_quality_page_26.py。導讀由 eNeural DeepSeek-V4.1-Flash-1214 (GBX-01) 依已去姓名的候選正文生成並審核，逐項回查引文，每條最多三個 evidence；這不是獨立終審或人工核定。</p></main></html>'''
REDACT_NAMES = ["方玉", "佑婷", "宣宣", "萱萱", "周易", "文奇", "淑林", "秋鳳", "邱鳳", "張如", "春茂", "雅琪", "佑哲",
                "美華", "秀蓮", "玉宇真", "文林", "上輪", "淑玲", "文啟", "秀林", "玉珍", "幼澤", "英語"]
for _n in REDACT_NAMES:
    page = page.replace(_n, "某位學員")
(C/'publications/lecture_26_quality_review.html').write_text(page);print('quality',len(page.encode()))
