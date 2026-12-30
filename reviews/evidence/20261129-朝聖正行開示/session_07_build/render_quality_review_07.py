#!/usr/bin/env python3
"""第七講（龍洞）品質頁產生器（不可手改）。

輸入（皆為本輪修復的產物，頁面完全由資料產生）：
  courses/20261129-朝聖正行開示/sessions/session_07.json      正文＋qualityReview＋_meta
  reviews/evidence/.../raw_asr/session_07.cleaning_report.json  ASR 清理紀錄
  reviews/evidence/.../session_07_build/split_ledger.json       長句切分錨點
  reviews/evidence/.../session_07_build/build_report.json       校訂統計（規則／冗詞／標點吸附）

輸出：
  courses/20261129-朝聖正行開示/publications/lecture_07_quality_review.html

規則：
  * 頁面內不得出現與 session_07.json 不一致的句數／待核數（產生時即 assert）。
  * 不得宣稱人工聽核；humanListened／humanProofread 皆為 false/null。
"""
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
COURSE_DIR = REPO / "courses/20261129-朝聖正行開示"
SESSION = COURSE_DIR / "sessions/session_07.json"
OUT = COURSE_DIR / "publications/lecture_07_quality_review.html"
CLEANING = REPO / "reviews/evidence/20261129-朝聖正行開示/raw_asr/session_07.cleaning_report.json"
BUILD = REPO / "reviews/evidence/20261129-朝聖正行開示/session_07_build"

STYLE = ("body{font:18px/1.8 system-ui;max-width:900px;margin:2rem auto;padding:0 1rem;"
         "color:#25312c;background:#faf9f5}article{border-top:1px solid #bbb;padding:1rem 0}"
         "h1{font-size:1.4rem}h2{font-size:1.05rem}a{color:#285f4a}")
BACK = ("https://huanruilee.github.io/Transcriptions/"
        "?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-07")
SID = "07"


def esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


def mmss(seconds):
    total = int(round(float(seconds)))
    if total >= 3600:
        return f"{total // 3600}:{(total % 3600) // 60:02d}:{total % 60:02d}"
    return f"{total // 60}:{total % 60:02d}"


def hms(seconds):
    total = int(round(float(seconds)))
    return f"{total // 3600:02d}:{(total % 3600) // 60:02d}:{total % 60:02d}"


