# Reader UX Stage 8b-1：QA / MAIN 段落標記

Task UX-STAGE8B-20261217，更新基準 `be8d6a3`（2026-12-18 乙案）。本機交付，停 merge gate；不 push、不開 PR、不 merge。正文與 rawText 不修改。

## 資料先行

[生成器](../scripts/qa_marks.mjs)逐課讀取 course.json 所列 sessions 與 pendingSessions；有效正文投影沿用 [重整版驗證](../src/utils/approvedRebuildReader.js)、[時間校準](../src/utils/audioCalibrationOverlay.js)。本講已有有效 tocProjection 時優先使用，否則讀課程 toc。無有效投影時不以其他版本猜測標記。

只有可驗證的 `kind: qa` 或 `kind: lecture`、同講 sessionId、paragraphId 與 start_time 才是分類證據。錨點必須存在，且段落起點與錨點相差至多 0.005 秒（配合現有科判兩位小數）；重複時間、失效段 ID、非有限時間均不升格。範圍從錨點到下一個明確分類節點，若有 end_time 取較早者，最後節點延伸到本講剩餘段落。段落跨界保留 unknown，不拆分或回寫正文。QA 範圍包含學員提問、同題回應與延伸；不表示段內每句都是學員發問。MAIN 表示來源的 lecture 範圍，不保證完全沒有問句。題目清單、教師設問、講次標題、講者欄位與問號都不當作分類證據。

現有十課中，只有朝聖正行開示具有明確 kind 錨點（82 qa、136 lecture，合計 218）。其餘九課均為 unknown，不顯示假 MAIN 標記。釋量論第二品缺 grounding，本任務僅盤點既有結構、不校字。朝聖正行來源本身是 AI 產生、待閱校，衍生標記保留此狀態；UI 一律明示「AI 整理待閱校」，不宣稱人工抽驗已通過。本輪沒有新增模型判讀或 provider 呼叫。

## Schema v1

每講 `qa-marks/<courseId>/<sessionId>.json` 包含 version、courseId、sessionId、sourceSha256（原 session 位元組）、sourceLayer（課程科判或本講投影）、tocSha256（來源科判位元組或投影 JSON）、signature、tocSignature 與 marks。marks 每筆欄位：

| 欄位 | 語意 |
| --- | --- |
| paragraphId、start、end | 原段識別碼與原講秒數 |
| kind | QA、MAIN 或 unknown |
| confidence | structural 或 unknown；表示結構映射依據，不是人工正確率 |
| reviewStatus | pending-review、source-confirmed 或 unmarked；不提升原稿狀態 |
| reason | existing-toc-kind、no-structural-evidence、invalid-source-anchor、crosses-source-boundary |
| source | 原 node ID、JSON 樹索引 sourcePath、來源段 ID、start/end、原 kind、outlineSource 與 reviewStatus；無足夠證據為 null |

source.end 為 null 表示講末，沒有虛構實際結束秒數。signature 是原段 ID、時間、句 ID 與淨化文字的 FNV-1a 漂移指紋及序列化長度，不是密碼學驗真；sourceSha256 用於證據追溯，不是人工核定。閱讀器逐講檢查版本、identity、正文 signature、分類錨點 tocSignature、段數與每段 ID/時間，不符就整講隱藏標記，保留正文。服務同源受信任；未提供抗惡意重寫 sidecar 的簽章保證。

## 重現與增量

```sh
node scripts/qa_marks.mjs /tmp/stage8b-marks
node scripts/qa_marks.mjs /tmp/stage8b-marks --check
npx vitest run tests/unit_v2/uxStage8b.test.ts
READER_SMOKE_SCOPE=stage8b npm run test:reader-smoke
```

產物只寫指定 scratch 或 Vite build 輸出，不提交課程旁的副檔、不改 session。每次全量重建固定來源快照；單講內容相同則不重寫，變動時以 rename 原子替換；整批不作跨程序交易保證，請使用獨立輸出目錄。每講獨立檔與指紋避免更新一講污染另一講；不使用跨版本持久快取。CLI `--check` 以同源重建兩次並逐一比對既有產物；CI 的 Completion Acceptance 執行同一檢查，Vite build 同樣重建，無需手工維護產物。移除的講次不再由產生器輸出，正式 build 自乾淨 dist 輸出；scratch 重用時多餘檔不會被發布。

生成器另產 inventory.json 與 samples.json，後者包含每講每種類型首例、全部轉換兩側與跨界段，文字由結構化正文完整淨化後取得，供 agy/Lee 閱校。這是機械抽樣與人工審查材料，不是人工 PASS。來源標記是否真正代表提問，仍待閱校；未通過前只能以明示待閱校狀態顯示。

## 閱讀與安全

[段落標籤](../src/components/QaParagraphLabel.vue)以離散文字顯示 QA / MAIN 與「AI 整理待閱校」，不只靠顏色，不顯示待核百分比。Stage 8b-1 僅含資料管線與靜態標籤，已移除 QaNavigation 與 QaReadingScope。缺檔、壞檔、未知版本、漂移或切講時不保留舊標記；沒有分類證據的整講不顯示標籤，正文保留。

所有新增標記資產沒有正文或旁註；可自由輸入的 metadata 不進資產，來源 metadata 採白名單。抽驗文字使用 Stage 6 [共用淨化器](../src/utils/quoteSanitizer.js)，不從 DOM 抄文。旁註顯示、複製、搜尋、書籤與匯出的既有邊界不變。只新增同源 sidecar GET，無第三方請求、匿名分析或遙測。版權文案維持：

> 版權屬原作者，此處僅自學參考用，禁止轉載。

## 驗收邊界

unit_v2 驗證錨點、跨界、未知降級、重現一致性、metadata 及旁註淨化、正文與 tocSignature 漂移、同源載入及靜態標籤。browser spec 驗證標籤、揭露、無洩漏、未知與 stale fail-closed。

效能量測對已掛載標籤的 session_01 執行 20 次捲動步進，每步等待雙 rAF；desktop p95 <300ms、mobile p95 <800ms、longTask max ≤50ms。mobile 為 390×844、4x CPU，維持 trace retain-on-failure。先 mobile probe 一輪，失敗最多一次唯讀診斷重跑，仍超標即還原並 BLOCKED；通過後雙端各連續兩輪。截圖及 metrics 寫 STAGE8B_EVIDENCE。

limitations：本版不含跳轉與篩選，未涵蓋 seekToTime 路徑，不宣稱 seek longTask 已解決；Chromium viewport/CPU 模擬不代表實機，音訊回應 fixture 已移除音訊。後續 Stage 8b-2 明列 QaNavigation 跳轉、QaReadingScope 篩選；閱讀器渲染邊界及 activeSentenceId 隔離重構另案處理，不採正文虛擬捲動。

本機測試不等於 CI、獨立核閱或正式上線驗收。實測證據見 `~/codex-stage8b-yi-20261218.md`。
