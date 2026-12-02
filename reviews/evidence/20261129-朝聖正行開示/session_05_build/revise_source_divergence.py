#!/usr/bin/env python3
"""attempt04: disclose the seg-0337 negation disagreement. No body/source rewrite.

Facts read from the actual files (asserted below, never assumed):
  raw_asr segments 337-340 (1-based) = 「好好好」「這樣就可以」「這樣就可以」「還有嗎」
  1038.23-1046.33s, i.e. the original Mac whisper track has NO 「不是」 here.
  The GX10 re-transcription window w01_1040_1070 (same published audio,
  1040-1070s) outputs 「不是,不是,不是,不是。」 at 1040.5-1042.5s and
  「好,這樣就可以,這樣就可以。」 at 1042.5-1044.9s, i.e. the window hears four
  negations inside the span the raw track rendered as 「好好好」.

Because the negation exists only in the re-transcription window and not in the
raw track, the public body is NOT rewritten and no reading is chosen. The two
machine readings, their roles and the undetermined status are recorded in
sourceDivergences/reviewDecisions and disclosed on the pending-review page.
"""
import copy
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
WINDOW_REL = 'reviews/evidence/20261129-朝聖正行開示/session_05_build/windows/w01_1040_1070.json'
RAW_REL = 'reviews/evidence/20261129-朝聖正行開示/raw_asr/session_05.raw_asr.json'
CLEAN_REL = 'reviews/evidence/20261129-朝聖正行開示/raw_asr/session_05.cleaned_asr.json'
AUDIO_SHA = 'cd0790a3bbb4fb65947963166aee3e0d7e152991bbd79a453684aec5cdd5c1b4'
REVISION = 'attempt04'
SID = 'seg-0337'

NOTE = ('U-seg-0337：同一段音訊有兩種機器讀法，正讀未定。原軌 raw_asr 段 337–340'
        '（Mac whisper large-v3-turbo-q5_0，1038.23–1046.33s）作「好好好／這樣就可以／這樣就可以／還有嗎」，'
        '沒有否定詞；本機 GX10 重轉音窗 w01_1040_1070（faster-whisper large-v3-turbo，同一原音 1040–1070s）'
        '在 1040.5–1044.9s 作「不是,不是,不是,不是。好,這樣就可以,這樣就可以。」，多出四個「不是」。'
        '差異只出現在音窗，原軌沒有；正文依原軌作「好好好，這樣就可以，這樣就可以，還有嗎？」，'
        '未依音窗補入或刪去否定，否定內容是否在正文被省略、或音窗誤聽，兩種讀法都未被採為正解。'
        '另：句末「還有嗎？」的問號無來源標點支持（來源標點對照掃描 question-force 疑義），亦未判定為錯誤、'
        '未自動推定正讀。上列疑義均須回原音確認。')


