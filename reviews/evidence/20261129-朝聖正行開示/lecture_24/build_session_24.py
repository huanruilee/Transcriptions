#!/usr/bin/env python3
"""session_24（2026.12.07 臥佛殿迴向）逐字稿組裝器。

設計（Lee 裁決 B）：64 whisper.cpp segments → 61 sentences（362.46–367.18 秒連續 4 段同句 ASR 重複輸出併為 1 句，原段全留 srcs；其餘一段對一句、不拆）。
- rawText = OpenCC s2twp(segment.text)，100% 保留 ASR 原聽，不改字。
- text = rawText 經標點規範化 + 具錨點規則校字（逐條 before/after/basis 見 rules）。
- reviewNeeded = 無明證／重複段／併句段，逐句列理由。
跑法（repo 根目錄，需 opencc 與外部音檔輸入 MP3 環境變數或預設路徑）：python3 reviews/evidence/20261129-朝聖正行開示/lecture_24/build_session_24.py
"""
import json, hashlib, os, sys, datetime
from opencc import OpenCC

import os as _os
REPO = _os.environ.get('TRANSCRIPTIONS_REPO', str(__import__('pathlib').Path(__file__).resolve().parents[4]))
COURSE = f'{REPO}/courses/20261129-朝聖正行開示'
SRC = str(__import__('pathlib').Path(__file__).resolve().parent / 'chunk_000.json')  # 附帶副本
MD = _os.environ.get('SESSION24_ASR_MD', '/home/henry/work/chaosheng-disclosure/out/2026.12.07 印度朝聖法師開示（臥佛殿迴向）.md')  # 外部輸入（可選）
MP3 = _os.environ.get('SESSION24_MP3', '/home/henry/work/chaosheng-disclosure/inbox/2026.12.07 印度朝聖法師開示（臥佛殿迴向）.mp3')  # 外部必要輸入（音檔不入 repo）
OUT = f'{COURSE}/sessions/session_24.json'
cc = OpenCC('s2twp')

segs = json.load(open(SRC, encoding='utf-8'))['segments']
assert len(segs) == 64, len(segs)

# ---- 具錨點校字規則（只改 text，rawText 不動）------------------------------
# 錨點 A：CBETA B0052《緣起讚》第56頌「願一切生捨身命，住持能仁妙教法，
#         光顯甚深緣起性，雖剎那頃不慢緩。」（grounding.json referenceInventory 已列《緣起讚》）
# 錨點 B：同課既有講次名相出現次數（grep courses/20261129-朝聖正行開示/sessions）
RULES = [
    dict(id='P2b', before='緣起信公', after='緣起性空', anchor='B',
         basis='同課「緣起性空」55 處；同音誤辨（信公/性空）；須先於 V2「緣起信→緣起性」套用'),
    dict(id='V1', before='剎那請', after='剎那頃', anchor='A',
         basis='CBETA B0052《緣起讚》第56頌「雖剎那頃不慢緩」；同音誤辨（請/頃）'),
    dict(id='V2', before='緣起信', after='緣起性', anchor='A',
         basis='CBETA B0052 第56頌「光顯甚深緣起性」；同音誤辨（信/性）'),
    dict(id='V3', before='聖生', after='甚深', anchor='A',
         basis='CBETA B0052 第56頌「光顯甚深緣起性」；ASR 原形「圣生」'),
    dict(id='V4', before='能人', after='能仁', anchor='A',
         basis='CBETA B0052 第56頌「住持能仁妙教法」；同音誤辨（人/仁）'),
    dict(id='V5', before='助持', after='住持', anchor='A',
         basis='CBETA B0052 第56頌「住持能仁妙教法」；同課「住持」13 處'),
    dict(id='P1', before='園起山', after='緣起讚', anchor='B',
         basis='grounding.json referenceInventory 列《緣起讚》；同課「緣起讚」45 處；seg-0008 即引其第56頌'),
    dict(id='P2', before='園起信公', after='緣起性空', anchor='B',
         basis='同課「緣起性空」55 處；同音誤辨（信公/性空）'),
    dict(id='P3', before='祭頌', after='偈頌', anchor='B',
         basis='同課「偈頌」94 處；同音誤辨（祭頌/偈頌）'),
    dict(id='P4', before='祭送', after='偈頌', anchor='B',
         basis='同課「偈頌」94 處；同音誤辨（祭送/偈頌）'),
    dict(id='P5', before='文、思、修', after='聞、思、修', anchor='B',
         basis='同課「聞思修」12 處；同音誤辨（文/聞）'),
    dict(id='P6', before='報達', after='報答', anchor='B',
         basis='同課「報答」2 處；同音誤辨（達/答）；「報答聖恩」固定搭配'),
    dict(id='P7', before='注釋', after='住世', anchor='B',
         basis='同課「住世」21 處；同音誤辨（注釋/住世）；本句「讓佛法住世，並且讓教法能夠弘揚」'),
    dict(id='P8', before='修學、緣起性空', after='修，學緣起性空', anchor='B',
         basis='同課「聞思修」12 處＋「緣起性空」55 處；「修學、」為 ASR 停頓誤置逗號，僅調標點'),
]
for r in RULES:
    r['hits'] = 0
    r['hitSentences'] = []