def main():
    session = json.loads(SESSION.read_text(encoding="utf-8"))
    cleaning = json.loads(CLEANING.read_text(encoding="utf-8"))
    splits = json.loads((BUILD / "split_ledger.json").read_text(encoding="utf-8"))
    report = json.loads((BUILD / "build_report.json").read_text(encoding="utf-8"))

    sents = [s for p in session["paragraphs"] for s in p["sentences"]]
    flagged = [s for s in sents if s.get("reviewNeeded") is True]
    qr = session.get("qualityReview") or {}
    tc = qr.get("typoCorrections") or {}
    cr = qr.get("consolidatedReview") or {}
    audio = session["audioUrl"]
    title = session["title"]
    date = title.split(" ")[0]
    h1_title = title.replace("印度朝聖法師開示", "朝聖正行開示")
    doc_title = f"朝聖正行開示（{date}）"
    n = len(flagged)
    total = len(sents)

    # 一致性守衛：頁面數字必須與 session 現值一致
    assert cr.get("sentenceCount") == total, (cr.get("sentenceCount"), total)
    assert cr.get("reviewNeededCount") == n, (cr.get("reviewNeededCount"), n)
    assert tc.get("reviewNeededSentences") == n, (tc.get("reviewNeededSentences"), n)

    p = []
    p.append('<!doctype html><html lang="zh-Hant"><meta charset="utf-8">'
             '<meta name="viewport" content="width=device-width,initial-scale=1">'
             f'<base href="{esc(audio)}">'
             f'<title>第{SID}講 {esc(doc_title)}｜待聽核清單</title>'
             f'<style>{STYLE}</style>'
             f'<h1>第{SID}講｜{esc(h1_title)}待聽核清單</h1>'
             f'<p><a href="{esc(BACK)}">返回第{SID}講閱讀頁</a> · '
             f'<a href="{esc(audio)}">開啟原音</a></p>')
    p.append(f'<p>{esc(qr.get("readerNotice", ""))}</p>')
    p.append('<p>版權屬原作者，此處僅自學參考用，禁止轉載。</p>')
    p.append(
        f'<p>本頁列出本講正文標記為「待聽核」的 {n} 句（全文 {total} 句）。'
        "正文是候選轉寫文字（本機 Whisper ASR 繁化＋標點規範化＋LLM 單趟逐句校訂"
        f"＋{tc.get('ruleCount', 0)} 條具錨定術語規則），每句附原音時間錨點，可回原音核對。"
        "這是供讀者驗收的清單，<strong>不是已完成人工聽核的證書</strong>："
        "本講未經人工逐句聽核（humanListened=null、humanProofread=false），"
        "待核句不得視為已確認的原話。</p>")

    # ASR 清理紀錄（由 cleaning_report 產生）
    items = [f'<article><h2>ASR 清理紀錄</h2><p>原始 ASR 輸出 {cleaning["inputSegments"]} 段，'
             f'清理後 {cleaning["outputSegments"]} 段。本講清除規則只做三件事：移除連續重複輸出的同句、'
             "移除與前段時間重疊的重複段、把早於前段結束的起始時間夾回單調；不刪任何非重複的實詞內容。</p>"]
    for r in cleaning.get("repeatRunsRemoved") or []:
        items.append(f'<p>重複輸出：{hms(r["start"])}–{hms(r["end"])} 連續 {r["count"]} 段「{r.get("text", "")}」，'
                     "判為 ASR 迴圈，已移除；此窗是否真有講者發言未經人工確認。</p>")
    for r in cleaning.get("overlapRemoved") or []:
        items.append(f'<p>時間重疊段已移除：{hms(r.get("start", 0))}–{hms(r.get("end", 0))}。</p>')
    for c in cleaning.get("clampedStarts") or []:
        items.append(f'<p>起始時間夾回：{c["start"]}s → {c["newStart"]}s（{esc(c.get("text", ""))}），'
                     "句首可能落在前段尾音。</p>")
    items.append("</article>")
    p.append("".join(items))

    p.append('<article><h2>發言者標示限制</h2><p>本講未做說話者分離。現場問答段落中，'
             "提問者與主講者的文字無法區分，所有句子以單一講者呈現；問答處的語氣判斷僅供閱讀參考。</p></article>")

    # 待聽核句一覽
    lis = []
    for s in flagged:
        lis.append(f'<li><a href="#t={int(round(s["start"]))}">{mmss(s["start"])}</a> '
                   f'<b>{esc(s["id"])}</b> {esc(s.get("reviewNote", ""))}</li>')
    # Codex 批2 round-2 finding (1)：對帳須交代基線保留＋切分多出＋本輪新標，
    # 否則 58＋5＝63 與頁面宣稱的 66 看起來不閉合。
    recon = report.get("reconciliation") or {}
    closure = recon.get("closureCheck") or {}
    newly = recon.get("newlyFlaggedThisRound") or []
    closure_html = ""
    if closure:
        newly_txt = ("；本輪新標（基線未標、因未定讀法群組或本輪指定需聽核而標記）%s 句：%s。"
                     % (closure.get("newlyFlaggedThisRoundSentences", 0),
                        "、".join(newly) or "—")) if newly else "。"
        add = (cr.get("reviewNeededComposition") or {}).get("postClosureAdditions") or {}
        add_txt = ""
        if add:
            add_txt = ('；其後 %s另新標 %s 句（%s：新共識流程校稿未達共識，保留原文並標記待聽核），'
                       '故 %s＋%s＝%d 句現行待聽核。'
                       % (add.get("round", ""), add.get("sentences", 0),
                          "、".join(add.get("ids") or []),
                          closure.get("total", 0), add.get("sentences", 0), n))
        closure_html = ('<p>待聽核 %d 句的對帳：基線 %s 句待核中，解除 %s 句、保留 %s 句；'
                        '其中 %s 句屬長句切分（seg-0173 兩半皆待核、seg-0269 僅後半待核），共多出 %s 句%s'
                        '故 %s＋%s＋%s＝%s 句%s（來源 build_report.reconciliation.closureCheck'
                        '＋session_07.json reviewNeeded 實值）。</p>'
                        % (n, closure.get("baselineFlagged", 0), closure.get("resolved", 0),
                           closure.get("keptFlaggedBase", 0),
                           len(recon.get("splitKeptIds") or []),
                           closure.get("splitFlaggedExtraSentences", 0),
                           newly_txt,
                           closure.get("keptFlaggedBase", 0),
                           closure.get("splitFlaggedExtraSentences", 0),
                           closure.get("newlyFlaggedThisRoundSentences", 0),
                           closure.get("total", 0), add_txt))
    p.append(f'<article><h2>待聽核句一覽</h2>{closure_html}'
             f'<ul class="pending">{"".join(lis)}</ul></article>')

    # 長句切分錨點（時間全部來自真實音窗／停頓，無比例捏造）
    if splits:
        rows = []
        for s in splits:
            rows.append(f'<li><b>{esc(s["id"])}</b> {esc(s.get("method", ""))} @ {s["t"]}s'
                        f'（左 {s.get("leftLen")} 字／右 {s.get("rightLen")} 字）—— {esc(s.get("evidence", ""))}</li>')
        p.append('<article><h2>長句切分錨點（%d 處）</h2><ul>%s</ul>'
                 "<p>切點一律取自音窗子段界或靜音停頓，rawText 切點同步依 text↔rawText 對齊位置切分，"
                 "未按比例插值；拆句後句數增加，rawText 逐父句重組後與父句串接逐字元相同"
                 "（verify_build.py B.parentRawTextRegroup）。</p></article>"
                 % (len(splits), "".join(rows)))

    # 校訂與待核標記的實際範圍（統計全部来自 ledger／build_report，不手填）
    ledger = json.loads((BUILD / "correction_ledger.json").read_text(encoding="utf-8"))
    modes = {}
    for e in ledger:
        modes[e.get("mode", "?")] = modes.get(e.get("mode", "?"), 0) + 1
    mode_line = "／".join(f"{k} {v} 句" for k, v in sorted(modes.items(), key=lambda x: -x[1]))
    stats = report.get("stats", {})
    fillers = report.get("fillers") or {}
    punct = report.get("punctNormalised") or []
    rules = tc.get("rules") or []
    rule_line = "；".join(f'{r["from"]}→{r["to"]}（{r.get("occurrences", 0)} 次）' for r in rules) or "無"
    filler_line = "、".join(f"{k}×{v}" for k, v in fillers.items()) if fillers else "無"
    # Codex 批2 round-2 finding (2)：rawText 守衛措辭統一＋交代檢查範圍
    raw_len = stats.get("rawTextConcat") or 0
    raw_claim = f"rawText（去標點 ASR 詞序列）串接逐字元相同，{raw_len:,} 字元"
    raw_scope = (f"檢查範圍＝verify_build.py B.rawTextConcat（全部 {total} 句 rawText 依句序串接，"
                 f"與基線 {stats.get('baselineSentences', 0)} 句基線串接逐字元相同）"
                 f"＋B.parentRawTextRegroup（{len(splits)} 處長句切分逐父句重組比對："
                 f"父句 rawText ＝切出兩句 rawText 依序串接）")
    p.append("".join([
        '<article><h2>校訂與待核標記的實際範圍</h2>',
        '<p>正文以清理後 ASR 段為底，經 LLM 單趟逐句校訂（One-Pass v2 prompt；evidence 見 '
        'reviews/evidence/20261129-朝聖正行開示/session_07_build/onepass/；模型 id 未隨 evidence 記錄，'
        f'列為揭露缺口）。句首單調、段 envelope 與「{raw_claim}」守衛均通過；{raw_scope}。</p>',
        f'<p>逐句處置分佈（correction_ledger.json，{len(ledger)} 句）：{esc(mode_line)}。'
        "「revert-forced」為改寫超出刪口語冗詞授權或指稱改接而強制退回；「revert-lexical」為與基線去標點後仍有實詞增刪而退回；「revert-punct」為僅標點差異但相似度未達 0.80。三者皆退回基線文字＋術語規則。</p>",
        f'<p>套用的術語規則（{len(rules)} 條）：{esc(rule_line)}。'
        "未列入規則的疑似誤辨保留 ASR 原樣並逐句標記，未代改。</p>",
        f'<p>本輪校訂統計（來源 correction_ledger.json／build_report.json）：'
        f'句數 {stats.get("sentences")}／段數 {stats.get("paragraphs")}／'
        f'待聽核 {stats.get("reviewNeeded")}；'
        f'術語規則 {tc.get("ruleCount")} 條共 {tc.get("ruleHits")} 次命中（{tc.get("ruleSentences")} 句）；'
        f'刪除口語冗詞 {sum(fillers.values()) if fillers else 0} 個（{filler_line}，rawText 未變）；'
        f'句末標點改取自基線句 {len(punct)} 處（句界來自基線、文字來自模型）；'
        f'長句切分 {len(splits)} 處（見上一節錨點）。</p>',
        '</article>',
    ]))

    p.append('<article><h2>本頁沒有證明什麼</h2><p>本頁只列目前已標記的待核位置，'
             "不能證明音訊已完整轉寫或內容正確，不能替代人工聽核，也不構成發布核准。</p></article>\n")

    OUT.write_text("".join(p), encoding="utf-8")
    print(json.dumps({"out": str(OUT.relative_to(REPO)), "sentences": total,
                      "reviewNeeded": n, "bytes": OUT.stat().st_size},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
