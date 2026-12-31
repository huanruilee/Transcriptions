# Reader UX Stage 8a：搜尋篩選與安全上下文

Task：UX-STAGE8A-20261216。基準 main：`5c57d35f60d45c6d2dd8a342ef7691d0cfae70da`，含 Stage 7 PR #656。
本階段只提交本機分支；push、PR、merge 由指定 orchestrator 與 Lee 後續處理。

## 索引 v2

[生成器](../scripts/search_index.mjs)依閱讀器課程清單投影結構化正文，不讀 rawText、不回寫課程。正式重整版與時間校準沿用閱讀器的 approval/digest 驗證函式；不合格則建置失敗，避免發布搜尋與閱讀器不同的正文。

manifest `version: 2`，每課 `shards` 含 path、sha256（解壓後 JSON）、bytes、gzipBytes、sessionIds、nodeIds。sessionList 保留信任狀態，nodeList 記錄來源節點及時間區間。每片 `version: 2`，`records` 與 `fieldPostings.body/title/heading/outline`。postings 為片內 record ordinal；先交集，再完整子字串驗證，詞序不符不命中。查詢核心仍讀得懂 v1 正文 postings，UI 要求 manifest v2，混版不靜默使用。

record 包含淨化正文 originalText、正規化 text、句級 normalized offsets／時間／句 ID、sessionTitle、heading、outline、nodeIds。不儲存正文 offsets；snippet 在二次淨化後即時計算 normalized code-point → UTF-16 映射，高亮沿用同一實作。旁註先完整移除才計算句級 offsets，含跨句旁註。正文、標題、小標、科判各自建 postings；段落為召回單位，跨句可匹配、跨段不匹配。

科判優先使用閱讀器同一驗證函式通過的本講 qualityReview.tocProjection，否則使用課程 toc 的既有定時節點。這些節點使用 `講次:來源樹路徑:原始ID` 作衍生 nodeId，sourceId 與 sourcePath 可追溯，缺 ID 不改原檔。無 end 的節點以後續同級或上級節點推定結束；父節點包含子節點。以段落起始時間決定歸屬；段落橫跨節點邊界不拆正文。只有課程講次清單、缺少有效時間或標題者不假造科判；該範圍停用節點選單。

## 篩選與分批

課程決定下載範圍；選課後可選講次、既有節點。欄位預設正文，可選講次標題、段落小標、科判或全部欄位。同段跨欄位命中只計一次。清除篩選保留關鍵詞。中文 IME 組字時 Enter 與送出都不觸發查詢；範圍或詞變更取消舊請求，過期結果不回填。

每次 Worker 只搜一批（至多兩片、4 MiB gzip）。面板收到 `complete=false` 且仍有分片時會自動續抓下一批，直到全部分片搜完（一次搜尋最多自動跑 12 批，超過就停下來交還使用者按「繼續搜尋下一批」）。`total` 是所有已搜分片命中數的累計（不截斷），UI 最多保留一百筆結果並明示「先顯示前 N 段」。狀態列顯示覆蓋：已搜分片／目標分片、已覆蓋講次／目標講次（`data-shards-searched`、`data-shards-total`、`data-sessions-covered`、`data-sessions-total`、`data-batches-done`、`data-batches-total`）。未搜完不得宣稱「沒有找到」。每筆以原句秒數與句 ID 組成 `?t=` 深連結，不自動播放。

索引生成器可依 `scope` 切換（`public` 排除 unlisted、`hidden` 只收 unlisted、`all` 全部；manifest 帶 `scope`），供 P1 隱藏講獨立索引沿用同一管線。

## 安全邊界

[Stage 6 citation API](../src/utils/citation.ts)與搜尋生成器共用 [唯一淨化實作](../src/utils/quoteSanitizer.js)。索引、上下文均取自結構化欄位，沒有 DOM 擷取。命中前後文再次淨化後才截取與高亮，沿用 Stage 5a normalized span 映射；標題或科判命中仍顯示正文開頭作上下文，正文沒有該詞時不假造高亮。

結果附清單的信任等級；初稿與待閱校版明示文字未定稿。旁註不進索引及結果，移除既有 Google Fonts 遠端 import，以系統字型 fallback 顯示；搜尋頁請求均同源，沒有追蹤或匿名分析，不逐結果載入 session。書籤與整講 TXT 保留既有 API。版權文案：

> 版權屬原作者，此處僅自學參考用，禁止轉載。

## 傳輸與記憶體

每片最多 2 MiB gzip；單次最多兩片、4 MiB gzip。產生 gzip 內容的 `.json.gz.bin` 資產，避免伺服器對 `.gz` 自動加 Content-Encoding 後讓瀏覽器預先解壓，Worker 無法核算原位元組。Worker 限制壓縮與解壓串流大小，再驗 sha256、JSON schema 版號；混版／超預算誠實報錯。正式 build 僅輸出 manifest.json 與 gzip 分片，不輸出未壓縮分片；CLI 僅在 --debug-json 時另輸出 JSON。同一壓縮 Buffer 用於 manifest 大小與實體輸出。資產皆由生成器決定性重建，衍生檔不 commit。

Worker 執行下載、解壓、JSON parse、倒排交集與 snippet。LRU 同時限制四片與 8 MiB gzip，先達界限先逐出；以內容雜湊為快取鍵。此為壓縮權重預算，並非 JavaScript heap 上限；物件與解壓暫存另佔記憶體。主執行緒只持 manifest、篩選及有限結果。手機採本機 Chromium viewport 與 CPU 模擬，實機與跨瀏覽器結果不可由此推定。

## 重現與驗收

- `node --test tests/unit/crossSearch.test.js`：決定性重建、32 專名詞表完整子字串基準、零假陽性、分片大小。
- `npx vitest run tests/unit_v2/uxStage8a.test.ts`：schema、offset、欄位／講次／節點、旁註、IME、LRU、流量及串流上限。
- `npm test`、`npm run test:v2`、`npm run build:v2`。
- `READER_SMOKE_SCOPE=stage8a npm run test:reader-smoke`；`STAGE8A_EVIDENCE` 可指定雙端截圖及量測 JSON 目錄。Stage 4a、4b、5a、6、7 原 spec 另跑回歸。

本機量測與已知限制見 repo 外 `~/stage8a-20261216/stage8a-report.md`。通過本機驗收不等於已發布；本任務停在本機 commit，不 push、不開 PR、不 merge。

manifest sessionList 白名單：sessionId、淨化 title（選單），以及 trustTier、qualityTier、transcriptStatus、reviewStatus、status、transcriptPublicationState、publicationState（resolveTrustTier 依序消費）。不輸出 summary、dateBasis 或其他來源 metadata。

解壓另有獨立 32 MiB 硬上限；宣告大小非正整數或超限時在下載前拒絕，串流以宣告大小與硬上限較小值攔截。

同源字型範圍為現代閱讀器；legacy src/css/main.css 的 Google Fonts import 仍存在，本輪未修改 legacy 頁面字型。
