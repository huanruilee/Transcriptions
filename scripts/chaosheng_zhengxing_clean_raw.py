#!/usr/bin/env python3
"""
scripts/chaosheng_zhengxing_clean_raw.py

清理 chaosheng-disclosure 管線 raw ASR 的兩類已知缺陷（不改動原檔）：

  A. 幻覺重複迴圈（repetition hallucination）
     連續 3 段以上正規化後完全相同的句子（如「幫幫幫…」「我們只想要在大巨蛋上,」），
     是 Whisper condition_on_previous_text=true 在靜默／音樂處的退化輸出 → 整段刪除。
  B. 分段重疊（chunk overlap）
     600 s 切塊的尾段超出該塊長度，與下一塊開頭重疊（如 chunk 7 到 4817.54 s、
     chunk 8 從 4800.02 s 起）。以「後一塊為準」丟棄前一塊中 start >= 下一塊 start 的段。
  C. 已重跑救援的視窗（--rescue）
     以 vad_filter + condition_on_previous_text=false 重跑得到的 segments 取代該時間窗
     原有內容（用於 300–600 s 這類整段被壓成填充詞／迴圈的區域）。

輸出 cleaned raw JSON 與清理報告（JSON），並在 cleaned 檔的 _cleaning 記錄全部處置，
供人工覆核；原 raw 檔永不改寫。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path


def norm(text: str) -> str:
    return re.sub(r"[，,。、？?！!：:；;「」『』\s]", "", text)


def collapse_clause_stutter(text: str, min_len: int = 12) -> tuple[str, list[str]]:
    """收斂同一 segment 內「連續重複同一段子句」的打結（如連講兩次同一句）。

    只移除連續重複的第二份，保留第一份；被移除的字串會回報供覆核。
    """
    import re as _re
    clauses = [c for c in _re.split(r'(?<=[。，？！])', text) if c]
    removed = []
    changed = True
    while changed:
        changed = False
        n = len(clauses)
        for length in range(1, n // 2 + 1):
            for a in range(0, n - 2 * length + 1):
                if clauses[a:a + length] == clauses[a + length:a + 2 * length]:
                    span = ''.join(clauses[a:a + length])
                    if len(span) >= min_len:
                        removed.append(span)
                        del clauses[a + length:a + 2 * length]
                        changed = True
                        break
            if changed:
                break
    return ''.join(clauses), removed


def find_repeat_runs(segments: list[dict], min_run: int = 3) -> list[tuple[int, int]]:
    """回傳 [(start_idx, end_idx_exclusive)]：連續同字串的段。"""
    runs = []
    i = 0
    while i < len(segments):
        j = i + 1
        while j < len(segments) and norm(segments[j]["text"]) == norm(segments[i]["text"]):
            j += 1
        if j - i >= min_run:
            runs.append((i, j))
        i = j
    return runs


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True)
    ap.add_argument("--rescue", action="append", default=[],
                    help="rescue JSON（含 window/segments），可重複指定")
    ap.add_argument("--out", required=True)
    ap.add_argument("--report", default="")
    args = ap.parse_args()

    raw = json.loads(Path(args.raw).read_text(encoding="utf-8"))
    segments = [dict(s) for s in raw["segments"]]
    report: dict = {"input": str(args.raw), "inputSegments": len(segments),
                    "rescueWindows": [], "repeatRunsRemoved": [], "overlapRemoved": []}

    # C. 救援視窗替換（只保留不與前段重疊者）
    for path in args.rescue:
        res = json.loads(Path(path).read_text(encoding="utf-8"))
        start, end = res["window"]
        before = len(segments)
        segments = [s for s in segments if not (start <= s["start"] < end)]
        new = [dict(s, rescued=True, chunk=None) for s in res["segments"] if start <= s["start"] < end]
        segments.extend(new)
        segments.sort(key=lambda s: (s["start"], s["end"]))
        # 修剪：救援段若落在既有前段結束之前，代表重複覆蓋同一段語音 → 丟棄救援段
        trimmed = []
        cursor = 0.0
        for s in segments:
            if s.get("rescued") and s["start"] < cursor - 0.05:
                trimmed.append(s)
                continue
            cursor = max(cursor, s["end"])
        if trimmed:
            segments = [s for s in segments if not any(s is t for t in trimmed)]
        report["rescueWindows"].append({
            "window": [start, end], "removed": before - len(segments) + len(new),
            "inserted": len(new), "trimmedDuplicates": len(trimmed), "source": str(path)})

    # B. 區塊重疊：前一 chunk 中起點已越過下一 chunk 起點者 → 丟棄（以較晚切塊的輸出為準）
    first_start = {}
    for s in segments:
        if s.get("chunk") is not None:
            first_start.setdefault(s["chunk"], s["start"])
    chunk_ids = sorted(first_start)
    drop: set[int] = set()
    for prev, nxt in zip(chunk_ids, chunk_ids[1:]):
        boundary = first_start[nxt]
        for idx, s in enumerate(segments):
            if s.get("chunk") == prev and s["start"] >= boundary - 0.05:
                drop.add(idx)
                report["overlapRemoved"].append({
                    "chunk": prev, "next": nxt, "start": s["start"], "end": s["end"],
                    "text": s["text"][:40]})
    segments = [s for idx, s in enumerate(segments) if idx not in drop]

    # 殘留的 <1 s 邊界微重疊：夾到前段結束點（僅時間碼，不改文字）
    clamped = []
    cursor = 0.0
    for s in segments:
        if s["start"] < cursor - 0.05:
            gap = cursor - s["start"]
            if gap < 2.0 and s["end"] > cursor:
                clamped.append({"start": s["start"], "newStart": round(cursor, 2), "text": s["text"][:30]})
                s["start"] = round(cursor, 2)
        cursor = max(cursor, s["end"])
    report["clampedStarts"] = clamped

    # A. 重複迴圈（最後處理：重疊段的迴圈已先被 B 移除）
    runs = find_repeat_runs(segments)
    drop = set()
    for a, b in runs:
        for idx in range(a, b):
            drop.add(idx)
        report["repeatRunsRemoved"].append({
            "start": segments[a]["start"], "end": segments[b - 1]["end"],
            "count": b - a, "text": segments[a]["text"][:40]})

    cleaned = [s for idx, s in enumerate(segments) if idx not in drop]

    # D. 段內子句打結（同一 segment 連續重複同一段話）
    stutters = []
    for s in cleaned:
        fixed, removed = collapse_clause_stutter(s["text"])
        if removed:
            stutters.append({"start": s["start"], "removed": removed})
            s["text"] = fixed
    report["collapsedStutters"] = stutters
    for s in cleaned:
        s.pop("rescued", None)
    # 重新檢查單調性
    violations = []
    cursor = 0.0
    for s in cleaned:
        if s["start"] < cursor - 0.05:
            violations.append({"start": s["start"], "cursor": cursor})
        cursor = max(cursor, s["end"])
    report["outputSegments"] = len(cleaned)
    report["monotonicViolations"] = violations

    out = dict(raw)
    out["segments"] = cleaned
    out["_cleaning"] = report
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if args.report:
        Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({k: report[k] for k in
                      ("inputSegments", "outputSegments", "monotonicViolations")}, ensure_ascii=False))
    print(f"repeat runs removed: {len(report['repeatRunsRemoved'])}, "
          f"overlap removed: {len(report['overlapRemoved'])}, "
          f"rescue windows: {len(report['rescueWindows'])}")
    return 0 if not violations else 2


if __name__ == "__main__":
    sys.exit(main())
