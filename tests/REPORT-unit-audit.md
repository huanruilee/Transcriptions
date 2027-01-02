# S4 unit 稽核報告（2027-01-01）

- 卡片：`t_7864987e`（S4＋S5，共識 R1/R7/R9）
- worktree：`/home/henry/Documents/huanruilee-github-repos/Transcriptions/.worktrees/tr-tests-rebuild`
- 分支：`fix/reader-tests-rebuild-20270101`（S3 之後）
- 稽核範圍：`tests/unit/*.test.js` 200 檔 ＋ `tests/unit_v2/*.test.ts` 83 檔 ＝ **283 檔**（另 `tests/acceptance/` 5 檔、根目錄 4 檔不在 R7 範圍）
- 判準（R1）：①紅燈 ②route／合成 fixture 還原後轉綠 ③現行產品行為符合規格。**三條都成立才算過時**；字樣舊、seg-id 硬寫、檔名有舊課程字樣本身不算過時。
- 判定結果：**改 2 檔（R7 雙態邊界補強）、保留 281 檔、過時 0 檔**

## 方法與為何沒有「過時」判定

- 本輪 S5 三入口實測（commit `2908b550`，各 3 次）：`npm test` 收集 1515／通過 1509／失敗 1／skip 5（失敗 3/3 皆為 `transcriptionReleaseTools` 的 python 子套件 120s 上限，S0 基線同樣 3/3 紅）；`npm run test:v2` 459 tests／83 files／通過 458／失敗 1（`hiddenSearchIndex` 60s 上限，S0 基線同樣 3/3 紅）。unit／unit_v2 層除這兩個計時邊界外**沒有紅燈**，計時邊界屬環境抖動不是過時。
- R1 第①條就不成立 → 沒有任何檔案能被判「證明過時」。R6（chaosheng 兩支）、R2（46 支 ruzhong 契約、釘版類）與 45 支 `ruzhong*Study` 內容校對鎖一律不動。
- R7 只做補強：在缺 published／candidate 雙態邊界用例的地方補上，共 2 檔（見下）。

## 改的 2 檔（實測證據）

| 檔案 | 補了什麼 | 實測 |
|---|---|---|
| `tests/unit_v2/trustStatus.test.ts` | 新增 `published and candidate fields may coexist: field priority decides, never the flattering one`：`{transcriptStatus:'published', publicationState:'candidate-review-required'}` → 已發布；反向 `{transcriptStatus:'candidate-review-required', publicationState:'published'}` → 待閱校版；`transcriptPublicationState` 先於 `publicationState`；只有 `publicationState` 時兩態各自正確 | `npx vitest run tests/unit_v2/trustStatus.test.ts` → 5 passed（改前 4） |
| `tests/unit/player26.test.js` | 新增「閱讀狀態雙態邊界」：`resolveTrustTier`／`trustStatusLabel`／`resolveSessionDisclosure` 在 published＋candidate 欄位並存時的行為（含已發布講次 `reviewPath` 不得亂生） | `node --test tests/unit/player26.test.js` → 21 passed（改前 20） |

反向驗證（證明新用例真的會咬）：把 `resolveTrustTier` 的欄位優先序在測試期望上反寫（期待 `candidate-review-required` 贏）→ 新用例紅；還原後綠。

## 逐檔稽核表（每檔一行）

欄位：契約（檔頭註解或第一個 describe/test 名）／資料來源／判定／理由。

### tests/unit（200 檔）

