#!/usr/bin/env python3
"""session_24 註冊同步：course.json / catalog.json / src/stores/course.ts。

只做 session_24（2026.12.07 臥佛殿迴向，displayOrder 14.5）相關欄位；
totalSessions 22→23（暫時值，最終 25 待 session_23/25 上線）。
揭露文字由 session_24.json 實值計算（句數／待聽核數／比例／併句揭露），避免手寫漂移。
correction-dates.html 由 scripts/course_correction_dates.mjs 重生成。
"""
import json, os, datetime, re

import os as _os
REPO = _os.environ.get('TRANSCRIPTIONS_REPO', str(__import__('pathlib').Path(__file__).resolve().parents[4]))
CD = f'{REPO}/courses/20261129-朝聖正行開示'
NOW = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
MARK = '第二十四講（2026.12.07 臥佛殿迴向）'

S = json.load(open(f'{CD}/sessions/session_24.json', encoding='utf-8'))
sents = [x for p in S['paragraphs'] for x in p['sentences']]
n_sent = len(sents)
n_rn = sum(1 for x in sents if x['reviewNeeded'])
n_para = len(S['paragraphs'])
qc = S['qualityReview']['typoCorrections']

# 碎片併句揭露：由 session_24.json 的 _meta.reviewFlags.fragmentMerge 實值推導
FM_TXT = '；'.join(
    f"{d['span'][0]:.2f}–{d['span'][1]:.2f} 秒 "
    f"{'／'.join('seg-%04d' % i for i in d['mergedSegmentSrcs'])} 為同一句 ASR 碎片，"
    f"依併句原則併為 1 句 {d['sentenceId']}（時間取首末、rawText 為各段原文串接，原段全數記於 _meta）"
    for d in S['_meta']['reviewFlags']['fragmentMerge'])

DISCLOSURE = (
    f'{MARK}為待閱校版，{n_rn}／{n_sent} 句待聽核（{n_rn / n_sent * 100:.2f}%），未經人工逐句聽核；'
    '原始 ASR 64 段全數保留（未刪除）；362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒）判為 ASR 重複輸出，'
    f'併為 1 句（時間取首末，原段全數記於 _meta）；{FM_TXT}；讀者正文 {n_sent} 句／{n_para} 段；'
    f'僅套用 {qc["ruleCount"]} 條具錨點名相／同音誤辨規則（{qc["ruleHits"]} 處），未使用模型改寫，逐條列於該講品質頁；'
    '偈頌以 CBETA B0052《緣起讚》第56頌對校，底本「捨身命」與 ASR「捨生命」差異未改字、已於品質頁揭露。'
)
NOTICE_24 = (
    f' {MARK}為待閱校版，{n_rn}／{n_sent} 句待聽核（{n_rn / n_sent * 100:.2f}%），未經人工聽核；'
    '原始 ASR 64 段全數保留；362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒）判為 ASR 重複輸出，併為 1 句並於 _meta 揭露；'
    f'{FM_TXT}；'
    f'僅套用具錨點規則 {qc["ruleCount"]} 條（{qc["ruleHits"]} 處）；偈頌底本「捨身命」與 ASR「捨生命」差異未改字。'
)


def strip_previous(text: str) -> str:
    """移除先前執行附加的第24講揭露，避免重複堆疊。"""
    i = text.find(MARK)
    return text[:i].rstrip() if i >= 0 else text.rstrip()


# ---- course.json -----------------------------------------------------------
cj = json.load(open(f'{CD}/course.json', encoding='utf-8'))
if not any(s['sessionId'] == '24' for s in cj['sessions']):
    entry = {
        'sessionId': '24',
        'displayOrder': 14.5,
        'title': '2026.12.07 印度朝聖法師開示（臥佛殿迴向）',
        'date': '2026-12-07',
        'dateBasis': '音檔檔名日期',
        'summary': '如性法師印度朝聖臥佛殿開示：於世尊聖像前帶領迴向，引《緣起讚》第56頌發願住持能仁妙教法、光顯甚深緣起性。（ASR 待閱校讀者版，未經人工聽核）',
        'lastUpdated': S['lastUpdated'],
        'jsonUrl': 'courses/20261129-朝聖正行開示/sessions/session_24.json',
        'mediaType': 'audio/mp3',
        'durationSec': S['durationSec'],
        'status': 'candidate',
        'publicationState': 'candidate-review-required',
        'transcriptStatus': 'candidate-review-required',
    }
    idx = next(i for i, s in enumerate(cj['sessions']) if s['sessionId'] == '15') + 1
    cj['sessions'].insert(idx, entry)
else:
    for s in cj['sessions']:
        if s['sessionId'] == '24':
            s['lastUpdated'] = S['lastUpdated']
cj['totalSessions'] = len(cj['sessions'])
cj['updatedAt'] = NOW
cj['lastCorrectionDate'] = NOW[:10]
cj['description'] = strip_previous(cj['description']) + ' ' + DISCLOSURE
cj['qualityReview']['readerNotice'] = strip_previous(cj['qualityReview']['readerNotice']) + NOTICE_24
json.dump(cj, open(f'{CD}/course.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(f"course.json: totalSessions={cj['totalSessions']} sessions={len(cj['sessions'])}")

# ---- courses/catalog.json --------------------------------------------------
cat = json.load(open(f'{REPO}/courses/catalog.json', encoding='utf-8'))
e = next(x for x in cat['courses'] if x['id'] == 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770')
e['totalSessions'] = cj['totalSessions']
e['description'] = e['description'].replace('二十講音檔由 GX10 自托管串流', '二十三講音檔由 GX10 自托管串流')
e['description'] = strip_previous(e['description']) + ' ' + DISCLOSURE
json.dump(cat, open(f'{REPO}/courses/catalog.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(f"catalog.json: totalSessions={e['totalSessions']}")

# ---- src/stores/course.ts --------------------------------------------------
ts_path = f'{REPO}/src/stores/course.ts'
ts = open(ts_path, encoding='utf-8').read()
block_start = ts.index("id: 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'")
block = ts[block_start:block_start + 900]
nb = (block.replace('sessionCount: 22,', 'sessionCount: 23,')
          .replace("updatedAt: '2026-12-14',", "updatedAt: '2026-12-15',")
          .replace('二十二講音檔由 GX10 自托管串流', '二十三講音檔由 GX10 自托管串流'))
if nb == block:
    assert 'sessionCount: 23,' in block and '二十三講音檔' in block, 'course.ts 未含第24講註冊值'
else:
    ts = ts[:block_start] + nb + ts[block_start + 900:]
    open(ts_path, 'w', encoding='utf-8').write(ts)
    print('course.ts: sessionCount/updatedAt/description updated')

