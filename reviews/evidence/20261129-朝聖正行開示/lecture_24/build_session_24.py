#!/usr/bin/env python3
"""session_24（2026.12.07 臥佛殿迴向）逐字稿組裝器。

設計（Lee 裁決 B）：64 whisper.cpp segments → 58 sentences：
- 362.46–367.18 秒連續 4 段同句 ASR 重複輸出併為 1 句（seg-0053，−3），原段全留 srcs。
- 127.00–157.00 秒 seg-0010＋seg-0011（前段為未完成子句）為同一句連續語流的 ASR 碎片，依 AGENTS.md「先併句再加句末標點」併為 1 句 seg-0010（−1；rawText 為兩段原文串接、時間取首末），原段全留 srcs。
- 378.34–400.48 秒 seg-0060–0062 三段為同一句連續語流的 ASR 碎片，同法併為 1 句 seg-0060（−2；rawText 為三段原文串接、時間取首末），原段全留 srcs。
- 其餘一段對一句、不拆。
- rawText 逐段可回溯：一般句 = OpenCC s2twp(segment.text)；碎片併句（seg-0010、seg-0060）為各段 s2twp 原文串接；重複輸出併句 seg-0053 四段原文逐字相同、取一份。100% 保留 ASR 原聽，不改字。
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
    if q and t.startswith('"') and t.endswith('"') and q % 2 == 0:
        # ASR 引號成對（含碎片併句後兩段各自的引號）→ 整句外層加「」，引號字不進正文
        t = '「' + t.replace('"', '') + '」'
    else:
        t = t.replace('"', '')
    return t


# ---- 標點調整（僅標點，不動字；依 srcs 定義）--------------------------------
PUNCT_FIXES = [
    ((52,), '不慢緩一切生', '不慢緩，一切生', '兩行偈頌併入同一 ASR 段，依段界不拆、僅補逗號'),
    ((59,), '不慢緩一切生', '不慢緩，一切生', '兩行偈頌併入同一 ASR 段，依段界不拆、僅補逗號'),
    ((60, 61, 62), '回去之後要牢牢記住', '回去之後，要牢牢記住', '碎片併句後依語意補逗號'),
    ((10, 11), '代價。為了世尊', '代價，為了世尊', '碎片併句後，前段句末句號改為逗號（子句接續）'),
]

# ---- ASR 碎片併句（repo AGENTS.md：ASR 碎片須先併句再加句末標點）------------
# seg-0060／0061／0062 原為「回去之後」「要牢牢記住」「我們今天在世尊的聖像前所發的這個大願」
# 三段 ASR 碎片（各 13.68／1.64／6.82 秒），逐段加句號會切成三個殘句；依語意併為一句
# seg-0060：rawText 為三段 s2twp 原文串接（無標點）、text 依語意加「回去之後，」與句末句號、
# 時間取首末（378.34–400.48 秒），原段全數保留於 srcs 與 _meta.reviewFlags.fragmentMerge。
FRAGMENT_MERGES = [
    dict(srcs=[10, 11],
         basis='同一句連續語流的 ASR 碎片（「願我在生生世世中，不論要付出什麼樣的代價，為了世尊書上的教法…」：'
               '前段為未完成子句，後段才是行動內容）；依 repo AGENTS.md 併句後再加句末標點'),
    dict(srcs=[60, 61, 62],
         basis='同一句連續語流的 ASR 碎片（「回去之後，要牢牢記住…大願」）；依 repo AGENTS.md 併句後再加句末標點'),
]

# 1) 段分組：預設一段一句；FRAGMENT_MERGES 指定的連續段併為一個 unit
unit_srcs = []
_i = 1
while _i <= len(segs):
    _grp = next((fm['srcs'] for fm in FRAGMENT_MERGES if fm['srcs'][0] == _i), None)
    if _grp:
        assert _grp == list(range(_i, _i + len(_grp))), _grp
        unit_srcs.append(list(_grp))
        _i += len(_grp)
    else:
        unit_srcs.append([_i])
        _i += 1
assert sorted(x for g in unit_srcs for x in g) == list(range(1, len(segs) + 1)), 'unit grouping lost a segment'


def seg_raw(i):
    """第 i 段（1-based）的 s2twp 原文。"""
    return cc.convert(segs[i - 1]['text'])


def pre_rule_text(srcs):
    """srcs 串接原文 → 標點正規化 → 已知標點調整（尚未套具錨點規則）。"""
    t = normalize_punct(''.join(seg_raw(i) for i in srcs))
    for ks, before, after, _ in PUNCT_FIXES:
        if tuple(srcs) == ks:
            assert before in t, (ks, before)
            t = t.replace(before, after)
    return t


sentences = []
for srcs in unit_srcs:
    sid = f'seg-{srcs[0]:04d}'
    txt = pre_rule_text(srcs)
    for r in RULES:
        if r['before'] in txt:
            r['hits'] += txt.count(r['before'])
            r['hitSentences'].append(sid)
            txt = txt.replace(r['before'], r['after'])
    if not txt.endswith(('。', '？', '！', '…', '」', '』', '）')):
        txt += '。'
    sentences.append({
        'id': sid,
        'speaker': '如性法師',
        'start': segs[srcs[0] - 1]['start'],
        'end': segs[srcs[-1] - 1]['end'],
        'text': txt,
        'rawText': ''.join(seg_raw(i) for i in srcs),
        'reviewNeeded': any(i - 1 in UNRESOLVED for i in srcs),
        'srcs': list(srcs),
    })

# 碎片併句的揭露明細（逐筆可由 srcs 與 chunk_000.json 回溯）
FRAGMENT_MERGE_DETAIL = [{
    'sentenceId': f"seg-{fm['srcs'][0]:04d}",
    'mergedSegmentSrcs': list(fm['srcs']),
    'span': [segs[fm['srcs'][0] - 1]['start'], segs[fm['srcs'][-1] - 1]['end']],
    'segmentDurations': [round(segs[i - 1]['end'] - segs[i - 1]['start'], 2) for i in fm['srcs']],
    'rawTextSegments': [seg_raw(i) for i in fm['srcs']],
    'rawText': ''.join(seg_raw(i) for i in fm['srcs']),
    'text': next(s['text'] for s in sentences if s['id'] == f"seg-{fm['srcs'][0]:04d}"),
    'note': f"同一句連續語流的 ASR 碎片（{len(fm['srcs'])} 段），逐段加句號會切成殘句；依 AGENTS.md 併為一句後再加句末標點，"
            f"rawText 為 {len(fm['srcs'])} 段原文串接、時間取首末，原段全數保留於 srcs。",
    'basis': fm['basis'],
} for fm in FRAGMENT_MERGES]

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

# ---- 段落（每段 ≤35 句，依內容分段；以首末句 id 界定，避免併句後索引漂移）----
GROUPS = [('seg-0001', 'seg-0007'), ('seg-0008', 'seg-0008'), ('seg-0009', 'seg-0015'),
          ('seg-0016', 'seg-0018'), ('seg-0019', 'seg-0034'), ('seg-0035', 'seg-0048'),
          ('seg-0049', 'seg-0053'), ('seg-0057', 'seg-0064')]
_sids = [x['id'] for x in sentences]
paragraphs = []
for n, (a, b) in enumerate(GROUPS, 1):
    ia, ib = _sids.index(a), _sids.index(b)
    chunk = sentences[ia:ib + 1]
    paragraphs.append({
        'id': f'p_{n:04d}',
        'speaker': '如性法師',
        'start': chunk[0]['start'],
        'end': chunk[-1]['end'],
        'sentences': chunk,
    })

# ---- 自檢 -----------------------------------------------------------------
errs = []
if len(sentences) != 58:
    errs.append(f'sentence count {len(sentences)} != 58')
# 每個原始 segment 恰好被一個 sentence 覆蓋（64 段全部在 srcs 中，順序不重不漏）
covered = [src for s in sentences for src in s['srcs']]
if covered != list(range(1, 65)):
    errs.append(f'segment coverage mismatch: {len(covered)} srcs')
# 段落覆蓋全部句子且互不重疊
_pids = [x['id'] for p in paragraphs for x in p['sentences']]
if _pids != _sids:
    errs.append('paragraph coverage mismatch')
prev_end = -1
for s in sentences:
    if s['start'] < prev_end - 1e-9 or s['end'] < s['start']:
        errs.append(f"timeline not monotonic at {s['id']}")
    prev_end = s['end']
# rawText 逐段可回溯：rawText 必須等於 srcs 依序各段 s2twp 原文的串接（碎片併句段亦然）；
# 例外：重複輸出併句（duplicateEmissionMerge）的四段原文逐字相同，rawText 取同句原文一份。
_dup_ids = {d['sentenceId'] for d in DUPLICATE_MERGES}
for s in sentences:
    if s['id'] in _dup_ids:
        if len({seg_raw(i) for i in s['srcs']}) != 1 or s['rawText'] != seg_raw(s['srcs'][0]):
            errs.append(f"duplicate-merge rawText not single identical text at {s['id']}")
        continue
    pos = 0
    for src in s['srcs']:
        piece = seg_raw(src)
        if not s['rawText'].startswith(piece, pos):
            errs.append(f"rawText not traceable to segment {src} at {s['id']}")
            break
        pos += len(piece)
    if pos != len(s['rawText']):
        errs.append(f"rawText has untraced tail at {s['id']}")
    if s['rawText'] != ''.join(seg_raw(src) for src in s['srcs']):
        errs.append(f"rawText != concat s2twp(segments {s['srcs']}) at {s['id']}")
# 併句／重複段時間取首末：start 為首段 start、end 為末段 end
for s in sentences:
    if (s['start'], s['end']) != (segs[s['srcs'][0] - 1]['start'], segs[s['srcs'][-1] - 1]['end']):
        errs.append(f"span != first/last segment bounds at {s['id']}")
# 併句揭露明細與實際句一致
for d in FRAGMENT_MERGE_DETAIL:
    m = next((x for x in sentences if x['id'] == d['sentenceId']), None)
    if m is None or m['srcs'] != d['mergedSegmentSrcs'] or m['rawText'] != d['rawText'] or m['text'] != d['text']:
        errs.append(f"fragmentMerge detail mismatch at {d['sentenceId']}")
# 獨立重建：由 srcs 依同一份規則重新組出預期 text，逐句比對完整字串
# （可偵測任何未列於規則的刪字、增字或重排；不只檢查新增字元集合）
def rebuild_text(srcs):
    t = normalize_punct(''.join(cc.convert(segs[i - 1]['text']) for i in srcs))
    if tuple(srcs) in [(52,), (59,)]:
        t = t.replace('不慢緩一切生', '不慢緩，一切生')
    if tuple(srcs) == (10, 11):
        t = t.replace('代價。為了世尊', '代價，為了世尊')
    if tuple(srcs) == (60, 61, 62):
        t = t.replace('回去之後要牢牢記住', '回去之後，要牢牢記住')
    for r in RULES:
        t = t.replace(r['before'], r['after'])
    if not t.endswith(('。', '？', '！', '…', '」', '』', '）')):
        t += '。'
    return t

for s in sentences:
    _rs = [s['srcs'][0]] if s['id'] in _dup_ids else s['srcs']
    if rebuild_text(_rs) != s['text']:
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

fragment_notice = '；'.join(
    f"{d['span'][0]:.2f}–{d['span'][1]:.2f} 秒 "
    + '／'.join(f'seg-{i:04d}' for i in d['mergedSegmentSrcs'])
    + f" 共 {len(d['mergedSegmentSrcs'])} 段（"
    + '、'.join('「' + t.replace('"', '').replace(',', '，') + '」' for t in d['rawTextSegments'])
    + f"）為同一句連續語流的 ASR 碎片，依併句原則併為 1 句 {d['sentenceId']}"
    + '（時間取首末、rawText 為各段原文串接、標點依語意調整），原段全數記於 _meta.reviewFlags.fragmentMerge'
    for d in FRAGMENT_MERGE_DETAIL)

reader_notice = (
    '本講逐字稿由本機 whisper.cpp（large-v3-turbo-q5_0-metal）轉寫，經 OpenCC s2twp 繁化後，'
    '僅套用具錨點的名相／同音誤辨規則（逐條 before/after/依據見品質頁），未經模型改寫、未經人工逐句聽核，'
    '屬待閱校版，請以音檔為準。本課無同講官方講記可對校；偈頌引文以 CBETA B0052《緣起讚》第56頌對校。'
    f'原始 ASR 64 段全數保留；其中 362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒，物理上不可能為完整一句）判為 ASR 重複輸出，'
    f'併為 1 句、時間取首末，原段全數記於 _meta.reviewFlags.duplicateEmissionMerge，實際遍數未經人工聽核；'
    f'{fragment_notice}；'
    f'讀者正文共 {len(sentences)} 句、{len(paragraphs)} 段。待聽核 {len(rn)}／{len(sentences)} 句（{len(rn)/len(sentences)*100:.2f}%）：'
    'seg-0001／seg-0002（「釋憲」「涅槃向」「信職遇教法」等辨識不清）、seg-0006（「多擔起世尊聖的聖恩」語意不清）、'
    'seg-0008（偈頌底本作「捨身命」、ASR 作「捨生命」，未依底本改字）、seg-0010（併句；「世尊書上的教法」辨識不清）、'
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
                    'mergedFragmentSegments': sum(len(d['mergedSegmentSrcs']) - 1 for d in FRAGMENT_MERGE_DETAIL),
                    'note': '原始 ASR 64 段全數保留、未刪除；'
                            + '；'.join(
                                f"{d['span'][0]:.2f}–{d['span'][1]:.2f} 秒連續 {len(d['mergedSegmentSrcs'])} 段同句"
                                f"（各段長度 {'／'.join(f'{x:.2f}' for x in d['durations'])} 秒，含 <1 秒段）判為 ASR 重複輸出，"
                                f"併為 1 句 {d['sentenceId']}（時間取首末），原段全數記於 reviewFlags.duplicateEmissionMerge"
                                for d in DUPLICATE_MERGES)
                            + '；'
                            + '；'.join(
                                f"{d['span'][0]:.2f}–{d['span'][1]:.2f} 秒 "
                                + '／'.join(f'seg-{i:04d}' for i in d['mergedSegmentSrcs'])
                                + f" 共 {len(d['mergedSegmentSrcs'])} 段為同一句 ASR 碎片，依 AGENTS.md 併句後再加句末標點，"
                                f"併為 1 句 {d['sentenceId']}（時間取首末、rawText 為各段原文串接），原段全數記於 reviewFlags.fragmentMerge"
                                for d in FRAGMENT_MERGE_DETAIL)
                            + '。其餘一段對一句。'},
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
            'reviewNeeded': [{'sentenceId': s['id'], 'reason': next(UNRESOLVED[i - 1] for i in s['srcs'] if i - 1 in UNRESOLVED)}
                             for s in sentences if s['reviewNeeded']],
            'duplicateSegments': ['seg-0037', 'seg-0038', 'seg-0046', 'seg-0047'],
            'duplicateEmissionMerge': DUPLICATE_MERGES,
            'fragmentMerge': FRAGMENT_MERGE_DETAIL,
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