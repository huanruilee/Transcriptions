# 測試分層、兩模式與 CI 分級（影子）

本入口為 opt-in；舊 CLI 與三個 acceptance jobs 維持原行為。不要求第 2／7 講換管線。不覆寫任何課程檔案，影子未通過不得切換或 merge。依 [第一期範圍](FOUNDATION_PHASE1.md) 只支援朝聖正行既有 quality 01／02 與整課 correction-dates。其他產物尚未納管，遇到未知範圍跑 full。

```sh
node scripts/transcript_pipeline.mjs --batch --course cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770 --session 01,02 --base HEAD --head HEAD
node scripts/transcript_pipeline.mjs --batch --course cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770 --range 01:02 --base HEAD --head HEAD
node scripts/transcript_pipeline.mjs --finalize --course cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770 --base HEAD --head HEAD --out-dir /tmp/fresh-shadow
```

兩模式都從固定 Git commit 讀取來源及 baseline。batch 必須指定 session 清單或含端點的零填充 range，只讀取／解析該範圍的 session，不生成或改彙總；finalize 驗整課，使用現有 renderArtifacts（quality 模板、renderCorrectionDates），日期彙總從每講 SSOT 生成，不手改。finalize 傳入 base/head 時也委派既有 strict publish preflight，保留 blocking／legacy 語義。baseline 不可取得即失敗，新講無舊檔允許新原始軌。rawText 沿用 structural 模式的 concat 原始軌守衛；本入口不宣稱驗證人工來源映射。

finalize 所有輸入通過才生成，純函式先把所有產物生成到記憶體，再寫同一父目錄的臨時目錄，最後 rename 成全新外部目的目錄；任何輸入／生成失敗移除臨時輸出。拒絕已存在目的地及指向 worktree 的 alias，不做逐檔覆蓋。此為外部影子目錄的原子發布，不提供正式 courses 寫入模式。日期表排序沿用既有確定性 renderArtifacts，fixture 驗同輸入兩次 byte 全等。

## 摘要 schema v1

stdout 最後一行是單行 JSON，可加 `--json /外部/全新檔.json`。成功 exit 0，任一 fail exit 1。呼叫／讀取錯誤亦輸出 fail envelope。

| 欄位 | 型別／定義 |
| --- | --- |
| schemaVersion | 整數 1 |
| mode | batch 或 finalize；呼叫失敗 null |
| course | SSOT courseId；呼叫失敗 null |
| sessions | 實際選取、去重並排序的講次字串陣列 |
| pass | 無 errors 為 true |
| checks | `{session?: string, name: string, pass: boolean}`；structure/rawText/sentenceId/disclosure 逐講列出，另列 preflight/generation/selection/invocation |
| counts | `{sessions, sentences, reviewNeeded}` 從實際陣列計算 |
| errors | `{file, check, reason}` 陣列，檔案及原因，無錯為空 |
| results | 每講 `{session, checks, counts:{sentences,reviewNeeded,reviewRatio},errors}`；比例為 0..1，空分母為 0 |
| outputs | finalize 實際生成的相對路徑，batch 為空 |
| durationMs | 非負數；測試注入固定 clock，精確比對完整 JSON |
| sourceSha/baseSha | CLI 成功讀取快照後附解析過的 commit SHA |

未知缺文數 null 保持未知，不能當作 0；既有非 null 計數必須與陣列相等。待核句數只解析明示「其中／仍有／有 N 句標記／明示／待…」的語句，不把全文總句數或其他歷史數字誤當待核數。結構、原始軌、ID／引文及揭露失敗均阻擋 finalize，不以重生衍生物掩蓋過期 metadata。

## CI 白名單與啟用狀態

本頁僅保留影子管線說明。實際分級與揭露流程見[現行 CI 分級](CI_TIERING.md)，以 [classifier](../scripts/ci_change_classifier.mjs) 和 [Acceptance](../.github/workflows/acceptance.yml) 為準。

## 歷史快照與現行揭露

`qualityReview.consolidatedReview` 是帶時間戳的歷史 provenance 快照；其句數保留該次審查事件的狀態，不以現行句數覆寫，也不作現行揭露阻擋。現行揭露 SSOT 為逐句 `reviewNeeded === true` 與 `qualityReview.readerNotice` 明示句數。除既有檢查外，`本版 X／Y 句待…`（亦接受 `/`）必須符合 X＝現行待核句數、Y＝現行總句數；`待聽核句（X 句）`（亦接受半形括號）必須符合現行待核句數，每次出現均校驗。session_11 的 2026-12-07 快照 141 句／30 待核保留，現行 123 句／29 待核以逐句標記及 readerNotice 驗證。

### 全講 re-ASR 的 evidence-bound 換軌契約（第15講試點）

一般 structural／finalized-correction 仍保留原 rawText 守衛；只有 structural 且
`_meta.rawTrackReplacement` 完整通過共用 validator，才允許全講 concat(rawText) 換軌。
`previous` 記錄 `sourceCommit, ssotPath, rawTextConcatSha256, evidencePath, evidenceSha256`；
`replacement` 記錄 `engine, model, computeType, beam, vad, promptDigest, generatedAt,
audioSha256, evidencePath, evidenceSha256, rawTextConcatSha256, reason,
scope: "full-lecture-re-asr", humanProofread: false`。

證據必須另存於 `reviews/evidence/` 的新 run 目錄，不覆寫舊 evidence。
舊 JSON 保存 `sourceCommit, ssotPath, rawTextConcat`；新 JSON 保存原 ASR
`segments[{start,end,text,...}]` 及 `rawTextConcat`。SHA256 為檔案 UTF-8 bytes／
concat 原字串的 SHA256（不 trim、不正規化）。validator 從 pinned base/head Git
snapshot（送審可用 INDEX）實讀 session 與 evidence，驗證來源、逐字全文、兩種 digest、
音檔 SHA 及未人工核可宣告；不接受 working-tree evidence 自報。

本試點 readerNotice 必須揭露全講重新辨識、舊版117處／817.6秒空隙、未經人工逐句
聽核，並以「新軌共 N 句、P 段，本版 R／N 句待聽核」綁定實際數量。
缺宣告維持 `RAW_TEXT_CONCAT_CHANGED`；宣告不全以 `RAW_TRACK_*` 逐項報錯。
此契約只允許可追溯的機器草稿換軌，不授予人工 confirmed 或發布資格。
