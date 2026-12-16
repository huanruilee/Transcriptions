# session_07（龍洞）修復重建 evidence — 2026-12-16

本目錄是第七講（2026.12.03 印度朝聖法師開示（龍洞））候選稿修復重建的可重現證據。
授權：Lee 修復佇列（2/7 先行、最多 2 講並行、不插隊）；reader 可刪口語冗詞、rawText 全保留。
範圍僅 session_07，不碰第二講。

## 前版修復重建結果（歷史：本輪校字前）

| 項 | 基線（main） | 本輪 |
|---|---|---|
| 句數 | 271 | 280（271 個基線 id 全保留 ＋ 9 個 `-2` 長句切分句） |
| 段數 | 51 | 51 |
| 段落小標 | 8 | 8（回填） |
| 待聽核 | 92 | 66（23.57%；基線保留 58＋長句切分新增句 5＋本輪新標 3，明細見 `build_report.reconciliation`；模型逐句改寫者一律退回基線，不再另行新標） |
| 最長句 | 207 字 | 130 字（seg-0033） |
| rawText 串接 | 9,871 字元 | 9,871 字元（逐字元相同） |
| 術語規則 | 15 條 41 次 | 21 條 96 次（命中 51 句；規則句次 76，各規則命中句可重疊；帳目含基線側與採用側聯集） |
| 逐句處置 | — | model 144 句／退回基線 127 句（revert-lexical 111：與基線去標點後仍有實詞增刪；revert-forced 16：Codex 批1 finding 強制退回，id 見 `reconciliation.revertForcedIds`） |
| 口語冗詞 | — | 「嗯」×3（seg-0006、seg-0011、seg-0270；rawText 未變） |

## 檔案

- `build_session_07.py`：重建腳本（唯一正文產生者）。輸入＝cleaned ASR ＋ `onepass/corrected_*.txt`；
  逐句 diff 比對後決定採用模型文字或退回基線文字＋規則；長句切分錨點優先序＝音窗 passA/passB 子段界 →
  `split_points.json` 靜音停頓（≥0.4s）→ cleaned-ASR 段界 → 比例插值（僅最後且必須揭露，本輪 0 次）。
- `correction_ledger.json`：271 筆逐句 ledger（id／mode／sim／rules／fillers／baseText／finalText）。
- `build_report.json`：切分、規則、冗詞、標點吸附、resolved／kept 與統計。
- `split_ledger.json`：9 處長句切分的 method／t／evidence（pause 6、subsegment-passA 2、subsegment-2pass 1）。PR #654 review 修正 seg-0179：文字錨點 2823.97s 優先於停頓 2826.51s；正文／rawText 不變。
- `headings_main_5c57d35.json`：固定 main #655 的 8 個 heading；build 自動套用（未列段落移除舊 heading），不再手套。重建需要 OpenCC（`opencc-python-reimplemented`），缺依賴於讀寫產物前停止；回歸見 `tests/python/test_session07_build_regressions.py`（npm test 亦執行）。
- `sync_session07_public.py`：全站揭露同步（session qualityReview／_meta、course.json、PENDING_REVIEW.md、品質頁、correction-dates.html）；
  數字全部由 ledger／build_report／session 現值計算，跑完輸出 `sync_report.json` 的 12 項一致性檢查。
- `render_quality_review_07.py`：品質頁 renderer（品質頁禁止手改）。由 `sync_session07_public.py` 之步驟 4 以 `subprocess.run([..., render_quality_review_07.py], check=True)` 呼叫；其斷言 `cr.sentenceCount == total` 須在 `sync_session07_public.py` 先更新 `consolidatedReview.sentenceCount`（280）後才成立，故**單獨執行本檔會以 271 對 280 失敗**，正確重現順序為 `build_session_07.py` → `verify_build.py` → `sync_session07_public.py`（sync 內含 render）。
- `verify_build.py`：重建結果守衛（句數／待核／maxLen／rawText 串接／句首單調／段 envelope／heading／引文／digest）。
- `audio_windows/`：定點重辨識（windows.json passA/passB）與靜音停頓（split_points.json）。
- `onepass/`：One-Pass v2 的渲染 prompt、送入模型的 chunk 與模型回傳的 corrected 文字。
  **模型 id 未隨 evidence 記錄**（無 provenance 檔），已於讀者揭露標為缺口。
- `gates/round-2301/`：前輪重建驗證輸出；`gates/round-0450/`：本輪 gates 摘要與 preflight log。

## 不納入版控

- `build_candidate_v2_prev.py`、`prev_build_report.json`：前輪候選稿的 superseded 版本，已被本輪取代。
- `probe_*.py`：開發期探測腳本（切點、對齊、截斷檢查），非必要證據。
- 大尺寸 gate log（`npm-test*.log`、`test-v2.log`）：單檔超過 Codex 終審 256000 bytes 上限；
  改以 `gates/round-0450/gate_summary.json`（exit code ＋ 摘要）與 preflight log 收錄，完整 TAP 另見 PR CI log。

## 重現步驟

```sh
cd /home/henry/.gx10/projects/chaosheng-07-proofread-20261216/wt
export PATH=$HOME/.local/bin:$PATH
python3 reviews/evidence/20261129-朝聖正行開示/session_07_build/build_session_07.py
python3 reviews/evidence/20261129-朝聖正行開示/session_07_build/verify_build.py
python3 reviews/evidence/20261129-朝聖正行開示/session_07_build/sync_session07_public.py
node scripts/check_session.mjs courses/20261129-朝聖正行開示 session_07.json --strict
```

`build_session_07.py` 需要 `onepass/corrected_*.txt`（模型輸出）與 `audio_windows/*.json`（音窗與停頓）。

## 2026-12-16 Lee 指定親校小修（現行）

正文只套用 `proofread_20261216.py` 的具 seg 錨定規則，build 完成後自動執行，避免影響既有切點。
未經人工聽核，humanProofread=false、humanListened=null 不變。
本輪 38 條規則、56 次替換、46 句；待核前版66→現行33句（解除34句，補標 seg-0116 原版漏標1句）。
現行合併規則 59 條、152 次。七處指定需聽核原文全部保留且標待核。
seg-0069 另有否定範圍疑義，校「宿世」後仍待核；seg-0179-2 原註記只指向前半句已修錯字，故一併解除。
逐項 before/after 見 `proofread_20261216.json`；correction_ledger 的 baseNorm 未變，finalNorm 如實反映校字。
新測試先重現缺少校字持久化及 gates 指向舊工作樹，再修復；`run_gates.sh` 現以自身 Git 工作樹為根。
