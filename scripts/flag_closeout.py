#!/usr/bin/env python3
"""flag_closeout.py — 把句級共識裁決（verdict 檔）落地到 session SSOT 的
`reviewNeeded` 旗標與 `reviewDecision*` 欄位（R1/R4，pending-closeout-flow-20270102）。

用法：
  python3 scripts/flag_closeout.py --verdicts <path> [--root .] [--check]
                                   [--course courses/20261129-朝聖正行開示]
                                   [--default-clear] [--today YYYY-MM-DD]

verdict 檔格式：JSON 陣列或 JSONL，每筆至少 {lecture, id}，`verdict` ∈
{"clear", "fixed", "keep"}（--default-clear 時缺 verdict 視為 clear）。
`ref`（repo 可移植識別碼，例 sweep:badge-consensus-1231）缺省時以
`verdict-file:<檔名>` 代入；`why` 可帶理由文字。

語意（共識裁決 R1/R4）：
  clear  → reviewNeeded=false, reviewDecision="cleared"
  fixed  → reviewNeeded=false, reviewDecision="fixed"（共識改字已套用）
  keep   → reviewNeeded 維持 true, reviewDecision="keep_pending"
舊 reviewNote 在 clear/fixed 時移入 `reviewNoteHistory`（保留稽核），reviewNote
改寫為新的終態一行。fail-closed：id 不存在、重複且裁決不一致、狀態衝突
（例如 keep 但旗標已 false 且無 keep_pending）→ 不寫任何檔、exit 2。

冪等：狀態已一致者跳過；該講 0 筆實質變更時不動 lastUpdated（不寫檔）。
--check：只讀，列出 mismatch，非空 exit 1（供 pending_closeout_check / CI 用）。
"""
import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=8))
DECISIONS = ("cleared", "fixed", "keep_pending")
VERDICT_TO_DECISION = {"clear": "cleared", "fixed": "fixed", "keep": "keep_pending"}


def now_date(today=None):
    return today or datetime.now(TZ).strftime("%Y-%m-%d")


def now_stamp():
    return datetime.now(TZ).strftime("%Y-%m-%d %H:%M")


def read_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def write_json(path, value):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(value, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, path)


def load_verdicts(path, default_clear=False, default_ref=None):
    raw = open(path, encoding="utf-8").read().strip()
    if not raw:
        raise ValueError("verdict file is empty: %s" % path)
    if raw.lstrip().startswith("["):
        items = json.loads(raw)
    else:
        items = [json.loads(line) for line in raw.splitlines() if line.strip()]
    out, seen = [], {}
    for i, it in enumerate(items):
        if not isinstance(it, dict) or "id" not in it or "lecture" not in it:
            raise ValueError("verdict[%d] missing lecture/id" % i)
        lecture = str(it["lecture"]).zfill(2)
        verdict = it.get("verdict") or ("clear" if default_clear else None)
        if verdict not in VERDICT_TO_DECISION:
            raise ValueError("verdict[%d] %s/%s bad verdict %r" % (i, lecture, it["id"], verdict))
        key = (lecture, it["id"])
        if key in seen and seen[key]["verdict"] != verdict:
            raise ValueError("conflicting duplicate verdict for %s/%s" % key)
        if key in seen:
            continue
        seen[key] = {"lecture": lecture, "id": it["id"], "verdict": verdict,
                     "ref": it.get("ref") or default_ref or ("verdict-file:" + os.path.basename(path)),
                     "why": it.get("why") or ""}
        out.append(seen[key])
    return out


def session_path(root, course, lecture):
    return os.path.join(root, course, "sessions", "session_%s.json" % lecture)


def flatten(session):
    for para in session.get("paragraphs", []):
        for s in para.get("sentences", []):
            yield s


def apply_verdict(sentence, v, decided_at):
    """Mutates sentence; returns (changed: bool, conflict: str|None)."""
    dec = VERDICT_TO_DECISION[v["verdict"]]
    want_flag = (dec == "keep_pending")
    cur_flag = bool(sentence.get("reviewNeeded"))
    cur_dec = sentence.get("reviewDecision")
    cur_ref = sentence.get("reviewDecisionRef")

    if v["verdict"] == "keep":
        if not cur_flag:
            return False, ("keep on sentence with reviewNeeded=false "
                           "(decision=%r)" % cur_dec)
        if cur_dec == "keep_pending" and cur_ref == v["ref"]:
            return False, None
        sentence["reviewDecision"] = "keep_pending"
        sentence["reviewDecidedAt"] = decided_at
        sentence["reviewDecisionRef"] = v["ref"]
        return True, None

    # clear / fixed
    if not cur_flag:
        if cur_dec == dec and cur_ref == v["ref"]:
            return False, None  # idempotent
        if cur_dec in ("cleared", "fixed"):
            # 已由其他裁決清旗：同為清旗但來源不同 → 衝突，交人裁
            return False, ("already %s by %s, verdict %s wants %s" %
                           (cur_dec, cur_ref, v["verdict"], dec))
        if cur_dec is None:
            return False, ("reviewNeeded already false without reviewDecision; "
                           "refuse to rewrite history")
    if cur_dec in ("cleared", "fixed") and cur_dec != dec:
        return False, "decision conflict: existing %s vs verdict %s" % (cur_dec, dec)

    note = "；".join(x for x in [
        "%s 共識核定%s（%s）" % (decided_at, "清旗" if dec == "cleared" else "改字已套用",
                              v["ref"]),
        v["why"].strip(),
    ] if x)
    old_note = sentence.get("reviewNote")
    if old_note:
        hist = sentence.get("reviewNoteHistory")
        if not isinstance(hist, list):
            hist = []
        if old_note not in hist:
            hist.append(old_note)
        sentence["reviewNoteHistory"] = hist
    sentence["reviewNote"] = note
    sentence["reviewNeeded"] = want_flag
    sentence["reviewDecision"] = dec
    sentence["reviewDecidedAt"] = decided_at
    sentence["reviewDecisionRef"] = v["ref"]
    return True, None


