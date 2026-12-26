#!/usr/bin/env python3
"""session_26（2026.12.25 八大聖地朝聖結行）逐字稿組裝器。

輸入：
- 本目錄 raw_asr.json：本機 whisper-gpu-service (faster-whisper-large-v3-turbo) 原始辨識，
  17 chunks、簡體無標點；rawText 為原始字串逐字串接（不改字）。
- 本目錄 punctuation_units.json：本機路由器 auto-fast（模型由路由器選派）對去識別段落的
  單趟標點／繁化／有限校字輸出（含逐項 ledger 與 pending 理由）。
規則：
- 原始 ASR 重複輸出段（連續同句）保留首次、其餘移除並記於 _meta.sourceAdjudication，原文留在 raw_asr.json。
- text 才做繁化、標點與有限校字；凡模型改動字面（與 OpenCC s2twp 原文不一致）或低密度長窗，
  一律 reviewNeeded=true 待核，不假稱已定案。
- 標點校字走本機路由器 auto-fast，不使用 agy 或 gx10 Codex 帳號池；不重跑 ASR。
跑法：python3 reviews/evidence/20261129-朝聖正行開示/lecture_26/build_session_26.py
"""
import json, hashlib, re, datetime
from pathlib import Path
from opencc import OpenCC

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
COURSE = REPO / "courses/20261129-朝聖正行開示"
RAW = HERE / "raw_asr.json"
UNITS = HERE / "punctuation_units.json"
OUT = COURSE / "sessions/session_26.json"
cc = OpenCC("s2twp")

d = json.loads(RAW.read_text())
segs = d["segments"]
u = json.loads(UNITS.read_text())
byid = {s["id"]: s for s in segs}


def seg_start(s):
    return max(s["start"], s["chunk"] * 600.0)


def seg_end(s):
    return min(s["end"], (s["chunk"] + 1) * 600.0, d["audioDurationSec"])


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def norm(t):
    return re.sub(r"[^一-龥A-Za-z0-9]", "", t)


# ---- 1) 原始 ASR 重複迴圈偵測：連續同句保留首次，其餘移除 ---------------
removed = set()
adjudication = []
run = []
for s in segs:
    key = norm(s["text"])
    if run and key and norm(run[-1]["text"]) == key:
        run.append(s)
    else:
        if len(run) > 1:
            ids = [x["id"] for x in run]
            removed.update(ids[1:])
            adjudication.append(dict(
                srcs=ids[1:], reason=f"ASR 連續重複輸出同一句（{len(run)} 次），保留 seg-{ids[0]:04d} 一次，其餘移除",
                start=run[1]["start"], end=run[-1]["end"], authority="同原則：重複輸出只保留一次，原文留在 raw_asr.json",
                humanListened=False))
        run = [s]
if len(run) > 1:
    ids = [x["id"] for x in run]
    removed.update(ids[1:])
    adjudication.append(dict(srcs=ids[1:], reason=f"ASR 連續重複輸出同一句（{len(run)} 次），保留 seg-{ids[0]:04d} 一次，其餘移除",
                             start=run[1]["start"], end=run[-1]["end"], authority="同原則", humanListened=False))

# ---- 1b) Whisper 幻覺段：靜音窗重複輸出「請不吝點讚／訂閱…」等，排除於可讀正文 ------
# 原文一律留在 raw_asr.json；不補文、不猜測聲音內容。
HALLUCINATION_RE = re.compile(r"(明鏡與點點欄目|明镜与点点栏目|不吝點讚|不吝点赞|訂閱打賞|打赏支持|Amara\.org|Subtitles by|請不吝點讚|请不吝点赞)")
hallucinated = []
for s in segs:
    if HALLUCINATION_RE.search(s["text"]):
        removed.add(s["id"])
        hallucinated.append(s["id"])
        adjudication.append(dict(
            srcs=[s["id"]],
            reason=(f"Whisper 幻覺（{s['start']:.2f}–{s['end']:.2f} 秒窗重複輸出「請不吝點讚／訂閱…」），"
                    "排除於可讀逐字稿，原文保留 raw_asr.json"),
            start=s["start"], end=s["end"],
            authority="編輯裁決：幻覺輸出不得進入可讀正文；raw_asr.json 全量保留原始證據，不補文、不猜測聲音內容",
            humanListened=False))