| # | 檔案 | 契約 | 資料來源 | 判定 | 理由 |
|---|---|---|---|---|---|
| 1 | `unit/a11y.test.js` | M6.3: formatAriaTime formats seconds as human-readable Chinese | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 2 | `unit/acousticTimestampPurity.test.js` | tests/unit/acousticTimestampPurity.test.js Verifies that converted sessions have genuine GPU Whisper Large-… | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 3 | `unit/activeLearning.test.js` | 🧠 Active Learning & Contextual Disambiguation Engine Test Suite | 合成 tmp fixture、src 模組、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 4 | `unit/adjudicationEvents.test.js` | Stage 4b Python applicator and endpoint regressions (temporary repositories only) | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 5 | `unit/adjudicationSidecar.test.js` | sidecar preserves source, captures occurrences, context and SHA256 of exact text | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 6 | `unit/aiTocGeneration.test.js` | valid density and coverage | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 7 | `unit/annotation.test.js` | Annotation & Proofreading Store Unit Tests | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 8 | `unit/asrIntegrityGate.test.js` | tests/unit/asrIntegrityGate.test.js Comprehensive Quality Gate & Contract Validation for ASR Transcriptions… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 9 | `unit/audioCalibrationAdjudication.test.js` | session ${sid}: replay alternatives without treating machine agreement as listening approval | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 10 | `unit/audioCalibrationBuilder.test.js` | calibration builder never interpolates unmatched audio boundaries | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 11 | `unit/audioCalibrationGate.test.js` | accepts evidence-bound full sentence coverage without claiming human listening | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 12 | `unit/audioCalibrationLocal.test.js` | local acoustic alternatives preserve boundaries and expose ambiguity | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 13 | `unit/audioCalibrationPublication.test.js` | published session ${sid} timings replay the ledger and preserve exact acoustic bounds | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 14 | `unit/audioCalibrationReadingBinding.test.js` | listening package rejects changed reading text and mismatched source before displaying approval | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 15 | `unit/audioCalibrationRecordedRegression.test.js` | recorded full session ${sid} first-pass evidence must not become a false calibrated PASS | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 16 | `unit/audioCalibrationServer.test.js` | review audio server supports real byte-range seeking | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 17 | `unit/audioCalibrationTolerance.test.js` | accept both boundary differences at or below 0.5 seconds without claiming listening | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 18 | `unit/audioCrossOriginPolicy.test.js` | native Flyday audio does not opt into CORS mode | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 19 | `unit/audioMap.test.js` | Audio Map and Remote Stream Resolution Tests | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 20 | `unit/audioPlayback.test.js` | waits for metadata before seeking and playing an unloaded remote audio source | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 21 | `unit/auditReadingQuality.test.js` | passes a healthy session that satisfies v1.9 reading quality gates | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 22 | `unit/batchPrePolishPunctuation.test.js` | batch_convert_all.py step2_pre_polish 句尾標點處理 | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 23 | `unit/browserSpecManifest.test.js` | browser spec manifest: 磁碟上每支 spec 都已登記（未註冊數 === 0） | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 24 | `unit/chaoshengCandidateNotice.test.js` | chaosheng candidate ${name} notice exposes every missing interval without repository navigation | courses/ 真實資料 | 保留 | R6 本輪不動 |
| 25 | `unit/chaoshengConsolidatedCandidate.test.js` | chaosheng consolidated candidate preserves every source ID/rawText/time tuple | courses/ 真實資料、scripts CLI | 保留 | R6 本輪不動（20 個歷史 seg-ID 斷言；刪斷言需 Lee 核准） |
| 26 | `unit/chaoshengCourseMetadata.test.js` | 朝聖正行開示（20261129-朝聖正行開示）課程詮釋資料回歸鎖。 只驗本課程的 course.json ↔ sessions/ ↔ publications/ 三者一致性： 1. recordingPeriod … | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 27 | `unit/chaoshengQianxingCourse.test.js` | 朝聖前行課程（2026 印度朝聖前行課程，如性法師）專屬 gate。 本課程形狀：官方整編校稿（5 講）＋ ASR 時間碼 ＋ 結行節（無逐字底本，ASR-primary）。 所有斷言都以「磁碟上的實檔」為準，不從… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 28 | `unit/chaoshengUniqueIds.test.js` | chaosheng course IDs are distinct long opaque IDs, consistently registered without old aliases | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 29 | `unit/ciAcousticBootstrap.test.js` | hosted runner mirror-list indirection also replaces Azure | 合成 tmp fixture | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 30 | `unit/ciChangeClassifier.test.js` | NUL Git status includes rename source and target | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 31 | `unit/ciLightSnapshot.test.js` | Synthetic fixture only: keep the nested binding coherent to isolate the date-page invariant. This is not a … | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 32 | `unit/contentApprovalContract.test.js` | approved transcript requires a hash-bound full-session approval record | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 33 | `unit/contentOverviewPipeline.test.js` | discovers every canonical transcript without including derivative artifacts | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 34 | `unit/correctionDates.test.js` | only explicit valid transcript update dates are used | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 35 | `unit/correctionDatesScope.test.js` | correction-dates pages list only sessions that have a real transcript file | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 36 | `unit/courseAsrPipeline.test.js` | course_asr_pipeline --help exits 0 and documents required flags | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 37 | `unit/courseIdMigration.test.js` | registered ID-only migration preserves transcript correction date | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 38 | `unit/crossSearch.test.js` | normalize: NFKC, variants, punctuation and spaces removed | courses/ 真實資料、src 模組、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 39 | `unit/dataSchema.test.js` | Verify course.json schema integrity | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 40 | `unit/dharmaTermAudit.test.js` | detects missing 般若 prefix before 波羅蜜多 in six-paramitas context and merges adjacent windows | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 41 | `unit/disclosedDefectGates.test.js` | disclosed fully flagged loop warns; incomplete flags or disclosure still block | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 42 | `unit/disclosureSync.test.js` | fixture: write/check/drift/idempotence and historical preservation | 合成 tmp fixture、courses/ 真實資料、src 模組、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 43 | `unit/doctrinalBreadcrumbLayout.test.js` | long doctrinal paths wrap whole crumbs instead of shrinking CJK into vertical columns | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 44 | `unit/domainGroundingGate.test.js` | Step 0 前置關卡（Domain Grounding Gate） 依 docs/TRANSCRIPTION_WORKFLOW.md §3： 「未完成本節 Step 0 的三項強制檢索與知識包產出，不得開始任何講… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 45 | `unit/efficiencyPipeline.test.js` | synthetic validation summary is exact | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 46 | `unit/fluentPolishAudit.test.js` | generateFluentPolishProposals attaches reAsrHints, blocks cross-sentence moves and omitted content words, a… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 47 | `unit/foundationDerived.test.js` | pinned baseline: all bytes, SHA-256, cmp and two builds match | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 48 | `unit/foundationRawText.test.js` | finalized correction rejects ${name} | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 49 | `unit/githubGovernance.test.js` | GitHub governance: production deploy waits for successful main acceptance | courses/ 真實資料、build 產物／public | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 50 | `unit/gx10AgentClient.test.js` | parseEnvText parses quoted and unquoted env pairs and ignores comments | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 51 | `unit/gx10AudioProxy.test.js` | GX10 audio proxy passes its built-in Range and allowlist contract | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 52 | `unit/jinGangJing1999Study.test.js` | 金剛經1999 candidate inventory: identity, provenance and minimum reading quality | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 53 | `unit/lectureMetrics.test.js` | tests/unit/lectureMetrics.test.js 每講耗時量測（scripts/lecture_metrics.py）的算術契約： 1. 只給 start/end 的階段要換算成 seconds，… | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 54 | `unit/localSync.test.js` | ⚡ Frontend Local Sync Module (localSync.js) Unit Tests | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 55 | `unit/minimaxResponsesCall.test.js` | MiniMax helper accepts environment-only credentials when config file is absent | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 56 | `unit/multiCourseCatalog.test.js` | Multi-Course Catalog: courses/catalog.json exists and is valid | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 57 | `unit/onepassProofread.test.js` | normalize_speaker maps numbered students and legacy host label | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 58 | `unit/oralReferencesAudit.test.js` | tests/unit/oralReferencesAudit.test.js Automated regression test for teacher's oral page & outline mentions… | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 59 | `unit/paragraphBoundaryIntegrity.test.js` | session_27 sent-400 / sent-401 必須屬於同一個 paragraph | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 60 | `unit/partialGapfill.test.js` | partial gapfill: ${scenario} | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 61 | `unit/pipelineV2Contracts.test.js` | Pipeline V2: T1 learned_corrections includes 36A/36B verified homophones | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 62 | `unit/player26.test.js` | session_26.json 存在且可展開既有 segment ID | src 模組、build 產物／public | 改（R7 補強） | 新增雙態邊界用例（player26 的 resolveTrustTier／trustStatusLabel／resolveSessionDisclosure 在 published 與 candidate 並存時的行為） |
| 63 | `unit/proofreadingQualityGates.test.js` | tests/unit/proofreadingQualityGates.test.js Verification of Automated Proofreading Workflow Improvements: 1… | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 64 | `unit/publicationBuilderRegression.test.js` | publication builder boundary and CLI runtime contracts | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 65 | `unit/rawTrackReplacement.test.js` | raw-track replacement: ${name} | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 66 | `unit/readerAdjudicationApply.test.js` | apply_reader_adjudication：只套用 hash 與 offsets 都吻合的裁決，且不改 rawText | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 67 | `unit/remoteAudioProxy.test.js` | routes Drive usercontent through the same-origin streaming bridge | src 模組、build 產物／public | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 68 | `unit/resolveAudioUrl.test.js` | resolveAudioUrl: leaves full http/https URLs unchanged | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 69 | `unit/reviewCollaborator.test.js` | tests/unit/reviewCollaborator.test.js Unit Test Suite for Tiered Collaborative Review Architecture: 1. Revi… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 70 | `unit/reviewConsole.test.js` | Web Review Console Engine Tests | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 71 | `unit/reviewRating.test.js` | ⭐ Review Rating Regression Suite: 1~10 Score Online Review System | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 72 | `unit/ruzhong01Reading.test.js` | 01 source-bound rebuild preserves all 346 source sentences and marks actual scope | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 73 | `unit/ruzhong01StudyGuide.test.js` | 01 publishes a 35A-style study guide with complete source track and evidence-bound timing | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 74 | `unit/ruzhong38aStudy.test.js` | 38A main is source-bound speaker-voice study guide with full source and pending coverage | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 75 | `unit/ruzhong38bStudy.test.js` | 38B study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 76 | `unit/ruzhong39aStudy.test.js` | 39A study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 77 | `unit/ruzhong39bStudy.test.js` | 39B study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 78 | `unit/ruzhong40aStudy.test.js` | 40A study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 79 | `unit/ruzhong40bStudy.test.js` | 40B study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 80 | `unit/ruzhong41aStudy.test.js` | 41A study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 81 | `unit/ruzhong41bStudy.test.js` | 41B study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 82 | `unit/ruzhong42aStudy.test.js` | 42A study edition preserves the full original, source windows, uncertainty and lecture boundary | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 83 | `unit/ruzhong42bStudy.test.js` | 42B preserves every original and partitions full source without fabricated acoustic timing | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 84 | `unit/ruzhong43aStudy.test.js` | 43A preserves 584 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 85 | `unit/ruzhong43bStudy.test.js` | 43B preserves 342 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 86 | `unit/ruzhong44aStudy.test.js` | 44A preserves 492 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 87 | `unit/ruzhong44bStudy.test.js` | 44B preserves 379 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 88 | `unit/ruzhong45aStudy.test.js` | 45A preserves 386 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 89 | `unit/ruzhong45bStudy.test.js` | 45B preserves 444 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 90 | `unit/ruzhong46aStudy.test.js` | 46A preserves 550 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 91 | `unit/ruzhong46bStudy.test.js` | 46B preserves 320 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 92 | `unit/ruzhong47aStudy.test.js` | 47A preserves 483 original sentences and refuses source or partition drift | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 93 | `unit/ruzhong47bStudy.test.js` | 47B release preserves complete source track, direct study body and page-bound local chapter badges | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 94 | `unit/ruzhong48aStudy.test.js` | 48A replaces main reader while preserving all617originalobjects and synchronized downloads | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 95 | `unit/ruzhong48bStudy.test.js` | 48B main reader preserves all223 originals, pending status and current downloads | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 96 | `unit/ruzhong49aStudy.test.js` | 49A replaces canonical reader and preserves all502 machine-source objects including final timing | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 97 | `unit/ruzhong49bStudy.test.js` | 49B canonical reader preserves all312 original fields and synchronized pending downloads | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 98 | `unit/ruzhong50aStudy.test.js` | 50A study edition preserves original utterances and pending review | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 99 | `unit/ruzhong50bStudy.test.js` | 50B reader provides a study edition and preserves every source sentence and timestamp | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 100 | `unit/ruzhong51aStudy.test.js` | 51A study reader preserves all 495 legacy source rows and review boundaries | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 101 | `unit/ruzhong51bStudy.test.js` | 51B preserves all430 original rows, IDs, metadata and times | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 102 | `unit/ruzhong52aStudy.test.js` | 52A preserves all523 original rows, IDs, metadata and times | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 103 | `unit/ruzhong52bStudy.test.js` | 52B complete study preserves all392 source rows and source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 104 | `unit/ruzhong53aStudy.test.js` | 53A all487 old source rows remain lossless and study sources partition | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 105 | `unit/ruzhong53bStudy.test.js` | 53B source-bound study preserves426 originals,questions,uncertainty and genuine cutoff | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 106 | `unit/ruzhong54aStudy.test.js` | 54A full473source preservation and contiguous real source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 107 | `unit/ruzhong54bStudy.test.js` | 54B preserves402originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 108 | `unit/ruzhong55aStudy.test.js` | 55A preserves377originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 109 | `unit/ruzhong55bStudy.test.js` | 55B preserves470originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 110 | `unit/ruzhong56aStudy.test.js` | 56A preserves368originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 111 | `unit/ruzhong56bStudy.test.js` | 56B preserves557originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 112 | `unit/ruzhong57aStudy.test.js` | 57A preserves519originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 113 | `unit/ruzhong57bStudy.test.js` | 57B preserves478originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 114 | `unit/ruzhong58aStudy.test.js` | 58A preserves541originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 115 | `unit/ruzhong58bStudy.test.js` | 58B preserves356originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 116 | `unit/ruzhong59aStudy.test.js` | 59A preserves441originals and exact source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 117 | `unit/ruzhong59bStudy.test.js` | 59B preserves414originals and contiguous source windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 118 | `unit/ruzhong60aStudy.test.js` | 60A preserves459source objects and all contiguous windows | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 119 | `unit/sanZhuYaoDao.test.js` | 三主要道 course.json registers the series with the verified instructor | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 120 | `unit/search.test.js` | search: initSearch does not throw when search-input is null | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 121 | `unit/sentenceTimelineReachability.test.js` | every chaosheng-zhengxing session keeps sentence starts unique and monotonic | courses/ 真實資料、src 模組、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 122 | `unit/session02SourceAlignment.test.js` | session 02 suspicious windows have source-grounded adjudication before publication | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 123 | `unit/session02TimestampCorrections.test.js` | session 02 published timestamps match the adjudicated raw-ASR spans | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 124 | `unit/session07BuildRegressions.test.js` | session_07 build regressions pass | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 125 | `unit/session08FinalCandidate.test.js` | session 08 final candidate remains structurally valid and self-attested | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 126 | `unit/session08Promotion.test.js` | promotion and audit reject candidate plus completion replacement without a new independent review | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 127 | `unit/session27BReadingGranularity.test.js` | tests/unit/session27BReadingGranularity.test.js 27下（session_27B）閱讀粒度回歸閘門。 缺陷重現：2026-11 之前這個講次是 ASR 碎句原樣（371… | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 128 | `unit/session27KepanNumbering.test.js` | session_27 文章小標題保留一至九的科判編號 | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 129 | `unit/session28AnchorRegression.test.js` | session28 anchor regression. Background (2026-09-08): The published session_28.json for course 釋量論第二品 conta… | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 130 | `unit/session30BContentQuality.test.js` | 30B published text has the punctuation quality of neighboring sessions | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 131 | `unit/session36aAudioClips.test.js` | 30 bounded review clips bind the independent 176-item inventory and official source | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 132 | `unit/session36aContent.test.js` | 36A preserves uncertainty and does not fabricate the next lecture | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 133 | `unit/session36aToc.test.js` | 36A associations contain actual lecture sections, not p100/109/110 or future headings | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 134 | `unit/session37aPreview.test.js` | preview is separate, escaped and visibly not accepted | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 135 | `unit/session37aVerbatimRebuild.test.js` | semantic headings are classified and no-op verification remains auditable | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 136 | `unit/session38aFaithfulReading.test.js` | build preserves the full 38A source structure and only changes explicit locator text | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 137 | `unit/session38aPublication.test.js` | 38A plan keeps every source object and flags partially corrected uncertainties | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 138 | `unit/session46ReadingGranularity.test.js` | tests/unit/session46ReadingGranularity.test.js 29上（session_46）閱讀粒度回歸閘門。 缺陷重現：2026-11 之前，這個講次仍是 ASR 碎句原樣（213… | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 139 | `unit/session47ReadingGranularity.test.js` | tests/unit/session47ReadingGranularity.test.js 29下（session_47）閱讀粒度回歸閘門。 缺陷：這個講次原本是 ASR 碎句原樣（2160 句、句中位 11 字… | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 140 | `unit/session48ReadingGranularity.test.js` | tests/unit/session48ReadingGranularity.test.js 30上（session_48）閱讀粒度回歸閘門。 缺陷：這個講次原本是 ASR 碎句原樣（2229 句、句中位 11 字… | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 141 | `unit/sessionCheckCliAndPubGate.test.js` | check:session CLI returns concise JSON schema and passing metrics for jin-gang-jing-1999 01 | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 142 | `unit/sessionDateFreshness.test.js` | tests/unit/sessionDateFreshness.test.js 讀者頁「🕒 最後校正更新」直接顯示 session JSON 的 `lastUpdated`（src/App.vue）， 課程列表讀 … | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 143 | `unit/sessionInventory.test.js` | session inventory: required sessions are represented across all artifacts | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 144 | `unit/shiliangAllSessionsPatterns.test.js` | session_${id} 科判 headings 對應 toc 且順序一致 | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 145 | `unit/shiliangAuditNormalizer.test.js` | official transcript normalization removes form-feed page-number artifacts | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 146 | `unit/shiliangCourseAudit.test.js` | course audit emits compact evidence for all 8 batches and 32 sessions | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 147 | `unit/shiliangDecisionLedger.test.js` | session 28 adjudication ledger covers the requested range exactly once | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 148 | `unit/shiliangQualityManifest.test.js` | quality manifest is compact, hashed, and reports current timestamp violations | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 149 | `unit/shiliangReadingApproval.test.js` | reading approval changes publication status, never transcript or listening claims | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 150 | `unit/shiliangRebuild.test.js` | rebuild preserves all IDs, timing, ordering and original utterance objects | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 151 | `unit/shiliangRebuildReader.test.js` | main reader uses approved headings and continuous paragraphs while preserving every source sentence | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 152 | `unit/shiliangVerseCoverage.test.js` | contract: course declares exactly 32 sessions | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 153 | `unit/shortFragmentDefinition.test.js` | tests/unit/shortFragmentDefinition.test.js 「碎句」只有一個定義，兩個 gate 共用：scripts/check_session.mjs 的 isShortFragmen… | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 154 | `unit/siFaYin.test.js` | tests/unit/siFaYin.test.js 《四法印》（si-fa-yin）課程上線閘門。 這門課的特殊之處在於「有官方底本」：講師在每講 YouTube 描述提供官方整編逐字稿 PDF 與官方音檔。因此… | courses/ 真實資料、src 模組、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 155 | `unit/siNianZhuReleaseGate.test.js` | 四念住 candidate inventory keeps session identity and candidate provenance explicit | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 156 | `unit/sidebarFilterBehavior.test.js` | Issue #9: sidebar filter behavior — Course Overview bulk render | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 157 | `unit/sinianzhuResidualRemediation.test.js` | 四念住 published text is free of residual garbled terms (base-text adjudicated) | courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 158 | `unit/sourceTextGrounding.test.js` | Treatise Ground Truth Source Text and Alignment Tests | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 159 | `unit/studyGroup27Prototype.test.js` | chunk assembler clips overlap padding and source-duration overflow | 合成 tmp fixture、courses/ 真實資料、src 模組、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 160 | `unit/studyGroupContentReview.test.js` | playlist-01 content review preserves timing and grounds questions and summaries | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 161 | `unit/studyGroupContentReviewAll.test.js` | playlist-${String(playlistIndex).padStart(2,  | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 162 | `unit/studyGroupNameLeakDetection.test.js` | tests/unit/studyGroupNameLeakDetection.test.js `findPossibleNameLeaks`（scripts/study_group_preflight.mjs）是 … | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 163 | `unit/studyGroupPlaylistInventory.test.js` | study-group playlist inventory is a complete, source-grounded manifest | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 164 | `unit/studyGroupPrototype.test.js` | study-group prototype has source-grounded candidate structure | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 165 | `unit/studyGroupPublication.test.js` | study-group publication exposes every processed playlist entry | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 166 | `unit/studyGroupSession01RemoteReviewBundle.test.js` | session 01 remote-review bundle is public-safe, pinned, and reproducible | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 167 | `unit/studyGroupSourceMapping.test.js` | source-question mapping is complete, grounded, and remains candidate-only | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 168 | `unit/studyGroupStructuralAudit.test.js` | all study-group sessions satisfy structural transcript contracts | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 169 | `unit/studyGroupYoutubeRefresh.test.js` | newly public official YouTube videos (43-48) are transcribed and registered in course.json | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 170 | `unit/studyGuideDrawerTimestampAlignment.test.js` | 研讀講記 HTML：原話抽屜的音軌時間須與正文段落時間錨點對齊（DRAWER 世代） | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 171 | `unit/studyGuideManifestGate.test.js` | every course.json declares a studyGuides manifest matching existing publication assets | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 172 | `unit/studyGuideSync.test.js` | study-guide sync fails closed and preserves verbatim alignment | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 173 | `unit/studyGuideVerbatimCoverage.test.js` | 研讀講記 HTML：音訊來源非空，或存在 YouTube iframe fallback | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 174 | `unit/syncPlayer.test.js` | updateSession keeps one listener set when reusing the same audio element | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 175 | `unit/syncServer.test.js` | ⚡ Local Sync & Active Learning Server Test Suite | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 176 | `unit/textSegmenter.test.js` | segmentSentences breaks paragraphs on pause >= 1.5s | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 177 | `unit/timeAligner.test.js` | timeAligner: findSentenceIndexByTime returns -1 for empty/invalid inputs | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 178 | `unit/toc.test.js` | M6.2: TOC contains exactly the expected mix of timestamps | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 179 | `unit/tocRemediation.test.js` | TOC remediation: nested children render inside their parent list item | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 180 | `unit/tocResponsiveRefactor.test.js` | tests/unit/tocResponsiveRefactor.test.js Comprehensive UI test patterns for: 1. Desktop Tag Collapse & Popo… | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 181 | `unit/tocTranscriptAlignment.test.js` | tests/unit/tocTranscriptAlignment.test.js Automated Test Suite for 科判 (TOC) & 課文 (Transcript) Position Alig… | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 182 | `unit/traditionalChinesePurity.test.js` | tests/unit/traditionalChinesePurity.test.js Verifies that all course transcripts, metadata, titles, heading… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 183 | `unit/transcriptCandidateAuditor.test.js` | auditor proposes source-grounded corrections for real 30B ASR artifacts | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 184 | `unit/transcriptDecisionApplier.test.js` | applier merges adjacent paragraphs and preserves sentence fields | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 185 | `unit/transcriptDetectors.test.js` | D1 emits only source-grounded known-term corrections | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 186 | `unit/transcriptProofreadingEvidenceAudit.test.js` | evidence audit fails closed for empty, orphaned, and incomplete artifact groups | 合成 tmp fixture | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 187 | `unit/transcriptProofreadingPipeline.test.js` | deterministic style rules only apply unambiguous Taiwan editorial fixes | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 188 | `unit/transcriptPublishPreflight.test.js` | 350 chars pass; a new 351-character paragraph fails; rawText is not scanned | 合成 tmp fixture、courses/ 真實資料、scripts CLI | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 189 | `unit/transcriptReferenceAlignment.test.js` | reference alignment maps ASR-like errors to exact lecture-note spans | 合成 tmp fixture、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 190 | `unit/transcriptStatusPresentation.test.js` | reader status label goes through the trust-tier adapter | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 191 | `unit/transcriptWebRefactorFoundation.test.js` | shared loader resolves all 32 declared sessions with canonical ids | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 192 | `unit/transcriptionReleasePolicy.test.js` | ${name} routes every agent to the same existing release standard | scripts CLI | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 193 | `unit/transcriptionReleaseTools.test.js` | portable transcription release tools: synthetic Python regressions (no vendor calls) | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 194 | `unit/uiV2Revamp.test.js` | UI V2 Revamp Regression Test Suite (v1.1 / v1.2) Validates: 1. Desktop 780px reading container & 3-segment … | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 195 | `unit/uxCourseOverview.test.js` | UX P0-1: index.html has header + sidebar course count elements | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 196 | `unit/webReviewMarkers.test.js` | tests/unit/webReviewMarkers.test.js Verification of Web UI Review Confirmation Contract: 1. Has review-need… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 197 | `unit/webSourceCompleteness.test.js` | tests/unit/webSourceCompleteness.test.js Verifies repository completeness and inventory accounting against … | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 198 | `unit/whisperParamValidation.test.js` | tests/unit/whisperParamValidation.test.js Contract and Parameter Validation for Whisper ASR Pipeline. Verif… | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 199 | `unit/workflowInfraGuards.test.js` | locked-sessions registry protects known SHA-256 pinned sessions | courses/ 真實資料 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 200 | `unit/xiaofaOrchestrationSkill.test.js` | Xiaofa skill requires an isolated task workspace in every dispatch template | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |

### tests/unit_v2（83 檔）

| # | 檔案 | 契約 | 資料來源 | 判定 | 理由 |
|---|---|---|---|---|---|
| 1 | `unit_v2/ReaderNotice.test.ts` | collapses long notices, toggles accessibly, and preserves text and review link | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 2 | `unit_v2/adjudication.test.ts` | Stage 4a | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 3 | `unit_v2/adjudicationAudition.test.ts` | bounded audition | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 4 | `unit_v2/adjudicationLifecycle.test.ts` | stop/new request/dispose cancels deferred cross-session playback | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 5 | `unit_v2/adjudicationPanel.test.ts` | defaults guarded unchecked, supports per row, bulk decisions, exports only explicit verdicts | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 6 | `unit_v2/adjudicationPlaybackToggle.test.ts` | play/pause cancels bounded audition | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 7 | `unit_v2/adjudicationSubmit.test.ts` | accepts actual server health response | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 8 | `unit_v2/aiTocNotice.test.ts` | AI TOC notice | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 9 | `unit_v2/annotationStore.test.ts` | AnnotationStore & SentenceEditor Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 10 | `unit_v2/audioCalibrationOverlay.test.ts` | session ${sid}: source-bound partial timing publication preserves text and rejects tampering | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 11 | `unit_v2/blockedSourcePlayback.test.ts` | keeps an out-of-audio original visible and editable, but blocks its fabricated seek | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 12 | `unit_v2/bookmarkUI.test.ts` | shows storage errors without affecting sentence text and responds to native storage events | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 13 | `unit_v2/bookmarks.test.ts` | Stage 7 local bookmarks | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 14 | `unit_v2/courseOverview.test.ts` | CourseOverview Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 15 | `unit_v2/courseStore.test.ts` | CourseStore Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 16 | `unit_v2/courseVisibility.test.ts` | unlisted course discovery and direct access | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 17 | `unit_v2/crossSearchPagination.test.ts` | P0-4 跨講搜尋：分頁完整跑完 | 合成 tmp fixture、src 模組、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 18 | `unit_v2/designTokens.test.ts` | DesignTokens & Accessibility Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 19 | `unit_v2/domContract.test.ts` | DOM Contract & Zero-Regression Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 20 | `unit_v2/exportNotes.test.ts` | ExportNotes Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 21 | `unit_v2/exportTranscript.test.ts` | Transcript download contract | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 22 | `unit_v2/hiddenIndexSearch.test.ts` | 未解鎖只讀公開索引；解鎖合併範圍並逐批搜尋；清除後終止快取且可重新解鎖 | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 23 | `unit_v2/hiddenSearchIndex.test.ts` | 公開預設決定性與 hidden 索引分離，壓縮分片可搜尋 | 合成 tmp fixture、src 模組、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 24 | `unit_v2/iosStyleUi.test.ts` | iOS 風格 UI（feat/ios-style-ui） | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 25 | `unit_v2/keyboardShortcuts.test.ts` | KeyboardShortcuts Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 26 | `unit_v2/localSyncBackend.test.ts` | LocalSyncBackend Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 27 | `unit_v2/mediaAdapter.test.ts` | MediaAdapter Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 28 | `unit_v2/mediaRoutingIntegration.test.ts` | App runtime media routing | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 29 | `unit_v2/mobilePlayerLayoutContract.test.ts` | P0-1 播放器佈局契約（V1–V8） | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 30 | `unit_v2/mobilePlayerTwoRow.test.ts` | P0-1 手機播放器兩列（≤430px） | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 31 | `unit_v2/mobileUx.test.ts` | MobileUX Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 32 | `unit_v2/nativeSearchOptions.test.ts` | appends prefix slices, preserves option identity and binds selection without interpreting HTML | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 33 | `unit_v2/playbackActiveFollow.test.ts` | Playback Active Follow & Sync Test (CLI/API) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 34 | `unit_v2/playbackFollowThreeState.test.ts` | P0-2 三態跟隨狀態機（跟隨中／手動捲離／恢復跟隨） | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 35 | `unit_v2/playbackRegression.test.ts` | Playback regressions | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 36 | `unit_v2/playbackTimelineOrder.test.ts` | follows audio chronology while preserving approved reading order and display indices | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 37 | `unit_v2/playerStateLifecycle.test.ts` | P0-1 播放器狀態生命週期（mount） | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 38 | `unit_v2/playerStore.test.ts` | PlayerStore Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 39 | `unit_v2/proofreadMode.test.ts` | reader proofreading | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 40 | `unit_v2/proofreadSync.test.ts` | proofread local delivery contract | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 41 | `unit_v2/pureReadingMode.test.ts` | 純閱讀模式：狀態持久化 | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 42 | `unit_v2/readerCleanupIsolation.test.ts` | drains a cancelled mount once and its late cleanup cannot restore a successor transport | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 43 | `unit_v2/readerContrast.test.ts` | secondary reader text contrast | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 44 | `unit_v2/readerFigures.test.ts` | renders multiple figures immediately after their sentence, with accessible images and video source timestamps | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 45 | `unit_v2/readerFiguresSafety.test.ts` | uses the deployed base and same course only; permits honest beyond-audio mapping | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 46 | `unit_v2/readerLoadLifecycle.test.ts` | does not fetch overlays or write history when a rebuild body resolves after disposal | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 47 | `unit_v2/readerTestCleanup.test.ts` | timeout teardown and a late finally share one cancel/drain/restore owner | inline 常數 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 48 | `unit_v2/readerTrustStage1.test.ts` | UX Stage 1 trust safeguards | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 49 | `unit_v2/readerUxStage2.test.ts` | Reader UX Stage 2 contracts | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 50 | `unit_v2/readerUxStage3.test.ts` | Reader UX Stage 3 contracts | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 51 | `unit_v2/reviewRating.test.ts` | ReviewRating Store Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 52 | `unit_v2/ruzhong01ExportTrack.test.ts` | explicit reading publication exports current corrected text while retaining old raw drawer | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 53 | `unit_v2/ruzhong01Reader.test.ts` | 01 main reader loads new pending edition, source notes, raw view and original reader IDs | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 54 | `unit_v2/scrollToTarget.test.ts` | reader scrolling | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 55 | `unit_v2/searchEngine.test.ts` | SearchEngine Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 56 | `unit_v2/searchRenderBudget.test.ts` | posts background tasks without allocating MessageChannel ports when available | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 57 | `unit_v2/searchWorkerRetry.test.ts` | Worker 重試 shard fetch 兩次（300ms→900ms 指數退避）後才回 error | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 58 | `unit_v2/secretEntry.test.ts` | 首頁暗語入口：SHA-256 比對與解鎖狀態 | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 59 | `unit_v2/secretEntryChooser.test.ts` | 首頁暗語入口 UI | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 60 | `unit_v2/sentenceEditorModal.test.ts` | SentenceEditorModal Component Test (1:1 V1 Parity) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 61 | `unit_v2/session38aPublication.test.ts` | 38A actual reader export includes the publication notice, current study-guide timestamps, and final sentence | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 62 | `unit_v2/sessionNavigation.test.ts` | SessionNavigation Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 63 | `unit_v2/sessionTocProjection.test.ts` | keeps the full book available when a lecture uses corrected local anchors | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 64 | `unit_v2/shiliangFirstSessionRegression.test.ts` | 釋量論第二品第一講回歸品質合約 | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 65 | `unit_v2/shiliangPlaybackRouting.test.ts` | session ${sid} ${rapid? | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 66 | `unit_v2/shiliangRebuildReader.test.ts` | session ${sessionId} loads the approved rebuild through actual course metadata into the main reader | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 67 | `unit_v2/sourceTextAlignment.test.ts` | SourceTextAlignment Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 68 | `unit_v2/studyGuideDrawer.test.ts` | StudyGuideDrawer Component | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |
| 69 | `unit_v2/studyScaffoldingPanel.test.ts` | StudyScaffoldingPanel | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 70 | `unit_v2/suggestionSidecar.test.ts` | parseSuggestionSidecar | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 71 | `unit_v2/timeSync.test.ts` | TimeSync Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 72 | `unit_v2/tocAccordion.test.ts` | TOCAccordion Test Pattern (TDD) | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 73 | `unit_v2/transcriptOverview.test.ts` | transcript overview contract | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 74 | `unit_v2/transcriptOverviewComponent.test.ts` | TranscriptOverview | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 75 | `unit_v2/trustStatus.test.ts` | resolveTrustTier (UX Stage 1 single status vocabulary) | src 模組 | 改（R7 補強） | 新增 published／candidate 欄位並存邊界用例（resolveTrustTier 欄位優先序、雙向不得互相拉高） |
| 76 | `unit_v2/uxStage6Quote.test.ts` | Stage 6 safe quote shared boundary | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 77 | `unit_v2/uxStage6Trust.test.ts` | four discrete tiers have ordered labels, distinct shapes and theme tokens | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 78 | `unit_v2/uxStage6Views.test.ts` | migrates old preferences and corrupt values with honest defaults | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 79 | `unit_v2/uxStage8a.test.ts` | Stage 8a structured index and hard budgets | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 80 | `unit_v2/uxStage8b.test.ts` | Stage 8b evidence-only marks | 合成 tmp fixture、src 模組、scripts CLI | 保留 | 合成 fixture 自足；現況綠，與課程資料漂移無關 |
| 81 | `unit_v2/verseHighlight.test.ts` | source-grounded verse highlighting | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 82 | `unit_v2/youtubePlayerAndHashRace.test.ts` | YouTube Player & Hash Race Prevention Contract | src 模組 | 保留 | 契約自足（src 模組／inline 常數）；現況綠，無過時跡象 |
| 83 | `unit_v2/youtubeSetupLifecycle.test.ts` | ${pending? | courses/ 真實資料、src 模組 | 保留 | 讀真實課程資料；現況綠、無紅燈（R1 ①不成立），字樣／seg-id 硬寫不算過時 |

## 殘留 P2（未動，供後續卡）

- `tests/unit_v2/session38aPublication.test.ts` 與 `tests/unit/session38aPublication.test.js` 直接斷言真實 `session_38A` 的 `transcriptStatus === 'review-ready'`：講次升 published 時會紅，屬「借用真實講次當 fixture」的狀態耦合（S2 已把 browser 端同型 spec 脫鉤，unit 端本輪依 R7 不砍不合併）。
- `tests/unit/ruzhong*Study.test.js`（45 支）與 `tests/unit/chaosheng*.test.js` 大量讀真實 `course.json`／session JSON；資料一改就紅，但這是 R2/R6 指定的內容校對鎖，不動。
- `tests/unit_v2/trustStatus.test.ts` 補的雙態邊界只覆蓋 `resolveTrustTier` 純函式；App 層（reader 標籤＋過渡旁註在已發布態的呈現）由 browser `readerCourseFixture`（S2）覆蓋，unit 層不重做。

