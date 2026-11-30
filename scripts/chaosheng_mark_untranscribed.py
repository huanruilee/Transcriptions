#!/usr/bin/env python
"""chaosheng_mark_untranscribed.py — 把「有聲但 ASR 無字」的學員發言列成文末附註。

為什麼不就地插佔位段：這些缺口幾乎都落在 60–85 秒的長句「裡面」（例：182–194s 在
seg-0003 的 140.9–211.4s 之內），就地插入會造成時間碼回退，`asrIntegrityGate` 直接紅。
因此改為在文末加一則附註段落，逐條列出「時間碼 + 長度」，正文一字不動。

附註句的 start/end 一律設為音檔總長（避免時間碼回退），實際時間碼寫在文字裡。
用法:
  python3 scripts/chaosheng_mark_untranscribed.py --session <session.json> \
      --segments <session_01.segments.json> [--apply] [--min-sec 3]
"""
import argparse, json
from pathlib import Path

HEADING = "附註：學員發言（音訊不清，未能轉寫）"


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
    dur = float(sess.get("durationSec") or segs["stats"].get("duration") or 0) or 5742.24

    gaps = [g for g in segs["silentGaps"]
            if g["seconds"] >= args.min_sec and all(c != args.main for c in g["clusters"])]

    paras = [p for p in sess["paragraphs"] if p.get("heading") != HEADING]
    sents = []
    for g in gaps:
        mm = lambda x: f"{int(x // 60)}:{int(x % 60):02d}"
        sents.append({
            "id": f"gap-{int(round(g['start'] * 10)):06d}",
            "start": dur,
            "end": dur,
            "text": f"{mm(g['start'])}–{mm(g['end'])}（約 {g['seconds']:.0f} 秒）：學員發言，音訊不清，未能轉寫。",
            "rawText": f"{mm(g['start'])}–{mm(g['end'])}（約 {g['seconds']:.0f} 秒）：學員發言，音訊不清，未能轉寫。",
            "reviewNeeded": True,
            "untranscribed": True,
            "durationSec": g["seconds"],
        })
    if sents:
        paras.append({"id": "p-note", "heading": HEADING, "start": dur, "end": dur,
                      "speaker": "學員", "sentences": sents})
    for i, p in enumerate(paras, 1):
        p["id"] = f"p-{i:03d}"
    sess["paragraphs"] = paras

    print(json.dumps({"gaps_total": len(segs["silentGaps"]), "notes": len(sents),
                      "paragraphs": len(paras),
                      "sentences": sum(len(p["sentences"]) for p in paras)},
                     ensure_ascii=False))
    if args.apply:
        Path(args.session).write_text(json.dumps(sess, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已寫入 {args.session}")
    else:
        print("（dry-run）")


if __name__ == "__main__":
    main()
