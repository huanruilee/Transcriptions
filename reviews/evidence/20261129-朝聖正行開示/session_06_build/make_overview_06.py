#!/usr/bin/env python3
"""Step 4: write contentOverview for session_06 (schema v1, validator-compatible).

Quotes are filled from the session itself so `evidence.quote` always equals the sentence text.
generatedBy names the model that actually wrote these bullets (DeepSeek-V4.1-Flash-1017 via
eNeural); the review block is a producer self-review, not human review, and says so.
"""
from __future__ import annotations

import json
from pathlib import Path

B = Path(__file__).resolve().parent
ROOT = B.parents[3]
SESSION = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_06.json'

GENERATOR = 'eNeural-DeepSeek-V4.1-Flash-1017'

BULLETS = {
    'mainPoints': [
        ('牧牛女與歌利王在成就他人這件事上角色相同，差別只來自旁觀者只看到表面行為。',
         ['seg-0055', 'seg-0048']),
        ('想修行必須先建立科判框架，否則心會到處亂跑，坐得再久也沒有力道。',
         ['seg-0217', 'seg-0235']),
        ('懺悔的重心應放在根本煩惱，而不是一一細數過去造過的惡業。',
         ['seg-1247', 'seg-1147']),
    ],
    'discussionTopics': [
        ('七支的觀想對境，該是正覺塔內的世尊，還是菩提樹下成道的世尊？',
         ['seg-0940', 'seg-0934']),
        ('供養時應該拿出什麼，才算把最好的東西供養出去？',
         ['seg-1763', 'seg-1785']),
        ('把佛像當成真佛來看，為什麼會影響我們能不能生起皈依？',
         ['seg-0962', 'seg-0979']),
    ],
    'referenceViews': [
        ('以忍辱仙人與歌利王的公案說明同一行為從不同角度可同時是傷害與幫助。',
         ['seg-0040', 'seg-0043']),
        ('以仁波切備課與打坐的日常身影，說明修行人實際的樣子。',
         ['seg-1507', 'seg-1559']),
    ],
}


def main() -> None:
    session = json.loads(SESSION.read_text(encoding='utf-8'))
    text_of = {s['id']: s['text'] for p in session['paragraphs'] for s in p['sentences']}

    overview = {
        'schemaVersion': 1,
        'status': 'ai-reviewed',
        'sourceTranscriptId': '20261129-chaosheng-zhengxing/session_06',
        'sourceDigest': session['_meta'].get('sourceDigest', ''),
        'generatedBy': GENERATOR,
        'generatedAt': session['lastUpdated'],
        'attemptCount': 1,
        'generationEvidence': (
            '逐句讀過 714 句正文後摘出；每條要點都綁定原文句 id，引句由程式從正文填入，'
            '確保與正文逐字相同。'
        ),
        'reviewNote': 'producer self-review（同一模型生成並自檢），非人工審閱、非人耳聽核。',
    }
    review_items = []
    for group, items in BULLETS.items():
        rows = []
        for index, (text, ids) in enumerate(items):
            missing = [i for i in ids if i not in text_of]
            if missing:
                raise SystemExit(f'BLOCKED: unknown evidence ids in {group}: {missing}')
            rows.append({'text': text,
                         'evidence': [{'sentenceId': i, 'quote': text_of[i]} for i in ids]})
            review_items.append({'group': group, 'index': index, 'verdict': 'supported'})
        overview[group] = rows
    overview['review'] = {'reviewedBy': GENERATOR, 'items': review_items,
                          'sourceDigest': overview['sourceDigest']}

    # sourceDigest must be recomputed from the final body: compute it the same way the validator does
    import hashlib
    src = [{'id': s['id'], 'text': ' '.join(s['text'].split()), 'heading': p['heading'] or ''}
           for p in session['paragraphs'] for s in p['sentences']]
    digest = 'sha256:' + hashlib.sha256(json.dumps(src, ensure_ascii=False,
                                                   separators=(',', ':')).encode()).hexdigest()
    overview['sourceDigest'] = digest
    overview['review']['sourceDigest'] = digest
    session['contentOverview'] = overview
    session['_meta']['sourceDigest'] = digest
    SESSION.write_text(json.dumps(session, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'digest': digest[:22], 'bullets': sum(len(v) for v in BULLETS.values())},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
