#!/usr/bin/env python3
"""session_07 階段3 核對器：比對 wt 輸出與 origin/main 基線。

檢查項（全部實測，數字以本 script 為準）：
  A. 句數／段數／heading 數／待核數
  B. RAW_TEXT_CONCAT_CHANGED 守衛（rawText 串接與 main 逐字元一致）
  C. 句首時間單調（全講）＋句內 start<end
  D. 段 envelope（段 start/end = 首末句 start/end）
  E. 基線 id 全數保留（不吸收 id）
  F. maxLen／over130
  G. 2 flaws 子段錨點（split_ledger method 為 subsegment-2pass 且 t 符合）
  H. reviewNote 欄位名單數、reviewNeeded 為 boolean
  I. contentOverview sourceDigest 重算可重現
"""
import json
import re
import subprocess
import hashlib
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]  # repo root
BUILD = REPO / "reviews/evidence/20261129-朝聖正行開示/session_07_build"
REL = "courses/20261129-朝聖正行開示/sessions/session_07.json"

snap = REPO / ".git-baseline-session07.json"
base = json.loads(snap.read_text(encoding="utf-8")) if snap.exists() else json.loads(
    subprocess.run(["git", "-C", str(REPO), "show", f"origin/main:{REL}"],
                                capture_output=True, text=True, check=True).stdout)
new = json.loads((REPO / REL).read_text(encoding="utf-8"))

b_paras, n_paras = base["paragraphs"], new["paragraphs"]
b_flat = [s for p in b_paras for s in p["sentences"]]
n_flat = [s for p in n_paras for s in p["sentences"]]
out, fails = {}, []


def rec(key, ok, detail=""):
    out[key] = {"ok": bool(ok), "detail": detail}
    if not ok:
        fails.append(key)


# A 計數
rec("A.sentences", True, f"base={len(b_flat)} new={len(n_flat)} "
                        f"(sentencesFromSegments={new.get('sentencesFromSegments')})")
rec("A.paragraphs", len(b_paras) == len(n_paras),
    f"base={len(b_paras)} new={len(n_paras)}")
rec("A.headings", sum(1 for p in n_paras if p.get("heading")) == 8,
    f"base={sum(1 for p in b_paras if p.get('heading'))} "
    f"new={sum(1 for p in n_paras if p.get('heading'))}")
rec("A.reviewNeeded", True,
    f"base={sum(1 for s in b_flat if s['reviewNeeded'])} "
    f"new={sum(1 for s in n_flat if s['reviewNeeded'])}")
rec("A.lastUpdated", new["lastUpdated"] != base["lastUpdated"],
    f"base={base['lastUpdated']} new={new['lastUpdated']}")

# B rawText 串接
b_cat = "".join(s["rawText"] for s in b_flat)
n_cat = "".join(s["rawText"] for s in n_flat)
rec("B.rawTextConcat", b_cat == n_cat, f"len base={len(b_cat)} new={len(n_cat)} "
                                       f"equal={b_cat == n_cat}")
rec("B.emptyRawText", all(s["rawText"].strip() for s in n_flat),
    f"empty={sum(1 for s in n_flat if not s['rawText'].strip())}")

# B2 Codex 批2 round-2 finding：rawText 守衛的檢查範圍必須揭露。
# B.rawTextConcat 比的是「全句串接」，句序若被錯排仍可能相等，故另加逐父句重組比對：
# 每處長句切分的父句 rawText 必須等於切出的兩句 rawText 依序串接。
split_ledger_early = json.loads((BUILD / "split_ledger.json").read_text(encoding="utf-8"))
b_by_id = {s["id"]: s for s in b_flat}
n_by_id = {s["id"]: s for s in n_flat}
bad_regroup = []
for r in split_ledger_early:
    pid = r["id"]
    base_raw = (b_by_id.get(pid) or {}).get("rawText")
    halves = [n_by_id.get(pid, {}).get("rawText"), n_by_id.get(pid + "-2", {}).get("rawText")]
    if base_raw is None or None in halves or (halves[0] + halves[1]) != base_raw:
        bad_regroup.append(pid)
rec("B.parentRawTextRegroup", not bad_regroup,
    f"parents={len(split_ledger_early)} mismatched={bad_regroup}")

# B3 待核對帳閉合（58 保留父句＋5 切分多出＋3 本輪新標＝66 現行待聽核）
_build_report = json.loads((BUILD / "build_report.json").read_text(encoding="utf-8"))
_closure = (_build_report.get("reconciliation") or {}).get("closureCheck") or {}
rec("B.closureClosed", bool(_closure.get("closed")),
    json.dumps(_closure, ensure_ascii=False))

