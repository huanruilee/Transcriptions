#!/usr/bin/env python3
"""pending_closeout_check.py — 有狀態收尾對帳 gate（R5）。

讀一份句級 verdict 檔，核對 session SSOT：
  - clear / fixed 的句子：reviewNeeded 必須 false 且 reviewDecision 相符
  - keep 的句子：reviewDecision 必須是 keep_pending 且 reviewNeeded 仍 true
再輸出分佈報告（total_pending / cleared / fixed / keep_pending / open /
legacy_flagged / mismatch），任何 mismatch → exit 1（擋 merge）。
--check 模式等同唯讀；本腳本永遠不寫檔。

用法：
  python3 scripts/pending_closeout_check.py --verdicts <path> [--root .]
      [--course courses/20261129-朝聖正行開示] [--default-clear]
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from flag_closeout import (VERDICT_TO_DECISION, check_state, flatten,  # noqa: E402
                           load_verdicts, read_json, session_path)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--verdicts", required=True)
    ap.add_argument("--root", default=".")
    ap.add_argument("--course", default="courses/20261129-朝聖正行開示")
    ap.add_argument("--default-clear", action="store_true")
    args = ap.parse_args()

    verdicts = load_verdicts(args.verdicts, default_clear=args.default_clear)
    by_lecture = {}
    for v in verdicts:
        by_lecture.setdefault(v["lecture"], []).append(v)

    mismatches = []
    errors = []
    dist = {"cleared": 0, "fixed": 0, "keep_pending": 0, "open": 0,
            "legacy_flagged": 0, "unflagged": 0}
    total_pending = 0
    for lecture in sorted(by_lecture):
        path = session_path(args.root, args.course, lecture)
        if not os.path.exists(path):
            errors.append("missing session file: %s" % path)
            continue
        session = read_json(path)
        smap = {s["id"]: s for s in flatten(session)}
        for v in by_lecture[lecture]:
            s = smap.get(v["id"])
            if s is None:
                errors.append("id not found: %s/%s" % (lecture, v["id"]))
                continue
            m = check_state(s, v)
            if m:
                mismatches.append({"lecture": lecture, "id": v["id"],
                                   "verdict": v["verdict"], "detail": m})
        for s in flatten(session):
            if s.get("reviewNeeded"):
                total_pending += 1
            dec = s.get("reviewDecision")
            if dec in ("cleared", "fixed"):
                dist[dec] += 1
            elif dec == "keep_pending":
                dist["keep_pending"] += 1
            elif s.get("reviewNeeded"):
                dist["legacy_flagged"] += 1
            else:
                dist["unflagged"] += 1

    report = {
        "verdict_file": os.path.abspath(args.verdicts),
        "scope": args.course,
        "lectures": sorted(by_lecture),
        "verdicts": len(verdicts),
        "total_pending": total_pending,
        "distribution": dist,
        "mismatch_count": len(mismatches),
        "mismatches": mismatches[:40],
        "errors": errors[:20],
        "pass": not mismatches and not errors,
    }
    print(json.dumps(report, ensure_ascii=False, indent=1))
    sys.exit(0 if report["pass"] else 1)


if __name__ == "__main__":
    main()
