# Reader UX Gate 0 盤點

任務 UX-STAGE6；基準 `a7d78de099ffa5010f29ce1fa6416c3ee8500047`，2026-12-15 fetch 確認。
只讀盤點，未修改課程正文、rawText、句界或 schema。來源為本機 stage5-report、PoC 分支的 docs/STAGE5_SEARCH_POC.md、catalog、course.json、session JSON 與 [trustStatus](../src/utils/trustStatus.ts)。

## 搜尋 schema 與 Stage 8a

PoC JSONL/2-gram records 欄位：id、course、sessionId、segId、sentenceIds、startSec、endSec、title、heading、originalText、text、url。postings 使用分片內 paragraph ordinal。

| Stage 8a 需求 | 現況 | 後續 |
| --- | --- | --- |
| 課程篩選 | 已有 course | manifest 路由，5a 接線另案 |
| 講次篩選 | 已有 sessionId | 8a 篩選控制另案 |
| 已有科判節點篩選 | 缺失；heading 是段落小標，非科判 node id | 需索引改版子任務：nodeIds 與節點來源映射 |
| 命中上下文 | 已有結構化 originalText，來自 sentences[].text，非 DOM | originalText 尚非安全輸出；須共用 sanitizeQuoteText，禁止 DOM 擷取 |
| 分欄位 | title/heading/originalText 已分開；text 僅正文正規化鍵 | 需索引改版子任務：欄位 postings、欄位篩選與正文 offset 映射 |
| 狀態／版本 | 無 trustTier 與有效發布投影保證 | 5a 必須有效正文投影、publication gating、版本失效 |

originalText 保留原文，可能含方括號或其他過渡旁註；text 的正規化移除標點不等於刪除旁註內容。不能直接拿任何一欄當安全摘要。Stage 6 API 從完整結構化正文先淨化、再取上下文，並處理原始 offset，避免切半旁註。

## manifest 狀態

逐課讀取現有 grounding 與 COURSE_GUIDE；釋量論第二品缺 grounding，本次只讀狀態盤點，未校對、未補寫正文。每課至少抽查前三講，朝聖正行 25 講全查；各課清單全量統計如下。詳細逐筆證據在 repo 外 evidence/status-inventory.json。

| course | 清單講數 | 清單狀態分佈 | session 頂層分佈 |
| --- | ---: | --- | --- |
| shi-liang-lun-study-group-2025 | 52 | {'{"status": "candidate"}': 50, '{"status": "review-ready"}': 1, '{"status": "candidate", "transcriptPublicationState": "candidate-review-required"}': 1} | {'{"transcriptStatus": "candidate"}': 51, '{"transcriptStatus": "review-ready"}': 1} |
| cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770 | 25 | {'{"publicationState": "candidate-review-required", "status": "candidate", "transcriptStatus": "candidate-review-required"}': 25} | {'{"publicationState": "candidate-review-required"}': 6, '{"publicationState": "candidate-review-required", "transcriptStatus": "candidate-review-required"}': 19} |
| san-zhu-yao-dao | 25 | {'{"status": "candidate", "transcriptStatus": "candidate-review-required"}': 1, '{"publicationState": "candidate-review-required", "status": "candidate"}': 24} | {'{"publicationState": "published"}': 1, '{"publicationState": "candidate-review-required"}': 24} |
| ru-zhong-lun | 219 | {'{"transcriptStatus": "review-ready"}': 46, '{}': 173} | {'{"transcriptPublicationState": "review-ready"}': 46, '{}': 173} |
| si-nian-zhu | 8 | {'{"publicationState": "candidate-review-required", "status": "candidate", "transcriptStatus": "candidate-review-required"}': 8} | {'{"publicationState": "candidate-review-required"}': 8} |
| si-fa-yin | 11 | {'{"publicationState": "candidate-review-required", "status": "candidate", "transcriptStatus": "candidate-review-required"}': 11} | {'{"publicationState": "candidate-review-required"}': 11} |
| cs-31a390d2b7f08ec2edb01da1b97e4b314d997111 | 6 | {'{"publicationState": "candidate-review-required", "status": "candidate", "transcriptStatus": "candidate-review-required"}': 6} | {'{"publicationState": "candidate-review-required"}': 6} |
| pusa-jiu-shi-zhe-yang-cheng-fo | 32 | {'{"publicationState": "candidate-review-required", "status": "candidate"}': 32} | {'{}': 26, '{"publicationState": "candidate-review-required"}': 6} |
| shi-liang-lun-er | 32 | {'{"status": "published"}': 32} | {'{}': 32} |
| jin-gang-jing-1999 | 12 | {'{"publicationState": "candidate-review-required", "status": "candidate", "transcriptStatus": "candidate-review-required"}': 12} | {'{"publicationState": "candidate-review-required", "transcriptPublicationState": "candidate-review-required"}': 12} |

catalog 的 publicationState 是課程層，不可直接升格每講。清單已足以 resolveTrustTier：入中論 173 講無狀態，誠實顯示初稿；46 講 review-ready。釋量論清單 published，session 無狀態，沿現有清單顯示已發布。三主要道第一講 session published、清單 candidate，保守沿清單待閱校版，不偷升級。朝聖全 25 講待閱校版。
結論：不需要 sidecar、不逐講 N+1 fetch。列表與內頁共用同一 resolveTrustTier；保留清單所有七種狀態欄位及優先順序，未知值 fail-closed。日後狀態須由資料治理更新清單，UI 不自行仲裁正文與清單差異。

## 搜尋流量與待驗

PoC 每課 gzip bytes：朝聖正行 1114895、朝聖前行 314922、金剛經 754911、菩薩 1239774、入中論 9295622、三主要道 881220、釋量論 1417608、共學 7774876、四法印 489206、四念住 595603。全庫 23878637 bytes，未壓縮 94083378 bytes。

建議硬上限：每次最多 2 片、合計 4 MiB gzip；大課先切至每片不超過 2 MiB，不能直接載入現有 8.86 MiB 入中論整片。LRU 上限 4 片且合計 8 MiB gzip，任一界限先達即逐出；取消過期查詢。全庫精確召回若超上限須分批或明示範圍，不能默默截斷當完整結果。

推導：PoC gzip/UTF-8 約 1:3.94；單次 4 MiB 約 15.8 MiB UTF-8，UTF-16 字串與 parsed objects/postings 同存以 UTF-8 的 3–5 倍規劃，約 47–79 MiB；LRU 8 MiB 約 95–158 MiB，仍須在 Worker 內有實際 heap 上限與逐出策略。這是估算，不是瀏覽器記憶體實測；HTTP 實際傳輸也須驗 Content-Encoding。

待 5a merge 後驗：Worker 執行、主執行緒最長阻塞建議低於 50 ms、桌機 warm query 300 ms／手機 800 ms、冷查桌機 2 秒／手機 4 秒預算（網路條件另記）、連續 20 次跨講搜尋零 OOM、LRU/取消/解壓尖峰與實際傳輸。此輪未接搜尋 UI，以上全部 NOT_RUN。
