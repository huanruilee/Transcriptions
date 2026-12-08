#!/usr/bin/env python3
"""第15講：產生品質頁並同步 course.json／catalog.json／course store／校訂日期頁。"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

SESSION_ID = '15'
COURSE = '20261129-朝聖正行開示'
COURSE_ID = '20261129-chaosheng-zhengxing'
AUDIO = f'https://gx10-2887.tail378c21.ts.net/audio/{COURSE_ID}/session_{int(SESSION_ID)}.mp3'
CN_NUM = {10: '十', 11: '十一', 12: '十二', 13: '十三', 14: '十四', 15: '十五', 16: '十六', 17: '十七', 18: '十八', 19: '十九'}


def summary_for(session: dict) -> str:
    """課程級揭露一律由 session 實檔衍生，不硬編碼句數／待核數／規則數。"""
    sentences = [s for p in session['paragraphs'] for s in p['sentences']]
    review = [s for s in sentences if s['reviewNeeded']]
    tr = session['qualityReview']['typoCorrections']
    pct = len(review) / len(sentences) * 100 if sentences else 0.0
    loops = len(session['_meta'].get('removedSegments', []))
    return (f'第十五講（2026.12.07 大涅槃寺）為待閱校版，{len(review)}／{len(sentences)} 句待聽核（{pct:.2f}%），未經人工逐句聽核；'
            f'原始 ASR {loops} 處幻覺迴圈已移除並公開揭露；句界依 ASR 段邊界重建，長句句讀以本地模型補標點並經'
            f'「去標點後字串相同」守衛驗證；另依 grounding 套用 {tr["ruleCount"]} 條具錨點名相／同音誤辨規則（{tr["ruleHits"]} 處），'
            f'逐條列於該講品質頁。')


def with_summary(desc: str, summary: str) -> str:
    """冪等：已有第十五講揭露段就整段換成最新數字，否則附加。"""
    marker = '第十五講（2026.12.07 大涅槃寺）'
    if marker in desc:
        return desc.split(marker)[0].rstrip() + ' ' + summary
    return desc.rstrip() + ' ' + summary



def fmt(sec: float) -> str:
    sec = int(sec)
    return f'{sec // 60}:{sec % 60:02d}'


def render_quality(session: dict) -> str:
    sentences = [s for p in session['paragraphs'] for s in p['sentences']]
    review = [s for s in sentences if s['reviewNeeded']]
    tr = session['qualityReview']['typoCorrections']
    meta = session['_meta']

    items = []
    for s in review:
        note = s.get('reviewNote', '')
        merged = f'（本句由 {len(s["mergedFrom"])} 段合併）' if s.get('mergedFrom') else ''
        items.append(
            f'<li id="{s["id"]}"><a href="{AUDIO}#t={s["start"]}">{s["start"]:.2f}–{s["end"]:.2f} 秒</a> '
            f'<b>{s["id"]}</b>：{merged}{html.escape(note)}</li>')
    rules = []
    for r in tr['rules']:
        rules.append(f'<li><b>{html.escape(r["from"])}</b> → {html.escape(r["to"])}'
                     f'（{r["occurrences"]} 處）<br>錨點：{html.escape(r["anchor"])}'
                     f'<br>依據：{html.escape(r["basis"])}</li>')
    loops = meta.get('removedSegments', [])
    loop_html = '、'.join(
        f'{fmt(w["start"])}–{fmt(w["end"])}（連續 {w["count"]} 次「{html.escape(w["text"][:24])}」）'
        for w in loops) or '無'

    return f"""<!doctype html>
