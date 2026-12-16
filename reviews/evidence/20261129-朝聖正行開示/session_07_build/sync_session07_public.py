#!/usr/bin/env python3
"""第七講（龍洞）同步腳本：一次完成品質揭露同步。

一次跑完（幂等）：
  1. courses/.../sessions/session_07.json
       qualityReview.typoCorrections（新規則／命中／待核數）
       qualityReview.readerNotice（92→現行待核數、更新本輪處理與揭露）
       qualityReview.consolidatedReview（271/92→現行句數／待核數）
       _meta.pipeline（不再是 asr-only）、_meta.engineDetail、sentencesFromSegments、
       textNormalization、revisions、lastUpdated
  2. courses/.../course.json：第七講 lastUpdated、課程級 readerNotice 第七講句、更新時間
  3. courses/.../PENDING_REVIEW.md：第七講待核與限制章節（marker 區段可重跑覆寫）
  4. 品質頁 renderer（render_quality_review_07.py，不可手改）
  5. correction-dates.html（scripts/course_correction_dates.mjs 產生）

數字一律由 correction_ledger.json／split_ledger.json／build_report.json／session json 現值計算，
不手填；跑完輸出 sync_report.json 並驗證 session 句數與待核數與 build_report.stats 全站一致。
"""
import json
import re
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
COURSE = REPO / "courses/20261129-朝聖正行開示"
SESSION = COURSE / "sessions/session_07.json"
COURSE_JSON = COURSE / "course.json"
BASE_SESSION = REPO / ".git-baseline-session07.json"  # origin/main 的 session_07.json 快照（git show 產出）
PENDING = COURSE / "PENDING_REVIEW.md"
BUILD = REPO / "reviews/evidence/20261129-朝聖正行開示/session_07_build"
LEDGER = BUILD / "correction_ledger.json"
SPLITS = BUILD / "split_ledger.json"
REPORT = BUILD / "build_report.json"
MARKER = "<!-- session_07-repair-20261216 -->"


def now_str():
    return datetime.now().astimezone().strftime("%Y-%m-%d %H:%M")