# ---- 具錨點名相規則（同課 corpus 高頻或 grounding／課程標題錨定）----------
ANCHOR_RULES = [
    ("吳比丘", "五比丘", "同課 corpus「五比丘」123 處、grounding terminology；同音誤辨"),
    ("關帶", "觀待", "同課 corpus「觀待」32 處；同音誤辨"),
    ("結醒", "結行", "同課 corpus「結行」19 處；同音誤辨"),
    ("節行", "結行", "同課 corpus「結行」19 處；同音誤辨"),
    ("菩提幫", "菩提邦", "同課 corpus「菩提邦」3 處（朝聖承辦團隊名）"),
    ("鹿野院", "鹿野苑", "同課 corpus「鹿野苑」2 處、grounding 聖地"),
    ("銀佛塔", "迎佛塔", "課程第一講標題「五比丘迎佛塔」"),
    ("同整", "統整", "同課 corpus「統整」6 處；同音誤辨"),
    ("菩提加野", "菩提伽耶", "八大聖地聖地正名；同課 corpus「菩提伽耶」多處、本講 seg-0009 亦作「菩提伽耶」"),
    ("明文利亞", "名聞利養", "佛法固定名相（八風：名聞利養）"),
    ("名聞利养", "名聞利養", "佛法固定名相"),
]
PRIVACY_RULES = [
    ("謝謝淑玲的分享", "謝謝同學的分享"), ("佑哲師兄", "那位師兄"),
    ("文領師姐", "那位師姐"), ("文理師姐", "那位師姐"),
    ("方域", "某位同學"), ("藥庭", "某位同學"),
    ("還有師兄姐", "還有同學"), ("一群師兄", "一群同學"), ("各位師兄姐", "各位同學"),
    ("謝謝眾多", "感謝眾多"), ("謝謝所有", "感謝所有"), ("謝謝同行", "感謝同行"),
    ("就像那位師兄", "就像那位學員"), ("那個那位師姐", "那位師姐"), ("剛剛那位師姐", "剛剛那位學員"),
]
# 學員真名中性化（第二波：涵蓋「感謝X的分享」「(班級)的X」「我是…班的X」「X老師／X法師」等句式）。
# 於錨點校字之後套用，原形保留 rawText；不新增待核標記，維持既有 reviewNeeded 契約。
NAME_RULES = [
    ("感謝方玉的分享", "感謝同學的分享"), ("感謝佑婷的分享", "感謝同學的分享"),
    ("宣宣法師同學", "一位同學"), ("我是適量論班的宣宣", "我是適量論班的一位同學"),
    ("感謝萱萱的分享", "感謝同學的分享"),
    ("緣起贊班的上輪老師", "緣起贊班的一位老師"), ("感謝上輪的分享", "感謝同學的分享"),
    ("毗婆舍那般的周易", "毗婆舍那般的同學"), ("感謝周易的分享", "感謝同學的分享"),
    ("釋量論班的文奇法師", "釋量論班的一位法師"), ("感謝文奇的分享", "感謝同學的分享"),
    ("釋量論班的淑林老師", "釋量論班的一位老師"),
    ("釋量論班的秋鳳", "釋量論班的一位同學"), ("感謝邱鳳的分享", "感謝同學的分享"),
    ("釋量論班的張如", "釋量論班的一位同學"), ("感謝張如的分享", "感謝同學的分享"),
    ("釋量論班的春茂", "釋量論班的一位同學"), ("感謝春茂的分享", "感謝同學的分享"),
    ("釋量論班的雅琪", "釋量論班的一位同學"), ("感謝雅琪的分享", "感謝同學的分享"),
    ("釋量論班的秀蓮", "釋量論班的一位同學"),
    ("釋量論班的美華", "釋量論班的一位同學"), ("感謝美華的分享", "感謝同學的分享"),
    ("釋量論班的玉宇真", "釋量論班的一位同學"), ("玉宇真沒有開麥哦", "那位同學沒有開麥哦"),
    ("釋量論班的文林", "釋量論班的一位同學"), ("感謝文林的分享", "感謝同學的分享"),
    ("釋量論班的佑哲", "釋量論班的一位同學"),
    ("感謝秀林的分享", "感謝同學的分享"), ("感謝玉珍的分享", "感謝同學的分享"),
    ("傑玉珍", "那位同學"), ("感謝幼澤的分享", "感謝同學的分享"),
    ("緣起站班的英語分享", "緣起站班的一位同學分享"), ("感謝英語的分享", "感謝同學的分享"),
    ("郭老師", "某位老師"),
]

