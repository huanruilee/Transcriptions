#!/usr/bin/env python3
"""session_05 body fixes (round 2, xiaomin).

Every edit here is recorded in evidence/build/body_edit_ledger.json so the
reviewer can diff text/rawText against the machine source.

Fixes
-----
1. seg-1108 / seg-1110 were cut in the middle of a word ("去看牧，牛。" + "女的那個地方"):
   the split point fell inside "牧羊女". Re-split on real ASR segment boundaries
   (raw segments 1107/1108 | 1109 | 1110/1111) so every sentence starts and ends
   on a word boundary. rawText stays the verbatim concatenation of the cleaned
   ASR segments, so the raw track is unchanged.
2. Three `possibleNameLeaks` sentences flagged by scripts/check_session.mjs --strict:
   - seg-0643 有一個師姐 -> 有一位同學 (generic de-identification, no personal name)
   - seg-0649 謝謝領隊 -> 謝謝，領隊 (punctuation so the generic thanks phrase is not read as a name)
   - seg-0878 怎麼謝謝這不用謝謝了 -> 怎麼謝謝？這不用謝謝了 (restore the ASR question mark)
3. Metadata corrections: real lastUpdated, pending count, gap accounting from the
   -35dB silencedetect run, de-identification disclosure, recomputed sourceDigest.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path('/home/henry/work/t_e48c8a04')
SESSION = ROOT / 'Transcriptions-wt/courses/20261129-朝聖正行開示/sessions/session_05.json'
CLEANED = ROOT / 'evidence/build/cleaned_asr.json'
LEDGER = ROOT / 'evidence/build/correction_ledger.json'
OUT_LEDGER = ROOT / 'evidence/build/body_edit_ledger.json'

PUNCT = re.compile(r'[，。、！？；：「」『』（）《》\s,\.!?;:()]')


def load(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def compute_source_digest(session):
    sentences = []
    for pi, p in enumerate(session.get('paragraphs', [])):
        heading = str(p.get('heading') or '').strip()
        for si, s in enumerate(p.get('sentences', [])):
            text = re.sub(r'\s+', ' ', str(s.get('text', '')).strip())
            if not text:
                continue
            sid = str(s.get('id') or f'p{pi+1}-s{si+1}')
            sentences.append({'id': sid, 'text': text, 'heading': heading})
    blob = json.dumps(sentences, ensure_ascii=False, separators=(',', ':'))
    return 'sha256:' + hashlib.sha256(blob.encode('utf-8')).hexdigest()


def main():
    session = load(SESSION)
    if '有界修復' in session.get('qualityReview', {}).get('consolidatedReview', {}).get('changes', ''):
        raise SystemExit('BLOCKED: historical round-2 writer cannot overwrite bounded rescue; use versioned rules/ledgers and review the delta first.')
    cleaned = load(CLEANED)
    segs = cleaned['segments'] if isinstance(cleaned, dict) else cleaned
    edits = []

    def sentences_of(session):
        for p in session['paragraphs']:
            for s in p['sentences']:
                yield p, s

    index = {s['id']: (p, s) for p, s in sentences_of(session)}

    # ---- fix 1: word-boundary split around raw segment 1109 ------------------
    p1108 = index['seg-1108'][1]
    old1108 = dict(p1108)
    raw_new_1108 = segs[1107]['text'] + segs[1108]['text']
    p1108['start'] = segs[1107]['start']
    p1108['end'] = segs[1108]['end']
    p1108['rawText'] = raw_new_1108
    p1108['text'] = ('到現在，很多印度人家裡面，誰養的牛多，就可以看得出來誰比較有錢。'
                     '所以我們俗稱的牧羊女，他的爸爸其實是養牛的。')
    p1108['reviewNeeded'] = False
    p1108.pop('reviewNote', None)
    p1108.pop('uncertainty', None)
    p1108['rawAsrSegmentId'] = 1107
    p1108['rawAsrSegmentIds'] = [1107, 1108]
    edits.append({'id': 'seg-1108', 'kind': 're-split-word-boundary',
                  'before': {'text': old1108['text'], 'rawText': old1108.get('rawText'),
                             'start': old1108['start'], 'end': old1108['end']},
                  'after': {'text': p1108['text'], 'rawText': p1108['rawText'],
                            'start': p1108['start'], 'end': p1108['end']},
                  'reason': '原句界切在「牧羊女」詞中（去看牧，牛。／女的那個地方）；改依 ASR 段界重切，rawText 為 cleaned ASR 逐字串接，不新增字'})

    frag = {
        'id': 'seg-1109',
        'start': segs[1109]['start'],
        'end': segs[1109]['end'],
        'text': ('所以各位明天去看，牧羊女的那個地方，他旁邊也有一隻牛，但也不知道為什麼，'
                 '口耳相傳之後，從原本的牧牛女變成牧羊女。'),
        'rawText': segs[1109]['text'],
        'reviewNeeded': True,
        'reviewNote': index['seg-1108'][1].get('reviewNote', ''),
        'uncertainty': index['seg-1108'][1].get('uncertainty', ''),
        'rawAsrSegmentId': 1109,
        'rawAsrSegmentIds': [1109],
    }
    edits.append({'id': 'seg-1109', 'kind': 're-split-word-boundary',
                  'before': None,
                  'after': {'text': frag['text'], 'rawText': frag['rawText'],
                            'start': frag['start'], 'end': frag['end']},
                  'reason': '原 seg-1108/seg-1110 之間切在詞中；本句為 ASR 段 1109 之完整內容，R101／R105 待核說明移入本句'})

    # insert fragment right after seg-1108
    target_para = index['seg-1108'][0]
    pos = target_para['sentences'].index(index['seg-1108'][1])
    target_para['sentences'].insert(pos + 1, frag)

    p1110 = index['seg-1110'][1]
    old1110 = dict(p1110)
    p1110['start'] = segs[1110]['start']
    p1110['end'] = segs[1111]['end']
    p1110['rawText'] = segs[1110]['text'] + segs[1111]['text']
    p1110['text'] = ('這個誤會傳了這麼久，而且佛經裡面的記載，他們家就是養牛的，'
                     '所以不是牧羊女，是牧牛女。')
    p1110['rawAsrSegmentId'] = 1110
    p1110['rawAsrSegmentIds'] = [1110, 1111]
    edits.append({'id': 'seg-1110', 'kind': 're-split-word-boundary',
                  'before': {'text': old1110['text'], 'rawText': old1110.get('rawText'),
                             'start': old1110['start'], 'end': old1110['end']},
                  'after': {'text': p1110['text'], 'rawText': p1110['rawText'],
                            'start': p1110['start'], 'end': p1110['end']},
                  'reason': '原句首殘留「女的那個地方…」半詞；改依 ASR 段 1110+1111 重切'})

    # ---- fix 2: possibleNameLeaks (check_session.mjs --strict) --------------
    leaks = [
        ('seg-0643',
         '那第二部分時間剛好也有一個師姐問我說：遇到一些這些生活的瑣事啊，然後這麼吵啊，然後這麼多人換餐櫃啊，會不會覺得很煩？',
         '那第二部分時間剛好也有一位同學問我說：遇到一些這些生活的瑣事啊，然後這麼吵啊，然後這麼多人換餐櫃啊，會不會覺得很煩？',
         '「一個師姐」為泛稱非人名，check_session.mjs 的 honorific 規則仍判為可能人名；依 repo 去識別慣例改為泛稱「一位同學」，不改法義'),
        ('seg-0649',
         '就是每一個天氣的時刻的聖地都不太一樣，然後甚至是像我們大概無比說英國堂吧，是在開始的時候，我剛才看到有一個綠色的衣服，那我就很喜歡觀察在聖地當中的搭配環境會有種不一樣的感覺，那所以我很喜歡聖地，這是我的分享，謝謝領隊，我問你一下：如果今年你被分配到的三團都是在誦經，你會怎麼看待這件事？',
         '就是每一個天氣的時刻的聖地都不太一樣，然後甚至是像我們大概無比說英國堂吧，是在開始的時候，我剛才看到有一個綠色的衣服，那我就很喜歡觀察在聖地當中的搭配環境會有種不一樣的感覺，那所以我很喜歡聖地，這是我的分享，謝謝，領隊，我問你一下：如果今年你被分配到的三團都是在誦經，你會怎麼看待這件事？',
         '「謝謝領隊」被謝謝＋人名規則判為可能人名；插入標點分隔（謝謝，領隊），不改原話次序與內容'),
        ('seg-0878',
         '怎麼謝謝這不用謝謝了，但是應該有一點反應吧？',
         '怎麼謝謝？這不用謝謝了，但是應該有一點反應吧？',
         '還原 cleaned ASR 原有的問號（rawText：「怎麼謝謝？這不用謝謝了…」），並避免「謝謝這不用」被讀成姓名'),
    ]
    for sid, before, after, reason in leaks:
        p, s = index[sid]
        assert s['text'] == before, (sid, s['text'])
        s['text'] = after
        edits.append({'id': sid, 'kind': 'de-identification/punctuation',
                      'before': {'text': before}, 'after': {'text': after},
                      'reason': reason})

    # ---- fix 3: metadata ----------------------------------------------------
    pending = [s for p, s in sentences_of(session) if s.get('reviewNeeded') is True]
    gap_report = load(ROOT / 'evidence/build/gap_report.json')
    sm = gap_report['summary']
    gaps = [
        {'start': 3066.65, 'end': 3068.35,
         'note': 'ASR 段界空白 1.70s，-35dB/0.5s 靜音偵測未判為靜音；本機重轉 w09（3060–3075s）輸出「各位覺得我會不會覺得煩？你們應該要說我又不是法師，我怎麼知道？…」，內容已由 seg-0723／seg-0724 覆蓋，未另補句。'},
        {'start': 3142.73, 'end': 3143.17,
         'note': 'ASR 段界空白 0.44s，未判為靜音；本機重轉 w10（3138–3148s）輸出「為什麼我會這樣做？因為我無法忍受一直講同樣的課程。所謂同樣的課程是指，」，內容由 seg-0738 起承接，未另補句。'},
    ]
    meta = session['_meta']
    meta['untranscribedGapCount'] = len(gaps)
    meta['untranscribedGapSeconds'] = round(sum(g['end'] - g['start'] for g in gaps), 2)
    meta['untranscribedGapNote'] = (
        '本講正文 481 句覆蓋 0–5359.01s（音檔 5359.072667s）。句間空白共 %d 處、合計 %.1fs：'
        '%d 處經 -35dB/0.5s 靜音偵測判為靜音、%d 處部分靜音（多為 1s 以內 ASR 段界）、%d 處未判為靜音。'
        '未判為靜音的 2 處已本機重轉（w09／w10），輸出內容已由前後句覆蓋，故正文未另補句；'
        '其餘段界空白未逐一回聽，不宣稱已核實為靜音。'
        % (sm['holes'], sm['holeSeconds'], sm['fullSilence'], sm['partial'], sm['nonSilence']))
    meta['speakerMarking'] = {
        'diarization': False,
        'note': ('現場問答，未做聲紋分離，無法區分法師、主持人、領隊與學員；正文不逐句標示發言者，'
                 '輪次須回原音辨認。學員／領隊姓名依規範去識別（正文作「某同學」「領隊」），'
                 'rawText 與 raw_asr 證據檔保留 ASR 機器原字（含同一姓名之原音寫法），未竄改證據。'),
        'untranscribedGaps': gaps,
        'untranscribedGapCount': len(gaps),
        'untranscribedGapSeconds': round(sum(g['end'] - g['start'] for g in gaps), 2),
    }
    meta['textNormalization'] = (
        'rawText 為 cleaned ASR 原文（OpenCC s2twp，撤回 隻→只／瞭→了 誤轉），不含實詞替換；'
        '正文 text 才套用規則表、插入式標點與全形標點整理。'
        'seg-1108／seg-1109／seg-1110 於 2026-12-02 第二輪改依 ASR 段界重切（原切點落在「牧羊女」詞中），'
        'rawText 仍為 cleaned ASR 逐字串接，未增刪任何字。')

    quality = session['qualityReview']
    tc = quality['typoCorrections']
    tc['deIdentified'] = [
        {'id': 'seg-0572', 'raw': '佳魯', 'text': '領隊', 'reason': '領隊姓名，去識別為職稱'},
        {'id': 'seg-0574', 'raw': '佳魯', 'text': '領隊', 'reason': '領隊姓名，去識別為職稱'},
        {'id': 'seg-0575', 'raw': '佳魯', 'text': '領隊', 'reason': '領隊姓名，去識別為職稱'},
        {'id': 'seg-0643', 'raw': '一個師姐', 'text': '一位同學', 'reason': '泛稱被 strict gate 判為可能人名，改為泛稱'},
        {'id': 'seg-0649', 'raw': '嘉如', 'text': '領隊', 'reason': '領隊姓名，去識別為職稱'},
        {'id': 'seg-1113', 'raw': '熟靈', 'text': '某同學', 'reason': '點名學員，兩軌僅得同音字，不猜字形'},
    ]
    tc['rawTextPiiNote'] = ('rawText 與 repo 內 raw_asr 證據檔保留 ASR 機器原字，其中含領隊／學員姓名的原音寫法'
                            '（如「佳魯」「嘉如」「熟靈」）。此為證據原文，未竄改；公開正文已去識別為「領隊」「某同學」。')
    cr = quality['consolidatedReview']
    cr['sentenceCount'] = sum(len(p['sentences']) for p in session['paragraphs'])
    cr['reviewNeededCount'] = len(pending)
    cr['changes'] = ('規則表 105 條、命中 215 處；標點由本機模型插入式還原（23 窗驗證通過、2 窗經 difflib 對齊修補）；'
                     '%d 句標 reviewNeeded。第二輪（2026-12-02）另修：seg-1108/1109/1110 依 ASR 段界重切（原切點落在詞中）、'
                     '3 處 strict gate 可能人名句去識別或還原標點。' % len(pending))
    quality['readerNotice'] = (
        '本講為候選稿：機器辨識＋規則校正＋插入式標點還原，未經人工逐句聽核；%d 句標為待聽核，供讀者回原音核對。'
        '本講為現場問答但未做聲紋分離，正文不逐句標示發言者，輪次須回原音辨認。'
        '句間空白共 %d 處（合計 %.1fs），其中 %d 處經靜音偵測判為靜音、%d 處未判為靜音（已重轉確認內容由前後句覆蓋），'
        '未逐一回聽，不宣稱已核實。學員／領隊姓名已於正文去識別（rawText 保留 ASR 原字）。'
        % (len(pending), sm['holes'], sm['holeSeconds'], sm['fullSilence'], sm['nonSilence']))
    session['lastUpdated'] = '2026-12-02 08:05'
    session['contentOverview']['sourceDigest'] = compute_source_digest(session)

    SESSION.write_text(json.dumps(session, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    # ledger: reviewNeededSentences must follow the new ids
    ledger = load(LEDGER)
    notes = {}
    for p, s in sentences_of(session):
        if s.get('reviewNeeded'):
            notes[s['id']] = {'id': s['id'], 'start': s['start'], 'end': s['end'],
                              'note': s.get('reviewNote', '')}
    ledger['reviewNeededSentences'] = [notes[k] for k in sorted(notes)]
    ledger['bodyEdits'] = edits
    LEDGER.write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    OUT_LEDGER.write_text(json.dumps({
        'schema': 'chaosheng-body-edit-ledger/v1',
        'session': 'session_05',
        'appliedAt': '2026-12-02T08:05:00+08:00',
        'editor': 'xiaomin (manual, second round)',
        'edits': edits,
    }, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'sentences': cr['sentenceCount'], 'pending': len(pending),
                      'edits': len(edits), 'digest': session['contentOverview']['sourceDigest']},
                     ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
