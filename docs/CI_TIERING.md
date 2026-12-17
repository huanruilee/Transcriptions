# CI 分級與揭露生成

PR 全部變更只有同課程單一 `sessions/session_XX.json`（A/M），可搭配同課程
`course.json`、`PENDING_REVIEW.md`（A/M），分類為 light 候選。空輸入、無效輸入、
刪除、rename/copy、多講、多課、publications、程式、測試、文件、evidence、workflow
皆 full；main push 永遠 full。Classifier 與 workflow 自身變更亦 full。

三個 required job 保留原名並各自分類；使用 step 條件跳過 light 的 npm ci、ffmpeg、
unit 與 browser 重步驟，job 本身仍執行。light 檢查失敗即紅燈，不退回成功。

Light 驗證 JSON 結構、唯一 sentence id、字串 rawText、既有 id 的 rawText 與全講
rawText 串接保真，並執行 changed-lecture `transcript-publish-preflight.mjs --strict-sessions`。
朝聖正行另驗三處 disclosure 同步與衍生檔 diff 邊界（以 base 衍生檔及 head session
重新生成後逐 byte 比對）；01/02 保留原 batch 與 generator-consistency。
Foundation 的 fixed baseline/rawText regression 與 disclosure 硬檢在 full/light 都跑。

rawText 換軌或其他必要變更要走 full：在同 PR 加入實際相關的白名單外檔案，
例如來源證據或變更說明文件。其他課程尚未註冊的衍生揭露若同時修改，light 會拒絕；
同樣用 full 途徑。full 仍遵守既有 rawText 與發布授權規範。

## 修復講次流程

1. 修改 session，保留 rawText。
2. `node scripts/disclosure_sync.mjs --write`
3. `node scripts/disclosure_sync.mjs --check`
4. 提交 session 與 generator 產生的 course/PENDING 變更；檢視歷史敘事未被誤改。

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
