```
head_sha=5e9f090095285a624d1289104197bd0ab1b082de
R1=amend  實算句級 reviewNeeded SSOT 為 06=49／08=85／26=107（全課 1,806），disclosure_sync --check、_meta.disclosure、PENDING_REVIEW.md、PENDING_LIST_REPORT.md 與 06/26 品質頁皆一致，但第 08 講三處鏡像失步：lecture_08_quality_review.html 顯示 80／340（23.53%）、80 個 article 且標題仍寫「現行81句待聽核」；course.json sessions[7].readerNotice 仍為 81／340 且含 seg-0054；session_08.json qualityReview.readerNotice 的「全部待核時間窗」仍殘留 seg-0054 1024.08–1066.34秒（且未寫 seg-0054 聲音小不清楚）。
R2=B      閱讀頁目前對 seg-0054 無句級標註且 session_08 readerNotice 亦未提及「聲音小不清楚」，須先於本 PR 補入 session_08 readerNotice（併 R1 修），並於 post-merge 補閱讀頁句級標註（不將 App.vue 前端改動混入純資料 PR）。位移：於 session_08.json seg-0054 新增獨立 audioNote 欄位（或復用 uncertainty）並於 src/App.vue 為 reviewNeeded=false 句渲染獨立「🔉 聲音小不清楚」徽章（避免誤顯「🔍 待核定」）；計數衝擊：若用 uncertainty，disclosure_sync.mjs 只數 reviewNeeded===true（維持 85、無衝擊），content_overview_pipeline.mjs transcriptRisk 數 reviewNeeded || uncertainty（抽樣風險數 85→86、不影響 SSOT 待核數）；若用獨立 audioNote 則對兩者皆零衝擊。
R3=agree  逐句比對 a1e35895..5e9f090095 僅改動目標三句，id／rawText／start／end 100% 不變；06 seg-1681 與 08 seg-0054 正文零改動，26 seg-1237 僅依 Lee 裁示將兩處「清淨」改為「淨罪」，無越權改字。
R4=agree  三講 qualityReview.humanListened（06=false、08=null、26=null）、humanProofread（均 false）及所有既有 human* 欄位完全維持原值，reviewNote 與報告均明示非人工聽核。
R5=agree  除 R1 第 08 講衍生鏡像失步外無其他 P1 阻斷項（summaries:audit 424/424 complete=true、disclosure_sync --check pass、correction-dates.html 僅更新 06/08/26 時戳）。
p1: ["courses/20261129-朝聖正行開示/publications/lecture_08_quality_review.html：現行待聽核寫 80／340（23.53%）、80 個 article，且標題仍寫 <h2>現行81句待聽核</h2>，與 SSOT 85／340（25.00%）差 5 句，須重產或同步對齊 SSOT 85", "courses/20261129-朝聖正行開示/course.json（sessions[7].readerNotice）：仍為舊快照 81／340（23.82%）且含已結案之 seg-0054，與同節點 disclosure.pending=85 自相矛盾，須同步", "courses/20261129-朝聖正行開示/sessions/session_08.json（qualityReview.readerNotice）：「全部待核時間窗」仍殘留 seg-0054 1024.08–1066.34秒（81 筆未與 85 句對齊），且未揭露 seg-0054「聲音小不清楚、不猜改」之 Lee 12-31 裁示"]
p2: ["src/App.vue + session_08.json seg-0054（post-merge）：補閱讀頁句級「聲音小不清楚」唯讀徽章（建議獨立 audioNote 欄位，或 uncertainty＋App.vue 區分 !reviewNeeded 樣式），避免保留字在正文無標示", "courses/20261129-朝聖正行開示/sessions/session_06.json（_meta.reviewNeededCount=76／reviewNeededRatio=0.1081）：base 既有過期殘留，與 _meta.disclosure.pending=49 不一致，可順手清理", "reviews/evidence/20261129-朝聖正行開示/lecture_26/correction_ledger.json（seg-1237 ops）：寫作「醉→淨罪」，實為兩處「清醉→淨罪」，建議修正紀錄字樣"]
VERDICT=CHANGES_NEEDED
```
AGY exit=0
