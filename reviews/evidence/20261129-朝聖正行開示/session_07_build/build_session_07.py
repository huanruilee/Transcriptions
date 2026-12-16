#!/usr/bin/env python3
"""朝聖正行第7講（龍洞）session_07 修復重建器 — 2026-12-15 小管家。

輸入（全部在 repo 內，可重現）
  courses/20261129-朝聖正行開示/sessions/session_07.json          基線（origin/main a7d78de）
  reviews/evidence/20261129-朝聖正行開示/session_07_build/onepass/corrected_1..4.txt
                                                                  LLM 逐句校對輸出（222 列 covering 1..271）
  reviews/evidence/.../session_07_build/audio_windows/{split_points,windows}.json
                                                                  音窗重辨識＋靜音停頓證據
  reviews/evidence/.../raw_asr/session_07.cleaned_asr.json        cleaned ASR 321 段（真段界）

政策（與前輪 build_candidate.py 的差異見 state 檔「方法偏離處」）
  1. 結構：保留基線 271 句 id、51 段結構與 8 個 heading、rawText、句時間。
     模型把碎句併成 222 列；本輪用對齊把列文字分配回基線句界，不吸收 id
     （toc.json 的 s07-k1..k8 以 paragraphId＋heading 參照正文，句 id 亦被
      contentOverview 與品質頁引用）。
  2. 保真：模型列與基線句 nz 相似度 < REVERT_SIM 者判為改寫，退回基線文字，
     只套全域錨點規則＋刪冗詞；其餘採納模型文字。
  3. 冗詞：Lee 2026-12-13 裁決 reader 可刪口語冗詞；逐類計數寫入 ledger。
  4. 拆句：句長 > MAXLEN 者切於「真錨點」，優先序
     (a) 音窗 passA/passB 子段界（兩 pass 一致者優先）
     (b) split_points.json 靜音停頓（≥0.4s）
     (c) split_points.json 子段界（有 ratio）
     (d) cleaned-ASR 段界
     (e) 比例插值（僅當以上皆無，並揭露）
     rawText 切點改用 text↔rawText 對齊位置，不再按比例捏造。
  5. reviewNeeded：基線 92 句待核，具錨點（規則命中／音窗定案）者清除並記入
     typoCorrections；無錨點者保留並改寫 reviewNote。

輸出
  courses/20261129-朝聖正行開示/sessions/session_07.json
  reviews/evidence/.../session_07_build/correction_ledger.json
  reviews/evidence/.../session_07_build/build_report.json
"""
import json
import re
import difflib
import hashlib
import sys
from collections import Counter, OrderedDict
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

# opencc（繁→簡）用於把繁體正文與簡體 ASR 音窗文字對齊；venv 內無此套件，
# 退回使用者 site-packages；兩者皆不可得則在寫出任何產物前停止，禁止降級錯配。
# Dependency: opencc-python-reimplemented（繁簡音窗對齊為必要條件）。
# Missing dependency must fail closed, never select an unrelated ASR boundary.
try:
    sys.path.append("/home/henry/.local/lib/python3.12/site-packages")
    from opencc import OpenCC
    _T2S = OpenCC("t2s").convert
except Exception as exc:                               # pragma: no cover
    _T2S = None


def _opencc_or_exit(exc=None):
    """缺 OpenCC 即停止；不回退到 None（避免選到無關的 ASR 邊界）。"""
    if _T2S is None:
        raise SystemExit(
            "build_session_07: OpenCC (t2s) unavailable — 繁簡音窗對齊為必要條件；"
            "缺套件時停止，不寫出錯位時間錨點。install opencc-python-reimplemented."
            f" original={'' if exc is None else f'{exc.__class__.__name__}: {exc}'}"
        )


# main 的段落小標 SSOT（PR #655／5c57d35）：基線快照的 heading 為舊集，
# 重建時以本 overlay 覆寫，避免每次 build 都回退 heading 或靠人手重套。
def headings_overlay_path():
    return BUILD / "headings_main_5c57d35.json"


def apply_headings_overlay(paragraphs, overlay=None):
    """以 overlay 覆寫段落 heading；overlay 未列者移除 heading 鍵。"""
    path = headings_overlay_path()
    data = json.loads(path.read_text(encoding="utf-8")) if overlay is None else overlay
    heads = data["headings"] if isinstance(data, dict) else data
    for p in paragraphs:
        if p.get("id") in heads:
            p["heading"] = heads[p["id"]]
        else:
            p.pop("heading", None)
    return paragraphs

# 2 處 assembly flaws 的真實音窗錨點（修法見 state 檔「階段3」）：
#   seg-0062 split-proportional 1287.63 → passA 子段界 1292.27
#            （「所以我们要经常」起，audio_windows/windows.json seg-0062 passA）
#   seg-0269 split-proportional 3630.06 → passA 子段界 3627.79
#            （「今天我们讲的内容」起，同上 seg-0269 passA）
# 覆寫值仍需通過 anchored_at() 的音窗文字對齊驗證，驗證不過則不採用。
SPLIT_OVERRIDES = {
    "seg-0062": {
        "t": 1292.27,
        "pass": "passA",
        "expect": "我們要經常透過這樣的例子",
        "evidence": "windows.json seg-0062 passA 子段界 1292.27（『所以我们要经常』起）",
    },
    "seg-0269": {
        "t": 3627.79,
        "pass": "passA",
        "expect": "今天我們講的內容",
        "evidence": "windows.json seg-0269 passA 子段界 3627.79（『今天我们讲的内容』起）",
    },
}

REPO = Path(__file__).resolve().parents[4]  # repo root（worktree 無關；任何 checkout 皆可重現）
BUILD = REPO / "reviews/evidence/20261129-朝聖正行開示/session_07_build"
SESSION = REPO / "courses/20261129-朝聖正行開示/sessions/session_07.json"
CLEANED = REPO / "reviews/evidence/20261129-朝聖正行開示/raw_asr/session_07.cleaned_asr.json"

MAXLEN = 130          # 前輪 editorial 上限（非 repo gate），維持可比
REVERT_SIM = 0.80     # 低於此相似度判為模型改寫 → 退回基線＋規則
PAUSE_MIN = 0.4       # 靜音停頓最低秒數

PUNCT = re.compile(r"[\s，。？！、：；…（）「」『』〈〉《》—－·,?!.;:()\[\]\u3000]")
FILLERS = "嗯啊哦噢欸呃唉"


def nz(t):
    return PUNCT.sub("", t or "")


