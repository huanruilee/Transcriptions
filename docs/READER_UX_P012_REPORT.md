# Reader UX P0/P1/P2 交付紀錄

Task：T-20261221-READER-UX-P012。2026-12-21，Asia/Taipei。
分支：`feat/reader-ux-p012-20261221`。原始交付基準：`983d8ee37bc2df4fbee2b472e3f3f3c1577f5786`。
每輪均以 `git fetch --no-tags origin main` 同步；原始交付時 main 未變，本輪已接續合併 #680 的 a52f438a。交付只到本機 commit，不 push、不開 PR，沒有正式站部署或獨立終審聲明。

## 盤點與實作

| 項目 | 既有功能 | 本次補齊 |
| --- | --- | --- |
| P0.1 原位編輯 | 每句編輯鍵、textarea、上下文、IME 與空白驗證 | 保留既有實作，強化可見圖示、焦點與下一句按鈕；編輯不變動播放狀態 |
| P0.2 選字／播放 | 原本禁止選取校正文 | 允許選字；原生雙擊可編輯，只抑制剛完成的拖曳所誤發 dblclick；時間碼獨立按鈕阻止冒泡 |
| P0.3 狀態 | 本機儲存及訊息 | 每句／面板的圖示＋文字、aria-live、失敗重試與純函式狀態機 |
| P0.4 離線 | 無佇列 | online/offline、本機交付佇列、自動重試本機寫入、獨立佇列匯出及損壞原件備份 |
| P0.5 離開／草稿 | 編輯期間保留記憶體草稿 | 有內容的改字草稿自動保存、重整／跨講／跨課恢復、beforeunload 及可取消切換提示；改回已存文字不復活舊草稿 |
| P0.6 交付／匯入 | version 1 修正匯出、複製／下載／顯示 | 展開流程說明、匯入驗證／覆蓋數預覽／取消、先備份再覆蓋、兩版本查看與切換 |
| P1.1 功能群 | 扁平按鈕，手機隱藏整群 | 閱讀／校勘／資料分組，筆記明示下載 Markdown；跨講搜尋保留常駐資料入口，手機其他功能可展開 |
| P1.2 講名 | 省略截斷、active class | 完整換行講名、aria-current、側欄鍵盤選講 |
| P1.3 搜尋 | 本講命中與上一／下一、跨講查詢 | 本講／跨講範圍、結果數／進度百分比及已達結果數；命中虛線／底線與播放側邊標記不同 |
| P1.4 播放／捲動 | 點句跳播、各處 smooth | 可見時間碼按鈕，共用 scrollToTarget；長距離、深連結及 reduced-motion instant，短距離仍可 smooth |
| P2 可讀性／無障礙 | 三主題、手機側欄與播放器 | 次要文字 token 對比、圖示＋文字、focus-visible、aria 狀態、可展開手機操作群與放大桌機後恢復入口 |

## 改動檔案

| 檔案 | 用途 |
| --- | --- |
| `src/components/ProofreadPanel.vue` | 本機狀態、草稿、離線交付、匯入雙版本、選字與鍵盤操作 |
| `src/utils/proofreadSync.ts` | 狀態轉換、佇列／key、匯入格式與覆蓋計數、版本保留、離開偵測 |
| `src/utils/readerPersistence.ts` | 保留 main 的 READER_RATES 與 0.75／1.25 倍速偏好支援 |
| `src/utils/scrollToTarget.ts` | 距離／reduced-motion 捲動決策 |
| `src/App.vue` | 頂部分組、手機展開、切換門禁、側欄、搜尋狀態、時間碼與播放／捲動整合 |
| `src/components/TOCAccordion.vue` | 共用捲動、切換 aria-pressed、次要文字對比與焦點 |
| `src/components/CrossSearchPanel.vue` | 跨講範圍與已達結果數揭露 |
| `src/styles/tokens.css` | 三主題次要文字對比及全域鍵盤焦點 |
| `package.json` | 新增 build 別名（正式 `/Transcriptions/` base），並把 Node 全套 runner 限為兩個併發檔案 |
| `tests/unit_v2/proofreadSync.test.ts` | 狀態不可誤達 synced、佇列、格式驗證與雙版本純函式測試 |
| `tests/unit_v2/proofreadMode.test.ts` | 草稿還原／撤回、狀態、匯入預覽、離線重試與儲存失敗回歸 |
| `tests/unit_v2/scrollToTarget.test.ts` | 長短距離與 reduced-motion 決策 |
| `tests/unit_v2/readerContrast.test.ts` | 三主題五種表面上的次要文字對比 ≥4.5:1 |
| `tests/browser/proofreadMode.spec.ts` | 真瀏覽器重整還原、選字、時間碼、離線、匯入、鍵盤、功能群、搜尋、跨講／跨課取消與恢復 |
| `docs/READER_PROOFREAD_SYNC.md` | 本機格式、匯出至 PR 流程、匯入與限制說明 |
| `docs/TASKS.md` | 登記任務 ID 與交付邊界 |
| `docs/READER_UX_P012_REPORT.md` | 本交付紀錄與測試證據索引 |