# 無明證未改字（僅標記，不改 text）
UNRESOLVED = {
    0: '「釋憲」「涅槃向」辨識不清（疑為釋迦／涅槃像），無錨點未改字',
    1: '同上「釋憲」「涅槃向」；「信職遇教法」「施、法、有」辨識不清，無錨點未改字',
    5: '「咱們多擔起世尊聖的聖恩」語意不清，無錨點未改字',
    7: '偈頌引文底本（CBETA B0052 第56頌）作「捨身命」，ASR 作「捨生命」，未依底本改字，待聽核',
    10: '「世尊書上的教法」辨識不清，無錨點未改字（同句「注釋→住世」已依錨點改字）',
    36: '重複段：與 seg-0038 連續同句（ASR 輸出 2 段），保留 ASR 輸出次數與段界，實際遍數待聽核',
    37: '重複段：與 seg-0037 連續同句（ASR 輸出 2 段），保留 ASR 輸出次數與段界，實際遍數待聽核',
    45: '重複段：與 seg-0047 連續同句（ASR 輸出 2 段，本段 15.70 秒），保留 ASR 輸出次數與段界，實際遍數待聽核',
    46: '重複段：與 seg-0046 連續同句（ASR 輸出 2 段），保留 ASR 輸出次數與段界，實際遍數待聽核',
    51: '偈頌併句（兩行併入同一 ASR 段），依段界不拆，待聽核',
    52: '連續 4 段同句 ASR 重複輸出（含 2 段 <1 秒），併為一句、時間取 362.46–367.18 秒，實際遍數待聽核',
    58: '偈頌併句（兩行併入同一 ASR 段），依段界不拆，待聽核',
}


def normalize_punct(t: str) -> str:
    t = t.replace(',', '，')
    q = t.count('"')
    if q == 2 and t.startswith('"') and t.endswith('"'):
        t = '「' + t[1:-1] + '」'
    else:
        t = t.replace('"', '')
    return t


sentences = []
for i, s in enumerate(segs):
    raw = cc.convert(s['text'])
    txt = normalize_punct(raw)
    # 併句段：兩行偈頌之間補逗號（僅標點）
    if i in (51, 58):
        txt = txt.replace('不慢緩一切生', '不慢緩，一切生')
    for r in RULES:
        if r['before'] in txt:
            n = txt.count(r['before'])
            r['hits'] += n
            r['hitSentences'].append(f'seg-{i+1:04d}')
            txt = txt.replace(r['before'], r['after'])
    if not txt.endswith(('。', '？', '！', '…', '」', '』', '）')):
        txt += '。'
    sentences.append({
        'id': f'seg-{i+1:04d}',
        'speaker': '如性法師',
        'start': s['start'],
        'end': s['end'],
        'text': txt,
        'rawText': raw,
        'reviewNeeded': i in UNRESOLVED,
        'srcs': [i + 1],
    })

