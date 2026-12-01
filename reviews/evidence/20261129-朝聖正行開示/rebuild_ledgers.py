#!/usr/bin/env python3
"""Rebuild evidence ledgers and PENDING_REVIEW sections for the 朝聖 sessions.

Every published change must be traceable to raw/cleaned ASR or to a named
large-v3 audio window. This script is the single generator for both the ledger
JSON and the session's PENDING_REVIEW block, so the staged files are exactly
what the script prints (no hand edits that a rerun would overwrite).

Inputs  (read-only): raw_asr/session_NN.{raw_asr,cleaned_asr}.json, .sha256
                     session_NN_build/<windows>.json
                     courses/20261129-朝聖正行開示/sessions/session_NN.json
Outputs (rewritten): session_NN_build/correction_ledger.json
                     courses/20261129-朝聖正行開示/PENDING_REVIEW.md (own block)

Run: /home/henry/projects/transcription-web/venv/bin/python \
       reviews/evidence/20261129-朝聖正行開示/rebuild_ledgers.py [02|03|all]
"""
import difflib
import json
import math
import re
import sys
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
COURSE = REPO / "courses/20261129-朝聖正行開示"
EV = Path(__file__).resolve().parent

# Split-aware alignment lives in scripts/ so it is shared and unit-tested; a
# sentence split into several body sentences must not be counted as N edits.
sys.path.insert(0, str(REPO / "scripts"))
from ledger_alignment import (  # noqa: E402
    SPLIT_KIND,
    LedgerAlignmentError,
    analyse_unit,
    boundary_records,
    group_units,
)

PUNCT = str.maketrans({",": "，", "?": "？", "!": "！", ".": "。", ";": "；", ":": "："})

try:  # OpenCC lives in the transcription-web venv
    sys.path.insert(0, "/home/henry/projects/transcription-web/venv/lib/python3.13/site-packages")
    from opencc import OpenCC
    _cc = OpenCC("s2t")
except Exception as exc:  # pragma: no cover
    raise SystemExit(
        "OpenCC (s2t) 無法載入：ledger 的 kind 分類（lexical vs 簡繁／標點）依賴它，"
        "缺少時不可靜默改用原字比較，否則計數不可重現。請改用 "
        "/home/henry/projects/transcription-web/venv/bin/python 執行本腳本。原始錯誤：%r" % (exc,))

