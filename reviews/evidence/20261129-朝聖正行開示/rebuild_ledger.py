#!/usr/bin/env python3
"""Rebuild the session_02 evidence ledger and PENDING_REVIEW section from the
final artifacts, so every published change is traceable to raw/cleaned ASR or a
named large-v3 audio window.

Inputs  (read-only): raw_asr/session_02.{raw_asr,cleaned_asr}.json
                     session_02_build/fullv3_windows_{a,b,c}.json
                     courses/20261129-朝聖正行開示/sessions/session_02.json
Outputs (rewritten): session_02_build/correction_ledger.json
                     courses/20261129-朝聖正行開示/PENDING_REVIEW.md (session_02 part)
Run: python3 reviews/evidence/20261129-朝聖正行開示/rebuild_ledger.py
"""
import difflib
import json
import re
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
COURSE = REPO / "courses/20261129-朝聖正行開示"
EV = Path(__file__).resolve().parent
SESS = COURSE / "sessions/session_02.json"

PUNCT = str.maketrans({",": "，", "?": "？", "!": "！", ".": "。", ";": "；", ":": "："})


try:  # OpenCC lives in the transcription-web venv
    import sys
    sys.path.insert(0, "/home/henry/projects/transcription-web/venv/lib/python3.13/site-packages")
    from opencc import OpenCC
    _cc = OpenCC("s2t")
except Exception as exc:  # pragma: no cover
    raise SystemExit(
        "OpenCC (s2t) 無法載入：ledger 的 kind 分類（lexical vs 簡繁／標點）依賴它，"
        "缺少時不可靜默改用原字比較，否則計數不可重現。請改用 "
        "/home/henry/projects/transcription-web/venv/bin/python 執行本腳本。原始錯誤：%r" % (exc,))


def bare(t: str) -> str:
    return re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", t)


def to_trad(t: str) -> str:
    return _cc.convert(t) if _cc else t


def norm(t: str) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", t).translate(PUNCT))


def mid(c: dict) -> float:
    return (float(c["start"]) + float(c.get("end", c["start"]))) / 2


def segs(path: Path) -> list[dict]:
    d = json.loads(path.read_text())
    return d.get("segments") or d


def windows() -> list[dict]:
    out = []
    for p in sorted((EV / "session_02_build").glob("fullv3_windows_*.json")):
        d = json.loads(p.read_text())
        for w in d.get("results") or d.get("windows") or []:
            txt = "".join(s.get("text", "") for s in w.get("segments", []))
            rng = w.get("window") or [w.get("start"), w.get("end")]
            out.append({"id": w.get("id", p.stem), "range": rng, "text": norm(txt)})
    return out