# ---- ASR 重複輸出併句（連續同句 ≥3 段，且含 <1 秒段）-----------------------
# 依 repo 既有處理（幻覺迴圈移除並揭露）：362.46–367.18 秒連續 4 段「願一切生捨生命」，
# 其中 2 段時長 <0.5 秒，物理上不可能為完整一句 → 判為 ASR 重複輸出，併為一句（時間取首末），
# 原段全數記入 _meta.reviewFlags.duplicateEmissionMerge，rawText 取同句原文（四段逐字相同）。
DUPLICATE_MERGES = []
merged_sentences = []
i = 0
while i < len(sentences):
    j = i + 1
    while j < len(sentences) and sentences[j]['text'] == sentences[i]['text']:
        j += 1
    run = sentences[i:j]
    if len(run) >= 3 and any(x['end'] - x['start'] < 1.0 for x in run):
        merged_sentences.append({
            'id': run[0]['id'],
            'speaker': run[0]['speaker'],
            'start': run[0]['start'],
            'end': run[-1]['end'],
            'text': run[0]['text'],
            'rawText': run[0]['rawText'],
            'reviewNeeded': True,
            'srcs': [s for x in run for s in x['srcs']],
        })
        DUPLICATE_MERGES.append({
            'sentenceId': run[0]['id'],
            'mergedSegmentSrcs': [s for x in run for s in x['srcs']],
            'span': [run[0]['start'], run[-1]['end']],
            'durations': [round(x['end'] - x['start'], 2) for x in run],
            'note': '連續同句 ASR 重複輸出（含 <1 秒段），併為一句、時間取首末；原段文字相同，全部保留於 srcs 與 evidence。實際遍數未經人工聽核。',
        })
    else:
        merged_sentences.extend(run)
    i = j
sentences = merged_sentences

# ---- 段落（每段 ≤35 句，依內容分段）--------------------------------------
GROUPS = [(0, 6), (7, 7), (8, 14), (15, 17), (18, 33), (34, 47), (48, 52), (53, 60)]
paragraphs = []
for n, (a, b) in enumerate(GROUPS, 1):
    chunk = sentences[a:b + 1]
    paragraphs.append({
        'id': f'p_{n:04d}',
        'speaker': '如性法師',
        'start': chunk[0]['start'],
        'end': chunk[-1]['end'],
        'sentences': chunk,
    })

# ---- 自檢 -----------------------------------------------------------------
errs = []
if len(sentences) != 61:
    errs.append(f'sentence count {len(sentences)} != 61')
# 每個原始 segment 恰好被一個 sentence 覆蓋
covered = [src for s in sentences for src in s['srcs']]
if sorted(covered) != list(range(1, 65)):
    errs.append(f'segment coverage mismatch: {len(covered)} srcs')
prev_end = -1
for s in sentences:
    if s['start'] < prev_end - 1e-9 or s['end'] < s['start']:
        errs.append(f"timeline not monotonic at {s['id']}")
    prev_end = s['end']
for s in sentences:
    for src in s['srcs']:
        if s['rawText'] != cc.convert(segs[src - 1]['text']):
            errs.append(f"rawText != s2twp(segment {src}) at {s['id']}")
# 獨立重建：由 rawText 依同一份 RULES 重新組出預期 text，逐句比對完整字串
# （可偵測任何未列於規則的刪字、增字或重排；不只檢查新增字元集合）
def rebuild_text(raw, seg_index):
    t = normalize_punct(raw)
    if seg_index in (51, 58):
        t = t.replace('不慢緩一切生', '不慢緩，一切生')
    for r in RULES:
        t = t.replace(r['before'], r['after'])
    if not t.endswith(('。', '？', '！', '…', '」', '』', '）')):
        t += '。'
    return t

for s in sentences:
    if rebuild_text(s['rawText'], s['srcs'][0] - 1) != s['text']:
        errs.append(f"rebuilt text != stored text at {s['id']}")

# text 與 rawText 差異僅限規則字串
allowed = set()
for r in RULES:
    for a, b in zip(r['before'], r['after']):
        allowed.add(a); allowed.add(b)
allowed |= set('，。「」')
for s in sentences:
    for ch in set(s['text']) - set(s['rawText']):
        if ch not in allowed:
            errs.append(f"unexpected char {ch!r} in {s['id']}")
print('SELFCHECK', 'PASS' if not errs else 'FAIL', errs[:5])

# ---- 時間軸空隙（≥3 秒）---------------------------------------------------
gaps = []
for a, b in zip(segs, segs[1:]):
    d = b['start'] - a['end']
    if d >= 3.0:
        gaps.append({'start': a['end'], 'end': b['start'], 'seconds': round(d, 2)})