CONFIG = {
    "02": {
        "title": "2026.11.30 初轉法輪塔",
        "provenance": "",
        "windows_glob": "fullv3_windows_*.json",
        "window_batches": "fullv3_windows_a.json 15、_b.json 5、_c.json 10",
        "source_divergences": [{
            "start": 1199.44, "end": 1200.44,
            "asr": "如果連這件事情放在心上。",
            "body": "如果連這件事情都沒有放在心上",
            "note": "ASR 肯定句被併入後文否定句；seg-0139 起點已依 v02 調為 1198.7s，"
                    "此段仍獨立記錄為未收入，肯否差異待人工聽核。",
        }],
        "extra_b": "",
        "overrides": {
            "B": "cleaned ASR 有而正文未收的段落共 7 段，逐段列於 ledger `removedSegments`，處置分兩種：`merged-into-adjacent-sentence`（正文句子確實含該段文字）與 `dropped-not-in-body`（整句未收入正文）。判定用「段中點是否落在正文句子區間」，不是整段時間是否被覆蓋。1195.12s／1199.44s 兩段為 dropped-not-in-body：其字面為「如果連這件事情放在心上」，正文保留的是後文否定句「都沒有放在心上」，兩者肯定／否定不同，屬來源差異，未經人工聽核。另：保留句 seg-0139 的起點已依音窗 v02 由 1200.44s 調為 1198.7s（推定，非人工聽核）；判定分兩類：`removedSegments` 只收「段中點未被任何正文句子涵蓋」的段落（以段中點判定，故 1195.12–1199.44s 這類與句子時間重疊的段仍可能入列）；「時間已被句子吸收、但字面未收入正文」者記於 `sourceDivergences`。1199.44–1200.44s 屬後者，因此不列 removedSegments。尾段救援窗 3720.5–4026.0s 的輸出見 `rescue_window_3720_4026.json`（removed 14／inserted 41）。",
            "D": "規則表 104 條（取自同課程第一講 raw ASR 與定稿 diff；第一講原始檔已在本 repo `reviews/evidence/20261129-朝聖正行開示/raw_asr/session_01.raw_asr.json`，非本批新增；本批未重新核驗第一講的逐字命中次數），另以 full large-v3 複辨 30 個音窗；已撤回 2 條：或因來源分歧／無音窗直證而還原為 ASR 原話並標待核，或改採有音窗佐證的字面但仍保留 reviewNeeded；逐條理由見 ledger `withdrawnRules`。ledger 內每處修改標 `stage`：`audio-window` 僅用於「改後整句與某音窗同一句讀完全相等」者，其餘為 `inferred-from-context-or-doctrine`；其中語意仍有疑者同步標 `reviewNeeded`；例行同音誤聽的正字（如「釋迦摩尼→牟尼」）不標待核。",
            "E": "本講為待閱校版：未經人工逐句聽核，`humanListened` 為 null，讀者須以音檔為準。音檔由 GX10 自托管串流（`/var/www/remote-audio/20261129-chaosheng-zhengxing/session_02.mp3`），不進 Git。",
        },
        "d_tail": "：或因來源分歧／無音窗直證而還原為 ASR 原話並標待核，或改採有音窗佐證的字面但仍保留 reviewNeeded；逐條理由見 ledger `withdrawnRules`。",
        "d_end": "例行同音誤聽的正字（如「釋迦摩尼→牟尼」）不標待核。",
    },
    "03": {
        "title": "2026.11.30 第一次問答",
        "provenance": (
            "32 個音窗皆由公布音檔直接裁切重跑（同一檔、同一窗區間可重現），"
            "輸入檔 sha256 記於 `qa_fullv3_windows*.json` 的 `srcSha256`，與 `grounding.json` 的音檔 sha256 相同，"
            "故本講音窗證據的來源連結可核；音窗本身仍是機器輸出，非人工聽核。"
        ),
        "windows_glob": "qa_fullv3_windows*.json",
        "window_batches": "qa_fullv3_windows.json 22、qa_fullv3_windows_b.json 10",
        "source_divergences": [
            {"start": 1955.10, "end": 1982.10, "audioWindow": "s03_k",
             "asr": "我觉得跟死亡无常相比 我们真的认同 辖满一大难得吗（1971.24s 起又重複「跟死亡无常相比 我们真的认同」）",
             "body": "我覺得跟死亡無常相比，我們真的認同暇身能夠創造極大的利益",
             "note": "音窗 1955.10–1971.24s 有一組比較句與「轄滿一大難得嗎」問句，1971.24–1982.10s 重複比較句；正文只保留一組比較句，未收問句與重複段，已標 reviewNeeded"},
            {"start": 3112.74, "end": 3123.80, "audioWindow": "s03_u",
             "asr": "这个就叫名言有 圣义无 为什么叫圣义无 如果我们要在镜上寻找 找不到 找不到",
             "body": None,
             "note": "「名言有，聖義無」整段正文未收，已標 reviewNeeded；終點 3123.8s 涵蓋第二個「找不到」"},
            {"start": 3123.80, "end": 3130.26, "audioWindow": "s03_u",
             "asr": "所以他讲的时候 我心里面就有这个感觉冒出来", "body": "感覺冒出來",
             "note": "正文只保留「感覺冒出來」，前段未收入，已標 reviewNeeded"},
            {"start": 3183.54, "end": 3193.36, "audioWindow": "s03_v",
             "asr": "所以要怎么运用", "body": "要怎麼運用",
             "note": "音窗多「所以」二字，正文與 raw ASR 均無；未代補，已標 reviewNeeded"},
            {"start": 3774.64, "end": 3779.396, "audioWindow": None,
             "asr": "（無 ASR 段；本機重轉作「好，那就這樣」）", "body": None,
             "note": "全檔尾端 3774.64–3779.396s（4.76s）無 ASR 段；silencedetect 於其中 3777.94–3779.40s（約 1.46s）判為非靜音，本機重轉作「好，那就這樣」，是否為另一段發言未定，未代補，標待人工聽核"},
            {"start": 1270.86, "end": 1272.58, "audioWindow": "s03_f",
             "asr": "其實這個部分", "body": "其實這才算是",
             "note": "音窗作「其實這個部分」，正文與 raw ASR 作「其實這才算是」，判斷語意不同；未代改，已標 reviewNeeded"},
        ],
        "extra_b": (
            "本講 cleaned ASR 415 段對應正文 321 句（少 94 段）：2 段短促應答併入同句、28 段逗號接續合併、64 段中途斷開合併（接縫處逗號還原），"
            "2 段短促應答（2372.01–2373.96s「好，」、2377.35–2380.60s「嗯？」）併入同句，"
            "故 `removedSegments` 為 0；逐段字面涵蓋檢查見 ledger `segmentCoverage`：415 段 cleaned 文字以「去標點、簡繁歸一（t2s）」比對候選句 rawText，415 段全部逐字出現（in_rawtext 415／variant 0／missing 0），無漏字。另有六處來源與正文差異，記於 `sourceDivergences`："
            "①`s03_k` 1955.10–1982.10s 一組比較句、「辖满一大难得吗」一問，及 1971.24s 起重複的比較句（正文只保留一組比較句）；②`s03_u` 3112.74–3123.80s「這個就叫名言有，"
            "聖義無…」整段（含第二個「找不到」）；③`s03_u` 3123.80–3130.26s「所以他讲的时候／我心里面就有"
            "这个感觉冒出来」前段；④`s03_v` 3183.54–3193.36s「所以要怎么运用」比正文多「所以」二字；⑤全檔尾端 3774.64–3779.396s（4.76s）無 ASR 段（其中 1.46s 判為非靜音），重轉作「好，那就這樣」，內容未定；⑥`s03_f` 1270.86–1272.58s「其實這個部分」與正文「其實這才算是」語意不同。六處皆已標 `reviewNeeded`（⑤ 記於 seg-0415），未自行補寫。"
            "cleaning report 只記錄 3 處 chunk 邊界起點微調（clampedStarts），無救援窗。"
        ),
    },
}


