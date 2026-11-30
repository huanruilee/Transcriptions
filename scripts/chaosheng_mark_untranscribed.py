#!/usr/bin/env python
"""chaosheng_mark_untranscribed.py — 把「有聲但 ASR 無字」的缺口寫進 metadata 與 readerNotice。

為什麼不插佔位句／附註段（2026-11-30 Codex 終審後修訂）：
- 缺口全落在 60–85 秒長句「裡面」，就地插入會造成時間碼回退（asrIntegrityGate 直接紅）。
- 用「音檔總長」當假時間碼做附註段，等於把來源時間碼從結構欄位抹掉，屬偽造錨點。
因此改為：結構化寫入 `_meta.speakerMarking.untranscribedGaps`（保留真實 start/end/秒數），
並把時間碼清單寫進 `qualityReview.readerNotice`（讀者可見），正文與段落結構一字不動。

措辭紀律：只知道「該區間的聲音不是主講群、且 ASR 沒有輸出文字」，不知道是誰、也不知道原因，
故一律寫「非主講者發言（推論），未能轉寫」，不寫成「學員說⋯」或斷言「音訊不清」。

用法:
  python3 scripts/chaosheng_mark_untranscribed.py --session <session.json> \
      --segments <session_01.segments.json> [--apply] [--min-sec 3]
"""
import argparse, json
from pathlib import Path


def mmss(x):
    return f"{int(x // 60)}:{int(x % 60):02d}"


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

    # 清掉舊版腳本留下的產物（2026-11-30 前的假錨點附註段、gap-* 佔位句），
    # 讓本腳本對任何既有版本都可重複執行（含 main 上已上線的 204b059b）。
    duration = float(sess.get("durationSec") or sess["_meta"].get("audioSource", {}).get("durationSec") or 0)
    removed_paras, removed_sents = [], []
    kept = []
    for p in sess["paragraphs"]:
        sents = p.get("sentences") or []
        is_appendix = bool(sents) and all(s.get("untranscribed") for s in sents) and (
            (p.get("start") == p.get("end")) or "附註" in (p.get("heading") or ""))
        if is_appendix:
            removed_paras.append(p.get("id"))
            removed_sents += [s.get("id") for s in sents]
            continue
        if any(s.get("untranscribed") for s in sents):
            before = len(sents)
            p["sentences"] = [s for s in sents if not s.get("untranscribed")]
            removed_sents += [s.get("id") for s in sents if s.get("untranscribed")]
            if not p["sentences"]:
                removed_paras.append(p.get("id"))
                continue
            assert len(p["sentences"]) < before
        kept.append(p)
    sess["paragraphs"] = kept

    gaps = [g for g in segs["silentGaps"]
            if g["seconds"] >= args.min_sec and all(c != args.main for c in g["clusters"])]
    # seconds 一律由 start/end 推導，確保與區間自洽（原始 seconds 為未取整值，直接相加會對不上）
    norm = [{"start": round(g["start"], 1), "end": round(g["end"], 1),
             "seconds": round(round(g["end"], 1) - round(g["start"], 1), 1),
             "clusters": g["clusters"]} for g in gaps]
    total = round(sum(x["seconds"] for x in norm), 1)

    meta = sess.setdefault("_meta", {}).setdefault("speakerMarking", {})
    meta["untranscribedGaps"] = norm
    meta["untranscribedGapCount"] = len(gaps)
    meta["untranscribedGapSeconds"] = total
    raw_total = round(sum(g["seconds"] for g in gaps), 1)
    meta["untranscribedGapSecondsRaw"] = raw_total
    meta["untranscribedGapSecondsNote"] = ("seconds = round(end,1)-round(start,1)，與 start/end 自洽；"
                                          f"diarization 原始（未取整）秒數合計為 {raw_total} 秒，差異僅為取整")

    listing = "、".join(f"{mmss(g['start'])}–{mmss(g['end'])}" for g in gaps)
    sess["qualityReview"]["readerNotice"] = (
        "本講逐字稿由本機 Whisper ASR 直接轉寫（無同講官方講記可對校），未經人工逐句聽核，"
        "屬候選待閱版，請以音檔為準。標【學員】的段落為說話者分離（pyannote）推論結果，非人工聽核。"
        f"另有 {len(gaps)} 處共約 {total:.0f} 秒的聲音經判定非主講者（同為推論）但 ASR 未輸出文字，"
        f"內容未轉寫、也未聽核，位置：{listing}。"
    )

    print(json.dumps({"gaps": len(gaps), "seconds": total, "listing": listing}, ensure_ascii=False))
    if args.apply:
        Path(args.session).write_text(json.dumps(sess, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已寫入 {args.session}")
    else:
        print("（dry-run）")


if __name__ == "__main__":
    main()