def load(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def write(p, d):
    Path(p).write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def sha_of(rel):
    return hashlib.sha256((R / rel).read_bytes()).hexdigest()


def verify_sources():
    """Fail closed unless the recorded disagreement still matches the bytes."""
    raw = load(R / RAW_REL)['segments']
    raw_text = ''.join(raw[i]['text'] for i in range(336, 340))
    assert raw_text == '好好好這樣就可以這樣就可以還有嗎', raw_text
    assert raw[336]['start'] == 1038.23 and raw[339]['end'] == 1046.33
    assert '不是' not in raw_text
    window = load(R / WINDOW_REL)['response']
    segs = {s['id']: s for s in window['segments']}
    assert segs[0]['text'] == '不是,不是,不是,不是。', segs[0]
    assert segs[1]['text'] == '好,這樣就可以,這樣就可以。', segs[1]
    assert (segs[0]['start'], segs[1]['end']) == (0.5, 4.9)
    return raw_text


def divergence():
    verify_sources()
    return {
        'sentenceId': SID,
        'start': 1038.23,
        'end': 1046.33,
        'audioWindow': 'w01_1040_1070',
        'windowStart': 1040,
        'windowEnd': 1070,
        'windowSegmentId': 0,
        'windowSegmentStart': 1040.5,
        'windowSegmentEnd': 1044.9,
        'rawText': '好好好這樣就可以這樣就可以還有嗎',
        'asr': '不是,不是,不是,不是。好,這樣就可以,這樣就可以。',
        'body': '好好好，這樣就可以，這樣就可以，還有嗎？',
        'sourcePath': WINDOW_REL,
        'sourceSha256': sha_of(WINDOW_REL),
        'rawSourcePath': RAW_REL,
        'rawSourceSha256': sha_of(RAW_REL),
        'cleanedSourcePath': CLEAN_REL,
        'cleanedSourceSha256': sha_of(CLEAN_REL),
        'audioSha256': AUDIO_SHA,
        'readings': [
            {'role': 'raw-asr-track',
             'label': '原軌：Mac whisper 原始轉寫（未重轉），raw_asr 段 337–340',
             'path': RAW_REL, 'sha256': sha_of(RAW_REL),
             'segments': [337, 338, 339, 340], 'start': 1038.23, 'end': 1046.33,
             'text': '好好好／這樣就可以／這樣就可以／還有嗎',
             'containsNegation': False},
            {'role': 'realtime-window',
             'label': '音窗：本機 GX10 重轉同一原音 1040–1070s，w01 段 0–1',
             'path': WINDOW_REL, 'sha256': sha_of(WINDOW_REL),
             'segments': [0, 1], 'start': 1040.5, 'end': 1044.9,
             'text': '不是,不是,不是,不是。／好,這樣就可以,這樣就可以。',
             'containsNegation': True},
        ],
        'negationDisagreement': True,
        'resolution': 'undetermined',
        'note': ('既有同音源機器候選對照；同一 1040.5–1044.9s 區間，原軌作「好好好」，'
                 '音窗作「不是,不是,不是,不是」並多出「好」。否定只出現在音窗，原軌沒有；'
                 '正文保留原軌讀法，未改字，兩種讀法皆未定，須回原音確認。'),
    }


def transform(s):
    """Pure session transform; idempotent. Body text, rawText and times untouched."""
    s = copy.deepcopy(s)
    rows = {x['id']: x for p in s['paragraphs'] for x in p['sentences']}
    x = rows[SID]
    assert x['rawText'] == '好好好這樣就可以這樣就可以還有嗎', x['rawText']
    assert x['text'] == '好好好，這樣就可以，這樣就可以，還有嗎？', x['text']
    assert x.get('rawAsrSegmentIds') == [337, 338, 339, 340], x.get('rawAsrSegmentIds')
    x['reviewNeeded'] = True
    x['reviewNote'] = NOTE
    x['uncertainty'] = NOTE
    qr = s['qualityReview']
    cr = qr['consolidatedReview']
    others = [d for d in cr['sourceDivergences'] if d['sentenceId'] != SID]
    cr['sourceDivergences'] = others + [divergence()]
    cr['reviewNeededCount'] = sum(1 for p in s['paragraphs'] for y in p['sentences'] if y.get('reviewNeeded'))
    cr['receiptRevision'] = REVISION
    tail = ' attempt04：公開 seg-0337 否定分歧（原軌無「不是」、音窗有四個「不是」），未改正文、未擇一讀法。'
    if tail not in cr['changes']:
        cr['changes'] += tail
    notice_tail = (' 本版另公開 seg-0337 來源否定分歧：同一音段原軌作「好好好」，本機重轉音窗作'
                   '「不是,不是,不是,不是」，否定內容是否被省略未定；正文未改字，須回原音確認。')
    if notice_tail not in qr['readerNotice']:
        qr['readerNotice'] += notice_tail
    s['lastUpdated'] = '2026-12-02 18:40'
    spec = importlib.util.spec_from_file_location('fix', B / 'fix_session_05.py')
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    index = rows
    s['contentOverview']['sourceDigest'] = mod.compute_source_digest(s)

    def sync(o):
        if isinstance(o, dict):
            if o.get('sentenceId') in index and 'quote' in o:
                o['quote'] = index[o['sentenceId']]['text']
            for v in o.values():
                sync(v)
        elif isinstance(o, list):
            for v in o:
                sync(v)
    sync(s['contentOverview'])
    return s


def decision():
    d = divergence()
    return {'id': 'U-seg-0337', 'sentenceId': SID, 'kind': 'source-divergence',
            'note': NOTE, 'readings': d['readings'], 'resolution': 'undetermined',
            'negationDisagreement': True,
            'sourcePath': WINDOW_REL, 'sourceSha256': d['sourceSha256'],
            'rawSourcePath': RAW_REL, 'rawSourceSha256': d['rawSourceSha256']}


def main():
    s = load(S)
    current = s['qualityReview']['consolidatedReview'].get('receiptRevision')
    if current == REVISION:
        print('attempt04 already applied; no writes')
        return 0
    assert current == 'attempt03', current
    before = copy.deepcopy(s)
    new = transform(s)

    body = load(B / 'body_edit_ledger.json')
    old_note = [x for p in before['paragraphs'] for x in p['sentences'] if x['id'] == SID][0].get('reviewNote')
    body['edits'] = [e for e in body['edits'] if e.get('kind') != 'source-divergence-disclosure']
    body['edits'].append({
        'id': SID, 'kind': 'source-divergence-disclosure',
        'before': {'reviewNote': old_note},
        'after': {'reviewNote': NOTE},
        'reason': ('來源否定分歧公開：原軌 raw_asr 段 337–340 無「不是」，音窗 w01_1040_1070 有四個「不是」；'
                   '正文與 rawText 未改字、未擇一讀法，只改待核說明並公開分歧')})
    body['receiptRevision'] = REVISION

    corr = load(B / 'correction_ledger.json')
    corr['sourceDivergences'] = [d for d in corr['sourceDivergences'] if d['sentenceId'] != SID] + [divergence()]
    corr['reviewDecisions'] = [d for d in corr['reviewDecisions'] if d.get('id') != 'U-seg-0337'] + [decision()]
    corr['reviewNeededSentences'] = [
        {'id': x['id'], 'start': x['start'], 'end': x['end'], 'note': x.get('reviewNote', '')}
        for p in new['paragraphs'] for x in p['sentences'] if x.get('reviewNeeded')]
    corr['bodyEdits'] = body['edits']

    rules = load(B / 'rules.json')
    ids = [d for d in rules.get('reviewDecisionIds', []) if d.get('id') != 'U-seg-0337']
    rules['reviewDecisionIds'] = ids + [decision()]

    write(S, new)
    write(B / 'body_edit_ledger.json', body)
    write(B / 'correction_ledger.json', corr)
    write(B / 'rules.json', rules)
    print(json.dumps({'revision': REVISION, 'sentence': SID, 'negationInRaw': False,
                      'negationInWindow': True, 'resolution': 'undetermined',
                      'pending': new['qualityReview']['consolidatedReview']['reviewNeededCount'],
                      'digest': new['contentOverview']['sourceDigest']}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