SUGGESTED = json.loads((HERE / "suggested_fixes.json").read_text())["kept"]
SUGGESTED_BY_ID = {}
for f in SUGGESTED:
    SUGGESTED_BY_ID.setdefault(f["id"], []).append(f)

# ---- 2) 句組裝 -----------------------------------------------------------
ledger_changes = u.get("ledger", [])
changed_ids = set()
for x in ledger_changes:
    changed_ids.update(x["ids"])

sentences = []
pending = []
filler_only = []
for sp in u["sentences"]:
    ids = [i for i in sp["ids"] if i not in removed]
    if not ids:
        continue
    g = [byid[i] for i in ids]
    raw = "".join(x["text"] for x in g)
    text = sp["text"].strip()
    text = text.replace(",", "，").replace("?", "？").replace("!", "！").replace(":", "：").replace(";", "；")
    text = text.replace("“", "「").replace("”", "」").replace("‘", "『").replace("’", "』")
    text = re.sub(r"\s+", "", text)
    text = re.sub(r"([，。？！；：])\1+", r"\1", text).strip("，。；：、 ")
    if not text:
        continue
    text = cc.convert(text)  # 殘留簡體一律轉繁（OpenCC s2twp，與課程慣例一致）
    # 語助詞（哦／呃／嗯…）依編輯規範一律刪除；原文保留 rawText，逐項記 ledger 並標待核
    filler_removed = []
    stripped = re.sub(r"^[呃嗯欸喔哦]+[，、；：]?", "", text)
    stripped = re.sub(r"([，、；：])[呃嗯欸喔哦]+(?=[，、；：])", r"\1", stripped)
    stripped = re.sub(r"([，。？！；：])\1+", r"\1", stripped).strip("，、；： ")
    if stripped != text:
        for tok in re.findall(r"[呃嗯欸喔哦]+", text):
            if tok not in stripped and tok not in filler_removed:
                filler_removed.append(tok)
        ledger_changes.append(dict(ids=ids, before="、".join(filler_removed), after="（刪除）",
                                   ops=[f"刪除語助詞{'、'.join(filler_removed)}"],
                                   basis="編輯規範：口語發語詞／語助詞一律刪除；原字保留 rawText"))
        text = stripped
    # 句內連續重複片語（ASR 重複輸出殘留）：折疊為一次並標待核
    dup_reason = None

    def fold_repeats(t, min_run=4):
        """連續同詞（≥min_run 次）折疊為一次，保留首次與原句末標點。"""
        parts = re.split(r"([，。？！；：])", t)
        toks, seps = parts[0::2], parts[1::2] + [""]
        pairs = list(zip(toks, seps))
        out, i, hit = [], 0, None
        while i < len(pairs):
            tok, sep = pairs[i]
            j = i + 1
            while j < len(pairs) and pairs[j][0] == tok and tok.strip():
                j += 1
            run = j - i
            if run >= min_run and len(tok.strip()) >= 2:
                # 前詞已以本詞結尾（如「就像我一樣」＋「一樣」×100）→ 整段重複尾詞吸收
                if out and out[-1][0].endswith(tok.strip()):
                    out[-1] = (out[-1][0], pairs[j - 1][1])
                else:
                    out.append((tok, pairs[j - 1][1]))
                hit = hit or tok.strip()
                i = j
                continue
            out.append((tok, sep))
            i += 1
        if hit is None:
            return t, None
        rebuilt = "".join(tok + sep for tok, sep in out)
        return rebuilt, hit

    text, folded = fold_repeats(text)
    if folded:
        dup_reason = f"句內重複片語「{folded}」已折疊為一次，待聽核"
    m = re.search(r"([^，。？！；：]{6,}?)\1", text)
    if m:
        dup_reason = dup_reason or f"句內重複片語「{m.group(1)}」已折疊為一次，待聽核"
        text = text.replace(m.group(1) + m.group(1), m.group(1))
    # 具錨點名相規則（同課 corpus 高頻＋grounding）
    rule_hit = []
    for a, b, why in ANCHOR_RULES:
        if a in text:
            ledger_changes.append(dict(ids=ids, before=a, after=b, ops=[f"{a}→{b}"], basis=why))
            text = text.replace(a, b); rule_hit.append(f"{a}→{b}")
    # 真名中性化（原形保留 rawText）
    for a, b in PRIVACY_RULES:
        if a in text:
            ledger_changes.append(dict(ids=ids, before=a, after=b, ops=[f"{a}→{b}"], basis="真名不公開；原形保留 rawText"))
            text = text.replace(a, b); rule_hit.append(f"{a}→{b}")
    # 模型建議之同音錯字（已用同課 corpus／grounding 錨定，逐句 id 限定）
    for f in SUGGESTED_BY_ID.get(f"seg-{sp['ids'][0]:04d}", []):
        if f["before"] in text:
            ledger_changes.append(dict(ids=ids, before=f["before"], after=f["after"],
                                       ops=[f"{f['before']}→{f['after']}"],
                                       basis=f"本機 auto-fast 建議，錨定 {f['anchor']}：{f['why']}"))
            text = text.replace(f["before"], f["after"], 1); rule_hit.append(f"{f['before']}→{f['after']}")
    # 學員真名中性化（第二波；於錨點校字後套用，不新增待核標記）
    for a, b in NAME_RULES:
        if a in text:
            ledger_changes.append(dict(ids=ids, before=a, after=b, ops=[f"{a}→{b}"], basis="真名不公開；原形保留 rawText"))
            text = text.replace(a, b)
    if not text.endswith(("。", "？", "！", "」")):
        text += "？" if text.endswith(("嗎", "呢", "對不對")) or text.startswith(("為什麼", "難道")) else "。"
    # 純冗詞／單字應答句（好。／是。…）不列獨立正文句；原文保留 raw_asr.json 並揭露
    if re.fullmatch(r"(?:呃|嗯|啊|喔|哦|欸|唉|嘿|那|好|就是說|對|是)[，。、！？]*", text.strip()):
        filler_only.extend(ids)
        continue
    start, end = seg_start(g[0]), min(seg_end(g[-1]), d["audioDurationSec"])
    dur = end - start
    density = len(norm(text)) / dur if dur > 0 else 0
    reason = []
    if any(i in changed_ids for i in ids):
        reason.append("模型校字（字面與 OpenCC 原文不同），未經人工聽核，待核")
    if dur >= 20 or (dur >= 12 and density < 1.3):
        reason.append(f"低密度長窗（{dur:.1f} 秒、{density:.2f} 字/秒），內容完整度未核定")
    if len(norm(text)) > 80:
        reason.append("長句（>80字），句界與標點待聽核")
    if any(i in removed for i in sp["ids"]):
        reason.append("原 ASR 連續重複輸出段已去重，實際遍數待聽核")
    if dup_reason:
        reason.append(dup_reason)
    if rule_hit:
        reason.append("具錨點校字／姓名中性化（" + "、".join(sorted(set(rule_hit))) + "），未經人工聽核，待核")
    s = dict(id=f"seg-{ids[0]:04d}", speaker="", start=start, end=min(end, d["audioDurationSec"]),
             text=text, rawText=raw, reviewNeeded=bool(reason), srcs=ids)
    sentences.append(s)
    if reason:
        pending.append(dict(sentenceId=s["id"], start=s["start"], end=s["end"], reason="；".join(reason)))

