# Reader UX Stage 7：句段書籤與 Obsidian 片段匯出

Task：UX-STAGE7-20261216。書籤是個人研讀資料，不更動逐字稿或其核定狀態。引用邊界沿用 [Stage 6 共用淨化器](../src/utils/citation.ts) 的 `src/utils/citation.ts`。

## 操作

每句旁的書籤圖示可儲存該句；鍵盤可聚焦，輔助名稱為「儲存句子識別碼書籤」。不使用自由劃字選取。開啟閱讀器上方「個人書籤」可查看依課程、講次、秒數排序的清單，選取匯出或刪除。相同句子可存多份獨立快照。

「跳至秒數並播放」以儲存時的時間更新 `?t=`。同講直接呼叫閱讀器既有 seek/play；跨講或跨課以 course、session 與時間深連結開啟，附暫時的 `bookmarkId`；目標講載入完成後展開清單、顯示漂移提示、再呼叫既有 seek/play，隨即移除暫時參數。瀏覽器可能限制跨頁後自動播放，音訊權限與播放失敗仍由既有播放器提示。

## Schema 與漂移

每筆 `schemaVersion: 1`：`id`、`courseId`、`sessionId`、`sentenceId`、`tStart`、`tEnd`、`quoteSnapshot`、`transcriptVersionHash`、`textStatusAtSave`、`createdAt`，以及選用 `note`、`courseTitle`、`sessionTitle`。三個識別欄位沿用 [Stage 4b](UX_STAGE4B.md) 命名；每筆 id 為 UUID，時間為原講秒數。

摘錄先經 `buildBookmarkExcerpt` 淨化。`transcriptVersionHash` 為該句淨化文字的 FNV-1a 指紋，不是整講版本或密碼學證明；開啟清單時同時逐字比對快照及起始秒數，避免指紋碰撞或句 ID 重用。字句或時間不同顯示「原文已修訂」，仍用原時間定位；ID 不存在則明示「改以時間錨點定位」。跨講在目標講載入後判定。快照不會自動改成新版原文。

## 儲存、備份與還原

資料只存目前 origin 的 `localStorage`，鍵為 `reader.bookmarks.v1`。Safari 可能清除本機儲存資料，建議定期按「匯出 JSON 備份」，將下載檔另存。JSON 含外層版本、全部書籤、版權行與時間連結。匯入先完整驗證格式與時間，失敗不改現有清單；成功依 id 合併，可還原已刪除的備份書籤。備份不含內部刪除紀錄。

儲存失敗時，本次分頁仍保留可用書籤並顯示「未能儲存至本機，請立即匯出備份」。原儲存值損毀時，保留原鍵並嘗試複製到 `reader.bookmarks.v1.corrupt`；不覆寫原鍵，僅在記憶體繼續工作。若連備份鍵也無法寫入，原字串仍留在原鍵。請先下載備份，再由瀏覽器工具處理損毀鍵。

多分頁共用單一 `storage` event listener。內部以每個 id 的 Lamport clock、分頁 UUID 決定先後，刪除保留 tombstone；收到事件合併各 id 後必要時回寫，避免整份清單互蓋。明確還原是更新的操作，之後仍可刪除。同時衝突用固定排序收斂，不依賴裝置時間。localStorage 不提供跨分頁交易；分頁在寫入後、收到事件前被關閉可能遺失尚未合併操作，備份仍是跨裝置保存方式。刪除紀錄保留在內部儲存，容量不足時誠實報錯。

## Obsidian 格式

只提供「匯出全部書籤至 Obsidian」及「匯出選定書籤至 Obsidian」，沒有整講 Markdown 入口。下載 `reader-bookmarks-YYYY-MM-DD.md`，使用 ASCII 檔名與 UTF-8，便於 iOS Safari 儲存至「檔案」後匯入 vault。

frontmatter 含 `date` 與不含查詢參數的 `source`；每條包含課程／講次標題、淨化摘錄、儲存時文字狀態、`?t=` 深連結及選用筆記。筆記可由備份匯入，本階段不另提供筆記編輯欄。引用與匯出逐條包含：

> 版權屬原作者，此處僅自學參考用，禁止轉載。

既有整講 TXT 下載保留原行為。Markdown 是書籤快照，原文修訂後不會自動更新；請對照閱讀器的漂移提示。

## 安全邊界

書籤、新增備份與 Markdown 路徑均複用 Stage 6 淨化器，旁註不進摘錄、筆記、JSON 或 Markdown。匯入不信任額外欄位，不將其轉存或渲染為 HTML。書籤不送任何伺服器，沒有新增第三方請求、分析或追蹤。課程正文、rawText、句界、時間戳與 session schema 都不修改。正式發布另依 [發布驗收專則](RELEASE_ACCEPTANCE.md)。
