#!/usr/bin/env python
"""chaosheng_compare_repro.py — 比對「腳本重跑結果」與「已 stage 成品」是否一致。

用途：證明 chaosheng_mark_speakers.py + chaosheng_mark_untranscribed.py 對同一份輸入
可重現出相同的段落結構、學員標記、缺口 metadata 與 readerNotice（contentOverview 與
lastUpdated 屬人工步驟，不在此比對）。

用法:
  python3 scripts/chaosheng_compare_repro.py <重跑檔> <成品檔>
exit 0 = 一致；1 = 有差異（差異會列在 mismatches）
"""
import json
import sys


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


SENT_FIELDS = ("text", "rawText", "start", "end", "reviewNeeded", "rawAsrSegmentId",
               "durationSec", "untranscribed")


def sentence_map(sess):
    return {s["id"]: {k: s.get(k) for k in SENT_FIELDS}
            for p in sess["paragraphs"] for s in p["sentences"]}


def paragraph_map(sess):
    return {p["id"]: {"start": p.get("start"), "end": p.get("end"), "heading": p.get("heading"),
                      "speaker": p.get("speaker"), "sentenceIds": [s["id"] for s in p["sentences"]]}
            for p in sess["paragraphs"]}


def sentence_sequence(sess):
    """忽略段落切分與 id，只比句子序列（時間＋文字）與學員句集合。"""
    seq = [(round(s["start"], 2), round(s["end"], 2), s["text"])
           for p in sess["paragraphs"] for s in p["sentences"]]
    student = sorted(s["id"] for p in sess["paragraphs"] if p.get("speaker") for s in p["sentences"])
    return seq, student


def speaker_marking(sess):
    """比對 speakerMarking 全部欄位（最後Updated 等非本腳本產生的欄位除外）。"""
    m = dict(sess.get("_meta", {}).get("speakerMarking", {}))
    for k in ("lastUpdated", "generatedAt"):
        m.pop(k, None)
    return m


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    a, b = load(sys.argv[1]), load(sys.argv[2])
    ma = a["_meta"]["speakerMarking"]
    mb = b["_meta"]["speakerMarking"]

    seq_a, stu_a = sentence_sequence(a)
    seq_b, stu_b = sentence_sequence(b)
    checks = {
        "sentenceSequence": seq_a == seq_b,
        "studentSentenceIds": stu_a == stu_b,
        "paragraphIds": [p["id"] for p in a["paragraphs"]] == [p["id"] for p in b["paragraphs"]],
        "paragraphStartEnd": paragraph_map(a) == paragraph_map(b),
        "sentenceRawAsrSegmentId": {k: v.get("rawAsrSegmentId") for k, v in sentence_map(a).items()}
                                  == {k: v.get("rawAsrSegmentId") for k, v in sentence_map(b).items()},
        "speakerMarkingMeta": speaker_marking(a) == speaker_marking(b),
        "paragraphSentenceIds": [[s["id"] for s in p["sentences"]] for p in a["paragraphs"]]
                                == [[s["id"] for s in p["sentences"]] for p in b["paragraphs"]],
        "sentenceFields": sentence_map(a) == sentence_map(b),
        "speakerLabels": [(p["id"], p.get("speaker")) for p in a["paragraphs"]]
                         == [(p["id"], p.get("speaker")) for p in b["paragraphs"]],
        "gapMeta": ma.get("untranscribedGaps") == mb.get("untranscribedGaps"),
        "gapTotals": (ma.get("untranscribedGapCount"), ma.get("untranscribedGapSeconds"),
                      ma.get("untranscribedGapSecondsRaw"))
                     == (mb.get("untranscribedGapCount"), mb.get("untranscribedGapSeconds"),
                         mb.get("untranscribedGapSecondsRaw")),
        "readerNotice": a["qualityReview"]["readerNotice"] == b["qualityReview"]["readerNotice"],
    }
    result = {
        "ok": all(checks.values()),
        "checks": checks,
        "repro": {"paragraphs": len(a["paragraphs"]),
                  "sentences": sum(len(p["sentences"]) for p in a["paragraphs"]),
                  "studentParagraphs": sum(1 for p in a["paragraphs"] if p.get("speaker")),
                  "gapSeconds": ma.get("untranscribedGapSeconds"),
                  "gapSecondsRaw": ma.get("untranscribedGapSecondsRaw")},
        "staged": {"paragraphs": len(b["paragraphs"]),
                   "sentences": sum(len(p["sentences"]) for p in b["paragraphs"]),
                   "studentParagraphs": sum(1 for p in b["paragraphs"] if p.get("speaker")),
                   "gapSeconds": mb.get("untranscribedGapSeconds"),
                   "gapSecondsRaw": mb.get("untranscribedGapSecondsRaw")},
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
