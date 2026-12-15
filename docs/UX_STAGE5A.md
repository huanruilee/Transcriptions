# UX Stage 5a — 跨講搜尋（2-gram 分片）

Lee 2026-12-15 批准依 PoC PR #645 結論實作：Pagefind macro recall 93.66% 未過
95% 門檻，改採課程分片 2-gram 倒排索引（PoC 實測 recall 100%、gzip 22.77 MiB）。

## 架構

- **索引生成（build-time）**：`scripts/search_index.mjs` 掃描 reader 實際列出的
  課程（`courses/*/course.json`，含 `sessions` 與 `pendingSessions`，與
  `App.vue` 清單一致），以段落為單位投影搜尋紀錄（正規化正文、原文、句級
  時間索引），每課程產一片 `{records, postings}`。Vite plugin
  （`searchIndexPlugin`，比照 Stage 4a sidecar）於 dev 以 middleware 提供、
  build 時 emit 到 `dist/search-index/`（`manifest.json`＋每課一片）。
  索引是衍生檔，不 commit、不回寫 session JSON、不讀 rawText。
- **查詢核心**：`src/utils/crossSearchCore.js`，generator 與 UI 共用。
  正規化沿 PoC：NFKC、小寫、異體字（裏→裡、麼→么、裡→裡）、去標點/空白/符號。
  查詢取相鄰 bigram 交集後以完整子字串驗證（誤報為零）；單字查詢掃分片正文；
  跨句詞可召回，跨段詞不在範圍。
- **UI**：`src/components/CrossSearchPanel.vue`，選課頁與閱讀頁 header 皆有
  「跨講搜尋」入口。課程篩選決定載入範圍：選單課只下載該課分片，全部課程才
  逐片載入；分片快取重用。結果顯示課程/講次/時間與原文片段（命中標示），
  先顯示前 100 段並標總數；點擊以 `?course=&t=&segId=#session-` 深連結跳到
  該講對應句（沿 Stage 3 `?t=` 行為，不 autoplay）。載入中、空結果、載入
  失敗皆有誠實提示。手機全屏面板、觸控目標 ≥44px。

## 量測（2026-12-15 本機）

- 10 課、422 講、73,197 段；分片 gzip 合計 22.23 MiB（最大兩片：
  入中論 8.29 MB、釋量論大組共學 7.90 MB gzip）。
- PoC 32 專詞對生成分片全庫驗證：micro recall 13,421/13,421 = 100%，誤報 0。
- 大課未再細切：課程範圍查詢本來就需要該課全部段落，細切不減少下載量，
  只增加請求數；lazy 分片已把單課查詢成本限制在該課一片。

## 限制

- 搜尋範圍是 reader 目前列出的課程與講次（含待閱校版，與閱讀頁一致）；
  結果片段為逐字稿原文，待閱校狀態以進入講次後的標示為準。
- 全部課程首次搜尋需下載全部約 22 MiB（gzip）分片；建議先選課程縮小範圍。
- 不做簡繁互轉、同義詞擴展或模糊搜尋；異體字僅 PoC 對照表三組。

## 驗證

- `node --test tests/unit/crossSearch.test.js`（正規化、跨句召回、異體字、
  單字、句級定位、深連結、generator 決定性與真實分片召回）。
- `READER_SMOKE_SCOPE=stage5a npm run test:reader-smoke`
  （`tests/browser/uxStage5a.spec.ts`，桌機 1280×800＋手機 390×844：
  單課只載入一片、結果深連結、空結果、載入失敗）。
- 重現索引量測：`node scripts/search_index.mjs <scratch-dir>`。
