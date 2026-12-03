#!/usr/bin/env python3
"""Frozen-finding review ledger and delta re-review gate for transcription releases.

Why this exists
---------------
Full-diff review of a long lecture (300 KB+ of JSON/HTML) costs 15-25 minutes per
round, and every round surfaces new findings, so "fix then re-review the whole
lecture" never converges. This tool makes the acceptance set explicit and frozen
per round:

  * findings get stable IDs and an open/verified/rejected status,
  * each round freezes the exact mustfix IDs it will accept on,
  * re-review scope is the delta since the last reviewed commit,
  * PASS is machine-checkable: every frozen mustfix ID is verified.

It does NOT relax content requirements, does NOT change the legacy
`transcription-codex-review.py` gate, and does NOT authorize a release. A PASS
receipt only says: the frozen mustfix set is closed and the delta was reviewed.

Ledger location convention
--------------------------
    reviews/ledgers/<course-slug>/<session_id>.json

Usage
-----
    python3 scripts/transcript_review_ledger.py init   --ledger L --session session_04 --course courses/20261129-朝聖正行開示
    python3 scripts/transcript_review_ledger.py add    --ledger L --id L04-F001 --summary "..." --severity mustfix --source codex
    python3 scripts/transcript_review_ledger.py freeze --ledger L --repo R
    python3 scripts/transcript_review_ledger.py delta  --ledger L --repo R
    python3 scripts/transcript_review_ledger.py verify --ledger L --id L04-F001 --evidence path
    python3 scripts/transcript_review_ledger.py reject --ledger L --id L04-F001 --reason "..."
    python3 scripts/transcript_review_ledger.py gate   --ledger L [--receipt out.json]
    python3 scripts/transcript_review_ledger.py status --ledger L

Exit codes: 0 PASS/ok, 2 BLOCKED (gate), 1 usage or validation error.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import subprocess
import sys
import tempfile

SCHEMA = "transcript-review-ledger/v1"
SEVERITIES = ("mustfix", "should", "human", "nit")
# `human` = an item only a human listener can close (e.g. a reviewNeeded sentence
# awaiting an audio check). It is never auto-closable by a machine review, so it is
# reported separately and does not block a review gate.
#
# Publication policy: content no machine can settle may ship as long as the reader
# is told and the per-sentence flags stay in place, so the gate's default
# `--human-policy disclose` blocks on a *missing disclosure*, not on open human
# items. `--human-policy block` (alias `--require-human`) is the strict opt-in.
DISCLOSURE_MARKERS = ("待閱校", "候選稿", "待聽核")
STATUSES = ("open", "verified", "rejected")
SOURCES = ("codex", "independent", "human", "test")


class LedgerError(Exception):
    """Validation or usage failure (exit code 1)."""


def _now() -> str:
    return _dt.datetime.now(_dt.timezone.utc).replace(microsecond=0).isoformat()


def _load(path: str) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        raise LedgerError(f"ledger not found: {path}")
    except json.JSONDecodeError as exc:
        raise LedgerError(f"ledger is not valid JSON: {path}: {exc}")
    _validate(data)
    return data


def _validate(data: dict) -> None:
    if data.get("schema") != SCHEMA:
        raise LedgerError(f"unexpected schema: {data.get('schema')!r} (expected {SCHEMA})")
    if not isinstance(data.get("findings"), list):
        raise LedgerError("ledger.findings must be a list")
    if not isinstance(data.get("rounds"), list):
        raise LedgerError("ledger.rounds must be a list")
    seen = set()
    for item in data["findings"]:
        for key in ("id", "severity", "status", "source"):
            if key not in item:
                raise LedgerError(f"finding missing {key!r}: {item!r}")
        if item["id"] in seen:
            raise LedgerError(f"duplicate finding id: {item['id']}")
        seen.add(item["id"])
        if item["severity"] not in SEVERITIES:
            raise LedgerError(f"bad severity {item['severity']!r} for {item['id']}")
        if item["status"] not in STATUSES:
            raise LedgerError(f"bad status {item['status']!r} for {item['id']}")
        if item["source"] not in SOURCES:
            raise LedgerError(f"bad source {item['source']!r} for {item['id']}")
    for rnd in data["rounds"]:
        if not isinstance(rnd.get("frozen_ids"), list):
            raise LedgerError(f"round {rnd.get('round')} missing frozen_ids list")
        unknown = [i for i in rnd["frozen_ids"] if i not in seen]
        if unknown:
            raise LedgerError(f"round {rnd.get('round')} freezes unknown ids: {unknown}")


def _save(path: str, data: dict) -> None:
    _validate(data)
    directory = os.path.dirname(os.path.abspath(path)) or "."
    os.makedirs(directory, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=".ledger-", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2, sort_keys=False)
            fh.write("\n")
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _finding(data: dict, finding_id: str) -> dict:
    for item in data["findings"]:
        if item["id"] == finding_id:
            return item
    raise LedgerError(f"unknown finding id: {finding_id}")


def _git(repo: str, *args: str) -> str:
    try:
        out = subprocess.run(
            ["git", "-C", repo, *args],
            check=True,
            capture_output=True,
            text=True,
        )
    except FileNotFoundError:
        raise LedgerError("git executable not found")
    except subprocess.CalledProcessError as exc:
        raise LedgerError(f"git {' '.join(args)} failed: {exc.stderr.strip()}")
    return out.stdout


def _head(repo: str) -> str:
    return _git(repo, "rev-parse", "HEAD").strip()


def _pending_round(data: dict) -> dict | None:
    for rnd in reversed(data["rounds"]):
        if rnd.get("verdict") in (None, "", "pending"):
            return rnd
    return None


# --------------------------------------------------------------------------- #
# commands
# --------------------------------------------------------------------------- #


def cmd_init(args) -> int:
    if os.path.exists(args.ledger) and not args.force:
        raise LedgerError(f"ledger already exists: {args.ledger} (use --force to overwrite)")
    baseline = args.baseline or ""
    if not baseline and args.repo:
        baseline = _head(args.repo)
    data = {
        "schema": SCHEMA,
        "session": args.session,
        "course": args.course,
        "created_at": _now(),
        "baseline_sha": baseline,
        "findings": [],
        "rounds": [],
    }
    _save(args.ledger, data)
    print(json.dumps({"ledger": args.ledger, "baseline_sha": baseline}, ensure_ascii=False))
    return 0


def cmd_add(args) -> int:
    data = _load(args.ledger)
    if any(item["id"] == args.id for item in data["findings"]):
        raise LedgerError(f"finding id already exists: {args.id}")
    data["findings"].append(
        {
            "id": args.id,
            "severity": args.severity,
            "status": "open",
            "source": args.source,
            "summary": args.summary,
            "evidence": args.evidence or "",
            "round_opened": len(data["rounds"]) + 1,
            "round_closed": None,
        }
    )
    _save(args.ledger, data)
    print(json.dumps({"added": args.id, "open_mustfix": _open_mustfix(data)}, ensure_ascii=False))
    return 0


def _open_mustfix(data: dict) -> list[str]:
    return [f["id"] for f in data["findings"] if f["severity"] == "mustfix" and f["status"] == "open"]


def cmd_freeze(args) -> int:
    data = _load(args.ledger)
    pending = _pending_round(data)
    if pending is not None:
        raise LedgerError(
            f"round {pending['round']} is still pending; close it with gate/verify before freezing a new round"
        )
    if args.ids:
        ids = list(dict.fromkeys(args.ids))
        for finding_id in ids:
            _finding(data, finding_id)
    else:
        ids = _open_mustfix(data)
    if not ids and not args.allow_empty:
        raise LedgerError("no open mustfix findings to freeze (use --allow-empty to record an empty round)")
    rnd = {
        "round": len(data["rounds"]) + 1,
        "frozen_ids": ids,
        "range": {"from": args.from_sha or (data["rounds"][-1]["range"]["to"] if data["rounds"] else data["baseline_sha"]), "to": ""},
        "verdict": "pending",
        "created_at": _now(),
        "notes": args.notes or "",
    }
    if args.repo:
        rnd["range"]["to"] = _head(args.repo)
    data["rounds"].append(rnd)
    _save(args.ledger, data)
    print(json.dumps({"round": rnd["round"], "frozen_ids": ids, "range": rnd["range"]}, ensure_ascii=False))
    return 0


def cmd_delta(args) -> int:
    data = _load(args.ledger)
    head = _head(args.repo)
    base = ""
    pending = _pending_round(data)
    if pending is not None and pending["range"].get("from"):
        base = pending["range"]["from"]
    elif data["rounds"]:
        base = data["rounds"][-1]["range"].get("to") or data["baseline_sha"]
    else:
        base = data["baseline_sha"]
    if not base:
        raise LedgerError("no baseline sha recorded; pass --from")
    stat = _git(args.repo, "diff", "--stat", f"{base}..{head}")
    if pending is not None:
        pending["range"]["to"] = head
        _save(args.ledger, data)
    print(
        json.dumps(
            {
                "from": base,
                "to": head,
                "stat": stat.strip(),
                "review_scope": f"git diff {base}..{head}",
                "round": pending["round"] if pending is not None else None,
            },
            ensure_ascii=False,
        )
    )
    return 0


def cmd_verify(args) -> int:
    data = _load(args.ledger)
    item = _finding(data, args.id)
    if item["status"] == "verified":
        print(json.dumps({"verified": args.id, "already": True}, ensure_ascii=False))
        return 0
    item["status"] = "verified"
    item["round_closed"] = len(data["rounds"])
    if args.evidence:
        item["evidence"] = args.evidence
    item["verified_at"] = _now()
    _save(args.ledger, data)
    print(json.dumps({"verified": args.id, "round": item["round_closed"]}, ensure_ascii=False))
    return 0


def cmd_reject(args) -> int:
    data = _load(args.ledger)
    item = _finding(data, args.id)
    item["status"] = "rejected"
    item["round_closed"] = len(data["rounds"])
    item["reason"] = args.reason
    item["rejected_at"] = _now()
    _save(args.ledger, data)
    print(json.dumps({"rejected": args.id}, ensure_ascii=False))
    return 0


def cmd_sync_pending(args) -> int:
    """Upsert one `human` finding per reviewNeeded sentence in a session file.

    Machine-derived and idempotent: the finding ID is derived from the stable
    sentence id (`<prefix>-<seg id>`), so re-running after an edit adds only the
    newly flagged sentences. Existing findings are never auto-closed: a machine
    cannot listen, so closing one is a human `verify`.
    """
    data = _load(args.ledger)
    with open(args.session_file, "r", encoding="utf-8") as fh:
        session = json.load(fh)
    prefix = args.id_prefix or data["session"].upper().replace("SESSION_", "S")
    seen: dict[str, dict] = {}
    for para in session.get("paragraphs", []):
        for sentence in para.get("sentences", []):
            if not (sentence.get("reviewNeeded") or sentence.get("needsReview")):
                continue
            seg = sentence.get("id") or ""
            if not seg:
                continue
            text = " ".join(str(sentence.get("text", "")).split())
            if len(text) > 140:
                text = text[:137] + "…"
            seen[f"{prefix}-{seg}"] = {
                "summary": f"{seg} {sentence.get('start', '')}–{sentence.get('end', '')}s 待人工聽核：{text}",
                "evidence": args.session_file,
            }
    existing = {item["id"]: item for item in data["findings"]}
    added, kept = [], []
    for finding_id, payload in seen.items():
        if finding_id in existing:
            kept.append(finding_id)
            continue
        data["findings"].append(
            {
                "id": finding_id,
                "severity": "human",
                "status": "open",
                "source": "test",
                "summary": payload["summary"],
                "evidence": payload["evidence"],
                "round_opened": len(data["rounds"]) + 1,
                "round_closed": None,
            }
        )
        added.append(finding_id)
    stale = sorted(set(existing) - set(seen))
    if not args.dry_run:
        _save(args.ledger, data)
    print(
        json.dumps(
            {
                "session_file": args.session_file,
                "flagged": len(seen),
                "added": added,
                "kept": len(kept),
                "no_longer_flagged": stale,
                "note": "no_longer_flagged items stay open until a human verifies or rejects them",
            },
            ensure_ascii=False,
        )
    )
    return 0


def _disclosure_state(session_path: str, markers: tuple) -> dict:
    """Does the session carry a reader-facing 'not human-checked' disclosure?

    Policy: content no machine can settle may ship as long as the reader is told
    and the per-sentence flags stay in place. The disclosure is therefore the
    publication condition, not a human signature.
    """
    with open(session_path, "r", encoding="utf-8") as fh:
        session = json.load(fh)
    notice = (session.get("qualityReview") or {}).get("readerNotice") or ""
    found = [marker for marker in markers if marker in notice]
    flagged = 0
    for para in session.get("paragraphs", []):
        for sentence in para.get("sentences", []):
            if sentence.get("reviewNeeded") or sentence.get("needsReview"):
                flagged += 1
    return {
        "session_file": session_path,
        "disclosure_present": bool(found),
        "disclosure_markers": found,
        "review_needed_sentences": flagged,
        "notice_chars": len(notice),
    }


def _gate_report(
    data: dict,
    allow_rejected: bool,
    human_policy: str = "disclose",
    disclosure: dict | None = None,
) -> dict:
    blockers: list[dict] = []
    warnings: list[dict] = []
    pending_human: list[dict] = []
    rnd = data["rounds"][-1] if data["rounds"] else None
    if rnd is None:
        blockers.append({"code": "no_frozen_round", "detail": "ledger has no frozen review round"})
        return {
            "verdict": "BLOCKED",
            "blockers": blockers,
            "warnings": warnings,
            "pending_human": pending_human,
            "disclosure": disclosure,
            "human_policy": human_policy,
            "round": None,
        }

    for finding_id in rnd["frozen_ids"]:
        item = _finding(data, finding_id)
        if item["status"] == "verified":
            continue
        if item["status"] == "rejected" and allow_rejected:
            warnings.append({"code": "frozen_rejected", "id": finding_id, "detail": item.get("reason", "")})
            continue
        blockers.append(
            {
                "code": "frozen_unresolved",
                "id": finding_id,
                "status": item["status"],
                "detail": item.get("summary", ""),
            }
        )

    for item in data["findings"]:
        if item["status"] != "open":
            continue
        if item["severity"] == "human":
            pending_human.append(
                {
                    "id": item["id"],
                    "summary": item.get("summary", ""),
                    "detail": "needs a human audio check; not closable by machine review",
                }
            )
            continue
        if item["id"] not in rnd["frozen_ids"]:
            warnings.append(
                {
                    "code": "open_outside_freeze",
                    "id": item["id"],
                    "severity": item["severity"],
                    "detail": "recorded but not part of this round's acceptance set",
                }
            )

    if not rnd["range"].get("to"):
        blockers.append({"code": "no_reviewed_sha", "detail": "round has no reviewed commit range"})

    if human_policy == "block":
        for item in pending_human:
            blockers.append(
                {
                    "code": "human_pending",
                    "id": item["id"],
                    "status": "open",
                    "detail": item.get("summary", ""),
                }
            )
    elif human_policy == "disclose":
        # Open human items are allowed to ship only while the reader is told.
        if disclosure is None:
            warnings.append(
                {
                    "code": "disclosure_unchecked",
                    "detail": "no --session-file given; reader disclosure not verified",
                }
            )
        elif not disclosure["disclosure_present"]:
            blockers.append(
                {
                    "code": "disclosure_missing",
                    "detail": "open human findings and no reader-facing disclosure in "
                    + disclosure["session_file"],
                    "markers": list(DISCLOSURE_MARKERS),
                }
            )
    else:
        blockers.append({"code": "bad_human_policy", "detail": human_policy})

    verdict = "PASS" if not blockers else "BLOCKED"
    return {
        "verdict": verdict,
        "blockers": blockers,
        "warnings": warnings,
        "pending_human": pending_human,
        "disclosure": disclosure,
        "human_policy": human_policy,
        "round": rnd["round"],
    }


def cmd_gate(args) -> int:
    data = _load(args.ledger)
    policy = "block" if args.require_human else args.human_policy
    disclosure = None
    if args.session_file:
        markers = tuple(args.disclosure_marker) if args.disclosure_marker else DISCLOSURE_MARKERS
        disclosure = _disclosure_state(args.session_file, markers)
    report = _gate_report(data, args.allow_rejected, policy, disclosure)
    report.update(
        {
            "session": data.get("session"),
            "course": data.get("course"),
            "schema": SCHEMA,
            "generated_at": _now(),
            "ledger": os.path.abspath(args.ledger),
        }
    )
    if args.receipt:
        directory = os.path.dirname(os.path.abspath(args.receipt)) or "."
        os.makedirs(directory, exist_ok=True)
        with open(args.receipt, "w", encoding="utf-8") as fh:
            json.dump(report, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
    rnd = data["rounds"][-1] if data["rounds"] else None
    if rnd is not None and not args.no_record:
        rnd["verdict"] = report["verdict"]
        rnd["gated_at"] = report["generated_at"]
        rnd["blockers"] = [b.get("id") or b.get("code") for b in report["blockers"]]
        _save(args.ledger, data)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["verdict"] == "PASS" else 2


def cmd_status(args) -> int:
    data = _load(args.ledger)
    counts = {status: 0 for status in STATUSES}
    for item in data["findings"]:
        counts[item["status"]] += 1
    rnd = data["rounds"][-1] if data["rounds"] else None
    lines = [
        f"session: {data.get('session')}  course: {data.get('course')}",
        f"findings: {len(data['findings'])}  open={counts['open']} verified={counts['verified']} rejected={counts['rejected']}",
        f"open mustfix: {', '.join(_open_mustfix(data)) or '-'}",
    ]
    if rnd is None:
        lines.append("rounds: none")
    else:
        lines.append(
            f"round {rnd['round']}: verdict={rnd.get('verdict')} frozen={len(rnd['frozen_ids'])} "
            f"range={rnd['range'].get('from', '')[:12]}..{rnd['range'].get('to', '')[:12]}"
        )
    print("\n".join(lines))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Frozen-finding review ledger / delta review gate")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("init", help="create a ledger")
    p.add_argument("--ledger", required=True)
    p.add_argument("--session", required=True)
    p.add_argument("--course", required=True)
    p.add_argument("--baseline", default="")
    p.add_argument("--repo", default="")
    p.add_argument("--force", action="store_true")
    p.set_defaults(func=cmd_init)

    p = sub.add_parser("add", help="record a finding")
    p.add_argument("--ledger", required=True)
    p.add_argument("--id", required=True)
    p.add_argument("--summary", required=True)
    p.add_argument("--severity", choices=SEVERITIES, default="mustfix")
    p.add_argument("--source", choices=SOURCES, default="codex")
    p.add_argument("--evidence", default="")
    p.set_defaults(func=cmd_add)

    p = sub.add_parser("freeze", help="freeze this round's acceptance set")
    p.add_argument("--ledger", required=True)
    p.add_argument("--ids", nargs="*", default=None)
    p.add_argument("--repo", default="")
    p.add_argument("--from", dest="from_sha", default="")
    p.add_argument("--notes", default="")
    p.add_argument("--allow-empty", action="store_true")
    p.set_defaults(func=cmd_freeze)

    p = sub.add_parser("delta", help="show and record the delta review scope")
    p.add_argument("--ledger", required=True)
    p.add_argument("--repo", required=True)
    p.set_defaults(func=cmd_delta)

    p = sub.add_parser("verify", help="mark a finding verified")
    p.add_argument("--ledger", required=True)
    p.add_argument("--id", required=True)
    p.add_argument("--evidence", default="")
    p.set_defaults(func=cmd_verify)

    p = sub.add_parser("reject", help="adjudicate a finding as not-a-defect")
    p.add_argument("--ledger", required=True)
    p.add_argument("--id", required=True)
    p.add_argument("--reason", required=True)
    p.set_defaults(func=cmd_reject)

    p = sub.add_parser("gate", help="machine-checkable PASS/BLOCKED")
    p.add_argument("--ledger", required=True)
    p.add_argument("--receipt", default="")
    p.add_argument("--allow-rejected", action="store_true")
    p.add_argument(
        "--require-human",
        action="store_true",
        help="alias for --human-policy block (strict: open `human` items block)",
    )
    p.add_argument(
        "--human-policy",
        choices=("disclose", "block"),
        default="disclose",
        help="disclose = ship with open human items if the reader disclosure is "
        "present (default); block = require every human item closed",
    )
    p.add_argument(
        "--session-file",
        default="",
        help="session JSON to verify the reader disclosure against",
    )
    p.add_argument(
        "--disclosure-marker",
        action="append",
        default=[],
        help="substring that counts as a reader disclosure (repeatable; "
        "default: 待閱校/候選稿/待聽核)",
    )
    p.add_argument("--no-record", action="store_true")
    p.set_defaults(func=cmd_gate)

    p = sub.add_parser(
        "sync-pending", help="import reviewNeeded sentences as `human` findings"
    )
    p.add_argument("--ledger", required=True)
    p.add_argument("--session-file", required=True)
    p.add_argument("--id-prefix", default="")
    p.add_argument("--dry-run", action="store_true")
    p.set_defaults(func=cmd_sync_pending)

    p = sub.add_parser("status", help="human summary")
    p.add_argument("--ledger", required=True)
    p.set_defaults(func=cmd_status)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except LedgerError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
