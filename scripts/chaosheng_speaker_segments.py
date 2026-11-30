#!/usr/bin/env python
"""chaosheng_speaker_segments.py — 用 diarization 時間軸把詞級 ASR 切成「誰在說話」的段落。

輸入：
  --words  word_timestamps 的 JSON（{"segments":[{start,end,text,words:[{w,s,e}]}]}）
  --turns  pyannote turns JSON（{"turns":[[start,end,label],...]}）
  --out    輸出 JSON

輸出：
  segments[]    依 diarization turn 收字後的段落（cluster + 起訖 + 文字）
  silentGaps[]  有聲音活動但 ASR 完全沒有字的區間（≥ --min-gap 秒）→ 待人工聽
  clusters{}    各群累計時長

原則：本腳本**只產生候選**，不寫入 session；群→角色（法師／學員）的對應
仍需人工依累計時長與稱呼語確認。同群相鄰 turn 若間隔 < 0.4s 會合併。
"""
import argparse, json
from collections import defaultdict

MIN_TURN = 0.5      # 短於此的分離片段視為抖動，併入前一段
MERGE_GAP = 0.4     # 同群相鄰 turn 的合併間隔


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--words", required=True)
    ap.add_argument("--turns", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--min-gap", type=float, default=2.0)
    args = ap.parse_args()

    seg = json.load(open(args.words, encoding="utf-8"))["segments"]
    turns = json.load(open(args.turns, encoding="utf-8"))["turns"]

    words = []
    for s in seg:
        for w in s["words"]:
            t = (w.get("w") or "").strip()
            if t:
                words.append({"w": t, "s": w["s"], "e": w["e"], "mid": (w["s"] + w["e"]) / 2})
    words.sort(key=lambda w: w["s"])

    clusters = defaultdict(float)
    for s, e, lab in turns:
        clusters[lab] += e - s

    blocks = []
    for ts, te, lab in turns:
        got = [w["w"] for w in words if ts <= w["mid"] < te]
        if not got:
            continue
        if blocks and blocks[-1]["cluster"] == lab and ts - blocks[-1]["end"] < MERGE_GAP:
            blocks[-1]["words"] += got
            blocks[-1]["end"] = max(blocks[-1]["end"], te)
        else:
            blocks.append({"cluster": lab, "start": ts, "end": te, "words": got})

    merged = []
    for b in blocks:
        if merged and (b["end"] - b["start"]) < MIN_TURN:
            merged[-1]["words"] += b["words"]
            merged[-1]["end"] = max(merged[-1]["end"], b["end"])
        else:
            merged.append(b)

    # 有聲無字：把 turn 依間隔合併成「發聲段」，再看該段內有無任何詞
    spans = []
    for ts, te, lab in turns:
        if spans and ts - spans[-1][1] < 1.0:
            spans[-1][1] = max(spans[-1][1], te)
            spans[-1][2].add(lab)
        else:
            spans.append([ts, te, {lab}])
    gaps = []
    for a, b, labs in spans:
        if b - a < args.min_gap:
            continue
        covered = any(a <= w["mid"] < b for w in words)
        if not covered:
            gaps.append({"start": round(a, 1), "end": round(b, 1),
                         "seconds": round(b - a, 1), "clusters": sorted(labs)})

    out = {
        "segments": [{"start": round(b["start"], 1), "end": round(b["end"], 1),
                      "cluster": b["cluster"], "text": "".join(b["words"])} for b in merged],
        "silentGaps": gaps,
        "clusters": {k: round(v, 1) for k, v in sorted(clusters.items(), key=lambda kv: -kv[1])},
        "stats": {"words": len(words), "turns": len(turns),
                  "segments": len(merged), "silentGapCount": len(gaps),
                  "silentGapSeconds": round(sum(g["seconds"] for g in gaps), 1)},
    }
    json.dump(out, open(args.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({"stats": out["stats"], "clusters": out["clusters"],
                      "out": args.out}, ensure_ascii=False))


if __name__ == "__main__":
    main()
