head_sha=5e9f090095285a624d1289104197bd0ab1b082de
R1=reject  GitHub 指定版本實算 06／08／26 為 50→49、86→85、108→107，disclosure、兩份 PENDING、course.json 現行數一致，但 08 品質頁改成 80 句、標題仍為 81 句，readerNotice 待核時間窗仍含已結案 seg-0054，06 `_meta.reviewNeededCount` 亦仍為 76。
R2=B  品質頁僅在歷史折疊區明示聲音小不清楚，readerNotice 未明示，建議新增獨立 `audioNote` 欄位並由 App.vue 顯示句旁徽章，維持兩套計數皆為 85，直接使用 `uncertainty` 會使 content_overview_pipeline 回升至 86。
R3=agree  逐句比對三講共 2,400 句，僅 seg-1237 正文兩處清淨→淨罪，seg-1681 已為《釋量論》，seg-0054 正文未改，全部 rawText、id、時碼不變。
R4=agree  三講全部 humanListened／humanProofread 欄位逐一比對均未變動，裁示紀錄亦明示非人工聽核。
R5=agree  除 R1 揭露不一致外，指定 diff 未發現其他 P1；本機沙箱無法啟動，已改用 GitHub 唯讀取得兩版原件實算，未重跑測試或 pipeline。
p1: [08 品質頁現行清單僅 80 句且標題為 81 句，應同步為 85 句；readerNotice 全部待核時間窗應移除 seg-0054 並補齊 seg-0051、0061、0106、0128、0237]
p2: [08 seg-0054 補閱讀頁可見的低音量註記；06 既存 `_meta.reviewNeededCount`／ratio 應同步或明確標為歷史快照]
VERDICT=CHANGES_NEEDED