#!/usr/bin/env python3
"""Render publications/lecture_05_quality_review.html from session_05.json.

The page is the reader-visible pending list required by
scripts/audit_review_disclosure.mjs: every reviewNeeded / uncertainty sentence,
its full note verbatim, the untranscribed gap ranges with their notes, the
speaker limitation and the honest scope of the machine checks.

Usage: python3 render_lecture05_review.py <session.json> <out.html>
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
        s = 0
        m += 1
    return f'{h}:{m:02d}:{s:02d}' if h else f'{m}:{s:02d}'


def esc(value):
    # Public disclosure must not re-identify a pending, role-unknown person.
    # Raw source evidence remains untouched; this affects presentation only.
    return html.escape(str(value).replace('小光', '〔稱呼待核〕'), quote=False)


def main(session_path, out_path):
    session = json.loads(Path(session_path).read_text(encoding='utf-8'))
    qr = session['qualityReview']
    audio = session['audioUrl']
    sentences = [s for p in session['paragraphs'] for s in p['sentences']]
    flagged = [s for s in sentences if s.get('reviewNeeded') is True]
    uncertain = [s for s in sentences if s.get('uncertainty')]
    gaps = session['_meta'].get('speakerMarking', {}).get('untranscribedGaps', [])
    sm = session['_meta'].get('speakerMarking', {})
    note = qr['readerNotice']
    divergences = qr.get('consolidatedReview', {}).get('sourceDivergences', [])
    div_by_id = {d['sentenceId']: d for d in divergences}

    parts = [
        '<!doctype html><html lang="zh-Hant"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        f'<title>第05講 朝聖正行開示（2026.12.01）｜待聽核清單</title>',
        f'<style>{STYLE}</style>',
        '<h1>第05講｜朝聖正行開示（2026.12.01 第二次問答）待聽核清單</h1>',
        '<p><a href="../../../?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-05">返回第05講閱讀頁</a></p>',
        f'<p>{esc(note)}</p>',
        f'<p>本頁列出本講正文標記為「待聽核」的 {len(flagged)} 句。句子是候選轉寫文字'
        '（待閱校版：機器辨識＋規則校正＋插入式標點還原）的閱讀版校訂結果，'
        '每句附原音時間錨點，可回原音核對。這是供讀者驗收的清單，<strong>不是已完成人工聽核的證書</strong>：'
        '本講未經人工逐句聽核（humanListened=false、humanProofread=false），'
        '待核句不得視為已確認的原話。</p>',
    ]

    if gaps:
        parts.append('<article><h2>未轉寫空白（untranscribed gaps）</h2>')
        parts.append('<p>下列時間範圍在相鄰句子之間沒有任何轉寫文字，且 -35dB/0.5s 靜音偵測未判為靜音；'
                     '已用本機 whisper 服務重轉該區間，重轉文字與前後句內容相符，故正文未另補句。</p>')
        for g in gaps:
            parts.append(f'<p><strong>{g["start"]}–{g["end"]}s</strong>：{esc(g["note"])}</p>')
        parts.append('</article>')

    parts.append('<article><h2>發言者標示限制</h2>')
    parts.append(f'<p>{esc(sm.get("note", ""))}</p></article>')

    for s in flagged:
        start = clock(s['start'])
        end = clock(s['end'])
        parts.append(f'<article id="{s["id"]}" data-review-id="{s["id"]}">')
        parts.append(f'<h2>{s["id"]} · {start}–{end} 待聽核</h2>')
        parts.append(f'<p><a href="{audio}#t={int(float(s["start"]))}" target="_blank" rel="noopener">'
                     f'播放原音（自 {start} 起）</a></p>')
        parts.append(f'<p><strong>正文：</strong>{esc(s["text"])}</p>')
        if s.get('reviewNote'):
            parts.append(f'<p><strong>待覆核說明：</strong>{esc(s["reviewNote"])}</p>')
        if s.get('uncertainty') and s['uncertainty'] != s.get('reviewNote'):
            parts.append(f'<p><strong>未定之處：</strong>{esc(s["uncertainty"])}</p>')
        d = div_by_id.get(s['id'])
        if d:
            parts.append('<p><strong>來源分歧（正讀未定，未擇一讀法、未改字）：</strong>'
                         '同一段原音有兩種機器讀法，正文保留原軌讀法，公開兩種讀法如下。</p>')
            for r in d.get('readings', []):
                parts.append(f'<p>{esc(r["label"])}：{esc(r["text"])}'
                             f'（{r["start"]}–{r["end"]}s；{esc(r["path"])}；SHA256 {esc(r["sha256"])}）</p>')
            parts.append(f'<p>處置：{esc(d.get("resolution", "undetermined"))}（未定）。'
                         f'音窗證據：{esc(d["sourcePath"])}；SHA256 {esc(d["sourceSha256"])}；'
                         f'原音 SHA256 {esc(d["audioSha256"])}。</p>')
        parts.append('</article>')

    # sentences with uncertainty but no reviewNeeded flag still need disclosure
    for s in uncertain:
        if s.get('reviewNeeded') is True:
            continue
        parts.append(f'<article id="{s["id"]}" data-review-id="{s["id"]}">')
        parts.append(f'<h2>{s["id"]} · {clock(s["start"])}–{clock(s["end"])} 待聽核</h2>')
        parts.append(f'<p><a href="{audio}#t={int(float(s["start"]))}" target="_blank" rel="noopener">'
                     f'播放原音（自 {clock(s["start"])} 起）</a></p>')
        parts.append(f'<p><strong>正文：</strong>{esc(s["text"])}</p>')
        parts.append(f'<p><strong>待覆核說明：</strong>{esc(s["uncertainty"])}</p>')
        parts.append('</article>')

    if divergences:
        parts.append('<article><h2>既有機器來源分歧（正讀未定）</h2>')
        parts.append('<p>下列句子在公開正文中保留原軌讀法，並未擇一為正解；'
                     '同一段原音的兩種機器讀法一併公開，須回原音確認。</p>')
        for d in divergences:
            parts.append(f'<p>{esc(d["sentenceId"])} · {d["start"]}–{d["end"]}s；'
                         f'音窗 {esc(d["audioWindow"])}：{esc(d["note"])}</p>')
            if d.get('readings'):
                for r in d['readings']:
                    parts.append(f'<p>{esc(r["label"])}：{esc(r["text"])}</p>')
            else:
                parts.append(f'<p>原軌：{esc(d["rawText"])}<br>音窗機器候選：{esc(d["asr"])}</p>')
            parts.append(f'<p>正文：{esc(d["body"])}<br>來源：{esc(d["sourcePath"])}；'
                         f'SHA256 {esc(d["sourceSha256"])}；原音 SHA256 {esc(d["audioSha256"])}</p>')
        parts.append('</article>')

    tc = qr.get('typoCorrections', {})
    parts.append('<article><h2>校訂與待核標記的實際範圍</h2>')
    parts.append(f'<p>{esc(tc.get("method", ""))}</p>')
    parts.append('<p>來源沒有標點處不能據此判為陳述句；正文新增問號若無來源支持，僅列為未決語氣疑義，不自動宣告正讀。標點與詞界掃描並非人工全量語意核實。</p></article>')
    deid = tc.get('deIdentified', [])
    if deid:
        parts.append('<article><h2>去識別處理</h2>')
        parts.append('<p>下列句子在公開正文中作了去識別，rawText 與 repo 內 raw_asr 證據檔保留 ASR 機器原字：</p>')
        for d in deid:
            parts.append(f'<p>{d["id"]}：{esc(d["raw"])} → {esc(d["text"])}（{esc(d["reason"])}）</p>')
        if tc.get('rawTextPiiNote'):
            parts.append(f'<p>{esc(tc["rawTextPiiNote"])}</p>')
        parts.append('</article>')

    parts.append('<article><h2>本頁沒有證明什麼</h2>')
    parts.append('<p>本頁與其連結的機器證據只能證明：規則表與標點的每一處改動有 ledger 記錄、'
                 'rawText 與 cleaned ASR 逐字相同、待核句都有對應說明。'
                 '它不能證明音訊已完整轉寫、不能證明內容正確、不能替代人工聽核，也不構成發布核准。</p>')
    parts.append('</article>')

    Path(out_path).write_text('\n'.join(parts) + '\n', encoding='utf-8')
    print(json.dumps({'out': str(out_path), 'flagged': len(flagged),
                      'uncertain': len(uncertain), 'gaps': len(gaps)}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], sys.argv[2]))