# ---------------------------------------------------------------- 規則表
# (from, to, basis, scope_ids|None)；scope 限定套用句（避免誤傷他處同形詞）
TERMS = [
    ("樂壽", "樂受", "config/adjudication-lexicon.json：樂壽→樂受（unambiguous；SN1054 名相旁證）", None),
    ("苦壽", "苦受", "config/adjudication-lexicon.json：苦壽→苦受（unambiguous）", None),
    ("苦地", "苦諦", "config/adjudication-lexicon.json：苦地→苦諦（context-guarded：四聖諦／苦集滅道）", None),
    ("四聖地", "四聖諦", "grounding.json#terminology：四聖諦／三轉十二行相（《雜阿含》379）", None),
    # 「聖帝→聖諦」已於 Codex 批1 round-2 移除：seg-0014 的 reviewNote 明說「聖諦／聖地」無法限定、
    # 保留 ASR 原樣；把已知歧義當成無歧義會與揭露矛盾。規則數 9→8、命中 40→38。
    ("分別假例", "分別假立", "法相術語「分別假立」；本講語境「都跟分別假立有關」", None),
    ("孕體", "蘊體", "qualityReview.typoCorrections 既有規則「運體→蘊體」同族（來生的蘊體）", None),
    ("運體", "蘊體", "qualityReview.typoCorrections 既有規則（來生的蘊體）", None),
    ("醫護", "依怙", "法相術語「依怙」；本講語境「自己才是自己的依怙」", None),
    ("升不起", "生不起", "法相術語「生起」；seg-0173 reviewNote 同族", None),
    ("升起", "生起", "法相術語「生起」（升起出離→生起出離）", None),
    ("痴人說夢", "癡人說夢", "正字（癡）", None),
    ("木屆年", "目犍連", "人名正字；同課其他講「目犍連尊者」", None),
    ("木劍年", "目犍連", "人名正字", None),
    ("目見年", "目犍連", "人名正字", None),
    ("上吐下洩", "上吐下瀉", "正字（瀉）", None),
    ("佈施", "布施", "正字（施）", None),
    ("俠滿", "暇滿", "暇滿難得；grounding 法相名相", None),
    ("難得意大", "難得義大", "暇滿難得義大", None),
    ("心緒", "心續", "法相術語「心續」", None),
    ("惡鬼道", "餓鬼道", "qualityReview.typoCorrections 既有規則（人道當中的餓鬼道）", None),
    ("惡鬼", "餓鬼", "同上規則族（餓鬼趣）", None),
    ("壞壽", "壞苦", "三苦語境（苦苦／壞苦／行苦）；seg-0004", None),
]
SCOPED = [
    ("辛苦", "行苦", {"seg-0149", "seg-0153", "seg-0196"},
     "三苦語境：該三句的「辛苦」指行苦（非泛指辛勞）"),
]

# Codex 批1（round-2）finding：下列句子 One-Pass 模型的改寫超出「口語冗詞刪除」授權，
# 涉及否定／語氣／法義用詞的逆轉或增刪，而 supplied evidence 無法支持選定讀法 →
# 一律退回基線文字＋具錨點規則＋冗詞刪除，並由 (B) 規則標記待聽核。
# 逐句理由見 ctx-b1.md「3-6 Codex 批1 finding 逐項處置」。
REVERT_IDS = {
    "seg-0010",  # 模型新增「這又該如何理解」並改寫問答語氣
    "seg-0012",  # 「那他不是處在苦苦中啊？」疑問語氣被改為陳述
    "seg-0016",  # 「淺苦由大減減」被代改，與其 reviewNote「未代改」矛盾
    "seg-0056",  # 「不關待」被改成「不關觀待」，詞義未定
    "seg-0061",  # 列舉中「苦、苦受」被刪、「案例」被改為「安立」
    "seg-0069",  # 「不是，怪自己」→「這不是怪自己」，自我負責的指示被反轉
    "seg-0070",  # 整句「我不是為了撇心關係講這一段的。」被刪
    "seg-0132",  # 新增「嗎」改疑問句，與其 reviewNote「以肯定句呈現」矛盾
    "seg-0172",  # 「不是，為什麼…？來，先倒帶啊。」被併成一句，破壞語意
    "seg-0229",  # 「由禁決定」→「由業決定」；本講前文論由外境決定苦樂，證據不足以選「業」
    "seg-0233",  # 同上
    # ---- Codex 批1 round-2 findings（超出「刪口語冗詞」授權的刪改與指稱改接）----
    "seg-0001",  # 刪除基線問句「世尊是如何成道的？」（問答內容被摘要化）
    "seg-0008",  # 刪除基線問句「壞苦指的是什麼？」
    "seg-0066",  # 問答與直接引語改為敘述摘要（「我到底要怎麼學？」等被併成間接轉述）
    "seg-0075",  # 「那個底」被代改「那個底子」；rawText 僅得「那個底」，讀法未定
    "seg-0086",  # 「甘願忍受。這個問題需要思考」→「甘願忍受這個問題？這需要思考」，把後句主語改接為前句受詞
}

# Codex 批1 round-2 finding：退回基線不等於解決歧義——下列句子須保留明確的待核註記
# （原本因「規則已套用」而被解除標記，或註記被 generic 取代）。
# Codex 批1 round-4 finding：術語規則命中只解決該處，句內其他未定讀法仍須保留待核
# （這兩句原被「規則命中即解除標記」的邏輯清空 reviewNote，但句中另有未定辨識）。
# 規則命中但語意未定的改字（readerNotice／typoCorrections.method 不可宣稱「無歧義」）
UNDECIDED_RULE_IDS = {"seg-0004"}

EXTRA_REVIEW_NOTES = {
    "seg-0004": "「壞壽」經術語規則改「壞苦」＝**未定候選讀法**（另一讀法「壞受」：緊接「既然是樂受」"
                "且前文問「樂受還是苦受」）；「壞苦／壞受」是兩個不同的法義概念，屬**未定選詞**（非「只定字形」），故仍列待聽核，"
                "聽核前以 ASR 原詞「壞壽」為準。",
    "seg-0169": "「多天不進時，想進時」語意未定（定點重辨識未得一致結果），"
                "保留 ASR 原樣並列待聽核；本句其他詞語的改字屬**術語規則採用結果**"
                "（詞庫／grounding 錨點，非來源核定），該處讀法仍未經人工確認。",
    "seg-0179": "「去撕為苦諦」與「帶到三二去」兩處語意未定（「苦諦」「目犍連」兩處改字屬"
                "**術語規則採用結果**，非來源核定讀法），保留 ASR 原樣並列待聽核。",
}