def check_state(sentence, v):
    """Return mismatch string or None for an existing sentence."""
    dec = VERDICT_TO_DECISION[v["verdict"]]
    flag = bool(sentence.get("reviewNeeded"))
    if v["verdict"] == "keep":
        if flag and sentence.get("reviewDecision") == "keep_pending":
            return None
        if flag and sentence.get("reviewDecision") not in ("cleared", "fixed"):
            return "keep verdict not recorded as keep_pending (flag=%s decision=%r)" % (
                flag, sentence.get("reviewDecision"))
        return "keep verdict but flag=%s decision=%r" % (flag, sentence.get("reviewDecision"))
    if flag:
        return "%s verdict but reviewNeeded still true" % v["verdict"]
    if sentence.get("reviewDecision") != dec:
        return "%s verdict but reviewDecision=%r" % (v["verdict"], sentence.get("reviewDecision"))
    return None


def run(root, course, verdicts, check=False, today=None):
    decided_at = now_date(today)
    by_lecture = {}
    for v in verdicts:
        by_lecture.setdefault(v["lecture"], []).append(v)
    report = {"mode": "check" if check else "apply", "scope": course,
              "verdicts": len(verdicts), "lectures": len(by_lecture),
              "changed_sentences": 0, "changed_lectures": [], "mismatches": [],
              "errors": []}
    for lecture in sorted(by_lecture):
        path = session_path(root, course, lecture)
        if not os.path.exists(path):
            report["errors"].append("missing session file: %s" % path)
            continue
        session = read_json(path)
        smap = {s["id"]: s for s in flatten(session)}
        changed = 0
        for v in by_lecture[lecture]:
            s = smap.get(v["id"])
            if s is None:
                report["errors"].append("id not found: %s/%s" % (lecture, v["id"]))
                continue
            if check:
                m = check_state(s, v)
                if m:
                    report["mismatches"].append({"lecture": lecture, "id": v["id"],
                                                 "verdict": v["verdict"], "detail": m})
                continue
            ok, conflict = apply_verdict(s, v, decided_at)
            if conflict:
                report["errors"].append("%s/%s: %s" % (lecture, v["id"], conflict))
                continue
            if ok:
                changed += 1
        if check:
            continue
        if changed and not report["errors"]:
            session["lastUpdated"] = now_stamp()
            write_json(path, session)
            report["changed_sentences"] += changed
            report["changed_lectures"].append({"lecture": lecture, "changed": changed})
    # fail-closed: any error aborts before writing anything
    if report["errors"] and not check:
        report["aborted"] = True
    return report


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--verdicts", required=True)
    ap.add_argument("--root", default=".")
    ap.add_argument("--course", default="courses/20261129-朝聖正行開示")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--default-clear", action="store_true")
    ap.add_argument("--today", default=None)
    ap.add_argument("--ref", default=None, help="default reviewDecisionRef for verdicts lacking ref")
    args = ap.parse_args()

    verdicts = load_verdicts(args.verdicts, default_clear=args.default_clear, default_ref=args.ref)
    # pre-validate before touching disk (fail-closed even in apply mode)
    planned = {}
    errors = []
    for lecture in sorted({v["lecture"] for v in verdicts}):
        path = session_path(args.root, args.course, lecture)
        if not os.path.exists(path):
            errors.append("missing session file: %s" % path)
            continue
        planned[lecture] = {s["id"]: s for s in flatten(read_json(path))}
    for v in verdicts:
        smap = planned.get(v["lecture"])
        if smap is None:
            continue
        s = smap.get(v["id"])
        if s is None:
            errors.append("id not found: %s/%s" % (v["lecture"], v["id"]))
            continue
        probe = json.loads(json.dumps(s))
        if not args.check:
            _, conflict = apply_verdict(probe, v, now_date(args.today))
            if conflict:
                errors.append("%s/%s: %s" % (v["lecture"], v["id"], conflict))
    if errors:
        print(json.dumps({"aborted": True, "errors": errors[:50], "error_count": len(errors)},
                         ensure_ascii=False, indent=1))
        sys.exit(2)

    report = run(args.root, args.course, verdicts, check=args.check, today=args.today)
    print(json.dumps(report, ensure_ascii=False, indent=1))
    if report["mismatches"] or report["errors"]:
        sys.exit(1)
    sys.exit(0)


if __name__ == "__main__":
    main()