audio_bytes = os.path.getsize(MP3)
audio_sha = hashlib.sha256(open(MP3, 'rb').read()).hexdigest()
asr_sha = hashlib.sha256(open(SRC, 'rb').read()).hexdigest()
char_count = sum(len(x['text']) for x in segs)
now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
rules_applied = [r for r in RULES if r['hits'] > 0]
hits_total = sum(r['hits'] for r in rules_applied)
rn = [s['id'] for s in sentences if s['reviewNeeded']]

reader_notice = (
    '本講逐字稿由本機 whisper.cpp（large-v3-turbo-q5_0-metal）轉寫，經 OpenCC s2twp 繁化後，'
    '僅套用具錨點的名相／同音誤辨規則（逐條 before/after/依據見品質頁），未經模型改寫、未經人工逐句聽核，'
    '屬待閱校版，請以音檔為準。本課無同講官方講記可對校；偈頌引文以 CBETA B0052《緣起讚》第56頌對校。'
    f'原始 ASR 64 段全數保留；其中 362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒，物理上不可能為完整一句）判為 ASR 重複輸出，'
    f'併為 1 句、時間取首末，原段全數記於 _meta.reviewFlags.duplicateEmissionMerge，實際遍數未經人工聽核；'
    f'讀者正文共 {len(sentences)} 句、{len(paragraphs)} 段。待聽核 {len(rn)}／{len(sentences)} 句（{len(rn)/len(sentences)*100:.2f}%）：'
    'seg-0001／seg-0002（「釋憲」「涅槃向」「信職遇教法」等辨識不清）、seg-0006（「多擔起世尊聖的聖恩」語意不清）、'
    'seg-0008（偈頌底本作「捨身命」、ASR 作「捨生命」，未依底本改字）、seg-0011（「世尊書上的教法」辨識不清）、'
    'seg-0037／seg-0038、seg-0046／seg-0047（連續同句重複段，保留 ASR 輸出次數與段界，實際遍數待核）、'
    'seg-0052／seg-0059（兩行偈頌併入同一 ASR 段，依段界不拆）、'
    'seg-0053（連續 4 段同句併為一句，實際遍數待聽核）。'
    '偈頌重複段（seg-0019–seg-0059）全段 ASR 一律作「捨生命」（底本作「捨身命」），未改字、未逐句重複標記，以品質頁統一揭露。'
    f'原始 ASR 時間軸 ≥3 秒空隙 {len(gaps)} 處（'
    + '、'.join(f"{g['start']:.2f}–{g['end']:.2f} 秒（{g['seconds']:.2f} 秒）" for g in gaps)
    + '），其聲音性質未經人工確認，不補文。'
)


