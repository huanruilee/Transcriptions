# 可重現性驗證（從 d126433b 複本重跑兩支腳本，與 staged 成品比對）

## 指令
```sh
git show d126433b:courses/20261129-朝聖正行開示/sessions/session_01.json > /tmp/repro/s.json
python3 scripts/chaosheng_mark_speakers.py --session /tmp/repro/s.json --segments /home/henry/.gx10/projects/chaosheng-disclosure-2026/diar/session_01.segments.json --apply
python3 scripts/chaosheng_mark_untranscribed.py --session /tmp/repro/s.json --segments /home/henry/.gx10/projects/chaosheng-disclosure-2026/diar/session_01.segments.json --apply
python3 scripts/chaosheng_compare_repro.py /tmp/repro/s.json courses/20261129-朝聖正行開示/sessions/session_01.json
```

## 實際輸出（完整，未截斷）
```text
$ python3 scripts/chaosheng_mark_speakers.py --session /tmp/repro/s.json --segments <segments> --apply
{
 "paragraphs_before": 117,
 "paragraphs_after": 121,
 "split_fragments": 4,
 "studentParagraphs": 9,
 "studentSentences": 49,
 "runs_used": [
  {
   "start": 346.5,
   "end": 491.6,
   "cluster": "SPEAKER_01"
  },
  {
   "start": 619.2,
   "end": 621.4,
   "cluster": "SPEAKER_04"
  },
  {
   "start": 780.5,
   "end": 785.8,
   "cluster": "SPEAKER_04"
  },
  {
   "start": 789.8,
   "end": 803.2,
   "cluster": "SPEAKER_04"
  },
  {
   "start": 813.2,
   "end": 817.5,
   "cluster": "SPEAKER_04"
  },
  {
   "start": 3295.2,
   "end": 3300.3,
   "cluster": "SPEAKER_08"
  },
  {
   "start": 3302.5,
   "end": 3419.9,
   "cluster": "SPEAKER_08"
  },
  {
   "start": 3474.9,
   "end": 3485.0,
   "cluster": "SPEAKER_02"
  }
 ]
}
  p-004-2: seg-0011–seg-0013  361–370s  句3
  p-005: seg-0014–seg-0022  370–402s  句9
  p-006: seg-0023–seg-0030  402–429s  句8
  p-007: seg-0031–seg-0041  429–454s  句11
  p-008: seg-0042–seg-0052  454–482s  句11
  p-009: seg-0053–seg-0055  482–491s  句3
  p-061-2: seg-0175–seg-0175  3339–3371s  句1
  p-062: seg-0176–seg-0177  3371–3408s  句2
  p-063: seg-0178–seg-0178  3408–3419s  句1
已寫入 /tmp/repro/s.json

$ python3 scripts/chaosheng_mark_untranscribed.py --session /tmp/repro/s.json --segments <segments> --apply
{"gaps": 11, "seconds": 85.1, "listing": "1:59–2:06、3:02–3:14、4:13–4:19、4:32–4:44、16:59–17:04、17:18–17:33、50:30–50:36、52:04–52:11、53:39–53:44、82:08–82:11、82:12–82:19"}
已寫入 /tmp/repro/s.json

$ python3 scripts/chaosheng_compare_repro.py /tmp/repro/s.json courses/20261129-朝聖正行開示/sessions/session_01.json
{
  "ok": true,
  "checks": {
    "sentenceSequence": true,
    "studentSentenceIds": true,
    "paragraphIds": true,
    "paragraphStartEnd": true,
    "sentenceRawAsrSegmentId": true,
    "speakerMarkingMeta": true,
    "paragraphSentenceIds": true,
    "sentenceFields": true,
    "speakerLabels": true,
    "gapMeta": true,
    "gapTotals": true,
    "readerNotice": true
  },
  "repro": {
    "paragraphs": 121,
    "sentences": 527,
    "studentParagraphs": 9,
    "gapSeconds": 85.1,
    "gapSecondsRaw": 85.5
  },
  "staged": {
    "paragraphs": 121,
    "sentences": 527,
    "studentParagraphs": 9,
    "gapSeconds": 85.1,
    "gapSecondsRaw": 85.5
  }
}
```
