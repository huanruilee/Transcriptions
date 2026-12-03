#!/usr/bin/env python3
"""Step 5: register lecture 06 in course.json (6 sessions, reader notice, updatedAt)."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parents[3]
COURSE = ROOT / 'courses/20261129-朝聖正行開示/course.json'
SESSION = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_06.json'

SUMMARY = ('如性法師印度朝聖開示（正覺大塔實修指導）：由牧牛女與歌利王的公案談緣起觀與多角度思維，'
           '並就七支的科判框架、過度感動也是散亂、懺悔應抓根本煩惱、供養的對境與內容逐一作答。'
           '（ASR 候選稿，未經人工聽核）')
NOTICE = (' 第六講（2026.12.02 正覺大塔實修指導）有 21 句明示待核，正文為候選轉寫文字；'
          '校字規則表套用處與無法判定的疑義已標待核，未做說話者分離，未經人工逐句聽核。')
TAIL = ' 兩講的來源證據、待核清單與限制說明見各自閱讀提示與校注頁，不是已確認定稿。'


def main() -> None:
    course = json.loads(COURSE.read_text(encoding='utf-8'))
    session = json.loads(SESSION.read_text(encoding='utf-8'))
    ids = [s['sessionId'] for s in course['sessions']]
    if '06' not in ids:
        course['sessions'].append({
            'sessionId': '06',
            'title': '2026.12.02 印度朝聖法師開示（正覺大塔實修指導）',
            'date': '2026-12-02',
            'dateBasis': '音檔檔名日期',
            'summary': SUMMARY,
            'lastUpdated': session['lastUpdated'],
            'jsonUrl': 'courses/20261129-朝聖正行開示/sessions/session_06.json',
            'mediaType': 'audio/mp3',
            'durationSec': session['durationSec'],
            'status': 'candidate',
            'publicationState': 'candidate-review-required',
            'transcriptStatus': 'candidate-review-required',
        })
    course['totalSessions'] = len(course['sessions'])
    notice = course['qualityReview']['readerNotice']
    if '第六講' not in notice:
        notice = notice.replace(TAIL, NOTICE + TAIL) if TAIL in notice else notice + NOTICE
        course['qualityReview']['readerNotice'] = notice
    course['updatedAt'] = session['lastUpdated']
    COURSE.write_text(json.dumps(course, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'totalSessions': course['totalSessions'], 'sessions': [s['sessionId'] for s in course['sessions']],
                      'updatedAt': course['updatedAt']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