## 狀態、key 與資料相容性

`change → unsaved`、`stored → local`、`offline → queued`、`retry → syncing`、`error → failed`。重試成功回到 local，離線則 queued；沒有後端端點，沒有任何轉換能進入 synced。沒有新增文字上傳或追蹤。

- 舊 key：`reader-proofread:v1:` + `JSON.stringify([course,session,id])`，維持既有 Correction。
- 佇列：`reader-proofread-queue:v1` → `{version:1,corrections:Correction[]}`。
- 草稿：`reader-proofread-draft:v1:<course>:<session>` → `{version:1,id,text,originalText}`。
- 另一版：`reader-proofread-alt:v1:` + `JSON.stringify([course,session,id])` → Correction。
- Correction 與匯出格式不變：`{version:1,exportedAt,corrections:[{course,session,segId,originalText,correctedText,action,time}]}`。

rawText／課程內容不修改。版權文案維持「版權屬原作者，此處僅自學參考用，禁止轉載。」；舊 id/data-testid 不移除。沒有修改 CI 或任何既有 50ms 斷言。協調者 review 後已恢復原生 dblclick 瀏覽器測試，移除 collapsed selection 的合成替代。拖曳以真實 pointer 移動另測；保留儲存、取消、IME、下載及持久化斷言。

## agy review P2／P3 修正（62f77147 後續）

依獨立審查的 P2=1、P3=4 補修，不改校訂資料格式、rawText、版權文案或既有 id／data-testid／aria-label：

- 工具列摘要在沒有 correction／草稿但 Undo 刪除失敗時，仍顯示「⚠ 失敗」與重試；原 Undo 失敗案例新增工具列斷言。
- 跨課已通過 outgoing course 的確認後，以 loadSession 的內部 skipProofreadGuard 選項載入新課第一講；一般切講仍照常確認。測試使用甲乙兩課第 09 講的真草稿，驗證僅一次確認且兩份草稿皆保留。
- 所有相關 JS viewport 判斷改為 desktop >768、mobile <=768，對齊 CSS max-width:768px；瀏覽器驗證 767→768、768→767→768 不自動展開，以及 768px 側欄可開啟。
- 多句重試結束後，只要仍有 failed 狀態就保留彙總失敗訊息，不被較後的成功覆蓋；兩句測試驗證第一句失敗、第二句成功時的訊息、狀態與重試按鈕。
- 移除未使用的 restoreFocus；header summary 改用原生 details 展開狀態，不再重複 aria-expanded。原焦點、Undo 與續校測試仍保留。

| 指令 | exit code | 本輪結果 |
| --- | --- | --- |
| npm run test:v2 | 0 | 65 files／332 tests passed |
| npm run build | 0 | 136 modules；31.56 秒 |
| npm test | 0 | 1470 tests：1465 passed／5 skipped／0 failed；184.76 秒 |
| READER_BASE_URL=http://127.0.0.1:4182/Transcriptions/ npx playwright test --config playwright.reader.config.ts proofreadMode.spec.ts uxStage2.spec.ts uxStage6.spec.ts --workers=1 | 0 | 28 passed（desktop 14／mobile 14）；0 skipped／0 flaky；127.00 秒 |

首次 Node 全套日誌已列出 1465 passed／5 skipped／0 failed，但程序收到 SIGTERM（exit 143）；再完整重跑以上結果正常 exit 0，使用 npm-test-rerun.log 作最終證據。

證據目錄：/home/henry/reader-ux-agy-fixes-20261221/。既有未追蹤產物保留，不 push；本節為本輪驗證，以下紀錄屬先前 commit。

## 合併 PR #680（62f77147）

合併雙親：741cb70ed096feaebf549efbf0038446902b2b43 ＋ a52f438aed49c28712c41a2923b311980160d585。main 包含 054f5530、34679a5b 的校核流程與修正。四份衝突檔為 App.vue、ProofreadPanel.vue、兩支 proofreadMode 測試；readerPersistence.ts 保留 main 自動合併結果。

