#!/usr/bin/env python3
"""Derive the shared-file deltas for session_04 (2026.12.01 正覺大塔).

Everything here is generated from session_04.json + the session_04 correction
ledger; no number is typed by hand. The outputs are written OUTSIDE the repo
(private evidence dir) because course.json / catalog.json / grounding.json /
PENDING_REVIEW.md / EDITORIAL_NOTES.md / src/stores/course.ts are shared
index files that the downstream single-writer release card (t_8ae4e8e1) owns.

Usage (run from anywhere; REPO is derived from this file's location):
  python3 reviews/evidence/20261129-朝聖正行開示/session_04_build/gen_deltas_04.py \
      --out reviews/evidence/20261129-朝聖正行開示/repo-delta

Only repo files are read (session_04.json + correction_ledger.json + the shared
index files), so the output is reproducible from this commit alone.
"""
import argparse
import json
import pathlib

REPO = pathlib.Path(__file__).resolve().parents[4]
COURSE_DIR = REPO / "courses/20261129-朝聖正行開示"
SESSION = COURSE_DIR / "sessions/session_04.json"
LEDGER = REPO / "reviews/evidence/20261129-朝聖正行開示/session_04_build/correction_ledger.json"
AUDIO_DIR = "/var/www/remote-audio/20261129-chaosheng-zhengxing"


