#!/usr/bin/env python
"""chaosheng_mark_untranscribed.py — 把「有聲但 ASR 無字」的學員發言，以明示佔位句標進逐字稿。

只處理「所有聲音群都不是主講」的缺口（即確定不是法師在說話），且長度 ≥ --min-sec。
佔位句 text 與 rawText 相同，避免 rawTextDiff 誤報；reviewNeeded=true、untranscribed=true。

用法:
  python3 scripts/chaosheng_mark_untranscribed.py --session <session.json> \
      --segments <session_01.segments.json> [--apply] [--min-sec 3]
"""
import argparse, json
from pathlib import Path

PLACEHOLDER = "（學員發言，音訊不清，未能轉寫）"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", required=True)
    ap.add_argument("--segments", required=True)
    ap.add_argument("--main", default="SPEAKER_00")
    ap.add_argument("--min-sec", type=float, default=3.0)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    sess = json.loads(Path(args.session).read_text(encoding="utf-8"))
    segs = json.loads(Path(args.segments).read_text(encoding="utf-8"))

    gaps = [g for g in segs["silentGaps"]
            if g["seconds"] >= args.min_sec and all(c != args.main for c in g["clusters"])]

    paras = sess["paragraphs"]
    existing = {p["id"] for p in paras}
    added = 0
    for g in gaps:
        pid = f"p-gap{g['start']:07.1f}"
        if pid in existing:
            continue
        sent = {
            "id": f"gap-{int(round(g['start'] * 10)):06d}",
            "start": g["start"],
            "end": g["end"],
            "text": PLACEHOLDER,
            "rawText": PLACEHOLDER,
            "reviewNeeded": True,
            "untranscribed": True,
            "durationSec": g["seconds"],
        }
        paras.append({"id": pid, "heading": None, "start": g["start"], "end": g["end"],
                      "speaker": "學員", "sentences": [sent]})
        added += 1

    paras.sort(key=lambda p: p["start"])
    for i, p in enumerate(paras, 1):
        p["id"] = f"p-{i:03d}"
    sess["paragraphs"] = paras

    print(json.dumps({"gaps_total": len(segs["silentGaps"]),
                      "placeholders_added": added,
                      "paragraphs": len(paras),
                      "sentences": sum(len(p["sentences"]) for p in paras),
                      "gaps": [{"start": g["start"], "end": g["end"], "sec": g["seconds"]} for g in gaps]},
                     ensure_ascii=False))
    if args.apply:
        Path(args.session).write_text(json.dumps(sess, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已寫入 {args.session}")
    else:
        print("（dry-run）")


if __name__ == "__main__":
    main()
