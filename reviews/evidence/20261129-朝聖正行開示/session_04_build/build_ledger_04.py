#!/usr/bin/env python3
"""Build the session_04 correction ledger from reproducible inputs only.

Inputs (read-only; all of them are required — raw ASR plus the audio windows
alone do NOT rebuild this ledger, the private v4 candidate and work-ledger are
inputs too):
  raw_asr/session_04.raw_asr.json        618 raw ASR segments (sha256 in raw_asr/session_04.sha256)
  session_04_build/windows/W01..W55.json 55 faster-whisper large-v3-turbo audio windows
  session_04_build/asr_check_report.json  ASR integrity check
  sessions/session_04.json               published body (candidate-review-required)
  /home/henry/.gx10/projects/chaosheng-20261201-zhengjue/evidence/ledger.json
                                          private v4 work-ledger (71 entries + 7 manual fixes)
  /home/henry/.gx10/projects/chaosheng-20261201-zhengjue/candidate/session_04.json
                                          private v4 candidate body (432 s_NNNN sentences);
                                          before-state for the segmentation-merge mapping

Output (rewritten each run):
  session_04_build/correction_ledger.json

Run:
  /home/henry/projects/transcription-web/venv/bin/python \
    reviews/evidence/20261129-朝聖正行開示/session_04_build/build_ledger_04.py
"""
import difflib
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path

EV = Path(__file__).resolve().parents[1]
REPO = EV.parents[2]
COURSE = REPO / "courses/20261129-朝聖正行開示"
PRIVATE = Path("/home/henry/.gx10/projects/chaosheng-20261201-zhengjue/evidence/ledger.json")
CANDIDATE = Path("/home/henry/.gx10/projects/chaosheng-20261201-zhengjue/candidate/session_04.json")

try:
    sys.path.insert(0, "/home/henry/projects/transcription-web/venv/lib/python3.13/site-packages")
    from opencc import OpenCC
    _cc = OpenCC("s2t")
    _cc_t2s = OpenCC("t2s")
except Exception as exc:  # pragma: no cover
    raise SystemExit(
        "OpenCC (s2t) 無法載入：ledger 的 kind 分類（lexical vs 簡繁／標點）依賴它，"
        "缺少時不可靜默改用原字比較。請改用 /home/henry/projects/transcription-web/venv/bin/python 執行。原始錯誤：%r" % (exc,))

PUNCT = str.maketrans({",": "，", "?": "？", "!": "！", ".": "。", ";": "；", ":": "："})


def bare(t: str) -> str:
    return re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", t)


def norm(t: str) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", t).translate(PUNCT))


def to_trad(t: str) -> str:
    return _cc.convert(t)


def t2s(t: str) -> str:
    return _cc_t2s.convert(t)


def mid(c: dict) -> float:
    return (float(c["start"]) + float(c.get("end", c["start"]))) / 2


