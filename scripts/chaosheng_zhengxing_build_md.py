#!/usr/bin/env python3
"""
scripts/chaosheng_zhengxing_build_md.py

由「清理後」ASR segments 產生可離線閱讀的逐字稿 Markdown，格式與小法
chaosheng-disclosure 管線（render_md）一致，但內容改用已救援／去重／去重疊的
cleaned raw，並補齊 frontmatter 的 date/location/teacher（原管線因檔名不符
NAME_RE 而全部 unknown）。

輸出到 --out-dir（預設 /Users/henry/cs_out），同名檔若已存在則先備份為 .prev.md，
不覆蓋任何原始音檔。
"""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

MAX_PARA_CHARS = 220
SENT_END = "。！？!?；;"


def build_paragraphs(segments: list[dict]) -> str:
    paras: list[str] = []
    buf: list[str] = []
    size = 0
    for seg in segments:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        buf.append(text)
        size += len(text)
        if (size >= MAX_PARA_CHARS and text[-1] in SENT_END) or size >= MAX_PARA_CHARS * 1.8:
            paras.append("".join(buf))
            buf, size = [], 0
    if buf:
        paras.append("".join(buf))
    return "\n\n".join(p for p in paras if p.strip())


def fmt_duration(seconds: float) -> str:
    seconds = int(max(0, seconds))
    h, rem = divmod(seconds, 3600)
    m, s = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True, help="cleaned ASR JSON")
    ap.add_argument("--out-dir", default="/Users/henry/cs_out")
    ap.add_argument("--audio-name", required=True)
    ap.add_argument("--date", required=True)
    ap.add_argument("--location", default="")
    ap.add_argument("--teacher", default="法師")
    ap.add_argument("--batch", default="2026印度朝聖")
    ap.add_argument("--engine", default="whisper-large-v3-turbo")
    ap.add_argument("--note", default="", help="附加在檔尾的處置說明")
    args = ap.parse_args()

    raw = json.loads(Path(args.raw).read_text(encoding="utf-8"))
    segments = raw["segments"]
    duration = float(raw.get("duration") or segments[-1]["end"])
    paragraphs = build_paragraphs(segments)

    stem = Path(args.audio_name).stem
    fm = [
        "---",
        f"batch: {args.batch}",
        f"date: {args.date}",
        f"location: {args.location or 'unknown'}",
        f"teacher: {args.teacher}",
        f"audio: {args.audio_name}",
        f'duration: "{fmt_duration(duration)}"',
        f"engine: {args.engine}",
        f"chunks: {raw.get('chunks', 'unknown')}",
        "status: draft",
        "tags:",
        "  - 2026印度朝聖",
        "  - 逐字稿",
        "---",
        "",
    ]
    head = f"# {args.date} {args.location}　開示逐字稿"
    body = [head, "", paragraphs.strip(), ""]
    if args.note:
        body += ["> [!note] 轉錄處置", ">"]
        body += [f"> - {line}" for line in args.note.split("|")]
        body += [""]

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"{stem}.md"
    if target.exists():
        shutil.copy2(target, out_dir / f"{stem}.prev.md")
    target.write_text("\n".join(fm + body), encoding="utf-8")
    print(json.dumps({"md": str(target), "paragraphs": paragraphs.count("\n\n") + 1,
                      "chars": len(paragraphs), "duration": fmt_duration(duration)},
                     ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