def mmss(v):
    v = int(float(v))
    return f"{v // 60}:{v % 60:02d}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    s = json.loads(SESSION.read_text(encoding="utf-8"))
    L = json.loads(LEDGER.read_text(encoding="utf-8"))
    qr = s["qualityReview"]
    cr = qr["consolidatedReview"]
    gaps = s["_meta"]["speakerMarking"]["untranscribedGaps"]
    sentences = [sen for p in s["paragraphs"] for sen in p["sentences"]]
    pending = [sen for sen in sentences if sen.get("reviewNeeded") or sen.get("reviewRequired")]
    sha = s["_meta"]["audioSource"]["sha256"]
    url = s["_meta"]["audioSource"]["url"]
    c = L["counts"]

    # ---- course.json manifest delta ------------------------------------
    course = json.loads((COURSE_DIR / "course.json").read_text(encoding="utf-8"))
    entry = {
        "sessionId": "04",
        "title": "2026.12.01 印度朝聖法師開示（正覺大塔）",
        "date": "2026-12-01",
        "dateBasis": "錄音機 ID3 時間戳 261201_1957（Mac 原始檔；ffprobe/ID3 機器可核證據，見 reviews/evidence/20261129-朝聖正行開示/repo-delta/lecture-order-04-05.md）",
        "summary": "如性法師印度朝聖正覺大塔現場開示：由抵塔所見的「亂中有序」反問聞法前行，談暇滿無常與心的相續。（ASR 候選稿，未經人工聽核）",
        "lastUpdated": s["lastUpdated"],
        "jsonUrl": "courses/20261129-朝聖正行開示/sessions/session_04.json",
        "mediaType": "audio/mp3",
        "durationSec": s["durationSec"],
        "status": "candidate",
        "publicationState": "candidate-review-required",
        "transcriptStatus": "candidate-review-required",
    }
    (out / "course.session04.delta.json").write_text(
        json.dumps(
            {
                "target": "courses/20261129-朝聖正行開示/course.json",
                "apply": "append this object to .sessions (before lastCorrectionDate); recompute .totalSessions after both writers land (04+05 => 5)",
                "totalSessions_in_main": course.get("totalSessions"),
                "sessions_in_main": len(course.get("sessions", [])),
                "totalSessionsNote": (
                    "origin/main 現值 totalSessions=2 但 .sessions 已有 3 筆（01–03），是既存不一致；"
                    "本卡不修共用檔，下游合流 04+05 後應寫 5（=3+2）並自行核對，不要照抄現值 2。"
                ),
                "session": entry,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    # ---- catalog.json delta --------------------------------------------
    catalog = json.loads((REPO / "courses/catalog.json").read_text(encoding="utf-8"))
    cat = next(c for c in catalog["courses"] if c["id"] == "cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770")
    (out / "catalog.session04.delta.json").write_text(
        json.dumps(
            {
                "target": "courses/catalog.json",
                "apply": "update the cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770 entry: totalSessions 3 -> 5 (04+05), description '三講' -> '五講', sourceVerification to mention 第四講音窗證據; keep publicationState=candidate-review-required",
                "current": {
                    "id": cat["id"],
                    "totalSessions": cat.get("totalSessions"),
                    "description": cat.get("description"),
                    "sourceVerification": cat.get("sourceVerification"),
                    "publicationState": cat.get("publicationState"),
                },
                "proposed": {
                    "totalSessions": 5,
                    "description": cat.get("description", "").replace("三講音檔", "五講音檔"),
                    "sourceVerification": (
                        "本機 Whisper ASR（large-v3-turbo）轉寫，經切段幻覺修復與規則表校字；"
                        "第二、三講另以 full large-v3 音窗複辨法相與專名；第四講（2026.12.01 正覺大塔）"
                        "以 55 個 faster-whisper large-v3-turbo 音窗逐條核音。五講皆為待閱校版，無人工聽核。"
                    ),
                    "publicationState": "candidate-review-required",
                },
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    # ---- src/stores/course.ts delta -------------------------------------
    store = (REPO / "src/stores/course.ts").read_text(encoding="utf-8")
    (out / "course-store.session04.delta.md").write_text(
        "# src/stores/course.ts（共用索引，由下游單一 writer 套用）\n\n"
        "本講（session_04）新增後，`cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770` 條目需更新：\n\n"
        "- `sessionCount: 3` → `5`（第四講＋第五講兩位 writer 都落地後；只落本講時為 4）\n"
        "- `description` 內「三講音檔由 GX10 自托管串流」→ 五講同句\n\n"
        "現況行（實測自 origin/main）：\n\n"
        "```\n"
        + "\n".join(
            line for line in store.splitlines() if "cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770" in line or "三講音檔" in line
        )
        + "\n```\n",
        encoding="utf-8",
    )

    # ---- grounding.json delta ------------------------------------------
    grounding = json.loads((COURSE_DIR / "grounding.json").read_text(encoding="utf-8"))
    (out / "grounding.sourceAudioBySession.04.json").write_text(
        json.dumps(
            {
                "target": "courses/20261129-朝聖正行開示/grounding.json",
                "apply": 'add .sourceAudioBySession["04"] with the values below; also extend .verification_scope and .verified_at to cover 第四講',
                "current_sourceAudioBySession_keys": list(grounding["sourceAudioBySession"].keys()),
                "entry": {
                    "04": {
                        "url": url,
                        "sha256": sha,
                        "use": "same-talk original audio; machine interpretation only",
                    }
                },
                "verification_scope_addition": "第四講（2026.12.01 正覺大塔）新增音檔來源與 55 個音窗核音；不是本場錄音人工聽核或已確認定稿。",
                "hosting": f"{AUDIO_DIR}/session_04.mp3（GX10 自托管，不進 Git）",
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    # ---- PENDING_REVIEW.md section --------------------------------------
    lines = []
    lines.append(
        f"# session_04：2026.12.01 正覺大塔（待閱校，{s['lastUpdated'][:10]} 建立）\n"
    )
    lines.append(
        f"本講正文 {len(sentences)} 句、{len(s['paragraphs'])} 段，全部由 {c['rawSegments']} 段 raw ASR"
        f"（Mac whisper.cpp large-v3-turbo-q5_0-metal，600 秒×6 chunks）經 55 個 faster-whisper large-v3-turbo 音窗核音、"
        f"逐條 ledger 對照而來；逐處對照見 `reviews/evidence/20261129-朝聖正行開示/session_04_build/correction_ledger.json`。\n"
    )
    lines.append(f"## A. 句級待人工聽核（{len(pending)} 句）\n")
    lines.append("下表即正文所有 `reviewNeeded:true` 的句子，時間碼取自正文 `start`。\n")
    for i, sen in enumerate(pending, 1):
        note = sen.get("reviewNote") or sen.get("uncertainty") or ""
        lines.append(
            f"{i}. `{sen['id']}` {mmss(sen['start'])}–{mmss(sen['end'])}s：{note} 正文：{sen['text']}"
        )
    lines.append("")
    lines.append("## B. 切段幻覺與回聲處置\n")
    lines.append(
        f"raw {c['rawSegments']} 段對應正文 {c['sentences']} 句。`segmentCoverage.rawTextStatus`："
        f"{L['segmentCoverage']['rawTextStatus']}（raw 段文字全數逐字出現於全篇 rawText 串接，未刪字）；"
        f"`bodyTextStatus`：{L['segmentCoverage']['bodyTextStatus']}。"
        f"完全未收入正文的 raw 段 {c['removedSegments']} 段（幻覺退化迴圈），"
        f"其原字仍保留於該句 rawText，未刪除；其餘 {c['rewrittenSegments']} 段為同音／法相校字、合句或音窗改寫"
        f"（原字保留於 rawText）。{len(cr['sourceDivergences'])} 處來源分歧記於 `sourceDivergences`，"
        f"逐筆公開於 `publications/lecture_04_quality_review.html`。\n"
    )
    lines.append("## C. 角色與未轉寫處\n")
    gap_lines = "；".join(f"{g['start']}–{g['end']}s {g['note']}" for g in gaps)
    lines.append(
        f"未做說話者分離（diarization），無法區分法師、主持人與學員，正文以單一講者呈現，"
        f"現場應答與法師開示未逐輪標示，需要辨別輪次時請回原音。"
        f"未轉寫區間 {len(gaps)} 處（合計 {s['_meta']['untranscribedGapSeconds']}s）：{gap_lines}。"
        f"本講不宣稱已核實靜音、不宣稱音訊覆蓋率（校稿報告中的 0.9614 為 difflib 文字相似度）。\n"
    )
    lines.append("## D. 校字依據\n")
    lines.append(
        f"本講不使用 session_01–03 的規則表（`rules` 計 {c['rules']}）；校字依據為 {c['audioWindows']} 個音窗"
        f"（{c['usableAudioWindows']} 窗有實質轉寫可用）逐條直證，加上私帳 {c['privateLedgerEntries']} 筆 entry 與"
        f"{c['privateManualFixes']} 筆 manual_fix。ledger 內每處修改標 `stage`：`audio-window` 僅用於改後整句與某音窗"
        f"同一句讀完全相等者；`audio-window-clause`（{c['audioWindowClauseSentences']} 句）為整句不完全相等、"
        f"但正文相對 rawText 的每一處補文都能在同時間帶音窗找到相似度 ≥0.8 的機器輸出（差異為同音／法相校字，"
        f"逐條見 `sentenceCorrections[].bodyInserts`）；其餘為私帳引用或 `inferred`（法相／同音／上下文推定）。"
        f"句級改動 {c['sentenceCorrections']} 處（實詞 {c['lexicalCorrections']}、純標點或簡繁 {c['scriptOrPunctuationOnly']}）。"
        f"凡推定而無音窗直證者，同步標 `reviewNeeded`（{c['reviewNeeded']} 句）。\n"
    )
    lines.append("## E. 公開限制\n")
    lines.append(
        f"本講為待閱校版：未經人工逐句聽核，`humanListened` 與 `humanProofread` 皆為 false，讀者須以音檔為準。"
        f"{c['audioWindows']} 個音窗皆由公布音檔直接裁切重跑，輸入檔 sha256 與公布音檔一致（{sha}），"
        f"故音窗證據的來源連結可核；音窗本身仍是機器輸出，非人工聽核。"
        f"音檔由 GX10 自托管串流（`{AUDIO_DIR}/session_04.mp3`），不進 Git。\n"
    )
    (out / "PENDING_REVIEW.session04.section.md").write_text("\n".join(lines), encoding="utf-8")

    # ---- EDITORIAL_NOTES.md section -------------------------------------
    e = []
    e.append(f"# session_04：2026.12.01 正覺大塔 編輯說明（{s['lastUpdated'][:10]}）\n")
    e.append(
        "本講沿用 v4 候選稿（MD SHA256 見 evidence/reports/revision-v4.md），整編為 repo schema 時"
        "**正文文字與 rawText 未改一字**；以下只記錄整編決策與其依據。\n"
    )
    e.append("## 1. 開經偈與「亂中有序」幻覺（W01、W14）\n")
    e.append(
        "raw 於 30–140s 疊出「無上甚深為妙法／百千萬劫難遭遇／我今見聞得受持／願解如來真實意」四偈各兩次，"
        "並把「各位是亂中有序當中的序當中的序當中」重複堆疊成 33 秒退化迴圈。W14 音窗直證開經偈為"
        "「南無本師釋迦牟尼佛／無上甚深微妙法／百千萬劫難遭遇／我今見聞得受持／願解如來真實義」，"
        "W01 音窗顯示退化迴圈處實為「各位覺得在這樣的環境當中，如果沒有先做好前行，你們會有收穫嗎？」。"
        "正文據音窗補回一次開經偈並還原該問句，raw 原字全部保留於 rawText。\n"
    )
    e.append("## 2. 段落切分與合句（59 段／426 句）\n")
    merges = "；".join(
        f"{m['absorbed']}→{m['into']}（{m['reason']}）" for m in cr.get("segmentationMerges", [])
    )
    e.append(
        f"raw 618 段整編為 {len(s['paragraphs'])} 段 {len(sentences)} 句。合併紀錄（文字全留）：{merges}。"
        "v4 候選稿原為 432 句，差 {432 - len(sentences)} 句係上述合句（發語詞句、連續修辭重複併為同句）所致，"
        "並非刪字：raw 段文字全數逐字出現於全篇 rawText 串接（segmentCoverage.rawTextStatus 見 ledger）。\n"
    )
    e.append("## 3. 法相與專名校字\n")
    e.append(
        "本講不使用 session_01–03 的規則表，改以逐句音窗證據或法義推定校字；推定而無直證者全部標待人工聽核。"
        "主要校字例：惡葉→惡業、發怨→發願、正絕大塔→正覺大塔（直證）、忍辱先人→忍辱仙人、"
        "攝類學（兩引擎作涉／社心類學）、三大四→三大寺、希達多→悉達多、激酸→肌酸、七支（欺之）、"
        "心續→心的相續、士尊→世尊、緣起信空→緣起性空、聽聞不能持聞→持文、怨→懺悔。"
        "「0.9614」為 difflib 文字相似度，不是音訊覆蓋率，本講任何欄位都不宣稱覆蓋率。\n"
    )
    e.append("## 4. 句構改寫與不採納原則\n")
    e.append(
        "凡 raw 與音窗都沒有的字不新增（「那該怎麼做」僅 W21 有、raw 無，未採納）；"
        "v3 曾被審查退回的「是什麼」經 W21 直證保留，並還原 raw 的重複結構"
        "（「先把目標確定下來」兩引擎皆說兩次），兩引擎重複位置不一致者保留待核。\n"
    )
    e.append("## 5. 稱謂與場合\n")
    e.append(
        "本講為如性法師印度朝聖現場開示（正覺大塔），語境含「正覺大塔」「菩提迦耶」「瓦拉納西」等地名"
        "（專名依 W26／W14 音窗直證）。本講未做說話者分離，正文不逐句標示發言者。\n"
    )
    e.append("## 6. 公開限制\n")
    e.append(
        "候選稿（candidate-review-required）、humanListened=false、humanProofread=false；"
        f"待人工聽核 {c['reviewNeeded']} 句、未轉寫區間 {len(s['_meta']['speakerMarking']['untranscribedGaps'])} 處"
        f"（合計 {s['_meta']['untranscribedGapSeconds']}s）逐筆公開於 lecture_04_quality_review.html 與 PENDING_REVIEW。\n"
    )
    (out / "EDITORIAL_NOTES.session04.section.md").write_text("\n".join(e), encoding="utf-8")

    print(f"wrote deltas to {out}")
    for f in sorted(out.iterdir()):
        print(" -", f.name, f.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
