#!/usr/bin/env python3
"""Render publications/lecture_06_quality_review.html from session_06.json.

Reader-visible pending list: every reviewNeeded sentence, its note verbatim, the honest scope
of the machine checks, and the statement that nothing here is human listening.

Usage: python3 render_lecture06_review.py <session.json> <out.html>
"""
import html
import json
import sys
from pathlib import Path

STYLE = ('body{font:18px/1.8 system-ui;max-width:900px;margin:2rem auto;padding:0 1rem;'
         'color:#25312c;background:#faf9f5}article{border-top:1px solid #bbb;padding:1rem 0}'
         'h1{font-size:1.4rem}h2{font-size:1.05rem}a{color:#285f4a}')


def clock(sec):
    sec = float(sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(round(sec % 60))
    if s == 60:
        s, m = 0, m + 1
    return f'{h}:{m:02d}:{s:02d}' if h else f'{m}:{s:02d}'


def esc(value):
    return html.escape(str(value), quote=False)


def main(session_path, out_path):
    session = json.loads(Path(session_path).read_text(encoding='utf-8'))
    qr = session['qualityReview']
    audio = session['audioUrl']
    sentences = [s for p in session['paragraphs'] for s in p['sentences']]
    flagged = [s for s in sentences if s.get('reviewNeeded') is True]
    note = qr['readerNotice']
    tc = qr.get('typoCorrections', {})

    parts = [
        '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<title>第06講 朝聖正行開示（2026.12.02）｜待聽核清單</title>',
        f'<style>{STYLE}</style>',
        '<h1>第06講｜朝聖正行開示（2026.12.02 正覺大塔實修指導）待聽核清單</h1>',
        '<p><a href="../../../?course=20261129-chaosheng-zhengxing#session-06">返回第06講閱讀頁</a></p>',
        f'<p>{esc(note)}</p>',
        f'<p>本頁列出本講正文標記為「待聽核」的 {len(flagged)} 句。正文是候選轉寫文字'
        '（機器辨識＋術語規則表），每句附原音時間錨點，可回原音核對。'
        '這是供讀者驗收的清單，<strong>不是已完成人工聽核的證書</strong>：'
        '本講未經人工逐句聽核（humanListened=false、humanProofread=false），'
        '待核句不得視為已確認的原話。</p>',
    ]

    parts.append('<article><h2>發言者標示限制</h2>')
    parts.append('<p>本講未做說話者分離。現場問答段落中，提問者與主講者的文字無法區分，'
                 '所有句子以單一講者呈現；問答處的語氣判斷僅供閱讀參考。</p></article>')

    for s in flagged:
        parts.append(f'<article id="{s["id"]}" data-review-id="{s["id"]}">')
        parts.append(f'<h2>{s["id"]} · {clock(s["start"])}–{clock(s["end"])} 待聽核</h2>')
        parts.append(f'<p><a href="{audio}#t={int(float(s["start"]))}" target="_blank" rel="noopener">'
                     f'播放原音（自 {clock(s["start"])} 起）</a></p>')
        parts.append(f'<p><strong>正文：</strong>{esc(s["text"])}</p>')
        if s.get('reviewNote'):
            parts.append(f'<p><strong>待覆核說明：</strong>{esc(s["reviewNote"])}</p>')
        parts.append('</article>')

    parts.append('<article><h2>校訂與待核標記的實際範圍</h2>')
    parts.append(f'<p>{esc(tc.get("method", ""))}</p>')
    parts.append(f'<p>規則表共 {tc.get("ruleCount", 0)} 條、命中 {tc.get("ruleHits", 0)} 處；'
                 f'標為待核的句子 {tc.get("reviewNeededSentences", 0)} 句。'
                 'rawText 保留 ASR 原文未改，正文的每一處改動都可回查 correction_ledger.json。</p>')
    parts.append('<p>來源沒有標點處不能據此判為陳述句；句讀由模型標點與終端標點切分，'
                 '長跨度在逗號處切分，可能與講者原本的句讀不同。標點與詞界掃描並非人工全量語意核實。</p>')
    parts.append('</article>')

    parts.append('<article><h2>重複輸出稽核</h2>')
    parts.append('<p>本講對 14 處重複字串（3 處連續同句、11 處句內重複）做了同源重跑稽核：'
                 '以同一模型、不同解碼參數（greedy、關閉 VAD 與跨窗條件）重轉該音窗，'
                 '14 處重複在第二次解碼中全部重現，因此判定為講者原話重複，未刪字。'
                 '這是「同源重跑」證據，不是獨立模型、也不是人耳聽核。'
                 '逐項音窗與兩次解碼結果見 session_06_build/dup_audit.json。</p></article>')

    parts.append('<article><h2>本頁沒有證明什麼</h2>')
    parts.append('<p>本頁與其連結的機器證據只能證明：規則表的每一處改動有 ledger 記錄、'
                 'rawText 與 ASR 原文逐字相同、待核句都有對應說明。'
                 '它不能證明音訊已完整轉寫、不能證明內容正確、不能替代人工聽核，也不構成發布核准。</p>')
    parts.append('</article>')

    Path(out_path).write_text('\n'.join(parts) + '\n', encoding='utf-8')
    print(json.dumps({'out': str(out_path), 'flagged': len(flagged)}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], sys.argv[2]))
