#!/usr/bin/env python3
"""Build courses/20261129-朝聖正行開示/sessions/session_04.json from the v4 candidate.

The v4 candidate (private project dir) is the single source of body text: this
script applies bounded_edits_04.json (punctuation and withdrawal of unsupported negation), then re-keys the candidate into the repo schema
(seg-NNNN / p-NNN ids, _meta, qualityReview, audioUrl), renames ids inside the
ledger/pending references, and asserts the 100%-rawText invariant:

    bare(join(rawText in sentence order)) == bare(join(raw ASR segment text))

so a run either reproduces the exact same characters as the original ASR or
fails loudly.

Usage:
  python3 reviews/evidence/20261129-朝聖正行開示/session_04_build/build_session_04.py \
    [--candidate <path to candidate/session_04.json>] [--out <session json>]

The contentOverview is injected by the summary pipeline (Stage 6) afterwards and
is preserved if the target file already carries one.
"""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
COURSE = REPO / "courses/20261129-朝聖正行開示"
DEFAULT_CANDIDATE = Path(
    "/home/henry/.gx10/projects/chaosheng-20261201-zhengjue/candidate/session_04.json")
RAW_ASR = REPO / "reviews/evidence/20261129-朝聖正行開示/raw_asr/session_04.raw_asr.json"
WINDOWS_DIR = REPO / "reviews/evidence/20261129-朝聖正行開示/session_04_build/windows"
WIN_IDS = sorted(p.stem for p in WINDOWS_DIR.glob("W*.json"))
WIN_COUNT = len(WIN_IDS)
WIN_SPAN = f"{WIN_IDS[0]}–{WIN_IDS[-1]}"

AUDIO_NAME = "2026.12.01 印度朝聖法師開示（正覺大塔）.mp3"
AUDIO_SHA = "46734b043632f7b5fcececeabb59b634818f94e5614144462be7918205ef5f31"
AUDIO_URL = ("https://gx10-2887.tail378c21.ts.net/audio/"
             "cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770/session_04.mp3")
TITLE = "2026.12.01 印度朝聖法師開示（正覺大塔）"

# 5 gaps: the 26.6 s chanting section plus the four 8–9 s ASR-free intervals the
# ASR check report listed as "suspected pauses, not window-verified".
GAPS = [
    {"start": 3.44, "end": 30.0,
     "note": "誦「南無本師釋迦牟尼佛」區段；whisper.cpp 未輸出，faster-whisper 音窗（W14）機器輸出佛號（未人耳核實），重複次數未定"},
    {"start": 361.16, "end": 370.2,
     "note": "8–9 秒無 ASR 段，疑為停頓；未逐窗重轉驗證，不宣稱為靜音，亦未補文"},
    {"start": 1005.17, "end": 1013.81,
     "note": "8–9 秒無 ASR 段，疑為停頓；未逐窗重轉驗證，不宣稱為靜音，亦未補文"},
    {"start": 1753.81, "end": 1761.81,
     "note": "8–9 秒無 ASR 段，疑為停頓；未逐窗重轉驗證，不宣稱為靜音，亦未補文"},
    {"start": 3390.87, "end": 3399.87,
     "note": "8–9 秒無 ASR 段，疑為停頓；未逐窗重轉驗證，不宣稱為靜音，亦未補文"},
]

SOURCE_DIVERGENCES = [
    {"start": 3.44, "end": 30.0, "audioWindow": "W14",
     "asr": "（raw 此區間無 segment；faster-whisper 音窗 W14 有誦「南無本師釋迦牟尼佛」）",
     "body": "南無本師釋迦牟尼佛",
     "note": "raw 此區間無 segment；W14 音窗有誦「南無本師釋迦牟尼佛」，次數未定"},
]