REVERT_NOTES = {
    "seg-0069": "「不是，怪自己」的否定範圍與句讀待核：rawText 為「…業障深重不是怪自己…」，"
                "讀法一為「不是，怪自己」（否定前面的列舉、改指自己）、讀法二為「不是怪自己」（否定自身）；"
                "兩種讀法語意相反，證據不足以選定，保留 ASR 原樣並列待聽核。",
    "seg-0075": "「那個底」語意不明（定點重辨識僅得「那個底」）：候選稿曾代改「那個底子」，"
                "本輪退回 ASR 原樣；讀法（「底」／「底子」／其他）未定，未經人工確認。",
}

# ---------------------------------------------------------------- 模型輸出
def parse_model():
    rows = []
    for k in (1, 2, 3, 4):
        for line in (BUILD / f"onepass/corrected_{k}.txt").read_text(encoding="utf-8").splitlines():
            s = line.strip()
            m = re.match(r"^(\d+)(?:-(\d+))?\|(.+)$", s)
            if not m:
                continue
            rows.append((int(m.group(1)), int(m.group(2) or m.group(1)), m.group(3).strip()))
    return rows


def flat_to_char(text, k):
    count = 0
    for i, ch in enumerate(text):
        if not PUNCT.match(ch):
            if count == k:
                return i
            count += 1
    return len(text)


# 句末標點正規化（check_session.mjs 的 END_PUNCT_RE 同一組）
TERMINAL = "。！？；…"
CLOSERS = "」』）】"
OPENERS = "「『（《"
END_RE = re.compile(r"[。？！…」』）”’\"'：；]$")


def terminal_punct(text):
    """取句子結尾的標點（含標點後的閉合引號／括號）。"""
    m = re.search(r"[。！？；…][」』）】]*$", (text or "").strip())
    return m.group(0) if m else ""


def snap_cut(row_text, cut, tol=30):
    """（已停用）把切點吸附到最近的句末標點。會吃掉鄰句文字，改为不使用。"""
    return cut, False


CLAUSE_PUNCT = "。！？；，、："


def boundary_cuts(text):
    """模型文字中可作為切點的位置（句末標點優先，其次子句標點）。"""
    out = []
    for i, ch in enumerate(text):
        if ch in CLAUSE_PUNCT:
            out.append(i + 1)
    return out


def resnap_cuts(row_text, aligned):
    """把對齊切點吸附到模型文字的標點邊界（保持單調、每段非空）。

    吸附只允許在 tol 字以內；超出就保留對齊切點。目的是避免把模型的文字
    切在詞中間（例如「你冤不／冤？」），同時不吃掉鄰句的文字。
    """
    cands = boundary_cuts(row_text)
    tol = 8
    cuts, prev = [], 0
    for c in aligned:
        avail = [x for x in cands if x > prev]
        best = c
        if avail:
            nearest = min(avail, key=lambda x: (abs(x - c), x))
            if abs(nearest - c) <= tol:
                best = nearest
        best = max(best, prev + 1)
        best = min(best, len(row_text) - 1)
        cuts.append(best)
        prev = best
    return cuts


def distribute(row_text, covered, norm=None):
    """把一列模型文字切回基線句（covered）。回傳與 covered 等長的文字 list。

    切點來自 base↔model 的對齊位置，再吸附到模型文字的標點邊界（tol 8 字內，
    保持單調、每段非空）。句界沿用基線，因此句末標點也沿用基線句的標點：
    模型片段若沒有句末標點，就把尾端的逗號／頓號換成基線句的句末標點
    （記入 norm 供揭露）。
    """
    if len(covered) == 1:
        return [row_text]
    raw = "".join(nz(s["text"]) for s in covered)
    flat = nz(row_text)
    sm = difflib.SequenceMatcher(None, raw, flat, autojunk=False)
    op = sm.get_opcodes()

    def r2f(cut):
        for tag, i1, i2, j1, j2 in op:
            if cut <= i1:
                return j1
            if i1 < cut <= i2:
                return j1 + (cut - i1) if tag == "equal" else j1
        return len(flat)

    cuts, acc = [], 0
    for s in covered[:-1]:
        acc += len(nz(s["text"]))
        cuts.append(flat_to_char(row_text, r2f(acc)))
    cuts = resnap_cuts(row_text, cuts)

    out, prev = [], 0
    for c in cuts:
        out.append(row_text[prev:c])
        prev = c
    out.append(row_text[prev:])

    # 句末標點正規化：非最後一句若無句末標點，改用基線句的句末標點
    for i, (s, part) in enumerate(zip(covered, out)):
        if i == len(covered) - 1:
            continue
        stripped = part.rstrip()
        while stripped and stripped[-1] in OPENERS:
            moved = stripped[-1]
            stripped = stripped[:-1]
            out[i + 1] = moved + out[i + 1]
        if END_RE.search(stripped.strip()):
            out[i] = stripped
            continue
        cleaned = re.sub(r"[，、；：…\s]+$", "", stripped)
        base_punct = terminal_punct(s["text"]) or "。"
        if norm is not None:
            norm.append({"id": s["id"], "modelTail": stripped[-10:],
                         "baseEndPunct": base_punct})
        out[i] = (cleaned or stripped) + base_punct
    return out


# ---------------------------------------------------------------- 文字處理
def apply_terms(text, ids):
    hits = []
    for frm, to, basis, scope in TERMS:
        if frm in text and (scope is None or any(i in scope for i in ids)):
            hits.append((frm, to, basis))
            text = text.replace(frm, to)
    for frm, to, scope, basis in SCOPED:
        if frm in text and any(i in scope for i in ids):
            hits.append((frm, to, basis))
            text = text.replace(frm, to)
    return text, hits


FILLER_CLAUSE_RE = re.compile(rf"^[{FILLERS}]{{1,3}}[？！，]?")


def strip_fillers(text):
    """刪除單獨成詞的口語語氣詞（整句或標點後獨立出現），回傳 (文字, 計數)。"""
    counts = Counter()
    parts = re.split(r"([，。？！；：])", text)
    out, i = [], 0
    while i < len(parts):
        part = parts[i]
        if part and re.match(rf"^[{FILLERS}]{{1,3}}$", part):
            for ch in part:
                counts[ch] += 1
            # 只刪冗詞本身，保留前後標點；重複句讀由下方 collapse 收斂為單一標點，
            # 避免「…樂壽？嗯？是苦壽…」被黏成「…樂壽是苦壽…」（Codex 批1 round-2 finding）。
            i += 1
            continue
        m = FILLER_CLAUSE_RE.match(part) if part else None
        if m and part[m.end():]:
            for ch in m.group(0):
                if ch in FILLERS:
                    counts[ch] += 1
            part = part[m.end():]
        out.append(part)
        i += 1
    result = "".join(out)
    result = re.sub(r"([，。？！；：])\1+", r"\1", result)
    # Codex 批1 round-4 finding：刪掉句中的「嗯」後會留下「。，」這類相鄰標點
    # （實測 seg-0270「十點。，等一下啊」）→ 終端標點後的逗號／頓號直接併入終端標點。
    result = re.sub(r"([。！？；])[，、]", r"\1", result)
    result = re.sub(r"^[，。？！；：]+", "", result)
    return result, counts