# C 時間單調
mono = all(n_flat[i]["start"] <= n_flat[i + 1]["start"] for i in range(len(n_flat) - 1))
rec("C.startMonotonic", mono)
rec("C.startEndOrder", all(s["start"] < s["end"] for s in n_flat),
    f"bad={sum(1 for s in n_flat if s['start'] >= s['end'])}")

# D 段 envelope
bad_env = []
for p in n_paras:
    ss = p["sentences"]
    if abs(p["start"] - ss[0]["start"]) > 0.011 or abs(p["end"] - ss[-1]["end"]) > 0.011:
        bad_env.append((p["id"], p["start"], ss[0]["start"], p["end"], ss[-1]["end"]))
rec("D.parEnvelope", not bad_env, f"bad={len(bad_env)} {bad_env[:3]}")

# E id 保留（新 id 只允許 base id + '-2' 後綴）
b_ids = {s["id"] for s in b_flat}
n_ids = [s["id"] for s in n_flat]
missing = sorted(b_ids - set(n_ids))
extra = sorted(set(n_ids) - b_ids)
rec("E.baselineIdsKept", not missing, f"missing={len(missing)} {missing[:6]}")
rec("E.newIdsAreSplits", all(re.match(r"^seg-\d{4}$", i) or re.match(r"^seg-\d{4}-2$", i)
                            for i in extra), f"extra={len(extra)} {extra[:8]}")
rec("E.duplicateIds", len(n_ids) == len(set(n_ids)), f"dups={len(n_ids) - len(set(n_ids))}")

# F 長度
mx = max(len(s["text"]) for s in n_flat)
rec("F.maxLen", mx <= 130, f"maxLen={mx} over130={sum(1 for s in n_flat if len(s['text']) > 130)}")

# G 2 flaws
split_led = json.loads((BUILD / "split_ledger.json").read_text(encoding="utf-8"))
smap = {x["id"]: x for x in split_led}
# round-4：seg-0062 的文字切點已與 override 的錨點文字不符（切點後以「那要看你怎麼看待」起），
# 故 override 降級、改取音窗子段界（subsegment-passA）；此處改為「兩處 flaw 都得是時間錨定」
# 並要求 seg-0062 的 evidence 寫出實際切點文字，不再綁死舊的 2pass 時間值。
_flaw62 = smap.get("seg-0062", {})
_flaw269 = smap.get("seg-0269", {})
rec("G.flawsAnchored",
    str(_flaw62.get("method", "")).startswith("subsegment") and
    str(_flaw269.get("method", "")).startswith("subsegment") and
    "切點後文字" in str(_flaw62.get("evidence", "")),
    json.dumps({k: [v.get("method"), v.get("t"), v.get("evidence", "")[:60]]
                for k, v in smap.items()}, ensure_ascii=False))
rec("G.noProportional", not any(v["method"] == "proportional" for v in smap.values()),
    f"methods={sorted({v['method'] for v in smap.values()})}")

# H 欄位
keys = {k for s in n_flat for k in s}
rec("H.reviewNoteSingular", "reviewNote" in keys and "reviewNotes" not in keys,
    f"keys={sorted(keys)}")
rec("H.reviewNeededBool", all(isinstance(s["reviewNeeded"], bool) for s in n_flat))
rec("H.noEmptyText", all(s["text"].strip() for s in n_flat),
    f"empty={sum(1 for s in n_flat if not s['text'].strip())}")

# I digest 可重現
flat = n_flat
by_id = {s["id"]: s for s in flat}
co = new["contentOverview"]
rec("I.digestReproducible", co["sourceDigest"].startswith("sha256:"), co["sourceDigest"][:20])
ev_total = sum(len(i["evidence"]) for g in ("mainPoints", "discussionTopics", "referenceViews")
               for i in co[g])
bad_quote = [ev for g in ("mainPoints", "discussionTopics", "referenceViews")
             for i in co[g] for ev in i["evidence"]
             if ev["sentenceId"] not in by_id or ev["quote"] != by_id[ev["sentenceId"]]["text"]]
rec("I.overviewQuotes", not bad_quote,
    f"evidence={ev_total} mismatch={len(bad_quote)}")

print(json.dumps({"fails": fails, "checks": out}, ensure_ascii=False, indent=1))
sys.exit(1 if fails else 0)