session = {
    'sessionId': 'session_24',
    'courseId': '20261129-朝聖正行開示',
    'title': '2026.12.07 印度朝聖法師開示（臥佛殿迴向）',
    'mediaType': 'audio/mp3',
    'publicationState': 'candidate-review-required',
    'transcriptStatus': 'candidate-review-required',
    'audioAvailable': True,
    'durationSec': segs[-1]['end'],
    'sentencesFromSegments': len(sentences),
    'audioUrl': 'https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_24.mp3',
    'paragraphs': paragraphs,
    'lastUpdated': now,
    'qualityReview': {
        'reviewPage': 'lecture_24_quality_review.html',
        'humanProofread': False,
        'humanListened': None,
        'readerNotice': reader_notice,
        'typoCorrections': {
            'appliedAt': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
            'method': '只對具公開可查錨點（CBETA 偈頌底本、同課既有名相）且無歧義的誤辨套用規則；僅改 sentences[].text，rawText 保留 OpenCC 後 ASR 原聽。其餘辨識疑義不改字，標 reviewNeeded。',
            'ruleCount': len(rules_applied),
            'ruleHits': hits_total,
            'reviewNeededSentences': len(rn),
            'rules': [{'id': r['id'], 'before': r['before'], 'after': r['after'],
                       'hits': r['hits'], 'sentences': sorted(set(r['hitSentences'])),
                       'anchor': r['anchor'], 'basis': r['basis']} for r in rules_applied],
        },
    },
    '_meta': {
        'pipeline': 'asr-only（無底稿）＋OpenCC s2twp 繁化＋本機具錨點規則校字（未經模型改寫、未經人工聽核）',
        'pipeline_stage': 'candidate',
        'candidateReviewRequired': True,
        'noBaseText': True,
        'baseText': None,
        'baseTextRole': None,
        'outlineRef': None,
        'instructor': '如性法師',
        'lectureTitle': '2026.12.07 印度朝聖法師開示（臥佛殿迴向）',
        'lectureDate': '2026-12-07',
        'engine': 'whisper.cpp-large-v3-turbo-q5_0-metal（本機 whisper.cpp，單 chunk 0–413.4 秒）',
        'engineDetail': {
            'asr': 'whisper.cpp large-v3-turbo-q5_0-metal，本機執行，原始輸出 64 段（chunk_000.json）',
            'alignment': 'none (no same-lecture official transcript)',
            'proofread': f'OpenCC s2twp 繁化＋本機具錨點名相／同音誤辨規則（{len(rules_applied)} 條、{hits_total} 處，逐條見 qualityReview.typoCorrections.rules）；未使用模型改寫；未經人工聽核',
        },
        'audioSource': {
            'originalFileName': '2026.12.07 印度朝聖法師開示（臥佛殿迴向）.mp3',
            'bytes': audio_bytes,
            'sha256': audio_sha,
            'durationSec': segs[-1]['end'],
        },
        'asrRaw': {'sha256': asr_sha, 'segmentCount': len(segs), 'charCount': char_count},
        'cleanup': {'removedSegments': 0, 'keptSegments': len(segs), 'tailGapSec': 0.0,
                    'mergedDuplicateSegments': sum(len(d['mergedSegmentSrcs']) - 1 for d in DUPLICATE_MERGES),
                    'note': '原始 ASR 64 段全數保留、未刪除；362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒）判為 ASR 重複輸出，併為 1 句（時間取首末），原段全數記於 reviewFlags.duplicateEmissionMerge。其餘一段對一句。'},
        'ledgerFixes': hits_total,
        'ledgerRules': len(rules_applied),
        'modelEdits': {'charEditSentences': None,
                       'policy': '未使用模型改寫；僅 OpenCC s2twp 繁化與本機具錨點規則（逐條 before/after 見 qualityReview）'},
        'noDiarization': True,
        'humanListened': None,
        'sourceRebind': None,
        'boundaryFix': None,
        'untranscribedGaps': gaps,
        'rawInternalGaps': gaps,
        'suspectedNonSpeechSpans': [],
        'speakerMarking': None,
        'reviewFlags': {
            'reviewNeededSentences': len(rn),
            'reviewNeededRatio': round(len(rn) / len(sentences), 4),
            'reviewNeeded': [{'sentenceId': s['id'], 'reason': UNRESOLVED[int(s['id'].split('-')[1]) - 1]}
                             for s in sentences if s['reviewNeeded']],
            'duplicateSegments': ['seg-0037', 'seg-0038', 'seg-0046', 'seg-0047'],
            'duplicateEmissionMerge': DUPLICATE_MERGES,
            'mergedVerseSegments': ['seg-0052', 'seg-0059'],
            'unresolvedTerms': ['釋憲', '涅槃向', '信職遇', '施、法、有', '多擔起', '世尊書上的教法'],
            'verseVariantDisclosure': '偈頌底本（CBETA B0052 第56頌）作「捨身命」，ASR 一律作「捨生命」；未改字，待人工聽核。',
        },
    },
}

# 重建時保留既有 contentOverview（digest 由 summaries:audit 驗證；sentences 未變則仍有效）
if os.path.exists(OUT):
    try:
        prev = json.load(open(OUT, encoding='utf-8'))
        if isinstance(prev.get('contentOverview'), dict):
            session['contentOverview'] = prev['contentOverview']
    except Exception:
        pass

if errs:
    print('ABORT: selfcheck failed', errs)
    sys.exit(1)

json.dump(session, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(f'WROTE {OUT} ({os.path.getsize(OUT)} bytes)')
print(f"sentences={len(sentences)} paragraphs={len(paragraphs)} reviewNeeded={len(rn)} ({len(rn)/len(sentences)*100:.2f}%)")
print(f"rules={len(rules_applied)} hits={hits_total}")
for r in rules_applied:
    print(f"  {r['id']} {r['before']}→{r['after']} x{r['hits']} {sorted(set(r['hitSentences']))[:6]}")
print('gaps:', gaps)
print('duration:', segs[-1]['end'], 'audio bytes:', audio_bytes)