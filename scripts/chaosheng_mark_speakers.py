#!/usr/bin/env python
"""chaosheng_mark_speakers.py — 依 diarization 結果標示非主講（學員）段落。

設計原則（2026-11-30 Codex 終審後修訂）：
1. **不改任何句子**：text/rawText/reviewNeeded/start/end 原樣。
2. **既有段落 id 不重編**：只在 speaker 邊界切段，第一段沿用原 id，其餘加 `-2`/`-3` 後綴。
   段落 id 不是讀者 URL 的一部分（讀者頁只用 `#session-XX` 錨點，`p-xxx` 僅作 Vue key 與 test id），
   所以切段不影響任何連結；但**以段落 id 為鍵的外部參照會位移**，換算表見
   `reviews/evidence/20261129-朝聖正行開示/diar/REPORT.md`。
3. **重疊用聯集**：句子與「非主講 run」的時間重疊取 union（避免同一時間被多個 run 重複計入），
   佔句長 >50% 才算非主講。
4. **run 不跨大缺口**：同群連續片段僅在間隔 <= --max-run-gap 秒時併成一個 run，
   避免把中間沒被 diarize 的發言／靜音算進同一段。

用法:
  python3 scripts/chaosheng_mark_speakers.py --session <session.json> \
      --segments <session_01.segments.json> [--apply]
"""
import argparse, json
from pathlib import Path


def overlap(a1, a2, b1, b2):
    return max(0.0, min(a2, b2) - max(a1, b1))


def union_overlap(a1, a2, spans):
    """聯集重疊秒數（spans 已排序、可能重疊）。"""
    total, cur_s, cur_e = 0.0, None, None
    for b1, b2 in spans:
        s, e = max(a1, b1), min(a2, b2)
        if e <= s:
            continue
        if cur_e is None or s > cur_e:
            if cur_e is not None:
                total += cur_e - cur_s
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += cur_e - cur_s
    return total


def build_runs(segments, max_gap):
    runs = []
    for s in segments:
        cur = runs[-1] if runs else None
        if cur and cur["cluster"] == s["cluster"] and s["start"] - cur["end"] <= max_gap:
            cur["end"] = max(cur["end"], s["end"])
        else:
            runs.append({"cluster": s["cluster"], "start": s["start"], "end": s["end"]})
    return runs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--session", required=True)
    ap.add_argument("--segments", required=True)
    ap.add_argument("--main", default="SPEAKER_00")
    ap.add_argument("--label", default="學員")
    ap.add_argument("--min-run", type=float, default=2.0)
    ap.add_argument("--max-run-gap", type=float, default=2.0)
    ap.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    sess = json.loads(Path(args.session).read_text(encoding="utf-8"))
    segs = json.loads(Path(args.segments).read_text(encoding="utf-8"))

    runs = [r for r in build_runs(segs["segments"], args.max_run_gap)
            if r["cluster"] != args.main and r["end"] - r["start"] >= args.min_run]
    spans = sorted((r["start"], r["end"]) for r in runs)

    def is_other(sent):
        dur = max(0.001, sent["end"] - sent["start"])
        return union_overlap(sent["start"], sent["end"], spans) / dur > 0.5

    out, split_count = [], 0
    for p in sess["paragraphs"]:
        fragments, cur = [], []
        for s in p["sentences"]:
            lab = args.label if is_other(s) else None
            if cur and lab != cur[0][1]:
                fragments.append(cur)
                cur = []
            if not cur:
                cur = [(s, lab)]
            else:
                cur.append((s, lab))
        if cur:
            fragments.append(cur)

        for k, frag in enumerate(fragments, 1):
            sents = [x[0] for x in frag]
            para = {
                "id": p["id"] if k == 1 else f"{p['id']}-{k}",
                "heading": p.get("heading") if k == 1 else None,
                "start": sents[0]["start"],
                "end": sents[-1]["end"],
                "sentences": sents,
            }
            if frag[0][1]:
                para["speaker"] = frag[0][1]
            out.append(para)
        split_count += len(fragments) - 1

    sess["paragraphs"] = out
    marked = [p for p in out if p.get("speaker")]
    meta = sess.setdefault("_meta", {}).setdefault("speakerMarking", {})
    meta.update({
        "method": ("pyannote.audio 4.0.7 speaker-diarization-3.1（CPU；主機 torch cu126 不支援 GB10 sm_121）"
                   "＋ Whisper large-v3 word_timestamps 對齊"),
        "mainCluster": args.main,
        "rule": ("句子與非主講 run 的聯集重疊 >50% 句長才標；只在 speaker 邊界切段。"
                 "段落 id 以 d126433b（PR #546 之前的原編號）為基準保留、未重編，"
                 "但相對 204b059b（該版重編為 116 段）多數 id 會重新指派內容，"
                 "換算表見 reviews/evidence/20261129-朝聖正行開示/diar/REPORT.md。"
                 "p-xxx 不是讀者 URL 的一部分（讀者頁只用 #session-XX 錨點）。"),
        "studentParagraphs": len(marked),
        "studentSentences": sum(len(p["sentences"]) for p in marked),
        "countsExclude": "以上計數不含 untranscribedGaps（缺口只記在 metadata 與 readerNotice，未生成句子）",
        "limits": ("群→角色為推論、非人工聽核；短插話（619–621s、780–817s、3474–3485s）落在長句內、"
                   "重疊 <50%，刻意未標"),
        "evidence": "reviews/evidence/20261129-朝聖正行開示/diar/",
    })
    print(json.dumps({
        "paragraphs_before": len(out) - split_count,
        "paragraphs_after": len(out),
        "split_fragments": split_count,
        "studentParagraphs": len(marked),
        "studentSentences": sum(len(p["sentences"]) for p in marked),
        "runs_used": [{"start": round(r["start"], 1), "end": round(r["end"], 1), "cluster": r["cluster"]} for r in runs],
    }, ensure_ascii=False, indent=1))
    for p in marked:
        print(f"  {p['id']}: {p['sentences'][0]['id']}–{p['sentences'][-1]['id']}  {p['start']:.0f}–{p['end']:.0f}s  句{len(p['sentences'])}")

    if args.apply:
        Path(args.session).write_text(json.dumps(sess, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已寫入 {args.session}")
    else:
        print("（dry-run，未寫入）")


if __name__ == "__main__":
    main()
