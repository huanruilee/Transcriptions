#!/usr/bin/env python3
"""Step 3: sentences_draft.json + rules_06.json -> session_06.json (+ correction ledger).

`text` gets the rule table; `rawText` never changes (it stays the untouched ASR original).
Every rule must hit at least once — a rule that matches nothing means the table drifted from
the text, and the build stops instead of silently shipping a stale rule.
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

B = Path(__file__).resolve().parent
ROOT = B.parents[3]
DRAFT = B / 'sentences_draft.json'
RULES = B / 'rules_06.json'
OUT = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_06.json'
LEDGER = B / 'correction_ledger.json'

AUDIO = Path('/home/henry/work/chaosheng-disclosure/inbox/2026.12.02 印度朝聖法師開示（正覺大塔實修指導）.mp3')
LAST_UPDATED = '2026-12-03 09:10'
TITLE = '2026.12.02 印度朝聖法師開示（正覺大塔實修指導）'
DURATION = 6287.751875
SENTENCES_FROM_SEGMENTS = 1938
AUDIO_URL = 'https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_06.mp3'
PARA_TARGET = 8
PARA_MAX = 14


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    rows = json.loads(DRAFT.read_text(encoding='utf-8'))
    spec = json.loads(RULES.read_text(encoding='utf-8'))
    rules = sorted(spec['rules'], key=lambda r: len(r['from']), reverse=True)
    review_only = {item['id']: item['note'] for item in spec.get('reviewOnly', [])}

    hits, misses = [], []
    for rule in rules:
        total = 0
        for row in rows:
            n = row['text'].count(rule['from'])
            if not n:
                continue
            row['text'] = row['text'].replace(rule['from'], rule['to'])
            total += n
            hits.append({'ruleId': rule['id'], 'sentenceId': row['id'], 'count': n,
                         'from': rule['from'], 'to': rule['to'], 'note': rule['note'],
                         'reviewNeeded': bool(rule['flag'])})
            if rule['flag']:
                row.setdefault('_flag', True)
        if total == 0:
            misses.append(rule['id'])
        else:
            rule['hits'] = total

    if misses:
        raise SystemExit(f'BLOCKED: rules matched nothing: {misses}')

    # merge pass: a filler-only sentence and a row left ending on a dangling connective
    # both read badly alone; they join the next row (text concatenated, never dropped).
    FILLER = re.compile(r'^(呃|嗯|啊|喔|哦|欸|唉|嘿|那|好|就是說|對|是)[，。、！？\s]*$')
    DANGLING = re.compile(r'[，。；：]\s*(因此|所以|同時|此外|此時|但是|不過|然而|也就是說|也就是|'
                          r'換句話說|而且|並且|接著|最後|相同的|同樣的|實際上|事實上)$')
    merged = []
    for row in rows:
        text = row['text'].strip()
        if merged and (FILLER.match(merged[-1]['text'].strip())
                       or DANGLING.search(merged[-1]['text'].rstrip('。'))):
            prev = merged[-1]
            head = prev['text']
            if DANGLING.search(head.rstrip('。')):
                head = head.rstrip('。')
            prev['text'] = head + row['text']
            prev['rawText'] = prev['rawText'] + row['rawText']
            prev['end'] = row['end']
            continue
        merged.append(row)
    rows = merged

    # paragraph grouping
    paras, buf = [], []
    for row in rows:
        buf.append(row)
        if len(buf) >= PARA_TARGET:
            paras.append(buf)
            buf = []
    if buf:
        if len(buf) < 4 and paras:
            paras[-1].extend(buf)
        else:
            paras.append(buf)

    notes = {}
    for hit in hits:
        if hit['reviewNeeded']:
            notes.setdefault(hit['sentenceId'], []).append(f"{hit['from']} → {hit['to']}（{hit['note']}）")
    for sid, note in review_only.items():
        notes.setdefault(sid, []).append(note)

    paragraphs, sid_to_text = [], {}
    for pi, group in enumerate(paras, start=1):
        sents = []
        for row in group:
            entry = {
                'id': row['id'],
                'start': row['start'],
                'end': row['end'],
                'text': row['text'],
                'rawText': row['rawText'],
                'reviewNeeded': bool(row.get('_flag')) or row['id'] in review_only,
                'rawAsrSegmentId': row['rawAsrSegmentId'],
            }
            if entry['reviewNeeded'] and row['id'] in notes:
                entry['reviewNote'] = '；'.join(dict.fromkeys(notes[row['id']]))
            sents.append(entry)
            sid_to_text[row['id']] = row['text']
        paragraphs.append({'id': f'p-{pi:03d}', 'heading': None,
                           'start': sents[0]['start'], 'end': sents[-1]['end'],
                           'sentences': sents})

    # mirrors computeSourceDigest() in scripts/content_overview_pipeline.mjs: the heading is the
    # paragraph's (empty string when null) and the text is whitespace-collapsed
    digest = 'sha256:' + hashlib.sha256(json.dumps(
        [{'id': s['id'], 'text': ' '.join(s['text'].split()), 'heading': p['heading'] or ''}
         for p in paragraphs for s in p['sentences']],
        ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()

    flagged = sum(1 for p in paragraphs for s in p['sentences'] if s['reviewNeeded'])
    session = {
        'sessionId': 'session_06',
        'title': TITLE,
        'mediaType': 'audio/mp3',
        'lastUpdated': LAST_UPDATED,
        'publicationState': 'candidate-review-required',
        'audioAvailable': True,
        'durationSec': DURATION,
        'audioUrl': AUDIO_URL,
        'paragraphs': paragraphs,
        'sentencesFromSegments': SENTENCES_FROM_SEGMENTS,
        '_meta': {
            'pipeline': 'asr-only (no base text, no LLM proofreading)',
            'pipeline_stage': 'candidate',
            'candidateReviewRequired': True,
            'noBaseText': True,
            'baseText': None,
            'baseTextRole': None,
            'outlineRef': None,
            'instructor': '如性法師',
            'lectureTitle': TITLE,
            'lectureDate': '2026-12-02',
            'venue': '印度朝聖現場（正覺大塔實修指導）',
            'engine': 'faster-whisper-large-v3-turbo (CUDA int8)',
            'engineDetail': {
                'asr': 'faster-whisper large-v3-turbo，GX10 whisper-gpu-service（CUDA int8, GPU）',
                'asrEndpoint': 'http://127.0.0.1:8010（容器內 faster_whisper，word_timestamps=True, beam_size=5）',
                'opencc': 's2twp',
                'llm_proofread': False,
                'punctuation': '模型原生標點；句讀以全域終端標點切分，長跨度於逗號處切分（未另做標點還原）',
                'alignment': '無同講官方底本；校字規則表由本講通讀歸納，並以 Mac whisper.cpp 對同一音檔的獨立解碼逐句對照（885 句）',
                'wordTimestamps': True,
                'sourceSegments': SENTENCES_FROM_SEGMENTS,
            },
            'audioSource': {
                'originalFileName': AUDIO.name,
                'sha256': sha256(AUDIO),
                'durationSec': DURATION,
                'bytes': AUDIO.stat().st_size,
                'published': True,
                'note': '音檔由 GX10 自托管串流（不進 Git、不傳第三方 provider）；未經人工聽核。',
            },
        },
        'qualityReview': {
            'humanProofread': False,
            'humanListened': False,
            'readerNotice': (
                '本講逐字稿由本機 Whisper ASR（faster-whisper large-v3-turbo, GPU）轉寫，尚未經人工逐句聽核，'
                '屬待閱校版，請以音檔為準。正文套用術語與同音錯字規則表（弘法、四聖諦、禮敬、毗婆舍那、依止、'
                '隨喜、七支、瞋等），rawText 保留 ASR 原文未改；規則套用處與無法判定的疑義句標為待核。'
                '本講未做說話者分離，現場問答的提問者與主講者無法區分。'
            ),
            'typoCorrections': {
                'appliedAt': '2026-12-03T09:10:00+08:00',
                'method': '通讀全講後建立互斥規則表（rules_06.json），每條規則須至少命中一次；rawText 不動；'
                          '無法判定的疑義只標待核、不改字。',
                'ruleCount': len(rules),
                'ruleHits': sum(r['hits'] for r in rules),
                'reviewNeededSentences': flagged,
                'basis': '本講全文通讀＋同課程既有術語（弘法、四聖諦、禮敬、毗婆舍那、依止、七支、隨喜）一致性；'
                         '另以 Mac whisper.cpp 對同一音檔的獨立解碼作交叉對照。',
            },
            'consolidatedReview': {
                'at': LAST_UPDATED,
                'sentenceCount': sum(len(p['sentences']) for p in paragraphs),
                'reviewNeededCount': flagged,
                'rawTextUnchanged': True,
                'publicationState': 'candidate-review-required',
                'evidenceType': 'ASR 單次解碼＋術語規則表；非人耳聽核、非官方底本',
            },
            'reviewPage': 'courses/20261129-朝聖正行開示/publications/lecture_06_quality_review.html',
        },
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(session, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    LEDGER.write_text(json.dumps({
        'sessionId': 'session_06',
        'rules': [{k: r[k] for k in ('id', 'from', 'to', 'note', 'flag', 'hits')} for r in rules],
        'hits': hits,
        'reviewOnly': spec.get('reviewOnly', []),
        'reviewNeededSentences': sorted(s['id'] for p in paragraphs for s in p['sentences'] if s['reviewNeeded']),
    }, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'sentences': sum(len(p['sentences']) for p in paragraphs),
                      'paragraphs': len(paragraphs), 'rules': len(rules),
                      'ruleHits': sum(r['hits'] for r in rules), 'reviewNeeded': flagged,
                      'digest': digest[:20]}, ensure_ascii=False))


if __name__ == '__main__':
    main()