# 純發語詞句（呃／嗯／啊／欸…）不得單獨成句（WORKFLOW §3 口語冗詞清除），
# 但文字與 rawText 一字不刪：併入相鄰句，維持全篇字序。
MERGE_NEXT = {"s_0012": "啊？", "s_0178": "欸？", "s_0419": "欸？"}
MERGE_PREV = {"s_0197": "啊。"}
# raw ASR 於 2631.03／2634.03／2640.03 連續三次輸出同一問句（各約 3–6 秒）。
# 保留全部文字併為單一句，避免同一內容被當成三句；但「是否為講者實際重複三次」
# 沒有音窗或人工證據（同批 W01 已見 Whisper 重複退化），故合句後仍標待核，
# 見下方 REVIEW_OVERRIDES，不得在文件或註解寫成已確認的實際重複。
MERGE_CHAIN_PREV = ["s_0318", "s_0319"]

# 合句完成後仍須明示待核的句子（key 為 repo id）。
REVIEW_OVERRIDES = {
    "seg-0007": ("本句文字依 W01 音窗重寫（去重複區段），但該句讀在窗內位於絕對 116.94–148.26 秒，"
                 "超出本句 116.52–127.17 秒（時間涵蓋率 0.33）；時間碼沿用候選稿插值近似值，未重對時，"
                 "句界與時長待人工聽核定界。"
                 "（逐句時間涵蓋狀態見 correction_ledger.json 的 timeOverlap／timeNote。）"),
    "seg-0165": ("W23 音窗作「等到哪一天失智了」（1578.63–1582.30 秒），正文作「等到哪一天呢？」"
                 "並把「是，」併入下句；正文未採用音窗用字，兩者語意不同（失智／疑問語氣），待人工聽核。"),
    "seg-0397": ("raw「不是互牌相為」校為「不是互不相違」：牌→不、為→違 皆屬字形推定（W18 音窗仍作"
                 "「互牌相为」，未提供「不」）。此改動在「互」與「相違」之間置入否定，語義極性改變，"
                 "非單純別字，待人工聽核。"),
    "seg-0317": ("raw ASR 於 2631.03–2642.03 秒連續三次輸出同一問句；無音窗直證是否為講者"
                 "實際重複三次（疑 ASR 重複退化），待人工聽核。"),
    "seg-0411": ("W45 音窗（3378.09–3379.29 秒）機器輸出『七知自己做』，正文作『七支自己做啊』："
                 "「知→支」屬同音校字（七支供養），句末語氣詞「啊」在音窗輸出中無對應字，"
                 "屬無音窗直證的候選補字，待人工聽核。"),
}
if os.environ.get("NO_MERGE") == "1":  # 產生「併句前」對照稿，供 source-first raw-snapshot 用
    MERGE_NEXT, MERGE_PREV, MERGE_CHAIN_PREV = {}, {}, []

def inherit_review(target, absorbed):
    """被吸收句的待核資訊不得因合句消失。

    合句只動段界，不動文字；若被吸收的句子帶 reviewNeeded／reviewNote，併入後
    必須留在目標句上，否則公開待核清單會少列。本講六個被吸收句目前皆未標待核，
    但規則必須寫進程式，不能靠資料剛好沒有。
    """
    if not absorbed.get("reviewNeeded"):
        return
    target["reviewNeeded"] = True
    note = absorbed.get("reviewNote")
    if note:
        existing = target.get("reviewNote")
        target["reviewNote"] = f"{existing}；{note}" if existing else note


