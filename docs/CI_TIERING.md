# CI 分級與揭露生成

PR 全部變更只有已註冊課程（本批僅 `courses/20261129-朝聖正行開示`）單一 `sessions/session_XX.json`（僅 M；新增講次走 full），可搭配同課程
`course.json`、`PENDING_REVIEW.md`、`correction-dates.html`（A/M），分類為 light 候選。空輸入、無效輸入、
刪除、rename/copy、多講、多課、publications、程式、測試、文件、evidence、workflow
皆 full；main push 永遠 full。Classifier 與 workflow 自身變更亦 full。未註冊課程、鎖定清冊內路徑與 CLI 未指定事件皆 full。

三個 required job 保留原名。Foundation 依事件的 base／受測 SHA 分類一次，light 只在此執行一次並保存結果。另兩個 job 核對同一 run 的成功狀態、分級和 light 步驟結果。缺件、失敗、分級不一致或 main 企圖使用 light 均阻擋。full 於 Foundation 通過後並行執行 unit 與 browser，未減少檢查。light 不再為另兩個 job 重做 checkout 和 Node 環境。

Light 驗證 JSON 結構、唯一 sentence id、字串 rawText、既有 id 的 rawText 與全講
rawText 串接保真，並執行 changed-lecture `transcript-publish-preflight.mjs --strict-sessions`。
Light 以 summaries:audit 同一個 `auditContentOverviews` 引擎檢查 head 全課 25 講摘要 digest／evidence（與全庫 audit 對這 25 講同等）；驗證日期總表與產生器輸出一致，並逐 byte 限制日期頁只能由同課 head sessions 與 head course 生成。
朝聖正行另驗全 25 講的 humanListened／publicationState 誠實守衛、全 25 講時間軸守衛及 checkCourse（heading、TOC 錨點／邊界、course 日期、review digest）與品質頁存在性、三處 disclosure 同步與衍生檔 diff 邊界（以 base 衍生檔及 head session
重新生成後逐 byte 比對）；01/02 保留原 batch 與 generator-consistency。
Foundation 的 fixed baseline/rawText regression 與 disclosure 硬檢在 full/light 都跑。

rawText 換軌或其他必要變更要走 full：在同 PR 加入實際相關的白名單外檔案，
例如來源證據或變更說明文件。其他課程尚未註冊，全部走 full；
同樣用 full 途徑。full 仍遵守既有 rawText 與發布授權規範。

## 修復講次流程

1. 修改 session，保留 rawText。
2. 正文改動先同步導讀 digest／evidence（含 review.sourceDigest）與 session lastUpdated，再執行 `node scripts/disclosure_sync.mjs --write`；generator 決定性同步 course entry.lastUpdated，不另造日期。
3. `node scripts/disclosure_sync.mjs --check`
4. 執行 `node scripts/course_correction_dates.mjs`；只提交本課日期頁。
5. 提交 session 與 generator 產生的 course/PENDING 變更；檢視歷史敘事未被誤改。

SSOT 為 `paragraphs[].sentences[]`，`reviewNeeded === true` 決定待核數及順序 id。
`_meta.disclosure` 包含句數、段數、待核數、完整 pendingIds 與 generatedBy；
course sessions[].disclosure 保留三個數字與 generatedBy，完整 id 位於 session 與
PENDING 頂部 `BEGIN/END GENERATED DISCLOSURE` 表格。歷史章節保留。

本批僅註冊朝聖正行 25 講；不修改朝聖前行。Generator 接受 `--course courses/名稱`
及測試用 `--root`，新課需先盤點敘事 pattern、補 fixture、註冊 foundation 與 light
檢查，才納入硬檢。未知或歷史數字不能僅靠 regex 猜測；由 reviewer 決定處置。
完整 pattern 盤點、排除與不確定項見本次交付 report 及 inventory。

純揭露生成不得偽造正文修訂日。Strict preflight 僅當 session 的 head bytes
完全等於「以 base 資料執行本 generator」的輸出時豁免日期 bump；所有品質檢查仍跑。
正文、任意 metadata、額外揭露文字皆不符合此窄例外，仍要求更新 lastUpdated。
01/02 的既有生成 HTML 若因日期或品質頁內容變更而漂移，light 紅燈；應將必要
publication 產物納入同 PR，分類自然轉 full。