def load_windows() -> list[dict]:
    out = []
    for p in sorted((EV / "session_04_build/windows").glob("W*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        win = d.get("_window") or {}
        txt = "".join(s.get("text", "") for s in d.get("segments", []))
        echo = "繁體中文" in txt or "请以繁体" in txt
        clean = txt.replace("請以繁體中文輸出。", "").replace("請以繁體中文輸出", "")
        clean = clean.replace("请以繁体中文输出。", "").replace("请以繁体中文输出", "")
        # policy 說「夾帶提示詞回聲的窗不參與直證」，所以 usable 必須同時排除 echo，
        # 不能只檢查剝除提示詞後的長度。
        usable = len(bare(clean)) >= 12 and not echo
        out.append({
            "id": p.stem,
            "range": [win.get("start"), win.get("end")],
            "why": win.get("why"),
            "text": norm(clean),
            "segments": d.get("segments", []),
            "promptEcho": echo,
            "usable": usable,
            "unusableReason": None if usable else ("提示詞回聲、無實質轉寫" if echo else "輸出過短（剝除提示詞後不足 12 字）"),
        })
    return out


def clause_span(win: dict, target: str, around=None):
    """Absolute [start, end] seconds of the window text that the clause occupies.

    The window text is the concatenation of its ASR segments, so a clause may
    begin mid-segment. We locate every occurrence of ``target`` in the joined
    text, map the first/last character back to the segment that contains it,
    and (when ``around`` is given) return the occurrence overlapping the
    sentence's own time range the most — a clause can repeat inside one window,
    and citing an earlier duplicate as this sentence's evidence would be wrong.
    """
    segs = win.get("segments") or []
    if not target or not segs:
        return None
    base = float(win["range"][0])
    texts = [bare(t2s(x.get("text", ""))) for x in segs]
    bounds, pos = [], 0
    for i, t in enumerate(texts):
        bounds.append((pos, pos + len(t), i))
        pos += len(t)
    full = "".join(texts)
    spans, k = [], full.find(target)
    while k >= 0 and len(spans) < 200:
        j0 = next(i for a, b, i in bounds if a <= k < b or (a == b == k))
        j1 = next(i for a, b, i in bounds if a <= k + len(target) - 1 < b)
        duration = float(win["range"][1]) - base
        clip = lambda t: max(0.0, min(float(t), duration))
        spans.append((round(base + clip(segs[j0]["start"]), 2),
                      round(base + clip(segs[j1]["end"]), 2)))
        k = full.find(target, k + 1)
    if not spans:
        return None
    if around is None:
        best = spans[0]
    else:
        best = max(spans, key=lambda r: max(0.0, min(r[1], around[1]) - max(r[0], around[0])))
    return [round(best[0], 2), round(best[1], 2)]


def window_hay(win: dict):
    """bare(t2s) concatenation of a window's machine segments plus char bounds."""
    segs = win.get("segments") or []
    base = float(win["range"][0])
    texts = [bare(t2s(x.get("text", ""))) for x in segs]
    bounds, pos = [], 0
    for i, t in enumerate(texts):
        bounds.append((pos, pos + len(t), i))
        pos += len(t)
    return "".join(texts), bounds, segs, base


def _seg_index(bounds, pos):
    for a, b, i in bounds:
        if a <= pos < b:
            return i
    return bounds[-1][2] if bounds else None


def best_clause_hit(win: dict, needle: str, min_ratio: float = 0.8):
    """Best local alignment of ``needle`` inside a window's machine output.

    Whole-sentence equality (``clause_span``) is the strict rule for stage
    ``audio-window``. A body clause that differs from the machine output by a
    homophone (淨化/進化, 攝類學/社内学) would fail that test, so the same
    audio support has to be expressible at clause granularity — otherwise the
    ledger falls back to "無音窗直證" for text the audio actually contains.
    """
    hay, bounds, segs, base = window_hay(win)
    if not needle or not hay:
        return None
    L, k = len(needle), 3
    idx = {}
    for i in range(len(hay) - k + 1):
        idx.setdefault(hay[i:i + k], []).append(i)
    best = None
    for j in range(max(1, L - k + 1)):
        for i in idx.get(needle[j:j + k], []):
            for jit in (-2, -1, 0, 1, 2):
                st = i - j + jit
                if st < 0:
                    continue
                seg = hay[st:st + L]
                if not seg:
                    continue
                r = difflib.SequenceMatcher(None, needle, seg, autojunk=False).ratio()
                if best is None or r > best["ratio"]:
                    i0, i1 = _seg_index(bounds, st), _seg_index(bounds, st + L - 1)
                    if i0 is None or i1 is None:
                        continue
                    duration = float(win["range"][1]) - base
                    clip = lambda t: max(0.0, min(float(t), duration))
                    best = {"id": win["id"], "ratio": round(r, 3),
                            "start": round(base + clip(segs[i0]["start"]), 2),
                            "end": round(base + clip(segs[i1]["end"]), 2),
                            "quote": "".join(x.get("text", "") for x in segs[i0:i1 + 1]),
                            "matched": seg}
    return best if best and best["ratio"] >= min_ratio else None


def body_inserts(raw_text: str, body_text: str, min_len: int = 2) -> list[dict]:
    """Body-only content: characters present in 正文 but not in rawText.

    Equal-length replacements are 校字 (homophone/法相), not additions; only
    inserts and replacements that are strictly longer than the raw span count.
    """
    a, b = bare(t2s(raw_text)), bare(t2s(body_text))
    out = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag == "insert" and len(b[j1:j2]) >= min_len:
            out.append({"ins": b[j1:j2], "kind": "insert"})
        elif tag == "replace" and (j2 - j1) - (i2 - i1) >= min_len:
            out.append({"ins": b[j1:j2], "kind": "replace-longer", "raw": a[i1:i2]})
    return out


def build_segmentation_merges(sess: dict, cand: dict) -> dict:
    """Complete 432 -> 426 merge mapping across the two id namespaces.

    The private v4 candidate numbers its sentences contiguously (``s_NNNN``,
    1-432). The repo body keeps the same numbering but names sentences
    ``seg-NNNN``, and the six absorbed numbers are simply absent from the body
    (e.g. ``seg-0012`` does not exist). The session's
    ``qualityReview.consolidatedReview.segmentationMerges`` is a historical log
    that mixes both namespaces, so it cannot be read as a mapping on its own.
    This section states, per merged sentence, which v4 sentence was absorbed
    into which, in what concatenation order, with before/after text, rawText,
    time boundaries and sha256 of both sides, and asserts the invariant.
    """
    def vid(sid: str) -> int:
        return int(sid.split("_")[1]) if sid.startswith("s_") else int(sid.split("-")[1])

    def digest(obj) -> str:
        payload = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()

    v4 = [x for p in cand["paragraphs"] for x in p["sentences"]]
    final = {x["id"]: x for p in sess["paragraphs"] for x in p["sentences"]}
    groups: dict[str, list[dict]] = {}
    for merge in sess["qualityReview"]["consolidatedReview"]["segmentationMerges"]:
        groups.setdefault(merge["into"], []).append(merge)

    records = []
    for into, merges in groups.items():
        target = v4[vid(into) - 1]
        absorbed = [v4[vid(m["absorbed"]) - 1] for m in merges]
        after = final[into]
        order = next((cand_order for cand_order in (absorbed + [target], [target] + absorbed)
                      if bare("".join(x["text"] for x in cand_order)) == bare(after["text"])
                      and "".join(x["rawText"] for x in cand_order) == after["rawText"]), None)
        if order is None:
            raise SystemExit(f"segmentation merge {into}: 串接文字不等於正文，拒絕產生 ledger")
        before = [{"v4Id": x["id"], "text": x["text"], "rawText": x["rawText"],
                   "start": x["start"], "end": x["end"],
                   "reviewNeeded": bool(x.get("reviewNeeded")),
                   "reviewNote": x.get("reviewNote")} for x in order]
        after_rec = {"repoId": after["id"], "text": after["text"], "rawText": after["rawText"],
                     "start": after["start"], "end": after["end"],
                     "reviewNeeded": bool(after.get("reviewNeeded")),
                     "reviewNote": after.get("reviewNote")}
        checks = {
            "textCharactersConcatEqualsFinal": bare("".join(x["text"] for x in order)) == bare(after["text"]),
            "rawTextConcatEqualsFinal": True,
            "startEqualsMinBefore": after["start"] == min(x["start"] for x in order),
            "endEqualsMaxBefore": after["end"] == max(x["end"] for x in order),
            "absorbedReviewFlagsPreserved": all(
                (not x.get("reviewNeeded")) or after.get("reviewNeeded") for x in absorbed),
        }
        records.append({
            "finalId": into,
            "finalIdV4": target["id"],
            "absorbed": [{"recordedAs": m["absorbed"],
                          "v4Id": "s_%04d" % vid(m["absorbed"]),
                          "repoIdWouldBe": "seg-%04d" % vid(m["absorbed"]),
                          "presentInSession": ("seg-%04d" % vid(m["absorbed"])) in final}
                         for m in merges],
            "reason": merges[0]["reason"],
            "order": [x["id"] for x in order],
            "before": before,
            "after": after_rec,
            "textConcatEqualsFinal": "".join(x["text"] for x in order) == after["text"],
            "punctuationDeltaNote": "完整文字差異見 before／after；補標點不冒充逐位元相等，rawText 仍精確串接相等。",
            "checks": checks,
            "sha256": {"before": digest(before), "after": digest(after_rec)},
        })

    absorbed_count = sum(len(r["absorbed"]) for r in records)
    summary = {
        "count": len(records),
        "v4SentenceCount": len(v4),
        "sessionSentenceCount": len(final),
        "absorbedSentenceCount": absorbed_count,
        "sentenceDelta": len(final) - len(v4),
        "namespaceNote": ("v4 候選句 id 為 s_NNNN（連續 1–432）；repo 正文沿用同一編號但命名為 seg-NNNN，"
                          "被併掉的 6 個編號在正文中缺號（例如 seg-0012 不存在）。session 內的 "
                          "segmentationMerges 為歷史紀錄且混用兩種命名，本節才是完整映射。"),
        "allChecksPass": all(all(r["checks"].values()) for r in records),
    }
    if summary["sentenceDelta"] != -absorbed_count or not summary["allChecksPass"]:
        raise SystemExit(f"segmentation merge 對帳失敗：{summary}")
    return {"summary": summary, "merges": records}


def main() -> None:
    sess = json.loads((COURSE / "sessions/session_04.json").read_text(encoding="utf-8"))
    raw = json.loads((EV / "raw_asr/session_04.raw_asr.json").read_text(encoding="utf-8"))["segments"]
    priv = json.loads(PRIVATE.read_text(encoding="utf-8"))
    cand = json.loads(CANDIDATE.read_text(encoding="utf-8"))
    wins = load_windows()
    sents = [s for p in sess["paragraphs"] for s in p["sentences"]]
    seg_merges = build_segmentation_merges(sess, cand)

    # ---- 私帳 entry（時間重疊）→ 句級證據 -------------------------------------
    def priv_entries_for(s):
        hits = []
        for e in priv.get("entries", []):
            if float(e["t_start"]) < s["end"] and float(e["t_end"]) > s["start"]:
                hits.append(e)
        return hits

    corrections = []
    unsupported = []
    for s in sents:
        src = [c for c in raw if s["start"] - 0.01 <= mid(c) < s["end"] - 0.01]
        asr = norm("".join(c.get("text", "") for c in src))
        body = norm(s["text"])
        if asr == body:
            continue
        tgt = bare(t2s(body))
        win = next((w for w in wins
                    if w.get("usable") and w["range"] and w["range"][0] is not None
                    and w["range"][0] - 2 <= s["start"] <= w["range"][1] + 2
                    and any(bare(t2s(cl)) == tgt for cl in re.split(r"[，。！？；、,.!?;]", w["text"]) if bare(cl))), None)
        # 正文有、rawText 無的補文：逐條回音窗對照（同音容差），
        # 讓「音窗其實有這句話、只是機器字不同」與「真的無據」分得開。
        clause_hits, unmatched = [], []
        for it in body_inserts(s["rawText"], s["text"]):
            hit = None
            for w in wins:
                if not w.get("usable") or not w.get("range") or w["range"][0] is None:
                    continue
                if w["range"][1] < s["start"] - 2 or w["range"][0] > s["end"] + 2:
                    continue
                h = best_clause_hit(w, bare(t2s(it["ins"])))
                if h and (hit is None or h["ratio"] > hit["ratio"]):
                    hit = h
            if hit:
                clause_hits.append({"ins": it["ins"], **hit})
            else:
                unmatched.append(it["ins"])
        ops = difflib.SequenceMatcher(None, asr, body).get_opcodes()
        deltas = [f"{asr[i1:i2][:20]}→{body[j1:j2][:20]}" for tag, i1, i2, j1, j2 in ops if tag != "equal"]
        a2, b2 = norm(to_trad(asr)), norm(to_trad(body))
        ops2 = difflib.SequenceMatcher(None, a2, b2).get_opcodes()
        lexical = any(bare(a2[i1:i2]) != bare(b2[j1:j2]) for tag, i1, i2, j1, j2 in ops2 if tag != "equal")
        pe = priv_entries_for(s)
        span = clause_span(win, tgt, around=(s["start"], s["end"])) if win else None
        overlap = bool(span and span[0] < s["end"] and span[1] > s["start"])
        # 時間涵蓋率：本句時間範圍佔「該句讀在音窗內的實際跨度」的比例。
        # 只檢查有無交集會漏掉「句首落在窗內、其餘文字在窗外」的錯位。
        ratio = (round((min(span[1], s["end"]) - max(span[0], s["start"]))
                       / max(span[1] - span[0], 0.01), 2) if overlap else 0.0)
        if win:
            evidence = f"音窗 {win['id']} {win['range'][0]}–{win['range'][1]}s（同一句讀完全相等）"
            stage = "audio-window"
        elif clause_hits and not unmatched:
            evidence = "音窗 " + "；".join(
                f"{h['id']} {h['start']}–{h['end']}s 機器輸出『{h['quote']}』"
                f"（與正文補文相似度 {h['ratio']}；差字為同音／法相校字）" for h in clause_hits)
            stage = "audio-window-clause"
        else:
            evidence = "無音窗直證：依私帳 entry 或法義推定"
            stage = ("work-ledger-cited-window" if any(re.search(r"W\d{2}", str(e.get("evidence") or "")) for e in pe) else
                     "inferred-from-context-or-doctrine")
            if unmatched and not s["reviewNeeded"]:
                unsupported.append({"id": s["id"], "start": round(s["start"], 2),
                                    "end": round(s["end"], 2), "inserts": unmatched})
        corrections.append({
            "id": s["id"],
            "start": round(s["start"], 2),
            "end": round(s["end"], 2),
            "kind": "lexical" if lexical else "script-and-punctuation",
            "deltas": deltas,
            "evidence": evidence,
            "stage": stage,
            "bodyInserts": [{"text": x["ins"], "window": x["id"], "windowStart": x["start"],
                             "windowEnd": x["end"], "ratio": x["ratio"], "windowQuote": x["quote"]}
                            for x in clause_hits],
            "unmatchedBodyInserts": unmatched,
            "citedWindows": sorted({m for e in pe for m in re.findall(r"W\d{2}", str(e.get("evidence") or ""))}
                                   | {x["id"] for x in clause_hits}),
            "reviewNeeded": bool(s["reviewNeeded"]),
            "workLedgerRefs": [{"type": e.get("type"), "evidence": e.get("evidence"), "note": e.get("note"),
                                "t_start": e.get("t_start"), "t_end": e.get("t_end")} for e in pe],
            **({"windowClauseSpan": span, "timeOverlap": overlap,
                "timePrecisionNote": "機器 segment 外框，非子句／逐字精準時碼；abs=round(window.start+clamp(relative,0,duration),2)，僅衍生定位 clipping，不更改原始輸出。",
                "timeCoverageRatio": ratio, "timeFullyCovered": ratio >= 0.9,
                **({} if ratio >= 0.9 else {"timeNote": (
                    f"音窗 {win['id']} 的同一句讀所落機器 segment 粗外框為絕對 {span[0]}–{span[1]} 秒，"
                    f"本句僅 {round(s['start'], 2)}–{round(s['end'], 2)} 秒，時間涵蓋率 {ratio}；"
                    "時間碼沿用候選稿插值近似值，未重對時，不宣稱時間涵蓋完整。")}
                   if span else {"timeNote": "音窗可定位但無法逐段切出同一句讀，未取得絕對時間，不宣稱時間涵蓋。"})}
               if win else {}),
        })

    # ---- 逐段涵蓋檢查（全文比對，不依時間窗對齊） -----------------------------
    # 本講有「幻覺去重」區段（116.52–150.12s 等）以音窗重寫，句子時間碼為替換後區間，
    # 與該句 rawText 的時間跨度不一致；因此涵蓋檢查以全文文字為準，不以時間重疊為準。
    raw_hay = t2s(bare("".join(s["rawText"] for s in sents)))
    body_hay = t2s(bare("".join(s["text"] for s in sents)))
    coverage = []
    for c in raw:
        cb = t2s(bare(c.get("text", "")))
        cs, ce = float(c["start"]), float(c.get("end", c["start"]))
        hosts = [s["id"] for s in sents if s["start"] <= ce and s["end"] >= cs]
        if not cb:
            raw_status = body_status = "punctuation_only"
        else:
            raw_status = "in_rawtext" if cb in raw_hay else "not_in_rawtext"
            body_status = "in_bodytext" if cb in body_hay else "absent_from_bodytext"
        coverage.append({"start": round(cs, 2), "end": round(ce, 2), "text": c.get("text", ""),
                         "rawTextStatus": raw_status, "bodyTextStatus": body_status,
                         "hostsByTime": hosts})
    def tally(key):
        t = {}
        for x in coverage:
            t[x[key]] = t.get(x[key], 0) + 1
        return t
    absent = [x for x in coverage if x["bodyTextStatus"] == "absent_from_bodytext"]
    not_in_raw = [x for x in coverage if x["rawTextStatus"] == "not_in_rawtext"]

    # 出現次數與有序映射：子字串存在性無法區分「重複句被刪掉一次」與「完全保留」，
    # 所以另外計次並要求 raw 段在原順序上可單調對回 rawText。
    occ_counts, zero_occ, cursor, mapped, violations = [], [], 0, 0, []
    for idx, c in enumerate(raw):
        cb = t2s(bare(c.get("text", "")))
        if not cb:
            continue
        n = raw_hay.count(cb)
        occ_counts.append(n)
        if n == 0:
            zero_occ.append({"index": idx, "start": round(float(c["start"]), 2), "text": c.get("text", "")})
            violations.append({"index": idx, "reason": "not_in_rawtext"})
            continue
        pos = raw_hay.find(cb, cursor)
        if pos < 0:
            first = raw_hay.find(cb)
            violations.append({"index": idx, "reason": f"out_of_order（首次出現於 {first}，游標 {cursor}）"})
            continue
        mapped += 1
        cursor = pos + len(cb)
    occurrence_audit = {
        "segmentsCounted": len(occ_counts),
        "minOccurrences": min(occ_counts) if occ_counts else None,
        "maxOccurrences": max(occ_counts) if occ_counts else None,
        "zeroOccurrenceSegments": zero_occ,
        "orderedMapping": {"mapped": mapped, "total": len(occ_counts),
                           "violationCount": len(violations), "violations": violations[:20]},
        "method": ("逐 raw 段以 t2s 裸字串計次並在 rawText 上由前而後 find()："
                   "occurrences=0 代表 rawText 未保留該段原字；out_of_order 代表原字存在但順序不同。"
                   "本節只證明 rawText 的字面涵蓋與次序，不證明正文 text 逐字相同（正文改動見 sentenceCorrections）。"),
    }

    dropped, rewritten = [], []
    for x in absent:
        cb = t2s(bare(x["text"]))
        best, best_host = 0.0, None
        for s in sents:
            if not (s["start"] - 3 <= x["end"] and s["end"] + 3 >= x["start"]):
                continue
            for field in ("text", "rawText"):
                v = t2s(bare(s.get(field) or s["text"]))
                if not (cb and v):
                    continue
                matched = sum(b.size for b in difflib.SequenceMatcher(None, cb, v).get_matching_blocks())
                r = matched / len(cb)
                if r > best:
                    best, best_host = r, s["id"]
        refs = [{"type": e.get("type"), "evidence": e.get("evidence"), "note": e.get("note")}
                for e in priv.get("entries", []) if float(e["t_start"]) < x["end"] and float(e["t_end"]) > x["start"]]
        row = {
            "start": x["start"], "end": x["end"], "text": x["text"],
            "bestRatio": round(best, 3), "bestHost": best_host,
            "workLedgerRefs": refs,
        }
        occurrences = raw_hay.count(cb) if cb else 0
        row["rawTextOccurrences"] = occurrences
        if best >= 0.6:
            row["disposition"] = "rewritten-in-body"
            row["reason"] = ("raw 段文字未逐字出現於正文，但與相鄰句相似度 ≥0.6（同音／法相校字、合句或音窗改寫）；"
                             + (f"原字在 rawText 出現 {occurrences} 次。" if occurrences else
                                "rawText 未包含此段原字（出現 0 次），不得宣稱原字已保留。"))
            rewritten.append(row)
        else:
            row["disposition"] = "dropped-not-in-body"
            row["reason"] = ("raw 段文字與正文無 ≥0.6 相似句（幻覺重複或整段未收）；"
                             + (f"原字在 rawText 出現 {occurrences} 次，未刪除。" if occurrences else
                                "rawText 未包含此段原字（出現 0 次），不得宣稱原字已保留。"))
            dropped.append(row)

    ledger = {
        "sessionId": sess["sessionId"],
        "generatedBy": "session_04_build/build_ledger_04.py",
        "sourceHashes": {
            line.split(maxsplit=1)[1].strip().lstrip("*"): line.split(maxsplit=1)[0]
            for line in (EV / "raw_asr/session_04.sha256").read_text(encoding="utf-8").splitlines()
            if len(line.split(maxsplit=1)) == 2
        },
        "counts": {
            "rawSegments": len(raw),
            "sentences": len(sents),
            "sentenceCorrections": len(corrections),
            "lexicalCorrections": sum(1 for c in corrections if c["kind"] == "lexical"),
            "scriptOrPunctuationOnly": sum(1 for c in corrections if c["kind"] != "lexical"),
            "removedSegments": len(dropped), "rewrittenSegments": len(rewritten),
            "audioWindows": len(wins),
            "usableAudioWindows": sum(1 for w in wins if w["usable"]),
            "audioWindowClauseSentences": sum(1 for c in corrections if c["stage"] == "audio-window-clause"),
            "sentencesWithUnmatchedBodyInserts": len(unsupported),
            "reviewNeeded": sum(1 for s in sents if s["reviewNeeded"]),
            "privateLedgerEntries": len(priv.get("entries", [])),
            "privateManualFixes": len(priv.get("manual_fixes", [])),
            "rules": 0,
        },
        "rulesNote": (f"本講未使用規則表（session_01–03 的 typoCorrections.rules 不適用於本講）；"
                      f"校字依據為 {len(wins)} 個音窗（其中 {sum(1 for c in corrections if c['stage'] == 'audio-window-clause')} 句為句級音窗對照）"
                      f"與私帳 {len(priv.get('entries', []))} 筆 entry＋{len(priv.get('manual_fixes', []))} 筆 manual_fix，故 rules 計 0。"),
        "unsupportedBodyAdditions": unsupported,
        "removedSegments": dropped,
        "rewrittenSegments": rewritten,
        "segmentCoverage": {
            "segments": len(coverage),
            "rawTextStatus": tally("rawTextStatus"),
            "bodyTextStatus": tally("bodyTextStatus"),
            "notInRawText": not_in_raw,
            "absentFromBodyText": len(absent),
            "droppedSegments": dropped,
            "occurrenceAudit": occurrence_audit,
            "rewrittenSegmentsRef": "top-level rewrittenSegments（同一份資料，不在 segmentCoverage 重複內嵌，避免 ledger 體積翻倍）",
            "method": "逐 raw 段以 t2s 裸字串在全文比對：rawTextStatus＝該段文字是否完整出現於全篇 rawText 串接；"
                      "bodyTextStatus＝是否完整出現於全篇正文 text 串接。本講去重區段以音窗重寫，句子時間碼與 rawText 跨度不一致，"
                      "故不以時間重疊判定涵蓋，避免時間錯位造成的假 missing。",
        },
        "segmentationMerges": seg_merges,
        "sourceDivergences": sess["qualityReview"]["consolidatedReview"]["sourceDivergences"],
        "sentenceCorrections": [c for c in corrections if c["kind"] == "lexical"],
        "scriptPunctuationCorrections": [c for c in corrections if c["kind"] != "lexical"],
        "audioWindowCorpus": {
            "count": len(wins),
            "usableCount": sum(1 for w in wins if w["usable"]),
            "outputOverruns": [{"id": w["id"], "relativeStart": x["start"], "relativeEnd": x["end"],
                                "windowDuration": round(w["range"][1] - w["range"][0], 2),
                                "clippedAbsolute": [round(w["range"][0] + max(0, min(x[k], w["range"][1] - w["range"][0])), 2) for k in ("start", "end")]}
                               for w in wins for x in w["segments"]
                               if x["start"] < 0 or x["end"] > w["range"][1] - w["range"][0]],
            "timingPolicy": "原始音窗機器輸出不改；只有衍生定位採 round(window.start+clamp(relative,0,duration),2)。範圍為 segment 外框，非子句精準對時；涵蓋比例是機器粗定位估計，不是音訊覆蓋或人工認證。",
            "unusable": [{"id": w["id"], "range": w["range"], "reason": w["unusableReason"]}
                         for w in wins if not w["usable"]],
            "promptEchoWindows": [w["id"] for w in wins if w["promptEcho"]],
            "policy": (f"音窗為 faster-whisper large-v3-turbo 對 {len(wins)} 個爭議時間窗的重辨識輸出；"
                       "各窗長度不固定（實測 12–110 秒，僅 W01 為 60 秒），逐窗 start／end／duration 見 windows[]。"
                       "stage 分四類，與實作一致：(1) audio-window＝改後整句去標點後與某音窗的同一句讀完全相等；"
                       "(2) audio-window-clause＝無整句相等，但正文相對 rawText 的每一處補文都可在同時間帶音窗找到相似度 ≥0.8 的機器輸出"
                       "（差異為同音／法相校字，逐條見 sentenceCorrections[].bodyInserts）；"
                       "(3) work-ledger-cited-window＝無整句相等、補文亦無音窗對照，但私帳該筆 entry 自述引用某音窗；"
                       "(4) inferred-from-context-or-doctrine＝無音窗、無私帳引用，依上下文或法義推定。"
                       "輸出夾帶提示詞回聲或剝除提示詞後不足 12 字的窗不參與直證。音窗仍屬機器輸出，非人工聽核。"
                       f"本批新增 W49–W54 共 6 窗，專門覆蓋 seg-0019/0020/0022–0026、seg-0101 尾、seg-0110、seg-0208 前半、"
                       f"seg-0253、seg-0382/0383 等「正文有、rawText 無」的補文；"
                       f"重跑後仍無音窗對照且 reviewNeeded=false 的句數為 {len(unsupported)}。"),
            "windows": [{"id": w["id"], "range": w["range"],
                         "duration": round(w["range"][1] - w["range"][0], 2),
                         "usable": w["usable"], "why": w["why"]} for w in wins],
        },
        "workLedger": {
            "path": str(PRIVATE),
            "entries": priv.get("entries", []),
            "manualFixes": priv.get("manual_fixes", []),
            "note": "私帳（v4 工作稿）全文照錄，供審查逐條核對；本 repo 內的 session_04_build 為其可重現對應物。",
        },
        "reviewNeeded": [{"id": s["id"], "start": round(s["start"], 2), "end": round(s["end"], 2),
                          "note": s.get("reviewNote", "")} for s in sents if s["reviewNeeded"]],
    }
    out = EV / "session_04_build/correction_ledger.json"
    out.write_text(json.dumps(ledger, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps(ledger["counts"], ensure_ascii=False))
    print("rawTextStatus", json.dumps(tally("rawTextStatus"), ensure_ascii=False), "bodyTextStatus", json.dumps(tally("bodyTextStatus"), ensure_ascii=False))
    print("wrote", out)


if __name__ == "__main__":
    main()