from opencc import OpenCC as _OpenCC
_cc_t2s = _OpenCC("t2s")


def _t2s(x: str) -> str:
    return _cc_t2s.convert(x)


def bare(t: str) -> str:
    return re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", t)


def to_trad(t: str) -> str:
    return _cc.convert(t)


def norm(t: str) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", t).translate(PUNCT))


def mid(c: dict) -> float:
    return (float(c["start"]) + float(c.get("end", c["start"]))) / 2


def segs(path: Path) -> list[dict]:
    d = json.loads(path.read_text())
    return d.get("segments") or d


def load_windows(sid: str) -> list[dict]:
    cfg = CONFIG[sid]
    out = []
    for p in sorted((EV / f"session_{sid}_build").glob(cfg["windows_glob"])):
        d = json.loads(p.read_text())
        for w in d.get("results") or d.get("windows") or []:
            seg_list = w.get("segments") or []
            txt = "".join(s.get("text", "") if isinstance(s, dict) else str(s) for s in seg_list)
            rng = w.get("window") or [w.get("start"), w.get("end")]
            raw = "".join(s.get("text", "") if isinstance(s, dict) else str(s) for s in seg_list)
            raw_clean = raw.replace("請以繁體中文輸出。", "").replace("請以繁體中文輸出", "")
            echo = "請以繁體中文輸出" in raw or "繁體中文" in raw
            usable = bool(norm(raw_clean)) and len(norm(raw_clean)) >= 12
            out.append({"id": w.get("id", p.stem), "range": rng, "text": norm(raw_clean),
                        "promptEcho": echo, "usable": usable,
                        "unusableReason": (None if usable else
                                           ("提示詞回聲、無實質轉寫" if echo else "輸出過短（剝除提示詞後不足 12 字）"))})
    return out


def LEDGER_PATH(sid: str):
    return EV / f"session_{sid}_build/correction_ledger.json"


def _host(sents: list[dict], sid: str) -> dict:
    """Body sentence by id; a split unit has none, so callers must not rely on it."""
    hit = next((s for s in sents if s["id"] == sid), None)
    if hit is None:
        raise LedgerAlignmentError(f"對齊單元 {sid} 在正文找不到對應句子，且沒有子句可承接")
    return hit


def original_boundary(record, parent):
    """Require original evidence, never synthesize it from current fragments."""
    if (not isinstance(record, dict) or not isinstance(parent, str) or not parent.strip()
            or record.get("parentId") != parent
            or not isinstance(record.get("text"), str) or not record["text"].strip()
            or any(type(record.get(k)) not in (int, float) or not math.isfinite(record[k])
                   for k in ("start", "end"))
            or not 0 <= record["start"] < record["end"]):
        raise LedgerAlignmentError(f"父句 {parent!r} 缺完整原始 boundary（parentId/text/start/end）")
    return record


