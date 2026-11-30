#!/usr/bin/env python
"""chaosheng_assign_speakers.py — 把 pyannote 的說話者群，映射到逐字稿句子。

用法:
  python3 scripts/chaosheng_assign_speakers.py \
      --session courses/20261129-朝聖正行開示/sessions/session_01.json \
      --turns   /home/henry/.gx10/projects/chaosheng-disclosure-2026/diar/session_01.turns.json \
      --out     /home/henry/.gx10/projects/chaosheng-disclosure-2026/diar/assign.json

輸出（只做候選標記，不改稿）:
  * sentences[]: id, start, end, text(前 40 字), cluster, confidence
  * runs[]:      連續同群的句子區間（供人工判斷「這整段是誰在說」）
  * clusters[]:  各群累計時長（法師通常佔絕大多數）

判讀原則：群 → 角色的對應**不是機器能斷定的**，需人工依累計時長、稱呼語
（「法師請說」「請說」）、問句語氣確認；本腳本只給證據，不寫入 session。
"""
import argparse, json
from collections import defaultdict


def overlap(a1, a2, b1, b2):
    return max(0.0, min(a2, b2) - max(a1, b1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", required=True)
    ap.add_argument("--turns", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    sess = json.load(open(args.session, encoding="utf-8"))
    turns = json.load(open(args.turns, encoding="utf-8"))["turns"]

    # 各群累計時長
    total = defaultdict(float)
    for s, e, lab in turns:
        total[lab] += e - s

    rows = []
    for p in sess["paragraphs"]:
        for s in p["sentences"]:
            dur = max(0.001, s["end"] - s["start"])
            per = defaultdict(float)
            for ts, te, lab in turns:
                ov = overlap(s["start"], s["end"], ts, te)
                if ov > 0:
                    per[lab] += ov
            if per:
                ranked = sorted(per.items(), key=lambda kv: -kv[1])
                lab, best = ranked[0]
                second = ranked[1][1] if len(ranked) > 1 else 0.0
                conf = best / dur
                ambiguous = conf < 0.5 or (second and second / dur > 0.3)
            else:
                lab, conf, ambiguous = None, 0.0, True
            rows.append({
                "id": s["id"], "start": s["start"], "end": s["end"],
                "cluster": lab, "coverage": round(conf, 2),
                "ambiguous": bool(ambiguous),
                "text": (s.get("text") or "")[:40],
            })

    # 連續同群 → runs
    runs, cur = [], None
    for r in rows:
        if cur and cur["cluster"] == r["cluster"]:
            cur["ids"].append(r["id"])
            cur["end"] = r["end"]
            cur["chars"] += len(r["text"])
        else:
            if cur:
                runs.append(cur)
            cur = {"cluster": r["cluster"], "start": r["start"], "end": r["end"],
                   "ids": [r["id"]], "chars": len(r["text"])}
    if cur:
        runs.append(cur)

    out = {
        "session": args.session,
        "clusters": {k: round(v, 1) for k, v in sorted(total.items(), key=lambda kv: -kv[1])},
        "sentences": rows,
        "runs": runs,
        "ambiguousSentences": sum(1 for r in rows if r["ambiguous"]),
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    print(json.dumps({
        "clusters": out["clusters"],
        "sentences": len(rows),
        "runs": len(runs),
        "ambiguous": out["ambiguousSentences"],
        "out": args.out,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