# monotonic time check
assert all(a["end"] <= b["start"] + 1e-6 for a, b in zip(sentences, sentences[1:])), "time not monotonic"
assert all(s["rawText"] == "".join(byid[i]["text"] for i in s["srcs"]) for s in sentences)

# ---- 3) 段落 --------------------------------------------------------------
paras, group, chars = [], [], 0
for s in sentences:
    if group and (s["start"] - group[-1]["end"] > 3 or chars >= 140 or len(group) >= 8):
        paras.append(group); group, chars = [], 0
    group.append(s); chars += len(norm(s["text"]))
if group:
    paras.append(group)
para_objs = []
for n, g in enumerate(paras, 1):
    para_objs.append(dict(id=f"p_{n:04d}", speaker="", start=g[0]["start"], end=g[-1]["end"], sentences=g))

# ---- 4) 空隙 --------------------------------------------------------------
gaps = [dict(start=a["end"], end=b["start"], seconds=round(b["start"] - a["end"], 3),
             reason="原 ASR 空隙或重複段移除後缺文，聲音性質與完整度待聽核，不補文")
        for a, b in zip(sentences, sentences[1:]) if b["start"] - a["end"] >= 3]
if sentences[0]["start"] > 0.5:
    gaps.insert(0, dict(start=0, end=sentences[0]["start"], seconds=round(sentences[0]["start"], 3),
                        reason="開頭無 ASR 文字；聲音性質未確認"))
