#!/usr/bin/env python3
"""session_26 註冊同步：course.json / catalog.json / src/stores/course.ts。

session_26（2026.12.25 八大聖地朝聖結行，displayOrder 26 排最後）。
揭露文字由 session_26.json 實值計算；correction-dates.html 由 scripts/course_correction_dates.mjs 重生成。
"""
import json, datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = str(HERE.parents[3])
CD = f"{REPO}/courses/20261129-朝聖正行開示"
NOW = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
MARK = "第二十六講（2026.12.25 八大聖地朝聖結行）"
TITLE = "八大聖地朝聖結行（2026.12.25印度朝聖法師開示）"

S = json.load(open(f"{CD}/sessions/session_26.json", encoding="utf-8"))
sents = [x for p in S["paragraphs"] for x in p["sentences"]]
n_sent, n_para = len(sents), len(S["paragraphs"])
n_rn = sum(1 for x in sents if x["reviewNeeded"])
qc = S["qualityReview"]["typoCorrections"]
meta = S["_meta"]

DISCLOSURE = (
    f"{MARK}為待閱校版，{n_rn}／{n_sent} 句待聽核（{n_rn / n_sent * 100:.2f}%），未經人工逐句聽核；"
    f"本機 faster-whisper-large-v3-turbo，{meta['asrRaw']['segmentCount']} 原始段、"
    f"{S['durationSec']} 秒（{S['durationSec'] / 60:.1f} 分）；rawText 逐字保留；"
    f"text 僅 OpenCC s2twp 繁化、本機路由器 auto-fast（模型由路由器選派）單趟標點與有限校字（{qc['ruleHits']} 處字面變更，全數標記待核）；"
    f"原始 ASR 連續重複輸出與 Whisper 幻覺段移除 {meta['cleanup']['removedSegments']} 段並公開揭露"
    f"（幻覺段 {len(meta['cleanup'].get('hallucinationSegments', []))} 段，原文保留 raw_asr.json）；"
    f"純冗詞來源段 {len(meta['cleanup'].get('fillerOnlySourceIds', []))} 段未列獨立正文句；"
    f"未做 diarization、speaker 留空；"
    f"逐項 before/after 見該講品質頁；未使用 agy 或 gx10 Codex 帳號池；內容導讀由 eNeural DeepSeek-V4.1-Flash-1214 (GBX-01) 生成並經逐項審核。"
    " 版權屬原作者，此處僅自學參考用，禁止轉載。"
)


def strip_previous(text):
    i = text.find(MARK)
    return text[:i].rstrip() if i >= 0 else text.rstrip()


# ---- course.json -----------------------------------------------------------
cj = json.load(open(f"{CD}/course.json", encoding="utf-8"))
if not any(s["sessionId"] == "26" for s in cj["sessions"]):
    entry = {
        "sessionId": "26",
        "displayOrder": 26,
        "title": TITLE,
        "date": "2026-12-25",
        "dateBasis": "音檔檔名日期",
        "summary": "2026.12.25 印度朝聖結行：學員依朝聖行程輪流分享心得，並有法師指導與總結。（ASR 待閱校讀者版，未經人工聽核）",
        "lastUpdated": S["lastUpdated"],
        "jsonUrl": "courses/20261129-朝聖正行開示/sessions/session_26.json",
        "mediaType": "audio/mp3",
        "durationSec": S["durationSec"],
        "status": "candidate",
        "publicationState": "candidate-review-required",
        "transcriptStatus": "candidate-review-required",
    }
    cj["sessions"].append(entry)
else:
    for s in cj["sessions"]:
        if s["sessionId"] == "26":
            s["lastUpdated"] = S["lastUpdated"]
cj["totalSessions"] = len(cj["sessions"])
cj["updatedAt"] = NOW
cj["lastCorrectionDate"] = NOW[:10]
cj["recordingPeriod"] = "2026-11-29〜2026-12-25（目前已收錄講次日期）"
cj["description"] = strip_previous(cj["description"]) + " " + DISCLOSURE
cj["qualityReview"]["readerNotice"] = strip_previous(cj["qualityReview"]["readerNotice"]) + " " + DISCLOSURE
json.dump(cj, open(f"{CD}/course.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print(f"course.json: totalSessions={cj['totalSessions']} sessions={len(cj['sessions'])}")

# ---- courses/catalog.json --------------------------------------------------
cat = json.load(open(f"{REPO}/courses/catalog.json", encoding="utf-8"))
e = next(x for x in cat["courses"] if x["id"] == "cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770")
e["totalSessions"] = cj["totalSessions"]
e["description"] = e["description"].replace("二十五講音檔由 GX10 自托管串流", "二十六講音檔由 GX10 自托管串流")
e["description"] = strip_previous(e["description"]) + " " + DISCLOSURE
json.dump(cat, open(f"{REPO}/courses/catalog.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
open(f"{REPO}/courses/catalog.json", "a", encoding="utf-8").write("\n")
print(f"catalog.json: totalSessions={e['totalSessions']}")

# ---- src/stores/course.ts --------------------------------------------------
ts_path = f"{REPO}/src/stores/course.ts"
ts = open(ts_path, encoding="utf-8").read()
start = ts.index("id: 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'")
block = ts[start:start + 900]
nb = (block.replace("sessionCount: 25,", "sessionCount: 26,")
          .replace("updatedAt: '2026-12-15',", "updatedAt: '2026-12-26',")
          .replace("二十五講音檔由 GX10 自托管串流", "二十六講音檔由 GX10 自托管串流")
          .replace("第 25 講為法師指導與結行心得分享-1。", "第 25 講為法師指導與結行心得分享-1，第 26 講為 2026.12.25 八大聖地朝聖結行。"))
if nb == block:
    assert "sessionCount: 26," in block and "二十六講音檔" in block, "course.ts 未含第26講註冊值"
else:
    ts = ts[:start] + nb + ts[start + 900:]
    open(ts_path, "w", encoding="utf-8").write(ts)
    print("course.ts: sessionCount/updatedAt/description updated")
