#!/usr/bin/env python
"""chaosheng_mark_speakers.py — 依 diarization 結果，把非主講的句子切成獨立段落並標 speaker。

只動「段落結構 + speaker 欄」，**不改任何句子文字**（text/rawText 原樣），
所以 sourceDigest 不會失效；但段落數會變，publication 需重建。

用法:
  python3 scripts/chaosheng_mark_speakers.py --session <session.json> \
      --segments <session_01.segments.json> [--apply] [--main SPEAKER_00] [--label 學員]
"""
import argparse, json
from pathlib import Path


def overlap(a1, a2, b1, b2):
    return max(0.0, min(a2, b2) - max(a1, b1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", required=True)
    ap.add_argument("--segments", required=True)
    ap.add_argument("--main", default="SPEAKER_00")
    ap.add_argument("--label", default="學員")
    ap.add_argument("--min-run", type=float, default=2.0)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    sess = json.loads(Path(args.session).read_text(encoding="utf-8"))
    segs = json.loads(Path(args.segments).read_text(encoding="utf-8"))

    runs, cur = [], None
    for s in segs["segments"]:
        if cur and cur["cluster"] == s["cluster"]:
            cur["end"] = s["end"]
        else:
            cur = {"cluster": s["cluster"], "start": s["start"], "end": s["end"]}
            runs.append(cur)
    other = [r for r in runs if r["cluster"] != args.main and r["end"] - r["start"] >= args.min_run]

    def is_other(sent):
        dur = max(0.001, sent["end"] - sent["start"])
        return any(overlap(sent["start"], sent["end"], r["start"], r["end"]) / dur > 0.5 for r in other)

    new_paras, marked = [], []
    for p in sess["paragraphs"]:
        group, label = [], None
        for s in p["sentences"]:
            lab = args.label if is_other(s) else None
            if group and lab != label:
                new_paras.append({"group": group, "speaker": label, "src": p})
                group = []
            label = lab
            group.append(s)
        if group:
            new_paras.append({"group": group, "speaker": label, "src": p})

    out = []
    for i, np_ in enumerate(new_paras, 1):
        g = np_["group"]
        para = {
            "id": f"p-{i:03d}",
            "heading": np_["src"].get("heading"),
            "start": g[0]["start"],
            "end": g[-1]["end"],
            "sentences": g,
        }
        if np_["speaker"]:
            para["speaker"] = np_["speaker"]
        out.append(para)

    # 合併相鄰且同 speaker、無小標的段落（避免同一人一段被切碎）
    merged = []
    for para in out:
        prev = merged[-1] if merged else None
        if (prev and para.get("speaker") and para.get("speaker") == prev.get("speaker")
                and not para.get("heading") and not prev.get("heading")
                and len(prev["sentences"]) + len(para["sentences"]) <= 35):
            prev["sentences"] += para["sentences"]
            prev["end"] = para["end"]
        else:
            merged.append(para)
    for i, para in enumerate(merged, 1):
        para["id"] = f"p-{i:03d}"
    out = merged
    marked = [(p["sentences"][0]["id"], p["sentences"][-1]["id"],
               p["start"], p["end"]) for p in out if p.get("speaker")]

    print(json.dumps({
        "paragraphs_before": len(sess["paragraphs"]),
        "paragraphs_after": len(out),
        "studentParagraphs": len(marked),
        "studentSentences": sum(len(p["sentences"]) for p in out if p.get("speaker")),
        "runs": [{"start": r["start"], "end": r["end"], "cluster": r["cluster"]} for r in other],
    }, ensure_ascii=False))
    for a, b, s, e in marked:
        print(f"  學員段落 {a}–{b}  {s:.0f}–{e:.0f}s")

    if args.apply:
        sess["paragraphs"] = out
        Path(args.session).write_text(json.dumps(sess, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已寫入 {args.session}")
    else:
        print("（dry-run，未寫入）")


if __name__ == "__main__":
    main()