# ---------------------------------------------------------------- 拆句錨點
def sentence_cuts(text):
    depth, cuts = 0, []
    for i, ch in enumerate(text):
        if ch in "「『（《":
            depth += 1
        elif ch in "」』）":
            depth = max(0, depth - 1)
        elif depth == 0 and ch in "。！？；" and i + 1 < len(text):
            cuts.append(i + 1)
    return cuts


def candidate_cuts(text):
    return [c for c in sentence_cuts(text)
            if len(text[:c]) <= MAXLEN and len(text[c:]) <= MAXLEN]


def window_bounds(windows, pid):
    """回傳 [(abs_start, passname, text), ...] 依時間排序。"""
    w = windows.get(pid)
    if not w:
        return []
    out = []
    for pname in ("passA", "passB"):
        segs = (w.get(pname) or {}).get("segments") or []
        for s in segs:
            out.append((float(w["start"]) + float(s["start"]), pname, s.get("text") or ""))
    out.sort()
    return out


def _simp(t):
    return _T2S(t) if _T2S else (t or "")


def _seg_match(seg_text, head_t2s):
    """音窗子段文字與切點後文字是否為同一處（容忍『所以』等前綴差異；containment）。"""
    if not head_t2s:
        return False
    seg = nz(_simp(seg_text))
    if not seg:
        return False
    for k in (8, 6, 4):
        h = head_t2s[:k]
        if len(h) < 4:
            continue
        if seg.startswith(h) or h in seg:
            return True
    return False


def _seg_startswith(seg_text, head_t2s):
    """音窗子段是否『以』切點後文字起頭（真正的子段界判定；避免整段命中）。"""
    if not head_t2s:
        return False
    seg = nz(_simp(seg_text))
    for k in (8, 6, 4):
        h = head_t2s[:k]
        if len(h) < 4:
            continue
        if seg.startswith(h):
            return True
    return False


def anchored_at(windows, pid, t, expect):
    """驗證 t 處的音窗子段文字確實含 expect（繁簡皆可）。"""
    for at, pname, stext in window_bounds(windows, pid):
        if abs(at - t) < 0.01:
            return _seg_match(stext, nz(_simp(expect)))
    return False


def anchor_for_split(pid, text, cut, parent, splits, windows, cleaned_segs):
    """回傳 (time, method, evidence)。"""
    span = (parent["start"], parent["end"])
    expected = span[0] + (len(nz(text[:cut])) / max(1, len(nz(text)))) * (span[1] - span[0])
    head = nz(_simp(text[cut:cut + 8]))

    # (a0) 2 flaws 的真實子段錨點覆寫（先驗證，驗證不過即降級走一般路徑）
    ov = SPLIT_OVERRIDES.get(pid)
    # round-4 finding：override 的錨點文字必須等於實際切點後的文字開頭，
    # 否則該時間只是「音窗子段界」而非「文字錨點」→ 降級走 (b)/(a) 一般路徑。
    if ov and anchored_at(windows, pid, ov["t"], ov["expect"]) \
            and head and _simp(ov["expect"]).replace(" ", "")[:2] in head:
        return round(ov["t"], 2), "subsegment-2pass", \
            f"{ov['evidence']}；錨點文字驗證 anchored_at({ov['pass']} {ov['t']}) = True " \
            f"且切點後文字以『{head}』起（與錨點文字相符）"

    # (a) 音窗子段界：子段『以』切點後文字起頭者（繁簡對齊；整段命中不算）
    # Codex review PRRT_kwDOT2aREc7Ez0ye：文字比對錨點必須優先於「比例最接近的停頓」，
    # 否則 seg-0179-2 會取到 2826.51（下一子句已開始）而非 2823.97（『不會有改變的』起）。
    bounds = window_bounds(windows, pid)
    matched = {}
    for t, pname, stext in bounds:
        if _seg_startswith(stext, head):
            matched.setdefault(pname, t)
    if "passA" in matched and "passB" in matched:
        t = (matched["passA"] + matched["passB"]) / 2
        return round(t, 2), "subsegment-2pass", \
            f"windows.json {pid} passA={matched['passA']:.2f} passB={matched['passB']:.2f}"
    if matched:
        pname, t = next(iter(matched.items()))
        return round(t, 2), f"subsegment-{pname}", \
            f"windows.json {pid} {pname}={t:.2f}（該子段以『{head}』起＝實際切點後文字）"

    # (b) 靜音停頓（split_points.json；僅在無文字比對子段界時作為启发式）
    info = splits.get(pid) or {}
    ratio = len(nz(text[:cut])) / max(1, len(nz(text)))
    pauses = [(abs(p["ratio"] - ratio), p) for p in info.get("pauses", [])
              if p.get("len", 0) >= PAUSE_MIN]
    if pauses:
        pauses.sort(key=lambda x: x[0])
        p = pauses[0][1]
        return round(p["time"], 2), "pause", \
            f"split_points.json {pid} pause time={p['time']} len={p.get('len')}s ratio={p['ratio']}"

    # (c) 子段界（有 ratio）
    bnds = [(abs(b["ratio"] - ratio), b) for b in info.get("bounds", [])
            if b.get("ratio") is not None]
    if bnds:
        bnds.sort(key=lambda x: x[0])
        b = bnds[0][1]
        return round(b["time"], 2), "subsegment", \
            f"split_points.json {pid} bound time={b['time']} ratio={b['ratio']}"

    # (d) cleaned-ASR 段界
    inner = [g for g in cleaned_segs if span[0] + 0.01 < float(g["start"]) < span[1] - 0.01]
    if inner:
        g = min(inner, key=lambda g: abs(float(g["start"]) - expected))
        return round(float(g["start"]), 2), "asr-segment", \
            f"cleaned_asr 段界 {float(g['start']):.2f}（{g['text'][:12]}）"

    # (e) 比例插值
    return round(expected, 2), "proportional", f"{pid} 無停頓／子段證據，比例插值（揭露）"