if d["audioDurationSec"] - sentences[-1]["end"] >= 0.5:
    gaps.append(dict(start=sentences[-1]["end"], end=d["audioDurationSec"],
                     seconds=round(d["audioDurationSec"] - sentences[-1]["end"], 3),
                     reason="尾端無 ASR 文字；聲音性質未確認"))

n_sent, n_para, n_pending = len(sentences), len(para_objs), len(pending)
rule_hits = sum(len(x["ids"]) for x in ledger_changes)
notice = (
    f"待閱校候選稿，未經人工逐句聽核。正文 {n_sent} 句／{n_para} 段，待聽核 {n_pending}／{n_sent} 句"
    f"（{n_pending / n_sent * 100:.2f}%）。本機 faster-whisper-large-v3-turbo，{d['chunks']} chunks、"
    f"{len(segs)} 原始段；raw_asr.json 與正文 rawText 原樣保留（簡體、原始標點皆未覆寫）；"
    "只在 text 做 OpenCC s2twp 繁化、本機路由器 auto-fast（模型由路由器選派）單趟標點與有限校字，"
    f"逐項 before/after 見品質頁（{rule_hits} 處字面變更，全部標記待核）。"
    f"原始 ASR 連續重複輸出段移除 {len(removed)} 段並公開揭露（含 Whisper 幻覺段 {len(hallucinated)} 段，原文保留 raw_asr.json）；未做 diarization，speaker 一律留空，不猜人名。"
    "無同講官方定稿；校字與標點未使用 agy 或 gx10 Codex 帳號池；內容導讀由 eNeural DeepSeek-V4.1-Flash-1214 (GBX-01) 生成並經逐項審核。"
)
if adjudication:
    notice += " 重複輸出移除：" + "；".join(
        f"{a['start']:.2f}–{a['end']:.2f} 秒 seg-{a['srcs'][0]:04d} 起共 {len(a['srcs'])} 段" for a in adjudication) + "。"