def main():
    session = json.loads(SESSION.read_text(encoding="utf-8"))
    ledger = json.loads(LEDGER.read_text(encoding="utf-8"))
    splits = json.loads(SPLITS.read_text(encoding="utf-8"))
    report = json.loads(REPORT.read_text(encoding="utf-8"))
    course = json.loads(COURSE_JSON.read_text(encoding="utf-8"))

    sents = [s for p in session["paragraphs"] for s in p["sentences"]]
    flagged = [s for s in sents if s.get("reviewNeeded") is True]
    total, n_flag = len(sents), len(flagged)
    paragraphs = len(session["paragraphs"])
    headings = sum(1 for p in session["paragraphs"] if p.get("heading"))
    ts = now_str()

    # ---- ledger 實測統計（模式分佈以 correction_ledger.json 為準；
    #      規則命中次數／命中句以 build_report.reconciliation 為準＝文字實際出現次數，拆句後歸屬正確句）
    recon = report.get("reconciliation") or {}
    undecided_rule_ids = sorted(recon.get("undecidedRuleIds") or [])
    modes = Counter(e.get("mode", "?") for e in ledger)
    revert_total = sum(v for k, v in modes.items() if k != "model")
    fillers = Counter()
    for e in ledger:
        for k, v in (e.get("fillers") or {}).items():
            fillers[k] += v if isinstance(v, int) else 1
    rule_basis = {}
    for e in ledger:
        for r in e.get("rules") or []:
            rule_basis.setdefault((r["from"], r["to"]), r.get("basis", ""))
    occ_by_pair = {tuple(k.split("→")): v for k, v in (recon.get("ruleOccurrences") or {}).items()}
    sent_by_pair = {tuple(k.split("→")): v for k, v in (recon.get("ruleSentences") or {}).items()}
    rules = []
    for pair in sorted(occ_by_pair, key=lambda p: (-occ_by_pair[p], p[0])):
        rules.append({"from": pair[0], "to": pair[1], "anchor": rule_basis.get(pair, ""),
                      "occurrences": occ_by_pair[pair],
                      "sentences": sent_by_pair.get(pair, [])})
    rule_hits_total = sum(occ_by_pair.values())
    rule_sents = sorted({s for v in sent_by_pair.values() for s in v})
    rule_sentence_hits = recon.get("ruleSentenceHits") or sum(len(v) for v in sent_by_pair.values())

    # ---- 規則命中句的待核實況（Codex 批1 round-2 finding：readerNotice 不可宣稱「已套規則者仍列待聽核」）
    flagged_ids = {s["id"] for s in flagged}
    rule_flagged = [i for i in rule_sents if i in flagged_ids]
    rule_unflagged = [i for i in rule_sents if i not in flagged_ids]
    # Codex 批1 round-6 finding：「規則命中且未標記」≠「本輪解除標記」。
    # 後者必須與基線（origin/main 的 session_07.json）逐 id 對帳。
    base_flag_ids = set()
    try:
        base_doc = json.loads(BASE_SESSION.read_text())
        base_flag_ids = {x["id"] for p in base_doc["paragraphs"] for x in p["sentences"]
                         if x.get("reviewNeeded")}
    except Exception:
        base_flag_ids = set()
    unflagged_this_round = sorted(i for i in rule_unflagged if i in base_flag_ids)
    already_unflagged = sorted(i for i in rule_unflagged if i not in base_flag_ids)
    group_kw = recon.get("groupKeywords") or []
    group_kw_txt = "、".join(f"「{k}」" for k in group_kw) if group_kw else "（見 build_report）"
    revert_forced = recon.get("revertForcedIds") or []

    # ---- Codex 批2 round-2 finding (2)：rawText 守衛措辭統一。
    # 前段稱「逐字元相同」、後段稱「去標點後串接逐字元相同」，後者不能證明原始串接未變；
    # 現統一為單一措辭，並交代實際檢查範圍（verify_build B.rawTextConcat 全串接比對
    # ＋B.parentRawTextRegroup 逐父句重組比對）。
    raw_len = (report.get("stats") or {}).get("rawTextConcat") or 0
    try:
        base_total = len([x for p in json.loads(BASE_SESSION.read_text())["paragraphs"]
                          for x in p["sentences"]])
    except Exception:
        base_total = 0
    RAWTEXT_CLAIM = (f"rawText（去標點 ASR 詞序列）串接逐字元相同，{raw_len:,} 字元")
    RAWTEXT_SCOPE = (f"檢查範圍＝verify_build.py B.rawTextConcat（全部 {total} 句 rawText 依句序串接，"
                     f"與基線 {base_total} 句基線串接逐字元相同）"
                     f"＋B.parentRawTextRegroup（{len(splits)} 處長句切分逐父句重組比對："
                     f"父句 rawText ＝切出兩句 rawText 依序串接）")

    # ---- 拆句錨點
    split_ids = [s["id"] for s in splits]
    anchored_2pass = [s["id"] for s in splits if str(s.get("method", "")).startswith("subsegment")]
    pause_splits = [s["id"] for s in splits if s.get("method") == "pause"]
    proportional = [s for s in splits if "proportional" in str(s.get("method", ""))]

    proof = report.get("proofread20261216") or {}
    proof_notice = (f"2026-12-16 依 Lee 指示親校高信心同音錯字約35處（實際 {proof.get('ruleCount', 0)} 條具 seg 錨定規則、"
                    f"{proof.get('occurrences', 0)} 次替換、{proof.get('changedSentences', 0)} 句）；"
                    "未經人工聽核（humanProofread=false、humanListened=null），需聽核7處保留待核"
                    "（seg-0004、0031、0061、0065、0075、0116、0196；七處不是全部待核句數）。"
                    f"前版66句待核，本輪解除 {len(proof.get('removedReviewIds') or [])} 句，補標原版漏標的 seg-0116（只標記、不改字），現行 {n_flag} 句。"
                    f"授權校字造成 ledger baseNorm／finalNorm 實詞差異 {recon.get('authorizedProofreadSubstantiveRows', 0)} 列，"
                    "屬本輪指定校字，非模型新增改寫；未將 baseNorm 改成 finalNorm 來抹除差異。")
    pct = round(100.0 * n_flag / total, 2)

    # ------------------------------------------------------------ session json
    qr = session.setdefault("qualityReview", {})
    qr["humanProofread"] = False
    qr["humanListened"] = None
    qr["typoCorrections"] = {
        "appliedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "method": ("正文以清理後 ASR 段為底，經 LLM 單趟逐句校訂（One-Pass v2 prompt）；"
                   f"與基線去標點後仍有實詞增刪者（{modes.get('revert-lexical', 0)} 句）一律退回基線文字＋規則，"
                   f"只對具上下文錨定的固定名相套規則，其餘辨識疑義不改字、保留 reviewNeeded；"
                   f"其中 {len(undecided_rule_ids)} 句（{'、'.join(undecided_rule_ids) or '—'}）"
                   "為**未定候選改字**：字形已由規則改字，但法義選詞仍有另一候選讀法、無來源核定證據，"
                   "故不稱「定案」（逐句 reviewNote 標明，聽核前以 ASR 原詞為準）。"),
        "ruleCount": len(rules),
        "ruleHits": rule_hits_total,
        "reviewNeededSentences": n_flag,
        "ruleSentences": len(rule_sents),
        "ruleSentenceHits": rule_sentence_hits,
        "rules": rules,
        "fillerRemovals": {"count": sum(fillers.values()), "detail": dict(fillers),
                           "sentenceIds": sorted({e["id"] for e in ledger if e.get("fillers")}),
                           "note": "只刪單獨成詞的口語發語詞；rawText 未變，文字刪除在 reader 授權範圍內。"},
        "sentenceModes": dict(modes),
        "punctuationResnaps": len(report.get("punctNormalised") or []),
        "longSentenceSplits": [{"id": s["id"], "method": s.get("method"), "t": s.get("t"),
                                "evidence": s.get("evidence")} for s in splits],
    }
    substantive_clause = (
        f"另因模型逐句改寫新標 {recon.get('substantiveNewlyFlagged', 0)} 句"
        f"（基線已標者 {recon.get('substantiveAlreadyFlagged', 0)} 句），"
        if recon.get("substantiveNewlyFlagged") or recon.get("substantiveAlreadyFlagged")
        else (f"模型逐句改寫中，與基線有實詞增刪（{modes.get('revert-lexical', 0)} 句）或超出冗詞授權"
              f"（{modes.get('revert-forced', 0)} 句）者已退回基線，"
              f"僅標點／句讀差異且相似度達門檻者才採用模型文字（{modes.get('model', 0)} 句），"
              f"本輪無因改寫新標的句"
              f"（{modes.get('revert-lexical', 0)} 句因實詞增刪退回、"
              f"{modes.get('revert-forced', 0)} 句因超出授權強制退回），")
    )
    qr["readerNotice"] = proof_notice + (
        "本講為本機 Whisper ASR（large-v3-turbo）轉寫的待閱校版，未經人工逐句聽核，請以音檔為準。"
        "本課無同講官方講記可對校；正文以清理後 ASR 段為底，另經 LLM 單趟逐句校訂句讀與用詞"
        "（One-Pass v2 prompt；證據見 reviews/evidence/20261129-朝聖正行開示/session_07_build/onepass/；"
        f"模型 id 未隨 evidence 記錄，列為揭露缺口）。逐句處置：{modes.get('model', 0)} 句採用模型文字、"
        f"{revert_total} 句退回基線文字＋規則（其中 {modes.get('revert-forced', 0)} 句因改寫超出冗詞授權或指稱改接而強制退回、"
        f"{modes.get('revert-lexical', 0)} 句因與基線去標點後仍有實詞增刪而退回、"
        f"{modes.get('revert-punct', 0)} 句僅標點差異但相似度未達門檻 0.80）；"
        f"另套 {len(rules)} 條具上下文錨定的固定名相規則（共 {rule_hits_total} 次、{len(rule_sents)} 句，逐條見 typoCorrections），"
        f"刪除單獨成詞的口語冗詞 {sum(fillers.values())} 個（"
        f"{'、'.join(f'{k}×{v}' for k, v in fillers.items()) if fillers else '無'}；rawText 未變）；"
        f"{len(report.get('punctNormalised') or [])} 句的句末標點改取自基線句（句界來自基線、文字來自模型，見 build_report.punctNormalised）。"
        f"rawText 一律保留 ASR 詞序列（{RAWTEXT_CLAIM}；{RAWTEXT_SCOPE}）；rawText 未變不代表 reader 文字忠實："
        f"模型改寫在套用規則與刪冗詞後與基線仍有實詞增刪者（{modes.get('revert-lexical', 0)} 句）一律退回基線，"
        f"因此正文與基線的實詞差異只剩術語規則與正字改字（{len(rules)} 條規則、{rule_hits_total} 次）；"
        f"實詞以外的變更另有：句末標點改取自基線句 {len(report.get('punctNormalised') or [])} 處、"
        f"長句切分 {len(splits)} 處、刪除口語語氣詞「嗯」{sum(fillers.values())} 個（rawText 未變）；"
        f"退回句的基線文字與模型候选文字逐筆見 correction_ledger.json（含 lexicalSameAsBaseline）。"
        f"未定讀法（{group_kw_txt}）保留 ASR 原樣並逐句標記待聽核；"
        f"模型改寫超出冗詞授權、而證據不足以選定讀法者一律退回基線文字＋規則，"
        f"本輪強制退回 {len(revert_forced)} 句"
        f"（{'、'.join(revert_forced)}；見 build_report.reconciliation.revertForcedIds），"
        "例如「由禁決定」本輪依 Lee 指示校為「由境決定」，未改「由業決定」、「那個底」不改「那個底子」、"
        "「不是，怪自己」不改「這不是怪自己」、「甘願忍受。這個問題需要思考」不改成以「這個問題」承接前句。"
        f"已套規則者（如「樂壽」→「樂受」）共 {len(rule_sents)} 句："
        f"{len(rule_flagged)} 句因另有疑點或語意未定仍列待聽核；"
        f"其中 {len(unflagged_this_round)} 句"
        f"（{'、'.join(unflagged_this_round) or '—'}）本輪由基線待聽核解除標記；"
        f"另 {len(already_unflagged)} 句（{'、'.join(already_unflagged) or '—'}）"
        f"在 supplied 基準中即已為未標記（僅套規則、無其他疑點），非本輪解除。"
        f"長句（>130 字）切為 {len(splits)} 處，切點一律取自真實錨點：音窗子段界 {len(anchored_2pass)} 處"
        f"（{'、'.join(anchored_2pass)}）、靜音停頓 {len(splits) - len(anchored_2pass)} 處，無按比例捏造的切點；"
        "rawText 切點同步依 text↔rawText 對齊位置切分。"
        f"待聽核對帳（build_report.reconciliation.closureCheck）：基線 {recon.get('baselineFlagged', 92)} 句待聽核中，"
        f"{recon.get('resolved', 0)} 句因規則命中（規則採用結果，非來源核定）或音窗切點證據而解除標記；"
        f"{recon.get('keptFlaggedBase', 0)} 句保留為待核父句，"
        f"其中 {len(recon.get('splitKeptIds') or [])} 句屬長句切分（seg-0173 兩半皆待核、seg-0269 僅後半待核），共多出 {recon.get('splitFlaggedExtraSentences', 0)} 句；"
        f"另有基線未標、本輪因未定讀法群組或指定需聽核而新標 {recon.get('newlyFlaggedThisRoundSentences', 0)} 句"
        f"（{'、'.join(recon.get('newlyFlaggedThisRound') or []) or '—'}）；"
        f"故 {recon.get('keptFlaggedBase', 0)}＋{recon.get('splitFlaggedExtraSentences', 0)}"
        f"＋{recon.get('newlyFlaggedThisRoundSentences', 0)}＝{n_flag} 句現行待聽核（{pct}%）。"
        f"{substantive_clause}"
        f"未定讀法 {len(recon.get('groupHitIds') or [])} 句（{len(recon.get('groupKeywords') or [])} 類群組：{'、'.join(recon.get('groupKeywords') or [])}）一律標記；現行待聽核 {n_flag} 句（{pct}%），"
        "疑點逐句見各句 reviewNote 與品質頁。"
        f"段落由字數與句末標點自動重組（{paragraphs} 段、{headings} 個段落小標回填），未逐段人工校讀段界，不等同話題切分。"
        "本講未做說話者分離，問答的提問者與主講者無法區分。"
        "檔尾 3849.65–3876.65 連續 25 段「謝謝。」重複輸出已移除；其中 3849.65–3851.68 仍在音檔時長內，是否真有發言未經確認。"
        "本講有 2 段未轉寫空隙（≥5 秒）：36:17–36:24（6.4s）、1:01:33–1:03:09（95.97s）；聲音性質（靜音／音樂／未辨識發言）未經人工確認，不補文。"
        "另有 2 處 ASR 段起始時間夾回：600.01→600.70、3600.26→3600.79 秒；夾回的是段邊界，含該段的句子起點為 seg-0032（600.70）與 seg-0269（3599.79），"
        "段首可能落在前一段尾音，開頭數字未經人工確認。"
        f"待聽核 {n_flag} 句，清單與疑點見品質頁。詳見待聽核清單。"
    )
    qr["consolidatedReview"] = {
        "at": ts,
        "sentenceCount": total,
        "reviewNeededCount": n_flag,
        "rawTextUnchanged": True,
        "publicationState": session.get("publicationState", "candidate-review-required"),
        "evidenceType": "GX10 ASR 底稿（whisper-large-v3-turbo）＋清理報告＋LLM 單趟逐句校訂；無官方底本、非人工聽核",
        "rawTextNote": (f"{total} 句 rawText 為對應 ASR 段詞序列經 OpenCC s2twp 繁化後去標點的串接："
                        f"{RAWTEXT_CLAIM}；{RAWTEXT_SCOPE}；"
                        f"{len(splits)} 處長句切分的 rawText 依 text↔rawText 對齊位置切分；"
                        "口語冗詞只刪於正文 text，rawText 保留原樣。"),
        "baseline": {"sentenceCount": 271, "reviewNeededCount": 92,
                     "resolved": len(report.get("resolved") or []),
                     "kept": len(report.get("kept") or [])},
        "reviewNeededComposition": {
            "keptFlaggedBase": recon.get("keptFlaggedBase"),
            "splitFlaggedExtraSentences": recon.get("splitFlaggedExtraSentences"),
            "newlyFlaggedThisRound": recon.get("newlyFlaggedThisRound"),
            "newlyFlaggedThisRoundSentences": recon.get("newlyFlaggedThisRoundSentences"),
            "newlyFlaggedReasons": recon.get("newlyFlaggedReasons"),
            "closureCheck": recon.get("closureCheck"),
            "substantiveNewlyFlagged": recon.get("substantiveNewlyFlagged"),
            "substantiveAlreadyFlagged": recon.get("substantiveAlreadyFlagged"),
            "groupHitIds": recon.get("groupHitIds"),
            "note": ("待聽核句組成＝「基線保留待核父句」＋「長句切分後半句」＋「本輪新標（基線未標、"
                     "因未定讀法群組或本輪指定需聽核而標記）」；"
                     f"本輪 {recon.get('keptFlaggedBase', 0)}＋{recon.get('splitFlaggedExtraSentences', 0)}"
                     f"＋{recon.get('newlyFlaggedThisRoundSentences', 0)}＝{n_flag} 句"
                     "（build_report.reconciliation.closureCheck）。"
                     "模型逐句改寫中與基線有實詞增刪或超出冗詞授權者已退回基線（合計 %d 句），不再另行新標；"
                     "僅標點／句讀差異且相似度達門檻者才採用模型文字（%d 句），明細見 build_report.reconciliation。"
                     % (modes.get('revert-lexical', 0) + modes.get('revert-forced', 0), modes.get('model', 0))),
        },
        f"methodNote": (f"保留基線 271 個句 id（不併句），另以長句切分新增 {len(splits)} 個 -2 句；"
                       "與前輪候選稿（234 句、併句方法）不同，方法差異於 PR 說明供裁決。"),
    }

    meta = session.setdefault("_meta", {})
    meta["pipeline"] = ("asr + onepass LLM proofreading (One-Pass v2) + 2-pass audio-window anchored "
                        "long-sentence splitting (no base text)")
    meta["pipeline_stage"] = "candidate"
    meta["sentencesFromSegments"] = total
    ed = meta.setdefault("engineDetail", {})
    ed["llm_proofread"] = True
    ed["llm_proofread_note"] = ("One-Pass v2 prompt 單趟逐句校訂（模型 id 未隨 evidence 記錄，列為揭露缺口）；"
                                f"與基線去標點後仍有實詞增刪者、或改寫超出刪冗詞授權者退回基線文字＋規則"
                               f"（{modes.get('revert-lexical', 0)}＋{modes.get('revert-forced', 0)} 句）；"
                               f"相似度 <0.80 者亦退回")
    ed["punctuation"] = f"模型標點；句末標點吸附至基線句 {len(report.get('punctNormalised') or [])} 處"
    ed["longSentenceSplit"] = (f"{len(splits)} 處（音窗子段界 {len(anchored_2pass)}（{'、'.join(anchored_2pass)}）／靜音停頓 "
                               f"{len(splits) - len(anchored_2pass)}），無比例插值")
    ed["alignment"] = ("無同講官方底本；長句切分時間取自音窗子段界或靜音停頓，"
                       "rawText 切點依 text↔rawText 對齊位置切分")
    meta["textNormalization"] = (f"半形標點轉全形；句末標點部分改取自基線句（{len(report.get('punctNormalised') or [])} 處）；"
                                  f"刪除單獨成詞的口語冗詞 {sum(fillers.values())} 個；"
                                  f"套 {len(rules)} 條具錨定術語規則（共 {rule_hits_total} 次）；"
                                  f"句內 「 多於 」 者補閉合 {len(recon.get('quoteBalancedIds') or [])} 處；"
                                  f"模型改寫與基線有實詞增刪者（{modes.get('revert-lexical', 0)} 句）退回基線，"
                                  f"正文與基線的實詞差異只剩規則與正字改字（{rule_hits_total} 次）；"
                                  "逐筆 baseText／finalText 見 correction_ledger.json。")
    rev = meta.setdefault("revisions", [])
    rev[:] = [r for r in rev if "修復重建（session_07" not in str(r.get("revision", ""))]
    rev.append({
        "revision": f"{ts} 修復重建（session_07：LLM 逐句校對＋真實錨點拆句＋揭露同步）",
        "reason": ("前輪候選稿的段落 heading 全遺失、句 id 遺失、contentOverview 引文失聯、"
                   "qualityReview 與 _meta.pipeline 未同步、2 處拆句時間為比例捏造切點；"
                   f"本輪以保留基線 271 個句 id 的方式重建（另加 {len(splits)} 個長句切分句），"
                   "切點改用音窗子段界／靜音停頓真實錨點，並同步揭露數字。"
                   f"Codex 批1 round-2／round-3 修正：{len(revert_forced)} 句模型改寫強制退回基線＋規則、"
                   "移除「聖帝→聖諦」規則、"
                   "退回句保留明確歧義註記（seg-0069／seg-0075）、冗詞刪除改為保留句讀（避免兩句黏成一句）、"
                   "readerNotice 兩處措辭改為與實測一致；"
                   "course.json／品質頁／PENDING_REVIEW／correction-dates 的揭露同步於同一 PR 的後續 commit。"),
        "scope": (f"句數 {total}／段數 {paragraphs}／heading {headings}／待聽核 {n_flag}（基線 271／92）；"
                  f"拆句 {len(splits)} 處（{'、'.join(split_ids)}）；"
                  f"術語規則 {len(rules)} 條 {rule_hits_total} 次（命中 {len(rule_sents)} 句；"
                  f"各規則命中句可重疊，規則句次合計 {rule_sentence_hits}）；"
                  f"冗詞刪除 {sum(fillers.values())} 個；"
                  f"模型採用 {modes.get('model', 0)} 句／退回基線 {revert_total} 句"
                  f"（強制 {modes.get('revert-forced', 0)}／實詞增刪 {modes.get('revert-lexical', 0)}／"
                  f"僅標點差異未達門檻 {modes.get('revert-punct', 0)}）；"
                  f"三者區分（Codex 批2 round-4 finding）：模型候選文字＝One-Pass 單趟產出（採用 {modes.get('model', 0)} 句）；"
                  f"基線＝修復前已發布稿（{len(ledger)} 句）；最終正文＝基線＋規則＋採用之模型文字＋本輪 Lee 指定校字。"
                  f"「基線套規則後文字 vs 最終正文」去標點正規化後有實詞增刪者 {recon.get('substantiveRows', 0)} 句"
                  f"（新標待核 {recon.get('substantiveNewlyFlagged', 0)} 句；比對式＝ledger 的 baseNorm／finalNorm，全 {len(ledger)} 句逐句計算，非抽樣）；"
                  f"本輪新標待核 {recon.get('newlyFlaggedThisRoundSentences', 0)} 句"
                  f"（{'、'.join(recon.get('newlyFlaggedThisRound') or []) or '—'}）；"
                  f"引號補閉合 {len(recon.get('quoteBalancedIds') or [])} 處；拆句接縫重複終端標點已修；"
                  f"{RAWTEXT_CLAIM}。"),
        "actor": "xiaoguanjia (小管家)",
        "authorization": "Lee 修復佇列（2/7 先行、最多 2 講並行、不插隊）；reader 可刪口語冗詞、rawText 全保留",
        "methodDeviation": "保留基線 271 個句 id（不併句）與前輪候選稿的 234 句併句方法不同，於 PR 說明供 Lee merge 裁決。",
    })
    meta["textNormalization"] += proof_notice
    rev[:] = [r for r in rev if r.get("kind") != "lee-proofread-20261216"]
    rev.append({"kind": "lee-proofread-20261216", "revision": ts + " 第7講親校小修", "actor": "Codex",
                "authorization": proof.get("authorization"), "reason": proof_notice,
                "removedReviewIds": proof.get("removedReviewIds"), "evidence": "proofread_20261216.json"})
    session["lastUpdated"] = ts
    SESSION.write_text(json.dumps(session, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # ------------------------------------------------------------ course.json
    for entry in course.get("sessions", []):
        if entry.get("sessionId") == "07":
            entry["lastUpdated"] = ts
    notice = course.get("qualityReview", {}).get("readerNotice", "")
    new_clause = (f"第七講（2026.12.03 龍洞）{n_flag}／{total} 句標記待聽核（{pct}%）；"
                  f"正文以清理後 ASR 為底經 LLM 單趟逐句校訂（{modes.get('model', 0)} 句採用模型文字、"
                  f"{revert_total} 句退回基線＋規則），套用 {len(rules)} 條具錨定術語規則"
                  f"（{rule_hits_total} 次；依 Lee 指示親校高信心同音錯字約35處，需聽核7處保留）、刪 {sum(fillers.values())} 個口語冗詞，"
                  f"{len(splits)} 處長句切分全部取真實音窗／停頓錨點；rawText 保留原樣，其餘疑義未代改，未經人工聽核。")
    notice2, cnt = re.subn(r"第七講（2026\.12\.03 龍洞）[^。]*。", new_clause, notice)
    assert cnt == 1, f"course.json readerNotice 第七講句未唯一命中（{cnt}）"
    course["qualityReview"]["readerNotice"] = notice2
    course["updatedAt"] = ts
    course["lastCorrectionDate"] = ts.split(" ")[0]
    COURSE_JSON.write_text(json.dumps(course, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # ------------------------------------------------------------ PENDING_REVIEW.md
    group_ids = recon.get("groupHitIds") or []
    still = [f"未定讀法 {len(group_ids)} 句（{len(recon.get('groupKeywords') or [])} 類群組，{'、'.join(group_ids)}）：{group_kw_txt}"
             "多次定點重辨識結果互斥或同音未定，保留 ASR 原樣，未代改。"
             f"其中基線未標、本輪新標者 {recon.get('newlyFlaggedThisRoundSentences', 0)} 句"
             f"（{'、'.join(recon.get('newlyFlaggedThisRound') or []) or '—'}）。",
             f"最終正文（含 Lee 授權校字）與基線（修復前已發布稿，{len(ledger)} 句）比對：去標點正規化後有實詞增刪者 {recon.get('substantiveRows', 0)} 句"
             f"（其中基線未標者新標待核 {recon.get('substantiveNewlyFlagged', 0)} 句；"
             f"比對式＝correction_ledger.json 每列的 baseNorm vs finalNorm，全 {len(ledger)} 列逐句計算，非抽樣）。"
             "三者區分：模型候選文字＝One-Pass 單趟產出（採用 %d 句）；基線＝修復前已發布稿；最終正文＝基線＋規則＋採用之模型文字＋本輪 Lee 指定校字。"
             % modes.get('model', 0) +
             f"改寫超出冗詞授權而強制退回基線者 {len(revert_forced)} 句"
             f"（{'、'.join(revert_forced)}），其中 seg-0069／seg-0075 保留明確歧義註記；"
             "逐筆 before/after 見 correction_ledger.json。"]
    section = (
        f"\n{MARKER}\n# session_07：2026.12.03 印度朝聖法師開示（龍洞）（待閱校，2026-12-16 修復重建）\n\n"
        f"## A. 句級待人工聽核（{n_flag} 句）\n\n"
        f"基線 {recon.get('baselineFlagged', 92)} 句待核中，{len(report.get('resolved') or [])} 句因術語規則命中（規則採用結果，非來源核定）或音窗切點證據而解除標記，"
        f"{len(report.get('kept') or [])} 句保留為待核父句"
        f"（其中 {len(recon.get('splitKeptIds') or [])} 句屬長句切分：seg-0173 兩半皆待核、seg-0269 僅後半待核，共多出 {recon.get('splitFlaggedExtraSentences', 0)} 句），"
        f"另有基線未標、本輪因未定讀法群組或指定需聽核而新標 {recon.get('newlyFlaggedThisRoundSentences', 0)} 句"
        f"（{'、'.join(recon.get('newlyFlaggedThisRound') or []) or '—'}）。"
        f"對帳：{recon.get('keptFlaggedBase', 0)}＋{recon.get('splitFlaggedExtraSentences', 0)}"
        f"＋{recon.get('newlyFlaggedThisRoundSentences', 0)}＝{n_flag} 句"
        f"（全文 {total} 句，{pct}%；來源 build_report.reconciliation.closureCheck）。"
        f"逐句疑點見 `sessions/session_07.json` 各句 `reviewNote` 與 "
        "`publications/lecture_07_quality_review.html`。\n\n"
        + proof_notice + "\n\n未定讀法群組：\n\n" + "".join(f"- {x}\n" for x in still) + "\n"
        f"## B. 長句切分與時間錨點\n\n"
        f"全文 {len(splits)} 處長句（>130 字）切為兩句，切點一律取自真實錨點：\n\n"
        + "".join(f"- `{s['id']}` {s.get('method')} @ {s['t']}s（{s.get('evidence')}）\n" for s in splits)
        + f"\n前輪候選稿的比例捏造切點已全數改為真實錨點：現行 {len(splits)} 處切點的方法與時間"
        f"即上列逐筆資料（音窗子段界 {len(anchored_2pass)} 處：{'、'.join(anchored_2pass)}；"
        f"靜音停頓 {len(splits) - len(anchored_2pass)} 處），無按比例插值。\n\n"
        f"## C. 角色與未轉寫處\n\n"
        "本講未做說話者分離，問答的提問者與主講者無法區分。檔尾 3849.65–3876.65 連續 25 段「謝謝。」"
        "重複輸出已移除（是否真有發言未經人工確認）。2 段未轉寫空隙（36:17–36:24、1:01:33–1:03:09）"
        "聲音性質未經人工確認，不補文。2 處段起始時間夾回（600.01→600.70、3600.26→3600.79）。\n\n"
        f"## D. 校字依據\n\n"
        f"LLM 單趟逐句校訂（One-Pass v2；模型 id 未隨 evidence 記錄，列為揭露缺口）："
        f"{modes.get('model', 0)} 句採用模型文字、{revert_total} 句退回基線文字＋規則"
        f"（相似度門檻 0.80）。術語規則 {len(rules)} 條共 {rule_hits_total} 次："
        + "；".join(f"{r['from']}→{r['to']}（{r['occurrences']}）" for r in rules)
        + f"。刪除口語冗詞 {sum(fillers.values())} 個（rawText 未變）。"
        f"{len(report.get('punctNormalised') or [])} 句句末標點改取自基線句。\n\n"
        f"## E. 公開限制\n\n"
        "狀態仍為 candidate-review-required；humanListened=null、humanProofread=false。"
        "模型校訂與音窗重辨識皆非人工聽核；待聽核句不得視為已確認的原話。"
        f"{RAWTEXT_CLAIM}；{RAWTEXT_SCOPE}（壓縮不涉 rawText）。\n"
    )
    text = PENDING.read_text(encoding="utf-8")
    if MARKER in text:
        text = text[: text.index(MARKER)].rstrip() + "\n" + section
    else:
        text = text.rstrip() + "\n" + section
    PENDING.write_text(text, encoding="utf-8")

    # ------------------------------------------------------------ 品質頁 + correction-dates
    subprocess.run([sys.executable, str(BUILD / "render_quality_review_07.py")], check=True)
    subprocess.run(["node", str(REPO / "scripts/course_correction_dates.mjs")],
                   check=True, cwd=str(REPO))

    # ------------------------------------------------------------ 一致性驗證
    page = (COURSE / "publications/lecture_07_quality_review.html").read_text(encoding="utf-8")
    pend = PENDING.read_text(encoding="utf-8")
    build_flagged = (report.get("stats") or {}).get("reviewNeeded")
    checks = {
        "session_sentences_matches_build": total == (report.get("stats") or {}).get("sentences"),
        "session_reviewNeeded_matches_build": n_flag == build_flagged,
        "session_consolidated_ok": (qr["consolidatedReview"]["sentenceCount"] == total
                                    and qr["consolidatedReview"]["reviewNeededCount"] == n_flag),
        "typoCorrections_ok": (qr["typoCorrections"]["reviewNeededSentences"] == n_flag
                               and qr["typoCorrections"]["ruleCount"] == len(rules)),
        "meta_pipeline_not_asr_only": not str(meta.get("pipeline", "")).startswith("asr-only"),
        "meta_sentences_ok": meta.get("sentencesFromSegments") == total,
        "course_json_notice_ok": f"{n_flag}／{total} 句標記待聽核" in notice2,
        "page_mentions_flagged": f"「待聽核」的 {n_flag} 句" in page,
        "page_list_count": page.count("<li><a href=\"#t=") == n_flag,
        "pending_mentions_flagged": f"## A. 句級待人工聽核（{n_flag} 句）" in pend,
        "no_proportional_splits": not proportional,
        "headings_8": headings == 8,
    }
    out = {"at": ts, "sentences": total, "paragraphs": paragraphs, "headings": headings,
           "reviewNeeded": n_flag, "rules": len(rules), "ruleHits": rule_hits_total,
           "fillers": dict(fillers), "modes": dict(modes), "splits": split_ids,
           "resolved": len(report.get("resolved") or []), "kept": len(report.get("kept") or []),
           "checks": checks, "allChecksPassed": all(checks.values())}
    (BUILD / "sync_report.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n",
                                            encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False, indent=1))
    if not all(checks.values()):
        sys.exit(2)


if __name__ == "__main__":
    main()