def reader_notice(paragraphs, sentences):
    flagged_n = sum(1 for s in sentences if s["reviewNeeded"])
    return (
        "本講逐字稿由 Mac 本機 whisper.cpp large-v3-turbo-q5_0（Metal，600 秒×6 段）初稿，"
        f"再以 GX10 faster-whisper large-v3-turbo 對 {WIN_COUNT} 個爭議時間窗（{WIN_SPAN}）重辨識核音、"
        "依法相與同音規則校字而成；全程未經人工逐句聽核，屬待閱校版，請以原音為準。"
        f"全文 {len(paragraphs)} 段 {len(sentences)} 句，其中 {flagged_n} 句明示待核（法相或同音推定而無音窗直證、幻覺去重、"
        "孤立殘句與結尾用字等），逐句說明見「待聽核清單」頁。已知缺文五處："
        "3.44–30.00 秒誦「南無本師釋迦牟尼佛」區段 whisper.cpp 未輸出（音窗機器輸出佛號（未人耳核實），重複次數未定）；"
        "361.16–370.20、1005.17–1013.81、1753.81–1761.81、3390.87–3399.87 秒四處 8–9 秒無 ASR 段，"
        "疑為停頓但未逐窗驗證，不宣稱為靜音、亦未補文。本講未做說話者分離，正文以單一講者呈現，"
        "現場應答與法師開示未逐輪標示，需要辨別輪次時請回原音。時間碼依 ASR 與候選稿插值推定，非人工對時；"
        "所有 parent 皆為粗時間定位，`timePrecision=interpolated` 者為區塊近似值；"
        "seg-0018 保留完整粗時間並補閱讀標點，未虛構子句時碼，raw 句間空隙仍在。"
        "W01／W14／W15 跨引擎差異與 W03／W26 超窗口輸出見公開待核頁來源分歧。"
        "衍生定位以 abs=start+clamp(relative,0,end-start) 後 round(秒,2)，僅裁限定位不改 raw，"
        "不能據此聲稱逐字精準或 gap-free。raw 末段終點 3467.47 秒為機器小數二位輸出，"
        "音長 3467.467667 秒；原檔保留，衍生定位先裁至音長再 round(秒,2)，二位顯示不代表新增可播放音訊。"
        "校稿報告中的 0.9614 為 difflib 文字相似度，"
        "不是音訊覆蓋率，本稿不宣稱音訊覆蓋率。humanListened 與 humanProofread 皆為 false。"
    )