def needs_review(s):
    for key in ("reviewNeeded", "reviewRequired"):
        if key in s and type(s[key]) is not bool:
            raise LedgerAlignmentError(f"{key} must be boolean: {s.get('id')}")
    return s.get("reviewNeeded", False) or s.get("reviewRequired", False)


def unit_corrections(units, sents, clean, wins, boundaries, *, norm, bare, to_trad):
    """Ledger records for a list of alignment units.

    Kept as a function so the split path (parent removed from the body, children
    carrying the text) can be exercised without the whole course on disk.
    """
    corrections = []
    flags = {s["id"]: needs_review(s) for s in sents}
    split_boundaries = []
    # 以「對齊單元」而非逐句比對：splitOf 的子句共用同一 ASR 段，
    # 子句只記 split-boundary，不計入改字數（見 scripts/ledger_alignment.py）。
    for u in units:
        src = [c for c in clean if u["start"] - 0.01 <= mid(c) < u["end"] - 0.01]
        asr = norm("".join(c.get("text", "") for c in src))
        rec = analyse_unit(u, asr, norm=norm, bare=bare, to_trad=to_trad)
        # 父句出處與是否需要改字無關：先寫 splitBoundaries，否則未改字的切分
        # 在重建後會失去父句原文與時間，下一次重建就無從比對。
        if u["children"]:
            prev = original_boundary(boundaries.get(u["id"]), u["id"])
            split_boundaries.append({
                "parentId": u["id"],
                # Preserve original text and exact timing, even after child edits.
                "text": prev["text"],
                "start": prev["start"],
                "end": prev["end"],
                "children": [c["id"] for c in u["children"]],
                "source": "preserved-from-previous-ledger",
            })
        if rec is None:
            # 單元本身不需要改字，但切分的子句仍要留下出處記錄，
            # 否則「已切分但未改字」在 ledger 裡完全看不到。
            corrections.extend(dict(r, reviewNeeded=flags[r["id"]]) for r in boundary_records(u))
            continue
        body = norm(u["text"])
        # 音窗直證：改後整句須與某音窗「同一句讀」完全相等；時間重疊或字面巧合都不算。
        tgt = bare(body)
        win = next((w for w in wins
                    if w.get("usable", True) and w["range"] and w["range"][0] is not None
                    and w["range"][0] - 2 <= u["start"] <= w["range"][1] + 2
                    and any(bare(cl) == tgt for cl in re.split(r"[，。！？；、,.!?;]", w["text"]) if cl)), None)
        # 切分單元沒有對應的正文句子（父句已移除），待核狀態取自子句。
        if u["children"]:
            review_needed = any(flags[c["id"]] for c in u["children"])
        else:
            review_needed = flags[u["id"]]
        corrections.append({
            "id": u["id"],
            "start": round(u["start"], 2),
            "kind": rec["kind"],
            # 基準要寫進 ledger：ASR 基準與「切分後再校字」是不同出處，不能混。
            "basis": rec.get("basis", "asr"),
            "deltas": rec["deltas"],
            "evidence": (f"large-v3 音窗 {win['id']} {win['range'][0]}–{win['range'][1]}s"
                         if win else "無音窗直證：依規則表或法義推定"),
            "stage": "audio-window" if win else "inferred-from-context-or-doctrine",
            "reviewNeeded": review_needed,
            "countsAsCorrection": True,
            "splitChildren": [c["id"] for c in u["children"]],
            **({"boundaryEdit": rec["boundaryEdit"]} if rec.get("boundaryEdit") else {}),
        })
        for child in rec["children"]:
            cs = _host(sents, child["id"])
            corrections.append({
                "id": child["id"],
                "start": round(float(cs["start"]), 2),
                "kind": SPLIT_KIND,
                "deltas": [],
                "evidence": f"切分邊界：與父句 {child['parentId']} 共用同一 ASR 段，差異屬切分而非改字",
                "stage": "split-boundary",
                "reviewNeeded": flags[cs["id"]],
                "countsAsCorrection": False,
                "parentId": child["parentId"],
            })
    return corrections, split_boundaries