兩側功能已結合：nextAwaiting／adjacent／select／focusActive／continueReview、positionKey、READER_RATES 與播放器 rate 同步、loop／continuous、audioError、Undo／一鍵接受、底部操作列與匯出紀錄；P0 狀態機、草稿、佇列、匯入預覽／另一版本、原生雙擊與拖曳區分、縮限的離開提醒亦保留。頂部分組、搜尋範圍／進度、播放與搜尋標記、時間碼、捲動、對比及手機側欄沒有退回 main 的舊版。

Undo 經由 P0 持久化同步 correction／queue／row state；初次決定的 Undo 會移除佇列項目，其他課程不受影響。匯入／版本切換的 Undo 同步還原另一版本。失敗的刪除與版本還原保留供重試；較新的決定會取消舊刪除。改字失敗保留編輯器，未改字確認則保留 pipeline 的下一待核與 Undo 流程，失敗訊息不被位置或草稿清除警告覆蓋。

兩側測試取聯集：原分支 16 個單元／6 個瀏覽器案例宣告及 main 20 個單元宣告（含 each 展開）／5 個瀏覽器案例宣告皆保留；共同案例採 main 的位置 key 與焦點修正，另新增 5 個 Undo × P0 整合案例，沒有降低既有斷言。另新增深色閃爍對比與手機側欄最後一列可點選的瀏覽器回歸；兩項在未修正產物均先重現失敗（對比約 1.20:1、側欄列被底部列遮擋），分別以主題高亮色及側欄／遮罩層級修正。所有兩側靜態 id／data-testid／aria-label 已逐一比對保留。

本輪固定產物驗證：

| 指令 | exit code | 實際結果 |
| --- | --- | --- |
| npm run test:v2 | 0 | 65 files／331 tests passed |
| npm run build | 0 | 136 modules；31.14 秒 |
| npm test | 0 | 1,470 tests：1,465 passed、5 skipped、0 failed；200.51 秒 |
| READER_BASE_URL=http://127.0.0.1:4180/Transcriptions/ npx playwright test --config playwright.reader.config.ts proofreadMode.spec.ts readerRelease.spec.ts uxStage2.spec.ts uxStage6.spec.ts --workers=1 | 0 | 28 passed；desktop/mobile 各 14，0 skipped、0 flaky |

本輪證據目錄為 /home/henry/reader-ux-merge680-20261221/（vitest-delivery.log、build-delivery.log、npm-test-delivery.log、browser-delivery.log／json）。前兩輪測試紀錄只屬原 commit，不當成本輪證據。原有 _site/ 與未追蹤日期頁保留，不 stage、不 push。

## 協調者 review 修正（a544645f 的後續提交）

本輪只修正 review 的四項問題：原生雙擊以 pointer 移動超過 5px 的拖曳紀錄區別選字，保護持續 650ms 或到下一次 pointerdown；未動句顯示「○ 未修改」；只有與已存文字不同的真草稿／失敗寫入阻擋離開，本機修正與交付佇列維持非阻擋提醒；移除 importFile 的 scope 比較，由 parseCorrections 核對實際講次與來源正文。

先補單元回歸再改程式：原版定向測試 4 failed／18 passed；修正後全套 Vitest 65 files／312 tests passed。瀏覽器測試已移除 collapsedDoubleClick 替代，使用原生 dblclick；另用真實 mouse down／move／up 驗證可選字、拖曳不進編輯，以及新雙擊仍可開啟編輯。

| 指令 | exit code | 本輪結果 |
| --- | --- | --- |
| npm run test:v2 | 0 | 65 files／312 tests passed |
| npm run build | 0 | 136 modules；27.39 秒 |
| npm test | 0 | 1,470 tests：1,465 passed、5 skipped、0 failed；188.13 秒 |
| READER_BASE_URL=http://127.0.0.1:4176/Transcriptions/ npx playwright test --config playwright.reader.config.ts proofreadMode.spec.ts uxStage2.spec.ts uxStage6.spec.ts --workers=1 | 0 | 16 passed；desktop/mobile 各 8；0 skipped、0 flaky |

本輪完整 logs 與瀏覽器 JSON：/home/henry/reader-ux-review-fixes-20261221/。既有 _site/ 與未追蹤的課程日期頁為協調者留下的產物，保留不提交；日期頁在建置前後以 SHA-256 核對未變。不 push、不開 PR，不把上一輪或協調者對舊 commit 的瀏覽器結果當成本輪證據。

## 初次交付驗證證據（a544645f）

完整執行 log、Playwright JSON、效能 metrics 與 `runs.json` 存於 `/home/henry/reader-ux-p012-evidence-20261221/`（repo 外，未提交）。