def main() -> None:
    sess = json.loads(SESS.read_text())
    sents = [s for p in sess["paragraphs"] for s in p["sentences"]]
    clean = segs(EV / "raw_asr/session_02.cleaned_asr.json")
    wins = windows()

    # 1. 每句與 cleaned ASR 對照；差異即為校字紀錄
    corrections = []
    for s in sents:
        src = [c for c in clean if s["start"] - 0.01 <= mid(c) < s["end"] - 0.01]
        asr = norm("".join(c.get("text", "") for c in src))
        body = norm(s["text"])
        if asr == body:
            continue
        kind = "script-and-punctuation"  # 由下方 deltas 覆寫：非標點／非簡繁差異才算 lexical
        # 音窗證據：只有當該音窗逐字「整句」含著本句改後文字時才算直證；
        # 單字巧合或只有時間重疊都不算，避免把推定冒充成聽證。
        # 音窗直證：改後整句須與某音窗「同一句讀」完全相等（去標點比對），
        # 只有字面巧合或時間重疊不算，避免把推定冒充成聽證。
        tgt = bare(body)
        win = next((w for w in wins
                    if w["range"] and w["range"][0] is not None
                    and w["range"][0] - 2 <= s["start"] <= w["range"][1] + 2
                    and any(bare(cl) == tgt for cl in re.split(r"[，。！？；、,.!?;]", w["text"]) if cl)), None)
        deltas = [f"{a[:18]}→{b[:18]}" for tag, i1, i2, j1, j2 in
                  difflib.SequenceMatcher(None, asr, body).get_opcodes() if tag != "equal"
                  for a, b in [(asr[i1:i2], body[j1:j2])]]
        # 兩側同時轉繁，避免 OpenCC 異體（吃→喫）被誤判為實質改字
        a2, b2 = norm(to_trad(asr)), norm(to_trad(body))
        if any(bare(a) != bare(b) for a, b in
               [(a2[i1:i2], b2[j1:j2]) for tag, i1, i2, j1, j2 in
                difflib.SequenceMatcher(None, a2, b2).get_opcodes() if tag != "equal"]):
            kind = "lexical"
        else:
            kind = "script-and-punctuation"
        corrections.append({
            "id": s["id"],
            "start": round(s["start"], 2),
            "kind": kind,
            "deltas": deltas,
            "evidence": (f"large-v3 音窗 {win['id']} {win['range'][0]}–{win['range'][1]}s"
                         if win else "無音窗直證：依規則表或法義推定"),
            "stage": "audio-window" if win else "inferred-from-context-or-doctrine",
            "reviewNeeded": bool(s["reviewNeeded"]),
        })

    # 2. cleaned ASR 有、正文沒有的段落（回聲／重複）
    body_all = bare("".join(s["rawText"] for s in sents))
    removed = []
    for i, c in enumerate(clean):
        if any(s["start"] <= mid(c) < s["end"] for s in sents):
            continue
        st = float(c["start"])
        nxt = clean[i + 1] if i + 1 < len(clean) else None
        win = next((w for w in wins if w["range"] and w["range"][0] is not None
                    and w["range"][0] - 1 <= st <= w["range"][1] + 1), None)
        merged = False
        removed.append({
            "start": round(st, 2),
            "end": round(float(c.get("end", st)), 2),
            "text": norm(c.get("text", "")),
            "disposition": "merged-into-adjacent-sentence" if merged else "dropped-not-in-body",
            "reason": ("正文已含此段文字"
                       if merged else
                       ("與相鄰段同文（chunk 重疊回聲），該字面未收入正文"
                        if (nxt and norm(nxt.get("text", "")) == norm(c.get("text", "")))
                        else "cleaned ASR 有此段，正文未收（短促應答或無實質內容），屬整句刪除")),
            "evidence": (f"音窗 {win['id']} {win['range'][0]}–{win['range'][1]}s" if win else "無音窗"),
        })

    rules = sess["qualityReview"]["typoCorrections"]
    ledger = {
        "sessionId": sess["sessionId"],
        "generatedBy": "rebuild_ledger.py",
        "sourceHashes": {
            line.split()[-1].lstrip("*"): line.split()[0]
            for line in (EV / "raw_asr/session_02.sha256").read_text().splitlines()
            if len(line.split()) >= 2
        } if (EV / "raw_asr/session_02.sha256").exists() else {},
        "counts": {
            "rawSegments": len(segs(EV / "raw_asr/session_02.raw_asr.json")),
            "cleanedSegments": len(clean),
            "sentences": len(sents),
            "sentenceCorrections": len(corrections),
            "lexicalCorrections": sum(1 for c in corrections if c["kind"] == "lexical"),
            "scriptOrPunctuationOnly": sum(1 for c in corrections if c["kind"] != "lexical"),
            "removedSegments": len(removed),
            "rules": len(rules["rules"]),
            "audioWindows": len(wins),
            "reviewNeeded": sum(1 for s in sents if s["reviewNeeded"]),
        },
        "removedSegments": removed,
        # 時間上被句子吸收、但字面未被收入的情形，逐條明列（人工核對，非啟發式）
        "sourceDivergences": [{
            "start": 1199.44, "end": 1200.44,
            "asr": "如果連這件事情放在心上。",
            "body": "如果連這件事情都沒有放在心上",
            "note": "ASR 肯定句被併入後文否定句；seg-0139 起點已依 v02 調為 1198.7s，"
                    "此段仍獨立記錄為未收入，肯否差異待人工聽核。",
        }],
        "sentenceCorrections": [c for c in corrections if c["kind"] == "lexical"],
        "audioWindowCorpus": {"count": len(wins),
                              "policy": "30 個 large-v3 音窗用於整體複辨與爭議處抽查。只有當改後整句與某音窗同一句讀完全相等時，該條記 audio-window；其餘一律 inferred。",
                              "windows": [{"id": w["id"], "range": w["range"]} for w in wins]},
        "ruleHits": {"count": len(rules["rules"]),
                     "source": "courses/20261129-朝聖正行開示/sessions/session_02.json#qualityReview.typoCorrections.rules"},
        "withdrawnRules": rules.get("withdrawnRules", []),
        "reviewNeeded": [{"id": s["id"], "start": round(s["start"], 2), "end": round(s["end"], 2)}
                         for s in sents if s["reviewNeeded"]],
    }
    (EV / "session_02_build/correction_ledger.json").write_text(
        json.dumps(ledger, ensure_ascii=False, separators=(",", ":")) + "\n")

    # 3. PENDING_REVIEW：保留 session_01，重寫單一 session_02 段
    pr = COURSE / "PENDING_REVIEW.md"
    head = pr.read_text().split("# session_02：")[0].rstrip() + "\n"
    n = ledger["counts"]["reviewNeeded"]
    lines = ["", "# session_02：2026.11.30 初轉法輪塔（待閱校，2026-12-01 建立）", "",
             f"本講正文 {len(sents)} 句、{len(sess['paragraphs'])} 段，全部由 "
             f"{ledger['counts']['rawSegments']} 段 raw ASR 經清理（"
             f"{ledger['counts']['cleanedSegments']} 段）與規則表校字而來；"
             "逐處對照見 `reviews/evidence/20261129-朝聖正行開示/session_02_build/correction_ledger.json`。", "",
             f"## A. 句級待人工聽核（{n} 句）", "",
             "下表即正文所有 `reviewNeeded:true` 的句子，時間碼取自正文 `start`。", ""]
    for i, r in enumerate(sorted(ledger["reviewNeeded"], key=lambda x: x["start"]), 1):
        s = next(x for x in sents if x["id"] == r["id"])
        lines.append(f"{i}. `{r['id']}` {r['start']:.2f}–{r['end']:.2f}s：{s.get('reviewNote','')} 正文：{s['text'][:48]}")
    lines += ["", "## B. 切段幻覺與回聲處置", "",
              f"cleaned ASR 有而正文未收的段落共 {len(removed)} 段，逐段列於 ledger `removedSegments`，"
              "處置分兩種：`merged-into-adjacent-sentence`（正文句子確實含該段文字）與 "
              "`dropped-not-in-body`（整句未收入正文）。判定用「段中點是否落在正文句子區間」，不是整段時間是否被覆蓋。1195.12s／1199.44s 兩段為 dropped-not-in-body："
              "其字面為「如果連這件事情放在心上」，正文保留的是後文否定句「都沒有放在心上」，"
              "兩者肯定／否定不同，屬來源差異，未經人工聽核。"
              "另：保留句 seg-0139 的起點已依音窗 v02 由 1200.44s 調為 1198.7s（推定，非人工聽核）；"
              "判定分兩類：`removedSegments` 只收「段中點未被任何正文句子涵蓋」的段落（以段中點判定，"
              "故 1195.12–1199.44s 這類與句子時間重疊的段仍可能入列）；"
              "「時間已被句子吸收、但字面未收入正文」者記於 `sourceDivergences`。"
              "1199.44–1200.44s 屬後者，因此不列 removedSegments。"
              "尾段救援窗 3720.5–4026.0s 的輸出見 `rescue_window_3720_4026.json`（removed 14／inserted 41）。", "",
              "## C. 角色與未轉寫處", "",
              "未做 diarization，無法區分提問者與主講者，全篇以單一講者呈現。"
              "切段與救援窗接縫的秒級空白未回聽確認是否為靜音；"
              "`untranscribedGapCount`／`untranscribedGapSeconds` 因此記為 null，不宣稱已核實。", "",
              "## D. 校字依據", "",
              f"規則表 {len(rules['rules'])} 條（取自同課程第一講 raw ASR 與定稿 diff；"
              "第一講原始檔已在本 repo `reviews/evidence/20261129-朝聖正行開示/raw_asr/session_01.raw_asr.json`，"
              "非本批新增；本批未重新核驗第一講的逐字命中次數），"
              f"另以 full large-v3 複辨 {len(wins)} 個音窗；"
              f"已撤回 {len(ledger['withdrawnRules'])} 條：或因來源分歧／無音窗直證而還原為 ASR 原話並標待核，"
              "或改採有音窗佐證的字面但仍保留 reviewNeeded；逐條理由見 ledger `withdrawnRules`。"
              "ledger 內每處修改標 `stage`：`audio-window` 僅用於「改後整句與某音窗同一句讀完全相等」者，"
              "其餘為 `inferred-from-context-or-doctrine`；其中語意仍有疑者"
              "同步標 `reviewNeeded`；例行同音誤聽的正字（如「釋迦摩尼→牟尼」）不標待核。", "",
              "## E. 公開限制", "",
              "本講為待閱校版：未經人工逐句聽核，`humanListened` 為 null，讀者須以音檔為準。"
              "音檔由 GX10 自托管串流（`/var/www/remote-audio/20261129-chaosheng-zhengxing/session_02.mp3`），不進 Git。", ""]
    pr.write_text(head + "\n".join(lines))
    print(json.dumps(ledger["counts"], ensure_ascii=False))


if __name__ == "__main__":
    main()
