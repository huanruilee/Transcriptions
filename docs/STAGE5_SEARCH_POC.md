# STAGE5-SEARCH-POC — 段落搜尋試驗

本試驗只交付分支／PR，不部署、不實作 Stage 5a UI，不修改課程正文或 rawText。
依 [影子衍生規則](FOUNDATION_PHASE1.md)，中間檔與索引只產生於被忽略的 `scratch/`。

## 重現

```sh
npm ci
npx playwright install chromium
node --test tests/unit/stage5Search.test.js
node scripts/stage5_search_poc.mjs
```

輸出預設 `scratch/stage5-search/`，可用第一個參數指定其他 scratch 子目錄。
`paragraphs.jsonl` 為引擎無關中間檔；`manifest.json` 留來源 commit、每個輸入檔 SHA-256、總 inputDigest 與課程計數；`pagefind/` 為 Node API 的 `addCustomRecord` 索引；`metrics.json` 為真 Chromium／WASM 查詢結果及每詞明細。若整體 micro recall 或 macro recall <95%，另外產生 `2gram/` 課程分片及實測大小。

## JSONL v1

每行為一個非空正文段落；掃描 `courses/*/sessions/*.json` 全部直接子檔（不掃候選子目錄、導讀、講記與原始軌）。缺失或不支援的 session schema／無效時間／重複 identity 直接失敗。未登錄 catalog 的課程用目錄名作 course，報告不將全庫資料等同核定公開內容。

| 欄位 | 型別／規則 |
| --- | --- |
| id | JSON 編碼的 `[course, sessionId, segId]`，跨課程唯一 |
| course | catalog id；無登錄時為課程目錄名 |
| sessionId / segId | 來源講次與段落 id；無段落 id 才用位置 |
| sentenceIds | 來源句 id 陣列 |
| startSec | 非負整數，floor(段落 start)，避免跳過段首 |
| endSec | 原始段落 end 秒（可含小數） |
| title / heading | 原始講次標題與段落小標；不加入 ground truth |
| originalText | sentences[].text 按原序串接，保留標點供顯示；不是 rawText |
| text | 正規化後的正文搜尋鍵 |
| url | `/Transcriptions/?t=<startSec>&course=…&session=…&segment=…#session-…`；segment 防同秒段落碰撞 |

正規化順序：Unicode NFKC、小寫、異體字逐字對照、移除 Unicode P（標點）、Z（分隔）、S（符號）與空白。完整對照：`裏→裡`、`麼→么`、`裡→裡`（相容字亦經 NFKC）。**不做**全面簡繁互轉、不改原文、不將同義詞視為精確命中。跨句詞可召回，跨段詞不屬本次 ground truth。

Pagefind record 的 content 只用 text，language=`zh`；meta 為字串 course/session/startSec/title/id。URL 附現有閱讀器使用的 session hash（移除來源 session_ 前綴）；本 PoC 未新增或驗收閱讀器 t 參數跳轉行為。

## 指標契約

32 個預先固定專詞，正規化查詢與正文後，用子字串比對產生完整應命中集合。至少 30 個詞必須在正文存在，否則工具失敗。Pagefind 使用真正瀏覽器的 JS/WASM API，取全部 results 並讀每筆 meta.id，沒有 top-k 截斷，未知 id 直接失敗。

- 每詞 recall = `|returned ∩ groundTruth| / |groundTruth|`，以段落 id 去重。
- 整體 micro recall = 全詞 truePositive 加總 / 全詞 expected 加總（同段不同詞分別計數），原訂 95% 門檻以此值報告；另外以 macro recall <95% 作保守備案觸發，避免高頻詞掩蓋稀有專詞漏報。
- 精確詞命中率 = 至少一個正確段落的詞數 / 正文出現的詞數。零 ground truth 另列，不能計為 100%。
- 每詞記錄誤報數、最多兩個誤報與漏報原文範例、含完整結果讀取的查詢時間。
- Pagefind 大小為 getFiles 全 bundle 未壓縮 bytes（含 runtime/WASM、fragment、metadata）；建置時間自 createIndex 到 writeFiles 完成，不含投影與查詢。

2-gram 備案以課程為分片，local paragraph ordinal 為 posting。查詢先異體字正規化、取相鄰 Unicode code point bigram、從最短 posting 開始交集，最後以完整 substring 驗證，避免字序與間隔誤報。單字查詢掃該分片正文。驗證會從寫入的 JSON 重載 records 與 postings，再對全部 32 詞計交集召回與誤報。分片包含顯示段落與 postings，分別量 UTF-8 與 gzip 大小；目前全課一片，後續大課可按講次群細切。首次全庫查詢需載入所有分片，選課查詢只載入對應課程，快取之後重用。

## 限制與 Stage 5a

本次是全部 session JSON 的離線資料可行性試驗；不表示其中歷史草稿／待閱校內容已獲發布核定。Stage 5a 必須沿現有 reader 的有效正文／publication gating／核定閱讀版投影建索引，保留候選狀態提示，並測試刪除／更新後不殘留舊索引。另須整合查詢輸入、分片 lazy loading、原文片段、課程篩選、時間跳轉、錯誤與空結果、手機及下載流量；估 2–3 工程日，依實測大分片需再拆而調整。

API 依據：[Pagefind Node API](https://pagefind.app/docs/node-api/)、[Search API](https://pagefind.app/docs/search/)；實測結果見 [PoC 報告](../reports/stage5-search-poc.md)。