def build(sid: str) -> dict:
    cfg = CONFIG[sid]
    sess = json.loads((COURSE / f"sessions/session_{sid}.json").read_text())
    sents = [s for p in sess["paragraphs"] for s in p["sentences"]]
    clean = segs(EV / f"raw_asr/session_{sid}.cleaned_asr.json")
    wins = load_windows(sid)

    # 切分後父句已自正文移除，其原文與時間範圍只存在於既有 ledger 的
    # splitBoundaries；重跑時必須沿用，否則出處會被自己的重建洗掉。
    # 既有 ledger 讀不到就停手：切分後父句原文只存在 ledger 裡，若默默當成空檔，
    # 重建會用子句重算並覆蓋掉唯一出處。
    prev_ledger = {}
    if LEDGER_PATH(sid).exists():
        try:
            prev_ledger = json.loads(LEDGER_PATH(sid).read_text())
        except (OSError, ValueError) as exc:
            raise SystemExit(
                f"既有 ledger 無法讀取或解析（{LEDGER_PATH(sid)}）：{exc}；"
                "請先修好或移走該檔再重建，避免覆蓋唯一出處"
            )
    if not isinstance(prev_ledger, dict):
        raise LedgerAlignmentError("既有 ledger 必須是 object，不能解析原始 boundary")
    records = prev_ledger.get("splitBoundaries", [])
    if not isinstance(records, list):
        raise LedgerAlignmentError("splitBoundaries 必須是 boundary array")
    boundaries = {}
    for b in records:
        parent = b.get("parentId") if isinstance(b, dict) else None
        original_boundary(b, parent)
        if parent in boundaries:
            raise LedgerAlignmentError(f"重複的原始 boundary：{parent}")
        boundaries[parent] = b
    for s in sents:
        if s.get("splitOf"):
            original_boundary(boundaries.get(str(s["splitOf"])), str(s["splitOf"]))

    corrections, split_boundaries = unit_corrections(
        group_units(sents, boundaries=boundaries),
        sents, clean, wins, boundaries,
        norm=norm, bare=bare, to_trad=to_trad,
    )

    removed = []
    for i, c in enumerate(clean):
        if any(s["start"] <= mid(c) < s["end"] for s in sents):
            continue
        st = float(c["start"])
        nxt = clean[i + 1] if i + 1 < len(clean) else None
        win = next((w for w in wins if w.get("usable", True) and w["range"] and w["range"][0] is not None
                    and w["range"][0] - 1 <= st <= w["range"][1] + 1), None)
        removed.append({
            "start": round(st, 2),
            "end": round(float(c.get("end", st)), 2),
            "text": norm(c.get("text", "")),
            "disposition": "dropped-not-in-body",
            "reason": ("與相鄰段同文（chunk 重疊回聲），該字面未收入正文"
                       if (nxt and norm(nxt.get("text", "")) == norm(c.get("text", "")))
                       else "cleaned ASR 有此段，正文未收（短促應答或無實質內容），屬整句刪除"),
            "evidence": (f"音窗 {win['id']} {win['range'][0]}–{win['range'][1]}s" if win else "無音窗"),
        })

    rules = sess["qualityReview"]["typoCorrections"]
    coverage = []
    for c in clean:
        cb = _t2s(bare(c["text"]))
        cs, ce = float(c["start"]), float(c.get("end", c["start"]))
        hosts = [s for s in sents if s["start"] <= ce and s["end"] >= cs]
        hay_raw = _t2s("".join(bare(s.get("rawText") or s["text"]) for s in hosts))
        hay_txt = _t2s("".join(bare(s["text"]) for s in hosts))
        best, best_id, best_field = 0.0, None, None
        for s in hosts:
            for field in ("rawText", "text"):
                v = _t2s(bare(s.get(field) or s["text"]))
                r = difflib.SequenceMatcher(None, cb, v).ratio() if cb and v else 0.0
                if r > best:
                    best, best_id, best_field = r, s["id"], field
        if cb and cb in hay_raw:
            status = "in_rawtext"
        elif cb and cb in hay_txt:
            status = "in_bodytext"
        elif best >= 0.6:
            status = "variant"
        else:
            status = "missing"
        coverage.append({
            "start": round(cs, 2),
            "end": round(ce, 2),
            "text": c.get("text", ""),
            "status": status,
            "hosts": [s["id"] for s in hosts],
            "bestRatio": round(best, 3),
            "bestHost": best_id,
            "bestField": best_field,
        })
    by_status = {}
    for x in coverage:
        by_status[x["status"]] = by_status.get(x["status"], 0) + 1
    uncovered = [x for x in coverage if x["status"] not in ("in_rawtext", "in_bodytext")]
    coverageSummary = {
        "segments": len(coverage),
        "byStatus": by_status,
        "notVerbatim": uncovered,
        "method": "每段以時間重疊取候選句，比對裸字串：in_rawtext＝原文完整出現於候選句 rawText；"
                  "in_bodytext＝完整出現於正文；variant＝有改字但相似度 ≥0.6（逐筆列出）；missing＝其餘",
    }

    ledger = {
        "sessionId": sess["sessionId"],
        "generatedBy": "rebuild_ledgers.py",
        "sourceHashes": {
            line.split(maxsplit=1)[1].strip().lstrip("*"): line.split(maxsplit=1)[0]
            for line in (EV / f"raw_asr/session_{sid}.sha256").read_text().splitlines()
            if len(line.split(maxsplit=1)) == 2
        } if (EV / f"raw_asr/session_{sid}.sha256").exists() else {},
        "counts": {
            "rawSegments": len(segs(EV / f"raw_asr/session_{sid}.raw_asr.json")),
            "cleanedSegments": len(clean),
            "sentences": len(sents),
            "sentenceCorrections": sum(1 for c in corrections if c.get("countsAsCorrection", True)),
            "lexicalCorrections": sum(1 for c in corrections if c.get("countsAsCorrection", True) and c["kind"] == "lexical"),
            "scriptOrPunctuationOnly": sum(1 for c in corrections if c.get("countsAsCorrection", True) and c["kind"] != "lexical"),
            "splitBoundaryRecords": sum(1 for c in corrections if not c.get("countsAsCorrection", True)),
            "removedSegments": len(removed),
            "rules": len(rules["rules"]),
            "audioWindows": len(wins),
            "reviewNeeded": sum(needs_review(s) for s in sents),
        },
        "removedSegments": removed,
        "splitBoundaries": split_boundaries,
        "segmentCoverage": coverageSummary,
        "sourceDivergences": cfg["source_divergences"],
        "sentenceCorrections": [c for c in corrections if c.get("countsAsCorrection", True) and c["kind"] == "lexical"],
        "scriptPunctuationCorrections": [c for c in corrections if c.get("countsAsCorrection", True) and c["kind"] != "lexical"],
        "splitBoundaryCorrections": [c for c in corrections if not c.get("countsAsCorrection", True)],
        "audioWindowCorpus": {
            "count": len(wins),
            "usableCount": sum(1 for w in wins if w.get("usable", True)),
            "unusable": [{"id": w["id"], "range": w["range"], "reason": w.get("unusableReason")}
                         for w in wins if not w.get("usable", True)],
            "promptEchoWindows": [w["id"] for w in wins if w.get("promptEcho")],
            "policy": "large-v3 音窗用於整體複辨與爭議處抽查。只有當改後整句與某音窗同一句讀完全相等時，"
                      "該條記 audio-window；其餘一律 inferred。輸出夾帶「請以繁體中文輸出。」提示詞回聲的窗"
                      "列於 promptEchoWindows，比對前已實際剝除該句；剝除後不足 12 字的窗列於 unusable，不參與直證。",
            "windows": [{"id": w["id"], "range": w["range"], "usable": w.get("usable", True)} for w in wins],
        },
        "ruleHits": {"count": len(rules["rules"]),
                     "source": f"courses/20261129-朝聖正行開示/sessions/session_{sid}.json#qualityReview.typoCorrections.rules"},
        "withdrawnRules": rules.get("withdrawnRules", []),
        "reviewNeeded": [{"id": s["id"], "start": round(s["start"], 2), "end": round(s["end"], 2)}
                         for s in sents if needs_review(s)],
    }

    LEDGER_PATH(sid).write_text(
        json.dumps(ledger, ensure_ascii=False, separators=(",", ":")) + "\n")

    n = ledger["counts"]["reviewNeeded"]
    lines = [f"# session_{sid}：{cfg['title']}（待閱校，2026-12-01 建立）", "",
             f"本講正文 {len(sents)} 句、{len(sess['paragraphs'])} 段，全部由 "
             f"{ledger['counts']['rawSegments']} 段 raw ASR 經清理（"
             f"{ledger['counts']['cleanedSegments']} 段）與規則表校字而來；"
             f"逐處對照見 `reviews/evidence/20261129-朝聖正行開示/session_{sid}_build/correction_ledger.json`。", "",
             f"## A. 句級待人工聽核（{n} 句）", "",
             "下表即正文所有 `reviewNeeded:true` 的句子，時間碼取自正文 `start`。", ""]
    for i, r in enumerate(sorted(ledger["reviewNeeded"], key=lambda x: x["start"]), 1):
        s = next(x for x in sents if x["id"] == r["id"])
        lines.append(f"{i}. `{r['id']}` {r['start']:.2f}–{r['end']:.2f}s：{s.get('reviewNote','')} 正文：{s['text'][:48]}")
    lines += ["", "## B. 切段幻覺與回聲處置", "",
              f"cleaned ASR 有而正文未收的段落共 {len(removed)} 段，逐段列於 ledger `removedSegments`，"
              "判定用「段中點是否落在正文句子區間」，不是整段時間是否被覆蓋；"
              "「時間已被句子吸收、但字面未收入正文」者另記於 `sourceDivergences`；"
              "「兩段併入同一句、字面已收入」者兩邊都不列。"
              + cfg["extra_b"], "",
              "## C. 角色與未轉寫處", "",
              "未做 diarization，無法區分提問者與主講者，全篇以單一講者呈現。"
              "切段與救援窗接縫的秒級空白未回聽確認是否為靜音；"
              "`untranscribedGapCount`／`untranscribedGapSeconds` 因此記為 null，不宣稱已核實。", "",
              "## D. 校字依據", "",
              f"規則表 {len(rules['rules'])} 條：主體沿用同課程第一講 raw ASR 與定稿 diff 歸納的規則（"
              "第一講原始檔已在本 repo `reviews/evidence/20261129-朝聖正行開示/raw_asr/session_01.raw_asr.json`，"
              "非本批新增；本批未重新核驗第一講的逐字命中次數），另含本講新增的推定條目（如「休息狹滿難得，受無常→思維暇滿難得、死無常」及本講書名推定），"
              f"另以 full large-v3 複辨 {len(wins)} 個音窗（{cfg['window_batches']}；"
              f"其中 {sum(1 for w in wins if w.get('usable', True))} 窗有實質轉寫可用）；"
              f"已撤回 {len(ledger['withdrawnRules'])} 條" + cfg.get("d_tail", "。") +
              "ledger 內每處修改標 `stage`：`audio-window` 僅用於「改後整句與某音窗同一句讀完全相等」者，"
              "其餘為 `inferred-from-context-or-doctrine`；其中語意仍有疑者同步標 `reviewNeeded`；"
              + cfg.get("d_end", "例行同音誤聽的正字不標待核。"), "",
              "## E. 公開限制", "",
              "本講為待閱校版：未經人工逐句聽核，`humanListened` 為 null，讀者須以音檔為準。"
              + cfg["provenance"] +
              f"音檔由 GX10 自托管串流（`/var/www/remote-audio/20261129-chaosheng-zhengxing/session_{sid}.mp3`），不進 Git。", ""]
    ov = cfg.get("overrides") or {}
    for key, mark in (("B", "## B. 切段幻覺與回聲處置"), ("D", "## D. 校字依據"), ("E", "## E. 公開限制")):
        if key in ov:
            k = lines.index(mark)
            lines[k + 2] = ov[key]
    return {"ledger": ledger, "block": lines}


def write_pending(blocks: dict[str, list[str]]) -> None:
    pr = COURSE / "PENDING_REVIEW.md"
    text = pr.read_text()
    parts = re.split(r"(?m)^(?=# session_\d)", text)
    preamble = parts[0].rstrip() + "\n"
    existing = {}
    for part in parts[1:]:
        m = re.match(r"# session_(\d+)", part)
        if m:
            existing[m.group(1)] = part.rstrip().splitlines()
    existing.update(blocks)
    out = [preamble.rstrip()]
    for sid in sorted(existing):
        out.append("\n".join(existing[sid]).rstrip())
    pr.write_text("\n\n".join(out) + "\n")


def main() -> None:
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    targets = sorted(CONFIG) if which == "all" else [which]
    blocks = {}
    for sid in targets:
        res = build(sid)
        blocks[sid] = res["block"]
        print(sid, json.dumps(res["ledger"]["counts"], ensure_ascii=False))
    write_pending(blocks)


if __name__ == "__main__":
    main()