def bare(text):
    return re.sub(r"[^\u4e00-\u9fffA-Za-z0-9]", "", text)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def plain_numbers(value):
    """Serialize integral floats as ints.

    The ASR timeline carries values like 30.0 that are semantically integers.
    Emitting them as ``30`` (not ``30.0``) keeps a rerun byte-identical to the
    committed session file; without this the JSON parses to the same object but
    the sha256 differs, so "rerun reproduces the staged file" would be false.
    """
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {k: plain_numbers(v) for k, v in value.items()}
    if isinstance(value, list):
        return [plain_numbers(v) for v in value]
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--candidate", default=str(DEFAULT_CANDIDATE))
    parser.add_argument("--out", default=str(COURSE / "sessions/session_04.json"))
    args = parser.parse_args()

    cand = json.loads(Path(args.candidate).read_text(encoding="utf-8"))
    raw = json.loads(RAW_ASR.read_text(encoding="utf-8"))["segments"]
    out_path = Path(args.out)
    previous_overview = None
    if out_path.exists():
        try:
            previous_overview = json.loads(out_path.read_text(encoding="utf-8")).get("contentOverview")
        except json.JSONDecodeError:
            previous_overview = None

    paragraphs = []
    sentences = []
    merged_log = []
    pending_prefix = None
    for p_index, para in enumerate(cand["paragraphs"], start=1):
        sents = []
        for sent in para["sentences"]:
            new_id = "seg-" + sent["id"].split("_")[-1]
            if sent["id"] in MERGE_NEXT:
                # 純發語詞句：暫存，併入下一個實際句子（文字與 rawText 皆保留）
                pending_prefix = (sent, new_id)
                continue
            entry = {
                "id": new_id,
                "start": sent["start"],
                "end": sent["end"],
                "text": sent["text"],
                "rawText": sent["rawText"],
                "reviewNeeded": bool(sent.get("reviewNeeded")),
                "timePrecision": sent.get("timePrecision", "segment"),
            }
            if sent.get("reviewNote"):
                entry["reviewNote"] = sent["reviewNote"]
            if pending_prefix is not None:
                filler, filler_id = pending_prefix
                inherit_review(entry, filler)
                entry["text"] = filler["text"] + entry["text"]
                entry["rawText"] = filler["rawText"] + entry["rawText"]
                entry["start"] = filler["start"]
                if entry["timePrecision"] == "segment":
                    entry["timePrecision"] = "interpolated"
                merged_log.append({"absorbed": filler_id, "into": new_id,
                                   "reason": "純發語詞句併入後句", "text": filler["text"]})
                pending_prefix = None
            # 併句：發語詞併入相鄰句、連續修辭重複併為一句；文字與 rawText 皆不刪。
            if sent["id"] in MERGE_PREV:
                prev = sents[-1]
                inherit_review(prev, sent)
                prev["text"] += sent["text"]
                prev["rawText"] += sent["rawText"]
                prev["end"] = sent["end"]
                if prev.get("timePrecision") == "segment":
                    prev["timePrecision"] = "interpolated"
                merged_log.append({"absorbed": sent["id"], "into": prev["id"],
                                   "reason": "純發語詞句併入前句", "text": sent["text"]})
                continue
            if sent["id"] in MERGE_CHAIN_PREV:
                prev = sents[-1]
                inherit_review(prev, sent)
                prev["text"] += sent["text"]
                prev["rawText"] += sent["rawText"]
                prev["end"] = sent["end"]
                if prev.get("timePrecision") == "segment":
                    prev["timePrecision"] = "interpolated"
                merged_log.append({"absorbed": sent["id"], "into": prev["id"],
                                   "reason": "raw ASR 連續三次相同輸出併為同句（文字全留；是否為講者實際重複未經音窗或人工確認）",
                                   "text": sent["text"]})
                continue
            sents.append(entry)
            sentences.append(entry)
        paragraphs.append({
            "id": f"p-{p_index:03d}",
            "heading": None,
            "start": sents[0]["start"],
            "end": sents[-1]["end"],
            "sentences": sents,
        })

    # 既有待核句的補充說明（不改變待核集合，只補逐句分歧揭露）。
    REVIEW_NOTE_APPEND = {
        "seg-0051": ("另：W21 音窗次序為「先把目標確定下來→問題是該怎麼做→先把目標確定下來」，"
                     "正文把「問題是該怎麼做」移到他句（seg-0052）之後兩次重複之間不再出現，"
                     "與音窗次序不同，待人工聽核定序。"),
    }
    for _s in sentences:
        if _s["id"] in REVIEW_OVERRIDES:
            _s["reviewNeeded"] = True
            _s["reviewNote"] = REVIEW_OVERRIDES[_s["id"]]
        elif _s["id"] in REVIEW_NOTE_APPEND and _s.get("reviewNeeded"):
            _s["reviewNote"] = (_s.get("reviewNote") or "") + REVIEW_NOTE_APPEND[_s["id"]]

    # Bounded, auditable reading edits: punctuation only, except withdrawing an
    # unsupported negation. Never split clocks or touch the private candidate.
    edits = json.loads((Path(__file__).parent / "bounded_edits_04.json").read_text())
    for row in sentences:
        replacement = edits["punctuation"].get(row["id"])
        if replacement is not None:
            assert bare(replacement) == bare(row["text"]), row["id"]
            row["text"] = replacement
        if row["id"] == "seg-0397":
            assert "互不相違" in row["text"]
            row["text"] = row["text"].replace("互不相違", "互牌相違")
        if row["id"] in edits["reviewNotes"]:
            row["reviewNeeded"] = True
            row["reviewNote"] = edits["reviewNotes"][row["id"]]
    assert "".join(s["rawText"] for s in sentences) == "".join(s["text"] for s in raw)

    # 100% rawText fidelity: characters only, order preserved, zero additions.
    joined_rawtext = bare("".join(s["rawText"] for s in sentences))
    joined_asr = bare("".join(seg["text"] for seg in raw))
    if joined_rawtext != joined_asr:
        raise SystemExit(
            f"rawText invariant violated: {len(joined_rawtext)} vs {len(joined_asr)} chars")

    # Publish the actual cross-engine sources, not private-context assertions.
    divergences = []
    notes = {
        "W01": "raw 116.52–150.12 秒重複退化；正文採 W01 問句但沿用候選粗時間，並非逐字對時。W01 116.94–148.26 是涵蓋整個機器 segment 的外框，不是子句精準時碼。",
        "W14": "W14 輸出三次佛號（7.04–28.40 秒），raw 3.44–30 秒無段，但下一段起首含一次佛號。保留 rawText 和既有正文，不補算誦念次數、不宣稱時間位置已核定。",
        "W15": "raw 的「唱歌」與 W15「懺悔」不同，正文採機器音窗的懺悔；持文／持聞未確定，不以經文旁證冒充同場原話。",
        "W03": "音窗輸出末段 39.66–41.66 秒超出輸入 40 秒。原輸出不改；衍生定位才 clamp 到 0–40 秒。字詞是否真在界內不能由 clipping 證明。",
        "W26": "音窗輸出末段 15.38–17.42 秒超出輸入 17 秒。原輸出不改；衍生定位才 clamp 到 0–17 秒。團／人差異仍待聽核。",
    }
    for wid, note in notes.items():
        w = json.loads((Path(__file__).parent / f"windows/{wid}.json").read_text())
        a, z = w["_window"]["start"], w["_window"]["end"]
        divergences.append({"start": a, "end": z, "audioWindow": wid,
            "asr": "".join(c["text"] for c in raw if c["start"] < z and c["end"] > a),
            "windowOutput": "".join(c["text"] for c in w["segments"]),
            "body": "".join(c["text"] for c in sentences if c["start"] < z and c["end"] > a),
            "note": note + " 以上列出相交 parent 全文，含窗外文字，不是逐字窗內對齊。"})
    flagged = [s for s in sentences if s["reviewNeeded"]]
    duration = float(cand["audio"]["duration"])

    session = {
        "sessionId": "session_04",
        "title": TITLE,
        "mediaType": "audio/mp3",
        "lastUpdated": "2026-12-02 07:00",
        "publicationState": "candidate-review-required",
        "audioAvailable": True,
        "durationSec": duration,
        "paragraphs": paragraphs,
        "_meta": {
            "pipeline": "asr-only (no base text, no LLM proofreading)",
            "pipeline_stage": "candidate",
            "candidateReviewRequired": True,
            "noBaseText": True,
            "baseText": None,
            "baseTextRole": None,
            "outlineRef": None,
            "instructor": "如性法師",
            "lectureTitle": TITLE,
            "lectureDate": "2026-12-01",
            "venue": "印度菩提迦耶・正覺大塔",
            f"engine": f"whisper.cpp-large-v3-turbo-q5_0-metal（初稿）＋ faster-whisper-large-v3-turbo（{WIN_COUNT} 音窗核音）",
            "engineDetail": {
                "asr": "whisper.cpp large-v3-turbo-q5_0 (Metal, 6×600s chunks)",
                "asrEndpoint": "Mac 本機 whisper.cpp（初稿）；GX10 whisper-gpu-service:8010（faster-whisper large-v3-turbo 音窗）",
                "chunkSeconds": 600,
                "opencc": "s2twp",
                "llm_proofread": False,
                "alignment": f"無同講官方底本；{WIN_COUNT} 個爭議時間窗（{WIN_SPAN}）以 faster-whisper large-v3-turbo 重辨識核音，逐條對照見 ledger；0.9614 為 difflib 文字相似度，非音訊覆蓋率",
                "rescuedWindows": WIN_IDS,
                "largeV3WindowEvidence": f"{WIN_COUNT} 音窗（{WIN_SPAN}）原始輸出見 reviews/evidence/20261129-朝聖正行開示/session_04_build/windows/",
            },
            "audioSource": {
                "originalFileName": AUDIO_NAME,
                "sha256": AUDIO_SHA,
                "durationSec": duration,
                "published": True,
                "note": "音檔由 GX10 自托管串流（/var/www/remote-audio/20261129-chaosheng-zhengxing/session_04.mp3），不進 Git。",
                "url": AUDIO_URL,
            },
            "rawAsrEvidence": {
                "path": "reviews/evidence/20261129-朝聖正行開示/raw_asr/session_04.raw_asr.json",
                "sha256": sha256(RAW_ASR),
                "producer": "Mac 備援 whisper.cpp large-v3-turbo-q5_0-metal，600 秒×6 chunks，618 segments",
                "note": f"rawText 為 raw ASR 逐段原字與標點（本 builder 不作任何簡繁或標點轉換，精確串接驗證）；{len(sentences)} 句 rawText 依序串接去標點後與 618 段 raw ASR 依序串接完全相同（{len(joined_rawtext)} 字），零增刪。",
            },
            "headingAnchored": False,
            "sentencesFromSegments": len(raw),
            "textNormalization": "rawText 精確保留 merged raw ASR 原字與標點；正文 text 另做同音／法相校字、合句、去冗詞與全形標點，逐條 before/after 見 ledger。",
            "untranscribedGapCount": len(GAPS),
            "untranscribedGapSeconds": round(sum(g["end"] - g["start"] for g in GAPS), 2),
            "untranscribedGapNote": "3.44–30.00s 為誦佛號區段（音窗機器輸出佛號（未人耳核實）、次數未定）；其餘四處 8–9 秒疑為停頓，未逐窗驗證，不宣稱為靜音。",
            "speakerMarking": {
                "untranscribedGaps": GAPS,
                "speakerNote": "單一說法者，未做說話者分離；聽眾簡短應答亦併入正文，輪次需回原音辨認。",
            },
        },
        "qualityReview": {
            "humanProofread": False,
            "humanListened": False,
            "readerNotice": reader_notice(paragraphs, sentences),
            "consolidatedReview": {
                "at": "2026-12-02",
                "changes": f"v4 候選整編為 repo schema：id 改 seg-NNNN／p-NNN，正文依 bounded_edits_04.json 補標點並撤回無直證否定，rawText 逐字不變；{len(flagged)} 句明示待核。",
                "evidenceType": f"raw ASR（618 段）、{WIN_COUNT} 個 faster-whisper large-v3-turbo 音窗（{WIN_SPAN}）、逐條 correction ledger、ASR 檢查報告",
                "reviewNeededCount": len(flagged),
                "rawTextUnchanged": True,
                "publicationState": "candidate-review-required",
                "rawTextNote": f"rawText 與保存的 merged raw 原字及標點串接完全相同；未刪字、未增字、未改詞序。全 {len(sentences)} 句 rawText 依序串接去標點後與 raw ASR 618 段串接完全相同。",
                "segmentationMerges": merged_log,
                "sourceDivergences": divergences,
                "sentenceCount": len(sentences),
            },
            "reviewPage": "lecture_04_quality_review.html",
        },
        "audioUrl": AUDIO_URL,
        "sentencesFromSegments": True,
    }
    if previous_overview:
        session["contentOverview"] = previous_overview

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(plain_numbers(session), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8")
    print(json.dumps({
        "out": str(out_path),
        "paragraphs": len(paragraphs),
        "sentences": len(sentences),
        "reviewNeeded": len(flagged),
        "rawTextChars": len(joined_rawtext),
        "sha256": sha256(out_path),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