<html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>第15講待聽核清單</title><main>
<h1>第15講｜朝聖正行開示（大涅槃寺）待聽核清單</h1>
<p><a href="../../../?course={COURSE_ID}#session-15">返回第15講讀者頁</a> · <a href="{AUDIO}">開啟原音</a></p>
<h2>讀者須知與未驗證時間窗</h2><p>{html.escape(session['qualityReview']['readerNotice'])}</p>
<h2>待聽核句（{len(review)} 句）</h2><ol>
{chr(10).join(items)}
</ol>
<h2>名相校訂紀錄（{tr['ruleCount']} 條規則、{tr['ruleHits']} 處）</h2><ol>
{chr(10).join(rules)}
</ol>
<h2>清理處置</h2>
<p>幻覺迴圈移除：{loop_html}。切塊重疊丟棄 {len(meta.get('removedSegments', []))} 類以外之重疊段與段內打結處置，逐筆記錄於
<code>reviews/evidence/{COURSE}/raw_asr/session_15.cleaning_report.json</code>（私有證據，未對外發布）。</p>
</main></html>
"""


def main() -> int:
    repo = Path(sys.argv[1]).resolve()
    course_dir = repo / 'courses' / COURSE
    session = json.loads((course_dir / 'sessions' / f'session_{SESSION_ID}.json').read_text(encoding='utf-8'))

    pub = course_dir / 'publications' / f'lecture_{SESSION_ID}_quality_review.html'
    pub.write_text(render_quality(session), encoding='utf-8')
    summary = summary_for(session)

    # course.json
    cj_path = course_dir / 'course.json'
    cj = json.loads(cj_path.read_text(encoding='utf-8'))
    entry = {
        'sessionId': SESSION_ID,
        'title': session['title'],
        'date': '2026-12-07',
        'dateBasis': '音檔檔名日期',
        'summary': '',
        'lastUpdated': session['lastUpdated'],
        'jsonUrl': f'courses/{COURSE}/sessions/session_{SESSION_ID}.json',
        'mediaType': 'audio/mp3',
        'durationSec': session['durationSec'],
        'status': 'candidate',
        'publicationState': 'candidate-review-required',
        'transcriptStatus': 'candidate-review-required',
    }
    sessions = [s for s in cj.get('sessions', []) if s.get('sessionId') != SESSION_ID]
    sessions.append(entry)
    sessions.sort(key=lambda s: str(s['sessionId']))
    cj['sessions'] = sessions
    cj['totalSessions'] = len(sessions)
    cj['updatedAt'] = session['lastUpdated']
    desc = cj.get('description', '')
    for wrong in ('十四講音檔由 GX10 自托管串流', '十六講音檔由 GX10 自托管串流'):
        desc = desc.replace(wrong, '十五講音檔由 GX10 自托管串流')
    cj['description'] = with_summary(desc, summary)

    cj_path.write_text(json.dumps(cj, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    # catalog.json
    cat_path = repo / 'courses' / 'catalog.json'
    cat = json.loads(cat_path.read_text(encoding='utf-8'))
    for item in cat.get('courses', []):
        if item.get('path') == f'courses/{COURSE}':
            item['totalSessions'] = len(sessions)
            d = item.get('description', '')
            for wrong in ('十四講音檔由 GX10 自托管串流', '十六講音檔由 GX10 自托管串流'):
                d = d.replace(wrong, '十五講音檔由 GX10 自托管串流')
            item['description'] = with_summary(d, summary)
    cat_path.write_text(json.dumps(cat, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    # course store
    store_path = repo / 'src' / 'stores' / 'course.ts'
    store = store_path.read_text(encoding='utf-8')
    store = re.sub(r"(id: '20261129-chaosheng-zhengxing',[\s\S]*?sessionCount: )\d+",
                   lambda m: m.group(1) + str(len(sessions)), store, count=1)
    store = re.sub(r"(id: '20261129-chaosheng-zhengxing',[\s\S]*?updatedAt: ')[^']*(')",
                   lambda m: m.group(1) + session['lastUpdated'][:10] + m.group(2), store, count=1)
    store = store.replace('十四講音檔由 GX10 自托管串流', '十五講音檔由 GX10 自托管串流')
    store = store.replace('十六講音檔由 GX10 自托管串流', '十五講音檔由 GX10 自托管串流')
    store_path.write_text(store, encoding='utf-8')

    # correction-dates.html
    cd_path = course_dir / 'correction-dates.html'
    cd = cd_path.read_text(encoding='utf-8')
    cd = cd.replace('共 14 講', f'共 {len(sessions)} 講')
    row = (f'<tr><th scope="row"><a href="../../?course={COURSE_ID}#session-15">15</a></th>'
           f'<td>{html.escape(session["title"])}</td><td>{session["lastUpdated"]}</td>'
           f'<td><small>lastUpdated</small></td></tr>')
    if 'session-15">15<' not in cd:
        cd = cd.replace('</tbody></table>', row + '</tbody></table>')
    cd_path.write_text(cd, encoding='utf-8')

    print(json.dumps({'totalSessions': len(sessions), 'qualityPage': str(pub)}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
