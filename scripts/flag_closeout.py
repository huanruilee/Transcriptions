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
未知欄位、非字串欄位、非可移植 ref、非法 --today 一律 fail-closed（exit 2）。

語意（共識裁決 R1/R4）：
  clear  → reviewNeeded=false, reviewDecision="cleared"
  fixed  → reviewNeeded=false, reviewDecision="fixed"（共識改字已套用）
  keep   → reviewNeeded 維持 true, reviewDecision="keep_pending"
舊 reviewNote 在 clear/fixed 時移入 `reviewNoteHistory`（保留稽核），reviewNote
改寫為新的終態一行。fail-closed：id 不存在、重複且裁決不一致、狀態衝突
（例如 keep 但旗標已 false、既有損毀狀態）→ 不寫任何檔、exit 2。

exit code 契約：0 pass / 1 mismatch（--check 列到不符）/ 2 error（輸入或狀態錯誤）。
冪等：狀態已一致者跳過；該講 0 筆實質變更時不動 lastUpdated（不寫檔）。
--check：只讀，列出 mismatch（exit 1），輸入錯誤 exit 2。
"""
import argparse
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=8))
DECISIONS = ("cleared", "fixed", "keep_pending")
VERDICT_TO_DECISION = {"clear": "cleared", "fixed": "fixed", "keep": "keep_pending"}
ITEM_KEYS = frozenset(("lecture", "id", "verdict", "ref", "why"))
LECTURE_RE = re.compile(r"^[A-Za-z0-9_-]+$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class InputError(ValueError):
    """Verdict / session input or state error (maps to exit 2)."""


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


def write_json_batch(pairs):
    """Two-phase batch write: stage every .tmp first, then os.replace all.

    If staging fails nothing is replaced (temp files removed). If a replace
    fails midway the error names the files already committed.
    """
    staged = []
    try:
        for path, value in pairs:
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(value, fh, ensure_ascii=False, indent=1)
                fh.write("\n")
            staged.append((tmp, path))
    except OSError as exc:
        for tmp, _ in staged:
            try:
                os.remove(tmp)
            except OSError:
                pass
        try:
            os.remove(path + ".tmp")
        except OSError:
            pass
        raise InputError("staging write failed, nothing replaced: %s" % exc)
    committed = []
    for tmp, path in staged:
        try:
            os.replace(tmp, path)
        except OSError as exc:
            raise InputError("replace failed; already committed: %s (%s)" % (committed or "none", exc))
        committed.append(path)
    return committed


def portable_ref_ok(ref):
    """repo-portable identifier: no absolute/home paths, no backslashes, no .gx10/."""
    if not isinstance(ref, str) or not ref.strip():
        return False
    if ref != ref.strip():
        return False
    if ref.startswith(("/", "~")):
        return False
    if "\\" in ref:
        return False
    if any(tok in ref for tok in ("/home/", "/Users/", ".gx10/")):
        return False
    return True


def load_verdicts(path, default_clear=False, default_ref=None):
    try:
        with open(path, encoding="utf-8") as fh:
            raw = fh.read().strip()
    except (OSError, UnicodeDecodeError) as exc:
        raise InputError("cannot read verdict file %s: %s" % (path, exc))
    if not raw:
        raise InputError("verdict file is empty: %s" % path)
    try:
        if raw.lstrip().startswith("["):
            items = json.loads(raw)
            if not isinstance(items, list):
                raise InputError("verdict file top-level JSON must be an array")
        else:
            items = [json.loads(line) for line in raw.splitlines() if line.strip()]
    except json.JSONDecodeError as exc:
        raise InputError("verdict file is not valid JSON/JSONL: %s" % exc)
    if not items:
        raise InputError("verdict file has zero entries: %s" % path)
    fallback_ref = "verdict-file:" + os.path.basename(path)
    if default_ref is not None and not portable_ref_ok(default_ref):
        raise InputError("--ref is not a portable identifier: %r" % default_ref)
    out, seen = [], {}
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            raise InputError("verdict[%d] is not an object" % i)
        unknown = sorted(set(it) - ITEM_KEYS)
        if unknown:
            raise InputError("verdict[%d] unknown field(s): %s" % (i, ", ".join(unknown)))
        if "id" not in it or "lecture" not in it:
            raise InputError("verdict[%d] missing lecture/id" % i)
        if not isinstance(it["id"], str) or not it["id"].strip():
            raise InputError("verdict[%d] id must be a non-empty string" % i)
        raw_lecture = it["lecture"]
        if isinstance(raw_lecture, bool) or not isinstance(raw_lecture, (str, int)):
            raise InputError("verdict[%d] lecture must be a string or integer" % i)
        lecture = str(raw_lecture).strip()
        if not LECTURE_RE.match(lecture):
            raise InputError("verdict[%d] lecture %r has non-whitelisted characters"
                             % (i, raw_lecture))
        lecture = lecture.zfill(2) if lecture.isdigit() else lecture
        if "verdict" in it:
            verdict = it["verdict"]
            if not isinstance(verdict, str) or verdict not in VERDICT_TO_DECISION:
                raise InputError("verdict[%d] %s/%s bad verdict %r"
                                 % (i, lecture, it["id"], verdict))
        elif default_clear:
            verdict = "clear"
        else:
            raise InputError("verdict[%d] %s/%s missing verdict" % (i, lecture, it["id"]))
        ref = it.get("ref") if "ref" in it else (default_ref or fallback_ref)
        if not portable_ref_ok(ref):
            raise InputError("verdict[%d] %s/%s ref is not a portable identifier: %r"
                             % (i, lecture, it["id"], ref))
        why = it.get("why", "")
        if not isinstance(why, str):
            raise InputError("verdict[%d] %s/%s why must be a string" % (i, lecture, it["id"]))
        key = (lecture, it["id"])
        if key in seen and seen[key]["verdict"] != verdict:
            raise InputError("conflicting duplicate verdict for %s/%s" % key)
        if key in seen and seen[key]["ref"] != ref:
            raise InputError("conflicting duplicate ref for %s/%s" % key)
        if key in seen:
            continue
        seen[key] = {"lecture": lecture, "id": it["id"], "verdict": verdict,
                     "ref": ref, "why": why}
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

    if cur_dec is not None:
        if cur_dec not in DECISIONS:
            return False, "corrupt state: unknown reviewDecision=%r" % cur_dec
        if cur_dec == "keep_pending" and not cur_flag:
            return False, "corrupt state: reviewDecision=keep_pending but reviewNeeded=false"
        if cur_dec in ("cleared", "fixed") and cur_flag:
            return False, ("corrupt state: reviewDecision=%s but reviewNeeded=true" % cur_dec)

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
    cur_dec = sentence.get("reviewDecision")
    cur_ref = sentence.get("reviewDecisionRef")
    cur_at = sentence.get("reviewDecidedAt")
    if v["verdict"] == "keep":
        if not flag:
            return "keep verdict but flag=false decision=%r" % cur_dec
        if cur_dec != "keep_pending":
            return "keep verdict not recorded as keep_pending (flag=%s decision=%r)" % (
                flag, cur_dec)
        if cur_ref != v["ref"]:
            return "keep verdict but reviewDecisionRef=%r != %r" % (cur_ref, v["ref"])
        if not isinstance(cur_at, str) or not DATE_RE.match(cur_at):
            return "keep verdict but reviewDecidedAt missing/bad: %r" % (cur_at,)
        return None
    if flag:
        return "%s verdict but reviewNeeded still true" % v["verdict"]
    if cur_dec != dec:
        return "%s verdict but reviewDecision=%r" % (v["verdict"], cur_dec)
    if cur_ref != v["ref"]:
        return "%s verdict but reviewDecisionRef=%r != %r" % (v["verdict"], cur_ref, v["ref"])
    if not isinstance(cur_at, str) or not DATE_RE.match(cur_at):
        return "%s verdict but reviewDecidedAt missing/bad: %r" % (v["verdict"], cur_at)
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
    pending_writes = []
    for lecture in sorted(by_lecture):
        path = session_path(root, course, lecture)
        if not os.path.exists(path):
            report["errors"].append("missing session file: %s" % path)
            continue
        try:
            session = read_json(path)
        except (OSError, ValueError) as exc:
            report["errors"].append("cannot read session file %s: %s" % (path, exc))
            continue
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
        if changed:
            session["lastUpdated"] = now_stamp()
            pending_writes.append((path, session, lecture, changed))
    # fail-closed: any error aborts before writing anything
    if report["errors"]:
        if not check:
            report["aborted"] = True
        return report
    committed = write_json_batch([(path, session) for path, session, _, _ in pending_writes])
    for path, session, lecture, changed in pending_writes:
        report["changed_sentences"] += changed
        report["changed_lectures"].append({"lecture": lecture, "changed": changed})
    report["written_files"] = len(committed)
    return report


def valid_today(text):
    if not DATE_RE.match(text or ""):
        raise argparse.ArgumentTypeError("--today must be YYYY-MM-DD, got %r" % text)
    try:
        datetime.strptime(text, "%Y-%m-%d")
    except ValueError:
        raise argparse.ArgumentTypeError("--today is not a real date: %r" % text)
    return text


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--verdicts", required=True)
    ap.add_argument("--root", default=".")
    ap.add_argument("--course", default="courses/20261129-朝聖正行開示")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--default-clear", action="store_true")
    ap.add_argument("--today", default=None, type=valid_today)
    ap.add_argument("--ref", default=None, help="default reviewDecisionRef for verdicts lacking ref")
    args = ap.parse_args()

    try:
        verdicts = load_verdicts(args.verdicts, default_clear=args.default_clear, default_ref=args.ref)
    except InputError as exc:
        print(json.dumps({"aborted": True, "errors": [str(exc)], "error_count": 1},
                         ensure_ascii=False, indent=1))
        sys.exit(2)

    # pre-validate before touching disk (fail-closed even in apply mode)
    planned = {}
    errors = []
    for lecture in sorted({v["lecture"] for v in verdicts}):
        path = session_path(args.root, args.course, lecture)
        if not os.path.exists(path):
            errors.append("missing session file: %s" % path)
            continue
        try:
            planned[lecture] = {s["id"]: s for s in flatten(read_json(path))}
        except (OSError, ValueError) as exc:
            errors.append("cannot read session file %s: %s" % (path, exc))
    for v in verdicts:
        smap = planned.get(v["lecture"])
        if smap is None:
            continue
        s = smap.get(v["id"])
        if s is None:
            errors.append("id not found: %s/%s" % (v["lecture"], v["id"]))
            continue
        if not args.check:
            probe = json.loads(json.dumps(s))
            _, conflict = apply_verdict(probe, v, now_date(args.today))
            if conflict:
                errors.append("%s/%s: %s" % (v["lecture"], v["id"], conflict))
    if errors:
        print(json.dumps({"aborted": True, "errors": errors[:50], "error_count": len(errors)},
                         ensure_ascii=False, indent=1))
        sys.exit(2)

    try:
        report = run(args.root, args.course, verdicts, check=args.check, today=args.today)
    except (OSError, ValueError) as exc:
        print(json.dumps({"aborted": True, "errors": ["run failed: %s" % exc], "error_count": 1},
                         ensure_ascii=False, indent=1))
        sys.exit(2)
    print(json.dumps(report, ensure_ascii=False, indent=1))
    if report["errors"]:
        sys.exit(2)
    if report["mismatches"]:
        sys.exit(1)
    sys.exit(0)


if __name__ == "__main__":
    main()