| 指令 | exit code | 實際結果 | log |
| --- | --- | --- | --- |
| `npm run test:v2` | 0 | 65 test files、308 tests 全通過 | `vitest-verified.log` |
| `npm run build` | 0 | 136 modules，32.58 秒 | `build-verified.log` |
| `npx playwright test --config playwright.reader.config.ts proofreadMode.spec.ts readerRelease.spec.ts uxStage2.spec.ts uxStage8a.spec.ts uxStage8b.spec.ts --workers=1` | 0 | 22 passed：desktop/mobile 各 11，0 skipped、0 flaky | `browser-verified.log`、`browser-verified.json` |
| `npm test`（第一輪） | 1 | 1,470 tests：1,464 pass、1 failed、5 skipped；Python release 工具回歸 120 秒 timeout，並非 SIGTERM | `node-01.log` |
| `npm test`（runner 限為 2 workers） | 0 | 1,470 tests：1,465 pass、0 failed、5 skipped、9 suites；186.60 秒 | `node-final.log` |
| `node scripts/transcript-publish-preflight.mjs --base 983d8ee37bc2df4fbee2b472e3f3f3c1577f5786 --head INDEX --strict-sessions` | 0 | staged 預檢 PASS，sessions=[]（無課程修改） | `preflight-final.log` |
| `git diff --check` 與新文件連結核對 | 0 | PASS | 本機工具紀錄 |

瀏覽器使用 `READER_BASE_URL=http://127.0.0.1:4175/Transcriptions/`，從固定 Vite 產物加未變更的 courses 資料提供本機服務，與 CI 的產物組裝範圍相同。`STAGE8A_EVIDENCE`／`STAGE8B_EVIDENCE` 指向 `/tmp/reader-ux-p012-evidence/stage8a-verified`／`stage8b-verified`，完成後已複製到上述持久證據目錄。

Node runner 將 `--test-concurrency=2` 放在檔案清單之前，保留原本所有 glob／檔案、120 秒 Python 測試逾時與既有 skip；沒有修改 CI workflow 或放寬斷言。曾嘗試尾端傳參但未生效，已中斷該次執行；它不算完整通過證據。

Stage 8a 搜尋 p95：desktop 90.9ms／mobile 218.1ms；Stage 8b 捲動 p95：desktop 33.7ms／mobile 55.7ms。這些是各自的端到端指標，**不是 long task**。所有受測觀測窗（含跨課壓測）均未記錄 ≥50ms long task，既有 `<=50` 斷言全通過。手機為 Chromium viewport＋4× CPU 模擬，未宣稱實體手機測量。

三主題次要文字在五種背景上的最低對比：parchment 5.90:1、zen-dark 7.80:1、sepia 5.54:1。保留原生 beforeunload、JSON 真下載與原閱讀內容比對；未執行正式站部署驗收。build 產生的未追蹤 correction-dates.html 已清除，不納入提交。

## 取捨與合併提醒

- 沒有新建後端。恢復連線與重試僅重寫本機儲存，不自動回寫 GitHub、清空交付佇列或宣稱雲端成功。尚未交付的狀態保留為文字提醒；本機已存的修正／佇列不阻擋導覽，只有真草稿或失敗寫入觸發離開提示。
- 草稿與匯入只有目前講次可套用；來源正文不符則不自動套用。跨講佇列 JSON 交由 agent 分組，不能直接整份匯入單講。
- 只保留兩個版本槽位，不是完整版本史。多句匯入不保證跨 localStorage key 原子性，失敗時停止並揭露，可匯出保全。
- localStorage 是瀏覽器本機資料；清除網站資料或私密視窗結束不保證保留。原生 beforeunload 對話框是否顯示由瀏覽器決定。
- 工程及本機瀏覽器驗收不等於逐字稿人工聽核、獨立 agy review 或正式站上線。未執行完整瀏覽器全套，驗收範圍明列於測試表。
- 原重疊範圍（本輪已與 #680 整合）：`ProofreadPanel.vue` 的 `beginInline/closeInline/decide/json/showJson/download/copy/restoreFocus`、props watcher、toolbar；`App.vue` 的 proofreadMode、ProofreadPanel 綁定及離開／切換控制；`proofreadMode.test.ts`、`proofreadMode.spec.ts`。本次未改 `src/utils/proofread.ts`、舊 proofreadKey 或 Correction schema。
- 合併另一分支的 exportedAt／續校／Undo／底部操作列時，需一併核對 `persistCorrection/persistDraft/retry/applyImport/switchVersion`，避免 Undo 或版本切換只改記憶體卻未更新佇列，或把匯出誤當完成回寫。上述 pipeline 功能現已全部採用 #680 的 main 實作並整合 P0 持久化；見本輪合併驗證。