def raw_cut_position(raw_text, text, cut):
    """用 nz(text) ↔ rawText 對齊找出 rawText 的切點索引（不再按比例）。

    注意：opcode 內需做等比內插（j1 + (j2-j1)*(target-i1)/(i2-i1)），
    不可把整個 equal block 都算給左半，否則右半 rawText 會變空。
    """
    a, b = nz(text), nz(raw_text)
    if not a:
        return 0
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    target = len(nz(text[:cut]))
    pos = 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if target <= i1:
            pos = j1
            break
        if i1 < target <= i2:
            if tag == "equal" and i2 > i1:
                pos = j1 + round((j2 - j1) * (target - i1) / (i2 - i1))
            else:
                pos = j1
            break
    else:
        pos = len(b)
    # 對齊位置是 nz 索引 → 換回 rawText 字元索引
    count, idx = 0, 0
    for i, ch in enumerate(raw_text):
        if not PUNCT.match(ch):
            if count == pos:
                return i
            count += 1
    return len(raw_text)


# ---------------------------------------------------------------- 主流程
def main():
    _opencc_or_exit()
    # 基線取自本批入庫之快照 .git-baseline-session07.json（固定、可重現）；
    # 快照不存在時才退回 git origin/main（舊 checkout 相容路徑）。
    import subprocess
    rel = str(SESSION.relative_to(REPO))
    snap = REPO / ".git-baseline-session07.json"
    if snap.exists():
        session = json.loads(snap.read_text(encoding="utf-8"))
        BASELINE_SOURCE = f"snapshot:{snap.name}"
    else:
        session = json.loads(subprocess.run(
            ["git", "-C", str(REPO), "show", f"origin/main:{rel}"],
            capture_output=True, text=True, check=True).stdout)
        BASELINE_SOURCE = "git:origin/main"
    cleaned = json.loads(CLEANED.read_text(encoding="utf-8"))
    cleaned_segs = cleaned["segments"]
    windows = json.loads((BUILD / "audio_windows/windows.json").read_text(encoding="utf-8"))
    splits = json.loads((BUILD / "audio_windows/split_points.json").read_text(encoding="utf-8"))
    rows = parse_model()

    base_paras = session["paragraphs"]
    base = [s for p in base_paras for s in p["sentences"]]
    base_by_index = {i + 1: s for i, s in enumerate(base)}

    row_of = {}
    for a, b, t in rows:
        for i in range(a, b + 1):
            row_of[i] = (a, b, t)
    assert len(row_of) == len(base), (len(row_of), len(base))

    # 每列分配回基線句
    chunk_of = {}
    punct_normalised = []      # 句末標點改取自基線句的句子（揭露用）
    for a, b, t in rows:
        covered = base[a - 1:b]
        for s, part in zip(covered, distribute(t, covered, punct_normalised)):
            chunk_of[s["id"]] = part

    now = datetime.now(ZoneInfo("Asia/Taipei")).strftime("%Y-%m-%d %H:%M")
    ledger, report = [], []
    filler_total = Counter()
    rule_total = Counter()
    new_sentences = []          # (para_index, sentence_dict)

    for bp_index, bp in enumerate(base_paras, 1):
        para_sents = []
        for s in bp["sentences"]:
            sid = s["id"]
            idx = int(sid.split("-")[1])
            a, b, _ = row_of[idx]
            model_chunk = chunk_of[sid]
            base_text = s["text"]

            sim = difflib.SequenceMatcher(
                None, nz(base_text), nz(model_chunk), autojunk=False).ratio()
            forced_revert = sid in REVERT_IDS
            # Codex 批1 round-3 finding（收斂為一致政策，不再逐句抽樣）：
            # 模型文字在套用術語規則與刪冗詞後，若與基線「去標點後仍不同」（＝有實詞增刪），
            # 即屬超出「刪口語冗詞」授權的改寫，而 supplied evidence 無法支持選定讀法 →
            # 一律退回基線文字＋規則。只有「與基線去標點後相同、僅標點／句讀差異」者才採用模型文字。
            def _norm_after_rules(txt):
                if not nz(txt):
                    return ""
                return nz(strip_fillers(apply_terms(txt, [sid])[0])[0])

            base_norm = _norm_after_rules(base_text)
            model_norm = _norm_after_rules(model_chunk)
            lexical_same = bool(model_norm) and base_norm == model_norm
            adopt = (sim >= REVERT_SIM and nz(model_chunk) and not forced_revert
                     and lexical_same)

            text, hits = (model_chunk, []) if adopt else (base_text, [])
            text, term_hits = apply_terms(text, [sid])
            hits += term_hits
            # Codex 批1 round-5 finding：規則帳只記「採用侧文字」的命中，
            # 基線侧被套掉的錯字（苦壽→苦受、分別假例→分別假立、孕體→蘊體、辛苦→行苦…）
            # 因此沒進 occurrences／sentences，19 條／82 次／40 句不算完整對帳。
            # 這裡另記基線侧命中，兩側聯集才是「實際改字」的完整帳。
            base_hits = apply_terms(base_text, [sid])[1]
            text, fcounts = strip_fillers(text)
            filler_total.update(fcounts)
            for frm, to, basis in hits:
                rule_total[(frm, to)] += 1

            if adopt:
                mode = "model"
            elif forced_revert:
                mode = "revert-forced"
            elif not lexical_same:
                mode = "revert-lexical"
            elif not nz(model_chunk):
                mode = "revert-baseline"
            else:
                mode = "revert-punct"
            ledger.append({
                "id": sid, "row": f"{a}-{b}" if b != a else str(a),
                "mode": mode, "sim": round(sim, 3),
                "lexicalSameAsBaseline": lexical_same,
                "baseNorm": base_norm, "finalNorm": nz(text),
                "rules": [{"from": f, "to": t, "basis": b} for f, t, b in hits],
                "fillers": dict(fcounts),
                "baseSideRuleHits": [f"{h[0]}→{h[1]}" for h in base_hits],
                "baseText": base_text, "finalText": text,
            })

            sent = {
                "id": sid, "start": s["start"], "end": s["end"],
                "text": text, "rawText": s["rawText"],
                "reviewNeeded": bool(s.get("reviewNeeded")),
                **({"reviewNote": s["reviewNote"]} if s.get("reviewNote") else {}),
            }
            para_sents.append((sent, s, text, mode))
        new_sentences.append(para_sents)

    # ---- 拆句（句長 > MAXLEN）
    split_ledger = []
    final_paras = []
    base_of = {}            # base sentence id -> [final sent dicts]
    for bp_index, para_sents in enumerate(new_sentences, 1):
        out = []
        for sent, base_sent, text, mode in para_sents:
            base_of.setdefault(base_sent["id"], (base_sent, []))[1].append(sent)
            cuts = candidate_cuts(text)
            if len(text) <= MAXLEN or not cuts:
                out.append(sent)
                if len(text) > MAXLEN:
                    report.append({"id": sent["id"], "action": "long-no-cut", "len": len(text)})
                continue
            # 選最均等的切點
            cut = min(cuts, key=lambda c: abs(len(text[:c]) - len(text[c:])))
            t, method, evidence = anchor_for_split(
                sent["id"], text, cut, base_sent, splits, windows, cleaned_segs)
            rcut = raw_cut_position(sent["rawText"], text, cut)
            tail = text[:cut].rstrip("，、；")
            left = tail if tail.endswith(("。", "？", "！")) else tail + "。"
            right = text[cut:]
            a = dict(sent)
            a["end"] = t
            a["text"] = left
            a["rawText"] = sent["rawText"][:rcut]
            b = {
                "id": f"{sent['id']}-2", "start": t, "end": sent["end"],
                "text": right, "rawText": sent["rawText"][rcut:],
                "reviewNeeded": sent["reviewNeeded"],
            }
            if sent.get("reviewNote"):
                a["reviewNote"] = sent["reviewNote"]
                b["reviewNote"] = sent["reviewNote"] + "（原句後半；句內切分時間取該段真實錨點）"
            else:
                b["reviewNote"] = "原句後半；句內切分時間取該段真實錨點（見 split ledger）"
            out.extend([a, b])
            base_of[base_sent["id"]][1].extend([a, b])
            report.append({"id": sent["id"], "action": "split", "method": method,
                           "t": t, "evidence": evidence,
                           "leftLen": len(left), "rightLen": len(right)})
            split_ledger.append({"id": sent["id"], "method": method, "t": t,
                                 "evidence": evidence, "leftLen": len(left),
                                 "rightLen": len(right), "baseText": text})
        final_paras.append(out)

    # ---- reviewNeeded 裁決
    STILL_REVIEW = {
        "seg-0011": "「淺苦由大減減」四次定點重辨識分別得「淺苦由大減減」「前苦由大見解」「淺苦由大見減」，"
                    "無法決定；《道次第》義「大苦漸減，小苦漸增」——間接旁證（本 repo 無原典檔可核對原文），出處＝《釋量論・第二品》大組共學 session_35 已校稿引文「壞苦是樂受，指大苦漸減、小苦漸增階段中…」，候選讀法未經人工確認，保留 ASR 原樣。",
        "seg-0015": "同上：隔天狀態「淺苦由大減減」語意未定，未代改。",
        "seg-0016": "同上：本句開頭重述「淺苦由大減減」，未代改。",
        "seg-0075": "「那個底子」語意不明（重辨識僅得「那個底」），疑為「體」或「底子」，未定。",
        "seg-0121": "「你憂不憂／嘔不嘔／冤不冤」未定：兩次定點重辨識分別得「你歐不歐」（passA）與"
                    "「你憂不憂」（passB），彼此矛盾；ASR 基線作「你憂不憂」，候選保留並標記。",
        "seg-0186": "「制高點」為成語正字，但兩次重辨識皆得「至高點」（同音無法分辨），未經人工確認。",
        "seg-0187": "同上：本句再次出現「至高點」，同音未定。",
    }
    NOTE_PAIR = re.compile(r"「(.+?)」(?:疑為|已依[^」]*校為|用詞|已依並列語境校為)「(.+?)」")

    # base_of 已於拆句迴圈建立：base id -> (base_sent, [final sent dicts])

    resolved, kept = [], []
    for base_id, (base_sent, finals) in base_of.items():
        if not base_sent.get("reviewNeeded"):
            continue
        key = base_id.split("-")[0] + "-" + base_id.split("-")[1]
        note = base_sent.get("reviewNote") or ""
        joined = "".join(x["text"] for x in finals)
        if key in STILL_REVIEW:
            for x in finals:
                x["reviewNeeded"] = True
                x["reviewNote"] = STILL_REVIEW[key]
            kept.append((base_id, "still-review"))
            continue
        m = NOTE_PAIR.search(note)
        if m and m.group(2) in joined and m.group(1) not in joined:
            for x in finals:
                x["reviewNeeded"] = False
                x.pop("reviewNote", None)
            resolved.append((base_id, f"{m.group(1)}→{m.group(2)}"))
        else:
            for x in finals:
                x["reviewNeeded"] = True
                x["reviewNote"] = note
            kept.append((base_id, note[:24]))

    # (B0) Codex 批1 round-8／round-9 finding（同一根因的兩條路徑）：任何「退回待核」
    # 的句子都必須同時由 resolved 移回 kept，否則 resolved／keptFlaggedBase 沿用恢復前的數字。
    # round-8 只處理 (B3) EXTRA_REVIEW_NOTES；round-9 補 (B2) REVERT_NOTES（實測 seg-0069
    # 同時列在 resolved 與正文 reviewNeeded=true，帳目 35／57 → 34／58）。
    def _back_to_kept(parent):
        for k, v in list(resolved):
            if k == parent:
                resolved.remove((k, v))
                kept.append((parent, "extra-review"))
                return True
        return False

    # ---- Codex 批1 finding 修正
    # (A) 未定讀法群組改以「內容比對」標記（原本只對基線已標記者生效，
    #     導致 seg-0016 的改寫、seg-0123「你憂不憂」、seg-0186／0187「至高點」未被揭露）
    # (B) 與基線有實詞增刪的句子（模型逐句改寫，非規則命中、非音窗定案）一律改標待核
    GROUPS = [
        ("淺苦由大減減",
         "「淺苦由大減減」四次定點重辨識分別得「淺苦由大減減」「前苦由大見解」「淺苦由大見減」，"
         "《道次第》義「大苦漸減，小苦漸增」——間接旁證（本 repo 無原典檔可核對原文），出處＝《釋量論・第二品》大組共學 session_35 已校稿引文「壞苦是樂受，指大苦漸減、小苦漸增階段中…」，無法決定；保留 ASR 原樣，未經人工確認。"),
        ("那個底",
         "「那個底」語意不明（定點重辨識僅得「那個底」）：候選稿曾代改「那個底子」，"
         "本輪退回 ASR 原樣；讀法（「底」／「底子」／其他）未定，未經人工確認。"),
        ("你憂不憂",
         "「你憂不憂」兩次定點重辨識分別得「你歐不歐」（passA）與「你憂不憂」（passB），彼此矛盾，"
         "保留 ASR 原樣，未經人工確認。"),
        ("至高點",
         "「至高點／制高點」兩次重辨識皆得「至高點」，同音無法分辨，未經人工確認。"),
    ]
    SUBSTANTIVE_NOTE = ("模型逐句改寫（One-Pass v2）：與基線文字於去標點後仍有實詞增刪"
                        "（非規則命中、非音窗定案）；rawText 保留 ASR 原樣，未經人工聽核。")
    ledger_rows = {e["id"]: e for e in ledger}

    def _cmp_nz(t):
        return PUNCT.sub("", t or "")

    # 輸出句 → 基線句 id（"-2" 為長句切分的後半句）
    out_by_parent = {}
    for para_sents in final_paras:
        for x in para_sents:
            sent_id = str(x.get("id") or "")
            out_by_parent.setdefault(sent_id.split("-2")[0], []).append(x)

    substantive, group_hits = [], []
    for parent, xs in sorted(out_by_parent.items()):
        joined = "".join(x["text"] for x in xs)
        e = ledger_rows.get(parent)
        if e:
            # round-4 finding：本檢查改用 ledger 記錄的「基線套規則後正規化文字」vs
            # 「實際正文正規化文字」，不再用 baseText＋ledger rules 重算
            # （舊算法漏記「採用模型文字時套用的規則」→ 產生 11 句假性實詞增刪）。
            if e.get("baseNorm") is not None and _cmp_nz(e["baseNorm"]) != _cmp_nz(e["finalNorm"]):
                substantive.append(parent)
        for kw, note in GROUPS:
            if kw in joined:
                group_hits.append((parent, kw))
                for x in xs:
                    x["reviewNeeded"] = True
                    x["reviewNote"] = note
    for parent in substantive:
        for x in out_by_parent[parent]:
            x["reviewNeeded"] = True
            if not x.get("reviewNote"):
                x["reviewNote"] = SUBSTANTIVE_NOTE

    # (B2) Codex 批1 round-2：退回基線的句子仍須保留明確歧義註記（不可因「規則已套用」解除標記）
    revert_note_ids = []
    for parent, note in REVERT_NOTES.items():
        for x in out_by_parent.get(parent, []):
            x["reviewNeeded"] = True
            x["reviewNote"] = note
            revert_note_ids.append(x["id"])
        _back_to_kept(parent)

    # (B3) Codex 批1 round-4：規則命中只解決該處，句內其他未定讀法仍列待核
    res_ids = {k for k, _ in resolved}
    for parent, note in EXTRA_REVIEW_NOTES.items():
        for x in out_by_parent.get(parent, []):
            x["reviewNeeded"] = True
            x["reviewNote"] = note
        # Codex 批1 round-8 finding：恢復待核的句必須同時回到 kept，
        # 否則 resolved／keptFlaggedBase 沿用的是恢復前的數字。
        _back_to_kept(parent)

    # (C) 引號閉合：句內 「 多於 」 者補閉合（模型輸出缺陷）
    quote_balanced = []
    for xs in out_by_parent.values():
        for x in xs:
            if x["text"].count("「") > x["text"].count("」"):
                x["text"] = x["text"] + "」"
                quote_balanced.append(x["id"])

    # (D) 規則命中重算：以文字實際出現次數計，拆句後歸屬到含校正字的那一句
    rule_occ = Counter()
    rule_sents = {}
    for parent, e in ledger_rows.items():
        xs = out_by_parent.get(parent) or []
        # Codex 批1 round-5 finding：規則帳必須涵蓋「基線侧被改掉的錯字」，
        # 不能只記採用侧文字的命中（採用侧常已是正字 → hits 為空）。
        pairs = {(r["from"], r["to"]) for r in e.get("rules") or []}
        for h in e.get("baseSideRuleHits") or []:
            f_, t_ = h.split("→")
            pairs.add((f_, t_))
        for k in sorted(pairs):
            n = (e["baseText"] or "").count(k[0])
            if not n and k[1] in (e["finalText"] or ""):
                n = 1
            if n:
                rule_occ[k] += n
            target = next((x["id"] for x in xs if k[1] in x["text"]),
                          xs[0]["id"] if xs else parent)
            rule_sents.setdefault(k, set()).add(target)

    # (E) 待核對帳（供 readerNotice 與 reviewer 逐項核對）
    kept_ids = [k for k, _ in kept]
    split_ids = {s["id"] for s in split_ledger}
    split_kept_ids = sorted(i for i in kept_ids if i in split_ids)
    split_flagged_extra = sum(
        sum(1 for x in out_by_parent.get(i, []) if x["reviewNeeded"]) - 1 for i in split_kept_ids)
    sub_new = [b for b in substantive if not base_of[b][0].get("reviewNeeded")]
    sub_already = [b for b in substantive if base_of[b][0].get("reviewNeeded")]

    # (E1) Codex 批2 round-2 finding：待核對帳未閉合。
    # 基線待核 92＝解除 34＋保留 58（父句數）；保留父句因切分多出 5 句 → 63 句；
    # 另有基線未標記、本輪因未定讀法群組而新標的句子（3 句）→ 66 句。
    # 舊版只報「58 保留／5 切分多出」，未列新標句，讀者無從對帳 66 的來源。
    def _base_flagged(parent):
        ent = base_of.get(parent)
        return bool(ent[0].get("reviewNeeded")) if ent else False

    newly_flagged_parents = sorted(
        p for p, xs in out_by_parent.items()
        if any(x.get("reviewNeeded") for x in xs) and not _base_flagged(p))
    newly_flagged_sentences = sum(
        sum(1 for x in out_by_parent[p] if x.get("reviewNeeded"))
        for p in newly_flagged_parents)
    newly_flagged_reasons = {}
    for p in newly_flagged_parents:
        for x in out_by_parent[p]:
            if x.get("reviewNeeded"):
                newly_flagged_reasons.setdefault(p, x.get("reviewNote") or "")
                break
    kept_sentences = len(kept_ids) + split_flagged_extra
    flagged_sentences = sum(
        sum(1 for x in xs if x.get("reviewNeeded")) for xs in out_by_parent.values())
    reconciliation = {
        "baselineFlagged": sum(1 for s in base if s.get("reviewNeeded")),
        "resolved": len(resolved),
        "keptFlaggedBase": len(kept_ids),
        "splitFlaggedExtraSentences": split_flagged_extra,
        "splitKeptIds": split_kept_ids,
        # (E1) 對帳閉合：58（基線保留父句）＋5（切分多出）＋3（本輪新標）＝66 現行待聽核
        "newlyFlaggedThisRound": newly_flagged_parents,
        "newlyFlaggedThisRoundSentences": newly_flagged_sentences,
        "newlyFlaggedReasons": newly_flagged_reasons,
        "closureCheck": {
            "baselineFlagged": sum(1 for s in base if s.get("reviewNeeded")),
            "resolved": len(resolved),
            "keptFlaggedBase": len(kept_ids),
            "splitFlaggedExtraSentences": split_flagged_extra,
            "newlyFlaggedThisRoundSentences": newly_flagged_sentences,
            "total": len(kept_ids) + split_flagged_extra + newly_flagged_sentences,
            "flaggedSentences": flagged_sentences,
            "closed": (len(kept_ids) + split_flagged_extra + newly_flagged_sentences
                       == flagged_sentences),
        },
        "substantiveRows": len(substantive),
        "substantiveNewlyFlagged": len(sub_new),
        "substantiveAlreadyFlagged": len(sub_already),
        "substantiveNewIds": sorted(sub_new),
        "groupHitIds": sorted({b for b, _ in group_hits}),
        "groupKeywords": [kw for kw, _ in GROUPS],
        "revertNoteIds": sorted(revert_note_ids),
        "revertForcedIds": sorted(REVERT_IDS),
        "undecidedRuleIds": sorted(UNDECIDED_RULE_IDS),
        "quoteBalancedIds": quote_balanced,
        "ruleOccurrences": {f"{k[0]}→{k[1]}": v for k, v in rule_occ.items()},
        "ruleSentences": {f"{k[0]}→{k[1]}": sorted(v) for k, v in rule_sents.items()},
        "ruleSentenceHits": sum(len(v) for v in rule_sents.values()),
    }

    # (B4) Codex 批1 round-5 finding：拆句後 reviewNote 需隨文字重新定位——
    # 註記引用的疑詞若只存在於另一個子句，不可留在本子句（否則逐句疑點與待核統計失準）。
    for parent, xs in out_by_parent.items():
        if len(xs) < 2:
            continue
        for x in xs:
            note = x.get("reviewNote") or ""
            cited = re.findall(r"「(.+?)」", note)
            if not cited:
                continue
            missing = [k for k in cited if k not in x["text"]]
            if not missing:
                continue
            holders = [y["id"] for y in xs if all(k in y["text"] for k in cited)]
            half = "前半段" if xs.index(x) == 0 else "後半段"
            x["reviewNote"] = (f"本句為基線句 {parent} 的長句切分{half}；"
                               f"{'、'.join(f'「{k}」' for k in missing)} 等疑點位於 "
                               f"{'、'.join(holders) or parent}（本句未出現該詞）；"
                               "切點取自音窗證據，本句詞語未逐字聽核。")

    # ---- 組裝 paragraph（沿用基線結構與 heading）
    paragraphs = []
    for bp, sents in zip(base_paras, final_paras):
        p = {"id": bp["id"], "start": sents[0]["start"], "end": max(x["end"] for x in sents),
             "sentences": sents}
        if bp.get("heading"):
            p["heading"] = bp["heading"]
        paragraphs.append(p)
    apply_headings_overlay(paragraphs)

    total = sum(len(p["sentences"]) for p in paragraphs)
    review_needed = sum(1 for p in paragraphs for s in p["sentences"] if s["reviewNeeded"])

    out = dict(session)
    out["paragraphs"] = paragraphs
    out["sentencesFromSegments"] = total
    out["lastUpdated"] = now

    # ---- contentOverview：引文回查＋digest 重算
    flat = [s for p in paragraphs for s in p["sentences"]]
    by_id = {s["id"]: s for s in flat}
    co = json.loads(json.dumps(out["contentOverview"], ensure_ascii=False))
    for group in ("mainPoints", "discussionTopics", "referenceViews"):
        for item in co[group]:
            for ev in item["evidence"]:
                sid = ev["sentenceId"]
                if sid in by_id:
                    ev["quote"] = by_id[sid]["text"]
                else:
                    ev["quote"] = ""
            # 拆句者的後半句另立 evidence（Codex 批1 finding：原引文遺失 -2 句內容）；
            # 每個 item 的 evidence 上限為 3（scripts/content_overview_pipeline.mjs 的
            # INVALID_EVIDENCE_COUNT 規則），超額時只補到上限，其餘 -2 句仍存在正文。
            for ev0 in list(item["evidence"]):
                if len(item["evidence"]) >= 3:
                    break
                twin = by_id.get(str(ev0["sentenceId"]) + "-2")
                if twin:
                    item["evidence"].append({"sentenceId": twin["id"], "quote": twin["text"]})
    src = [{"id": s["id"], "text": s["text"],
            "heading": next((p.get("heading") or "" for p in paragraphs
                             if any(x["id"] == s["id"] for x in p["sentences"])), "")}
           for s in flat]
    digest = "sha256:" + hashlib.sha256(
        json.dumps(src, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
    co["sourceDigest"] = digest
    out["contentOverview"] = co

    (SESSION).write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (BUILD / "correction_ledger.json").write_text(
        json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (BUILD / "split_ledger.json").write_text(
        json.dumps(split_ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (BUILD / "build_report.json").write_text(
        json.dumps({"report": report, "resolved": resolved, "kept": kept,
                    "fillers": dict(filler_total),
                    "punctNormalised": punct_normalised,
                    "rules": {f"{k[0]}→{k[1]}": v for k, v in rule_total.items()},
                    "reconciliation": reconciliation,
                    "stats": {"sentences": total, "paragraphs": len(paragraphs),
                              "reviewNeeded": review_needed,
                              "baselineSentences": len(base),
                              "maxLen": max(len(s["text"]) for s in flat),
                              "rawTextConcat": sum(len(s["rawText"]) for s in flat)}},
                   ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    from proofread_20261216 import apply_build_overlay
    apply_build_overlay()

    print(json.dumps({
        "historicalBuildSentences": total, "paragraphs": len(paragraphs),
        "reviewNeeded": review_needed, "resolved": len(resolved), "kept": len(kept),
        "maxLen": max(len(s["text"]) for s in flat),
        "modes": dict(Counter(x["mode"] for x in ledger)),
        "splits": [(r["id"], r["method"], r["t"]) for r in report if r["action"] == "split"],
        "fillers": dict(filler_total),
        "rawTextConcat": sum(len(s["rawText"]) for s in flat),
        "baseRawTextConcat": sum(len(s["rawText"]) for s in base),
    }, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
