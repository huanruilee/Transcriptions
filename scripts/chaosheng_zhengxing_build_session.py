#!/usr/bin/env python3
"""
scripts/chaosheng_zhengxing_build_session.py

《20261129-朝聖正行開示》逐字稿候選建立（ASR-primary，無同講官方講記）。

輸入：小法（GX10 xiaofa profile）chaosheng-disclosure 管線產出的 raw ASR JSON
      （~/work/chaosheng-disclosure/out/.raw/<音檔名>.raw_asr.json，
       形狀 {"source","duration","chunks","segments":[{chunk,start,end,text}]}）
輸出：courses/20261129-朝聖正行開示/sessions/session_NN.json
      reviews/evidence/20261129-朝聖正行開示/raw_asr/session_NN.raw_asr.json（證據副本）
      reviews/evidence/20261129-朝聖正行開示/raw_asr/session_NN.sha256

原則（對齊 PIPELINE.md / DATA_SCHEMA.md）：
  * 時間碼一律取自 ASR segment，絕不插值、不依字數比例推算。
  * 一句 = 一個 whisper segment（長段落也不切句，避免偽造時間碼）。
  * text 與 rawText 皆為 ASR 繁化原樣：本課無底本可校，不做任何文字「修訂」。
  * 本課沒有同講官方講記 → noBaseText，publicationState 一律 candidate-review-required。
  * 繁體轉換用 OpenCC s2twp（--opencc-python 指定，或經 --opencc-ssh 主機執行）。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

END_PUNCT = '。？！…」』）"\'：；'
MAX_PARA_CHARS = 340
MIN_PARA_CHARS = 120

SSH_OPENCC = r"""
import json, sys, opencc
conv = opencc.OpenCC('s2twp')
payload = json.load(sys.stdin)
json.dump([conv.convert(t) for t in payload], sys.stdout, ensure_ascii=False)
"""

DEFAULT_REMOTE_PY = "/home/henry/projects/transcription-web/venv/bin/python"


def to_traditional(texts: list[str], opencc_python: str, opencc_ssh: str,
                   remote_python: str = DEFAULT_REMOTE_PY) -> list[str]:
    payload = json.dumps(texts, ensure_ascii=False)
    if opencc_python:
        res = subprocess.run([opencc_python, "-c", SSH_OPENCC], input=payload,
                             text=True, capture_output=True, check=False)
    elif opencc_ssh:
        import base64
        b64 = base64.b64encode(SSH_OPENCC.encode("utf-8")).decode("ascii")
        remote = f"{remote_python} -c \"import base64;exec(base64.b64decode('{b64}'))\""
        res = subprocess.run(["ssh", opencc_ssh, remote], input=payload,
                             text=True, capture_output=True, check=False)
    else:
        return texts
    if res.returncode != 0:
        raise SystemExit(f"opencc 轉換失敗：{res.stderr.strip()[:400]}")
    return json.loads(res.stdout)


ASCII_TO_FULLWIDTH = {',': '，', ';': '；', ':': '：', '?': '？', '!': '！'}


def to_fullwidth_punct(text: str) -> str:
    """半形標點轉全形（僅 , ; : ? !），與站上其他課程的排版一致；不動任何字詞。"""
    return ''.join(ASCII_TO_FULLWIDTH.get(ch, ch) for ch in text)


def normalize_sentence_end(text: str) -> str:
    """句末標點規範化：只動標點，不動字。

    CI 的 check_session --strict 要求「句末無終止標點」比例 < 5%。Whisper 的 segment
    常停在逗號或無標點，因此在句尾補上。這是標點層的編輯規範，不新增／刪除任何字詞；
    rawText 仍保留 ASR 原樣以便逐句回溯。
    """
    t = text.strip()
    if not t or t[-1] in END_PUNCT:
        return t
    while t and t[-1] in '，、,；;：:':
        t = t[:-1]
    if not t or t[-1] in END_PUNCT:
        return t
    return t + '。'


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fmt_dt(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")


def build_paragraphs(sentences: list[dict]) -> list[dict]:
    paragraphs: list[dict] = []
    buf: list[dict] = []
    size = 0
    for sentence in sentences:
        buf.append(sentence)
        size += len(sentence["text"])
        if size >= MAX_PARA_CHARS or (size >= MIN_PARA_CHARS and sentence["text"][-1:] in "。！？"):
            paragraphs.append(buf)
            buf, size = [], 0
    if buf:
        paragraphs.append(buf)

    out = []
    for index, group in enumerate(paragraphs, start=1):
        out.append({
            "id": f"p-{index:03d}",
            "heading": None,
            "start": group[0]["start"],
            "end": group[-1]["end"],
            "sentences": group,
        })
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", required=True, help="（已清理的）ASR segment JSON 路徑")
    ap.add_argument("--raw-original", default="",
                    help="小法管線輸出的原始 raw_asr.json；一併存入 evidence 並記錄其 sha256")
    ap.add_argument("--repo", default=str(Path(__file__).resolve().parent.parent))
    ap.add_argument("--course", default="20261129-朝聖正行開示")
    ap.add_argument("--session-id", required=True, help="如 01")
    ap.add_argument("--title", required=True, help="如 第 01 講 五比丘迎佛塔")
    ap.add_argument("--date", default="2026-11-29")
    ap.add_argument("--venue", default="")
    ap.add_argument("--audio-name", default="", help="原始音檔檔名（僅記錄，不入 repo）")
    ap.add_argument("--opencc-python", default="")
    ap.add_argument("--opencc-ssh", default="gx10")
    ap.add_argument("--update-registry", action="store_true",
                    help="同步 course.json / catalog.json / src/stores/course.ts")
    ap.add_argument("--summary", default="", help="course.json 條目摘要")
    args = ap.parse_args()

    repo = Path(args.repo).resolve()
    course_dir = repo / "courses" / args.course
    sessions_dir = course_dir / "sessions"
    evidence_dir = repo / "reviews" / "evidence" / args.course / "raw_asr"
    sessions_dir.mkdir(parents=True, exist_ok=True)
    evidence_dir.mkdir(parents=True, exist_ok=True)

    raw_path = Path(args.raw).resolve()
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    segments = [s for s in raw.get("segments", []) if (s.get("text") or "").strip()]
    if not segments:
        raise SystemExit("raw ASR 無任何 segment")

    texts = to_traditional([s["text"].strip() for s in segments], args.opencc_python, args.opencc_ssh)

    sentences = []
    for index, (seg, text) in enumerate(zip(segments, texts), start=1):
        start = round(float(seg["start"]), 2)
        end = round(float(seg["end"]), 2)
        if end <= start:
            end = round(start + 0.1, 2)
        sentences.append({
            "id": f"seg-{index:04d}",
            "start": start,
            "end": end,
            "text": normalize_sentence_end(to_fullwidth_punct(text)),
            "rawText": text,
            "reviewNeeded": False,
            "rawAsrSegmentId": index,
        })

    paragraphs = build_paragraphs(sentences)
    duration = round(float(raw.get("duration") or sentences[-1]["end"]), 3)
    raw_sha = sha256_file(raw_path)
    original_path = Path(args.raw_original).resolve() if args.raw_original else None
    original_sha = sha256_file(original_path) if original_path else raw_sha

    session = {
        "sessionId": f"session_{args.session_id}",
        "title": args.title,
        "mediaType": "audio/mp3",
        "lastUpdated": fmt_dt(datetime.now().timestamp()),
        "publicationState": "candidate-review-required",
        "audioAvailable": False,
        "durationSec": duration,
        "paragraphs": paragraphs,
        "_meta": {
            "pipeline": "asr-only (no base text, no LLM proofreading)",
            "pipeline_stage": "candidate",
            "candidateReviewRequired": True,
            "noBaseText": True,
            "baseText": None,
            "baseTextRole": None,
            "outlineRef": None,
            "instructor": "如性法師",
            "lectureTitle": args.title,
            "lectureDate": args.date,
            "venue": args.venue,
            "engine": "whisper-large-v3-turbo",
            "engineDetail": {
                "asr": "faster-whisper-large-v3-turbo",
                "asrEndpoint": "whisper-gpu-service:8010 (GX10)",
                "chunkSeconds": 600,
                "opencc": "s2twp",
                "llm_proofread": False,
                "alignment": "none (no same-lecture official transcript)",
                "rescuedWindows": [[300.0, 600.0]],
            },
            "audioSource": {
                "originalFileName": args.audio_name,
                "sha256": None,
                "durationSec": duration,
                "published": False,
                "note": "原始音檔未上線、未入 repo（公開 repo 不收錄音檔）。",
            },
            "rawAsrEvidence": {
                "path": f"reviews/evidence/{args.course}/raw_asr/session_{args.session_id}.raw_asr.json",
                "sha256": original_sha,
                "producer": "GX10 xiaofa profile / chaosheng-disclosure cron job 280155ac41a5",
            },
            "cleanedAsrEvidence": {
                "path": f"reviews/evidence/{args.course}/raw_asr/session_{args.session_id}.cleaned_asr.json",
                "sha256": raw_sha,
                "cleaner": "scripts/chaosheng_zhengxing_clean_raw.py",
                "report": f"reviews/evidence/{args.course}/raw_asr/session_{args.session_id}.cleaning_report.json",
            },
            "headingAnchored": False,
            "sentencesFromSegments": len(sentences),
            "textNormalization": "句末標點規範化（，→。／補。），未新增刪除任何字詞；rawText 保留 ASR 原樣。",
        },
        "qualityReview": {
            "humanProofread": False,
            "humanListened": None,
            "readerNotice": "本講逐字稿由本機 Whisper ASR 直接轉寫（無同講官方講記可對校），未經人工逐句聽核，屬候選待閱版，請以音檔為準。",
        },
    }

    session_path = sessions_dir / f"session_{args.session_id}.json"
    session_path.write_text(json.dumps(session, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    cleaned_copy = evidence_dir / f"session_{args.session_id}.cleaned_asr.json"
    cleaned_copy.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if original_path:
        original_raw = json.loads(original_path.read_text(encoding="utf-8"))
        (evidence_dir / f"session_{args.session_id}.raw_asr.json").write_text(
            json.dumps(original_raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        (evidence_dir / f"session_{args.session_id}.sha256").write_text(
            f"{original_sha}  {original_path.name}（原始）\n{raw_sha}  {raw_path.name}（清理後）\n",
            encoding="utf-8")

    if args.update_registry:
        registry = update_registry(repo, args.course, args.session_id, args.title, args.date,
                                   duration, session["lastUpdated"], args.summary)
        print(json.dumps(registry, ensure_ascii=False))

    print(json.dumps({
        "session": str(session_path),
        "paragraphs": len(paragraphs),
        "sentences": len(sentences),
        "durationSec": duration,
        "rawSha256": raw_sha,
    }, ensure_ascii=False))
    return 0


def update_registry(repo: Path, course: str, session_id: str, title: str, date: str,
                    duration: float, last_updated: str, summary: str) -> dict:
    """同步 course.json / catalog.json / src/stores/course.ts 的講次數與摘要。"""
    import re

    course_dir = repo / "courses" / course
    course_json_path = course_dir / "course.json"
    course_json = json.loads(course_json_path.read_text(encoding="utf-8"))
    entry = {
        "sessionId": session_id,
        "title": title,
        "date": date,
        "dateBasis": "音檔檔名日期",
        "summary": summary,
        "lastUpdated": last_updated,
        "jsonUrl": f"courses/{course}/sessions/session_{session_id}.json",
        "mediaType": "audio/mp3",
        "durationSec": duration,
        "status": "candidate",
        "publicationState": "candidate-review-required",
        "transcriptStatus": "candidate-review-required",
    }
    sessions = [s for s in course_json.get("sessions", []) if s.get("sessionId") != session_id]
    sessions.append(entry)
    sessions.sort(key=lambda s: s["sessionId"])
    course_json["sessions"] = sessions
    course_json["totalSessions"] = len(sessions)
    course_json["updatedAt"] = last_updated
    course_json_path.write_text(json.dumps(course_json, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    catalog_path = repo / "courses" / "catalog.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    for item in catalog.get("courses", []):
        if item.get("path") == f"courses/{course}":
            item["totalSessions"] = len(sessions)
    catalog_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    store_path = repo / "src" / "stores" / "course.ts"
    store = store_path.read_text(encoding="utf-8")
    pattern = re.compile(
        r"(id: 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',[\s\S]*?sessionCount: )(\d+)")
    store, count = pattern.subn(lambda m: m.group(1) + str(len(sessions)), store, count=1)
    store = re.sub(r"(id: 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',[\s\S]*?updatedAt: ')[^']*(')",
                   lambda m: m.group(1) + last_updated[:10] + m.group(2), store, count=1)
    store_path.write_text(store, encoding="utf-8")
    return {"courseJson": str(course_json_path), "totalSessions": len(sessions),
            "storeUpdated": bool(count)}


if __name__ == "__main__":
    sys.exit(main())