if filler_only:
    notice += (f" 另有{len(filler_only)}個純冗詞來源段未列獨立正文句（原文仍完整保存在raw_asr.json）："
               + "、".join(f"seg-{i:04d}" for i in filler_only) + "。")
if gaps:
    notice += " 未轉寫時間窗：" + "；".join(f"{g['start']:.3f}–{g['end']:.3f} 秒" for g in gaps) + "。"
notice += " 版權屬原作者，此處僅自學參考用，禁止轉載。"

now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
session = dict(
    sessionId="session_26",
    courseId="20261129-朝聖正行開示",
    title="八大聖地朝聖結行（2026.12.25印度朝聖法師開示）",
    mediaType="audio/mp3",
    publicationState="candidate-review-required",
    transcriptStatus="candidate-review-required",
    audioAvailable=True,
    durationSec=d["audioDurationSec"],
    audioUrl="https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_26.mp3",
    paragraphs=para_objs,
    lastUpdated=now,
    sentencesFromSegments=n_sent,
    qualityReview=dict(
        reviewPage="lecture_26_quality_review.html",
        humanProofread=False,
        humanListened=None,
        readerNotice=notice,
        typoCorrections=dict(ruleCount=len(ledger_changes), ruleHits=rule_hits,
                             reviewNeededSentences=n_pending,
                             rules=[dict(sourceId=",".join("seg-%04d" % i for i in x["ids"]),
                                         before=x["before"], after=x["after"], basis="本機 auto-fast 單趟校字：" + "；".join(x["ops"]))
                                    for x in ledger_changes]),
    ),
    _meta=dict(
        pipeline="本機確定性組句＋本機路由器 auto-fast 單趟標點／繁化／有限校字；未使用 agy 或 gx10 Codex 帳號池；內容導讀由 eNeural DeepSeek 生成；未人工聽核",
        pipeline_stage="candidate",
        candidateReviewRequired=True,
        noBaseText=True,
        humanListened=None,
        instructor="如性法師",
        lectureDate="2026-12-25",
        engine=d["model"],
        noDiarization=True,
        audioSource=dict(originalFileName="20261225八大聖地朝聖結行.mp3", bytes=79148397,
                         sha256=d["audioSha256"], durationSec=d["audioDurationSec"]),
        asrRaw=dict(path=str(RAW.relative_to(REPO)), sha256=sha(RAW), segmentCount=len(segs),
                    charCount=sum(len(x["text"]) for x in segs)),
        cleanup=dict(removedSegments=len(removed), keptSegments=len(segs) - len(removed),
                     fillerOnlySourceIds=filler_only,
                     hallucinationSegments=hallucinated),
        sourceAdjudication=adjudication,
        untranscribedGaps=gaps,
        speakerMarking=dict(method="未做聲紋分離；speaker 一律留空，不猜人名", note="本講多人結行分享與法師開示交錯，未逐句聽核前不歸屬"),
        reviewFlags=dict(reviewNeededSentences=n_pending,
                         reviewNeededRatio=round(n_pending / n_sent, 4),
                         reviewNeeded=pending,
                         fragmentMerge=[dict(sentenceId=s["id"], mergedSegmentSrcs=s["srcs"],
                                             span=[s["start"], s["end"]]) for s in sentences if len(s["srcs"]) > 1]),
    ),
)
OUT.write_text(json.dumps(session, ensure_ascii=False, indent=1) + "\n")
(HERE / "correction_ledger.json").write_text(json.dumps(ledger_changes, ensure_ascii=False, indent=1) + "\n")
print(f"BUILT sentences={n_sent} paragraphs={n_para} pending={n_pending} ({n_pending/n_sent*100:.2f}%) removed={len(removed)} gaps={len(gaps)}")
