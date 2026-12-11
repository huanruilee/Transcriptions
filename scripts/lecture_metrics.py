#!/usr/bin/env python3
"""每講耗時量測（Lecture Metrics）— 追加式記錄工具。

量測只記錄事實，不改動逐字稿流程。規格見 PIPELINE.md「每講耗時量測」與
docs/TRANSCRIPTION_WORKFLOW.md §9.2。

用法：
  # 1) 從本機 session 帳本與 agent log 取 API call／token 統計（唯讀）
  python3 scripts/lecture_metrics.py collect --lecture 20 \
      --session local-xxxx --session local-yyyy

  # 2) 寫入一筆記錄（append-only；同講更新用 revision+1 再 append）
  python3 scripts/lecture_metrics.py append --file /tmp/lecture20.json

  # 3) 檢視某講最新一筆
  python3 scripts/lecture_metrics.py show --lecture 20

記錄檔預設 ~/.gx10/projects/chaosheng-metrics.jsonl，可用 --metrics 或
CHAOSHENG_METRICS 覆寫。同一講以 revision 最大者為現行版本。
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sqlite3
import sys
from pathlib import Path

SCHEMA_VERSION = 1
DEFAULT_METRICS = Path.home() / ".gx10" / "projects" / "chaosheng-metrics.jsonl"

# 必要階段（順序即流程順序）。值可為 null（尚未發生／無法還原），
# 但鍵必須存在，避免「漏記」被誤讀成「沒花時間」。
REQUIRED_STAGES = [
    "intake",        # 收件（來源穩定、入佇列）
    "asr",           # ASR 轉寫
    "cleanup",       # 合句、標點、清理
    "correction",    # 名相校正／底本對齊／ledger
    "reader",        # reader 候選製作（session.json、導讀另計可加 overview）
    "quality_gate",  # 品質門禁（preflight、八項 gate、三線）
    "pr_ci",         # PR 建立到 exact-head CI
    "merge",         # merge 到 main
    "deploy",        # Pages 部署
    "acceptance",    # 正式站驗收（正文／音訊／原生 TXT）
]

OPTIONAL_STAGES = ["overview", "revision", "audio_deploy"]

THRESHOLD_SECONDS = 60 * 60
THRESHOLD_CONTEXT_TOKENS = 60_000

API_RE = re.compile(
    r"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d),\d+ INFO \[(local-[0-9a-f]+)\] "
    r"agent\.conversation_loop: API call #\d+: model=(\S+) provider=(\S+) "
    r"in=(\d+) out=(\d+) total=(\d+) latency=([\d.]+)s"
)


def parse_iso(value: str) -> dt.datetime:
    text = value.strip().replace("Z", "+00:00")
    parsed = dt.datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.astimezone()
    return parsed


def stage_seconds(stage: dict) -> float | None:
    if not isinstance(stage, dict):
        return None
    if stage.get("seconds") is not None:
        return float(stage["seconds"])
    if stage.get("start") and stage.get("end"):
        return round((parse_iso(stage["end"]) - parse_iso(stage["start"])).total_seconds(), 1)
    return None


def profile_home(profile: str | None) -> Path:
    if profile:
        return Path.home() / ".hermes" / "profiles" / profile
    env = os.environ.get("HERMES_HOME")
    return Path(env) if env else Path.home() / ".hermes"


def collect_sessions(home: Path, session_ids: list[str]) -> dict:
    """從 state.db（唯讀）與 agent.log 取 API call／token 統計。"""
    db = home / "state.db"
    if not db.exists():
        raise SystemExit(f"找不到 session 帳本：{db}")
    conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    placeholders = ",".join("?" for _ in session_ids)
    rows = conn.execute(
        "select id, started_at, ended_at, api_call_count, input_tokens, output_tokens,"
        f" cache_read_tokens, model, cwd from sessions where id in ({placeholders})",
        session_ids,
    ).fetchall()
    missing = set(session_ids) - {row["id"] for row in rows}
    sessions = []
    for row in rows:
        sessions.append(
            {
                "id": row["id"],
                "started_at": dt.datetime.fromtimestamp(row["started_at"]).astimezone().isoformat(timespec="seconds"),
                "ended_at": dt.datetime.fromtimestamp(row["ended_at"]).astimezone().isoformat(timespec="seconds")
                if row["ended_at"]
                else None,
                "api_calls": row["api_call_count"],
                "tokens_input_uncached": row["input_tokens"],
                "tokens_cache_read": row["cache_read_tokens"],
                "tokens_output": row["output_tokens"],
                "model": row["model"],
                "cwd": row["cwd"],
            }
        )

    # 每次 API call 的 prompt token 數（含快取前綴）→ 真正的 context 用量峰值。
    # 掃描所有保留的輪替檔（agent.log、agent.log.1 …）：一場講可能橫跨多個輪替，
    # 少掃一個就會低估 context 峰值。
    peak = 0
    peak_at = None
    matched_lines = 0
    per_session_calls: dict[str, int] = {}
    log_paths = sorted((home / "logs").glob("agent.log*")) if (home / "logs").is_dir() else []
    for log_path in log_paths:
        if not log_path.is_file():
            continue
        with log_path.open(errors="replace") as handle:
            for line in handle:
                match = API_RE.match(line)
                if not match or match.group(2) not in session_ids:
                    continue
                matched_lines += 1
                per_session_calls[match.group(2)] = per_session_calls.get(match.group(2), 0) + 1
                prompt_tokens = int(match.group(5))
                if prompt_tokens > peak:
                    peak = prompt_tokens
                    peak_at = match.group(1)
    for item in sessions:
        item["api_calls_in_log"] = per_session_calls.get(item["id"], 0)

    total_in = sum(int(s["tokens_input_uncached"] or 0) for s in sessions)
    total_cache = sum(int(s["tokens_cache_read"] or 0) for s in sessions)
    total_out = sum(int(s["tokens_output"] or 0) for s in sessions)
    db_calls = sum(int(s["api_calls"] or 0) for s in sessions)
    if matched_lines == 0:
        coverage = "none"
    elif matched_lines >= db_calls:
        coverage = "complete"
    else:
        coverage = "partial"
    return {
        "sessions": sessions,
        "missing_sessions": sorted(missing),
        "api_calls": db_calls,
        "tokens": {
            "input_uncached": total_in,
            "cache_read": total_cache,
            "prompt_total": total_in + total_cache,
            "output": total_out,
        },
        # 沒有可比對的 log 行時回 null，不假裝量到 0。
        "context_peak_tokens": peak or None,
        "context_peak_at": peak_at,
        "log_lines_matched": matched_lines,
        "log_coverage": coverage,
        "log_files": [str(p) for p in log_paths if p.is_file()],
    }


def normalize(record: dict) -> dict:
    record.setdefault("schema_version", SCHEMA_VERSION)
    if not record.get("lecture"):
        raise SystemExit("record 缺少 lecture")
    if not record.get("recorded_at"):
        record["recorded_at"] = dt.datetime.now().astimezone().isoformat(timespec="seconds")
    record.setdefault("status", "in_progress")
    record.setdefault("revision", 1)
    stages = record.setdefault("stages", {})
    if not isinstance(stages, dict):
        raise SystemExit("stages 必須是物件")
    for key in REQUIRED_STAGES:
        if key not in stages:
            stages[key] = None
    for key, value in list(stages.items()):
        if value is None:
            continue
        if not isinstance(value, dict):
            raise SystemExit(f"stage {key} 必須是物件或 null")
        if value.get("seconds") is None:
            seconds = stage_seconds(value)
            if seconds is not None:
                value["seconds"] = seconds
        if value.get("start") and value.get("end") and value["seconds"] is not None and value["seconds"] < 0:
            raise SystemExit(f"stage {key} 的 end 早於 start")

    measured = {k: stage_seconds(v) for k, v in stages.items() if v}
    measured = {k: v for k, v in measured.items() if v is not None}
    # 衍生欄位一律由 stages 重算。append 的輸入常是「上一版記錄 + 新完成的階段」，
    # 那份記錄已帶著舊的 total／wall_clock／over_threshold；沿用會讓補記停在舊值。
    record["total_seconds"] = round(sum(measured.values()), 1) if measured else None
    record["active_seconds"] = record["total_seconds"]
    starts = [parse_iso(v["start"]) for v in stages.values() if v and v.get("start")]
    ends = [parse_iso(v["end"]) for v in stages.values() if v and v.get("end")]
    record["wall_clock_seconds"] = round((max(ends) - min(starts)).total_seconds(), 1) if starts and ends else None

    reasons = []
    total = record.get("total_seconds")
    peak = record.get("context_peak_tokens")
    if total is not None and total > THRESHOLD_SECONDS:
        reasons.append(f"total_seconds {total:.0f} > {THRESHOLD_SECONDS}")
    if peak is not None and peak > THRESHOLD_CONTEXT_TOKENS:
        reasons.append(f"context_peak_tokens {peak} > {THRESHOLD_CONTEXT_TOKENS}")
    record["over_threshold"] = bool(reasons)
    record["threshold_reasons"] = reasons
    return record


def latest_by_lecture(path: Path) -> dict:
    latest: dict = {}
    if not path.exists():
        return latest
    with path.open() as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            key = str(row.get("lecture"))
            current = latest.get(key)
            if current is None or (row.get("revision", 1), row.get("recorded_at", "")) >= (
                current.get("revision", 1),
                current.get("recorded_at", ""),
            ):
                latest[key] = row
    return latest


def cmd_append(args: argparse.Namespace) -> int:
    if args.file:
        payload = json.loads(Path(args.file).read_text())
    else:
        payload = json.load(sys.stdin)
    record = normalize(payload)
    path = Path(args.metrics).expanduser()
    path.parent.mkdir(parents=True, exist_ok=True)
    previous = latest_by_lecture(path).get(str(record["lecture"]))
    if previous and record.get("revision", 1) <= previous.get("revision", 1):
        record["revision"] = previous.get("revision", 1) + 1
    with path.open("a") as handle:
        handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    print(json.dumps(
        {
            "written": str(path),
            "lecture": record["lecture"],
            "revision": record["revision"],
            "status": record["status"],
            "total_seconds": record.get("total_seconds"),
            "wall_clock_seconds": record.get("wall_clock_seconds"),
            "over_threshold": record["over_threshold"],
            "threshold_reasons": record["threshold_reasons"],
        },
        ensure_ascii=False,
    ))
    return 0


def cmd_collect(args: argparse.Namespace) -> int:
    home = profile_home(args.profile)
    stats = collect_sessions(home, args.session)
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    return 0


def cmd_show(args: argparse.Namespace) -> int:
    path = Path(args.metrics).expanduser()
    record = latest_by_lecture(path).get(str(args.lecture))
    if record is None:
        raise SystemExit(f"{path} 沒有第 {args.lecture} 講記錄")
    print(json.dumps(record, ensure_ascii=False, indent=2))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="朝聖正行每講耗時量測")
    parser.add_argument("--metrics", default=os.environ.get("CHAOSHENG_METRICS", str(DEFAULT_METRICS)))
    sub = parser.add_subparsers(dest="command", required=True)

    append = sub.add_parser("append", help="追加一筆記錄（自動算秒數、門檻）")
    append.add_argument("--file", help="JSON 檔；省略則讀 stdin")
    append.set_defaults(func=cmd_append)

    collect = sub.add_parser("collect", help="從 session 帳本與 agent log 統計 call／token")
    collect.add_argument("--session", action="append", required=True, help="session id，可重複")
    collect.add_argument("--profile", help="Hermes profile 名稱（預設讀 HERMES_HOME）")
    collect.set_defaults(func=cmd_collect)

    show = sub.add_parser("show", help="顯示某講最新一筆")
    show.add_argument("--lecture", required=True)
    show.set_defaults(func=cmd_show)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
