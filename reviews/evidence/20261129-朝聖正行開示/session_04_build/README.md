# session_04 正覺大塔：有界候選修復與可重現證據

狀態：candidate-review-required；humanListened=false、humanProofread=false。**未 released、未 formal Codex、未 commit/push。**

## 來源與範圍

- 原音 SHA256：`46734b043632f7b5fcececeabb59b634818f94e5614144462be7918205ef5f31`，音長 `3467.467667` 秒。原音不進 Git、不重新辨識、不上傳。
- 保存的 merged raw：`../raw_asr/session_04.raw_asr.json`，618 段，SHA256 `54902885a6d7bca368d26c8f103e3b0bf3f208551338ff2d90028902f8f9604d`。機器輸出不修改。
- 現行 rawText（包含標點、簡繁異體及重複）依序串接與保存的 merged raw text **逐字元完全相等**。不是先去標點／正規化才相等。
- 正文 59 段、426 個 parent、33 處待核。seg-0002／0013／0018 等依原序補閱讀標點；沒有新增 splitOf、沒有虛構子句時碼或 gap-free 宣稱。seg-0018 仍是 251.52–605.12 秒粗時間 parent，rawText 尾段涵蓋 600.01–626.35 秒的完整 raw 段，正文續文在 0019／0020；非逐字對時。
- seg-0397 撤回無直接支持的新增否定「不」，保留「互牌相違」疑字並明示待核；「店／殿」不猜改。W01／W14／W15、W21／W23 分歧在實際 session reviewNote、readerNotice、公開 HTML 與 ledger，不只私有 context。
- 5 處缺文合計 61.24 秒，不補文、不當作靜音；機器辨識佛號不等於人耳核實。

## 實際 ledger 分類（不得稱為全部音窗直證）

128 筆校訂：120 lexical、8 script-and-punctuation（分置 sentenceCorrections／scriptPunctuationCorrections）；移出正文 1 段、改寫 110 段，原文仍在 rawText。

- audio-window：3 筆，僅去標點／繁簡比較下與機器音窗完整句讀相等；不是人工聽核。
- work-ledger-cited-window：101 筆，工作帳有 WNN 引用但未有整句相等；不能升格成音窗直接支持。
- inferred-from-context-or-doctrine：24 筆，無整句音窗相等且無 WNN 引用；僅上下文／法義推定。
- 工作帳 71 entries、7 manual fixes，全文照錄在生成 ledger。rules=0，不沿用舊講規則。
- 合句歷史 432→426（六個被吸收 id）；rawTextConcatEqualsFinal 精確成立。seg-0013 補標點後 textConcatEqualsFinal=false，另有 textCharactersConcatEqualsFinal 真實檢查，不冒充逐位元相等。

## 時間精度與超窗口輸出

所有定位是機器／候選插值的粗時間。windowClauseSpan 為字詞所落機器 segment 的整個外框，不是子句精準起訖。timeCoverageRatio 是此粗外框的定位估計，不是音訊／內容覆蓋率。0.9614 僅為 difflib 文字相似度。

原輸出與尾時間保持原樣；只在衍生定位使用 `round(window.start + clamp(relative, 0, window.end-window.start), 2)`。原 raw 末段 3467.47 與音長 3467.467667 的二位小數差異不改 raw；顯示 round(clamp(t,0,audioDuration),2) 不代表增加可播放音訊。

| 超窗 | 原相對起訖 | 窗長 | clipping 後絕對定位 |
|---|---|---|---|
| W02 | 62.34–65.02 | 65.0 | 857.34–860.0 |
| W03 | 39.66–41.66 | 40.0 | 1434.66–1435.0 |
| W17 | 20.74–23.01 | 23.0 | 255.74–258.0 |
| W26 | 15.38–17.42 | 17.0 | 170.38–172.0 |
| W30 | 11.61–16.17 | 16.0 | 1451.61–1456.0 |
| W40 | 11.5–13.02 | 13.0 | 2800.5–2802.0 |

Clipping 不證明超界文字實際在窗內，不據此改寫語詞。公開頁列出 W03／W26 的完整未改音窗輸出，所有超窗逐項列於 ledger audioWindowCorpus.outputOverruns。

## 55 個實際輸入窗（非固定長度）

| 窗 | start–end（秒） | duration（秒） |
|---|---|---|
| W01 | 100.0–160.0 | 60.0 |
| W02 | 795.0–860.0 | 65.0 |
| W03 | 1395.0–1435.0 | 40.0 |
| W04 | 3455.0–3467.0 | 12.0 |
| W05 | 225.0–265.0 | 40.0 |
| W06 | 360.0–400.0 | 40.0 |
| W07 | 650.0–700.0 | 50.0 |
| W08 | 940.0–1035.0 | 95.0 |
| W09 | 1105.0–1215.0 | 110.0 |
| W10 | 3085.0–3165.0 | 80.0 |
| W11 | 2375.0–2450.0 | 75.0 |
| W12 | 2985.0–3030.0 | 45.0 |
| W13 | 295.0–365.0 | 70.0 |
| W14 | 0.0–45.0 | 45.0 |
| W15 | 3140.0–3185.0 | 45.0 |
| W16 | 1815.0–1865.0 | 50.0 |
| W17 | 235.0–258.0 | 23.0 |
| W18 | 3245.0–3275.0 | 30.0 |
| W19 | 2050.0–2078.0 | 28.0 |
| W20 | 2312.0–2336.0 | 24.0 |
| W21 | 858.0–893.0 | 35.0 |
| W22 | 888.0–906.0 | 18.0 |
| W23 | 1576.0–1600.0 | 24.0 |
| W24 | 1654.0–1692.0 | 38.0 |
| W25 | 3450.0–3467.4 | 17.4 |
| W26 | 155.0–172.0 | 17.0 |
| W27 | 712.0–732.0 | 20.0 |
| W28 | 1295.0–1310.0 | 15.0 |
| W29 | 1322.0–1336.0 | 14.0 |
| W30 | 1440.0–1456.0 | 16.0 |
| W31 | 1916.0–1932.0 | 16.0 |
| W32 | 1990.0–2006.0 | 16.0 |
| W33 | 2005.0–2025.0 | 20.0 |
| W34 | 2080.0–2100.0 | 20.0 |
| W35 | 2294.0–2310.0 | 16.0 |
| W36 | 2480.0–2496.0 | 16.0 |
| W37 | 2549.0–2565.0 | 16.0 |
| W38 | 2663.0–2680.0 | 17.0 |
| W39 | 2703.0–2718.0 | 15.0 |
| W40 | 2789.0–2802.0 | 13.0 |
| W41 | 2835.0–2850.0 | 15.0 |
| W42 | 2882.0–2898.0 | 16.0 |
| W43 | 3064.0–3080.0 | 16.0 |
| W44 | 3366.0–3378.0 | 12.0 |
| W45 | 3378.0–3392.0 | 14.0 |
| W46 | 2298.0–2320.0 | 22.0 |
| W47 | 2484.0–2514.0 | 30.0 |
| W48 | 2792.0–2814.0 | 22.0 |
| W49 | 595.0–660.0 | 65.0 |
| W50 | 1205.0–1230.0 | 25.0 |
| W51 | 1278.0–1296.0 | 18.0 |
| W52 | 1800.0–1820.0 | 20.0 |
| W53 | 2230.0–2250.0 | 20.0 |
| W54 | 3005.0–3050.0 | 45.0 |
| W55 | 1228.0–1245.0 | 17.0 |

實測 min=12.0、max=110.0 秒；機器 usable=55 不是人工確認 55 窗。

W49–W55 是 2026-12-02 補跑：前 48 窗未覆蓋「正文有、rawText 全無」的補文（seg-0019/0020/0022–0026、seg-0101 尾、seg-0103、seg-0110、seg-0208 前半、seg-0253、seg-0382/0383）。補跑後這些補文都在同時間帶音窗找到相似度 ≥0.8 的機器輸出（逐條見 ledger `sentenceCorrections[].bodyInserts`）；`seg-0411` 的句末語氣詞「啊」仍無音窗對應字，已改列 `reviewNeeded=true` 公開揭露。W54 機器輸出末段夾帶 whisper 結尾幻覺（「请不吝点赞…」），未採入正文，見該窗 `_window.artifactNote`。

## 重現（僅本講，不改共用索引或原 candidate）

```bash
python reviews/evidence/20261129-朝聖正行開示/session_04_build/build_session_04.py
node reviews/evidence/20261129-朝聖正行開示/session_04_build/build_summary_04.mjs
/home/henry/projects/transcription-web/venv/bin/python reviews/evidence/20261129-朝聖正行開示/session_04_build/build_ledger_04.py
python reviews/evidence/20261129-朝聖正行開示/session_04_build/render_quality_review_04.py
node --test tests/unit/zhengjueSession04BoundedFix.test.js
```

輸入除 repo raw／55 windows 外，**仍需唯讀私有 v4 candidate 與工作帳**：
`/home/henry/.gx10/projects/chaosheng-20261201-zhengjue/candidate/session_04.json`、`evidence/ledger.json`。
新增 bounded_edits_04.json 明列每個補標點 parent 全文及疑義說明；builder 逐筆驗證非標點字序不變（唯一詞級變更是撤回 0397 無據否定）。不把私有原 candidate 改成新候選。

## 摘要與正式剩餘 gate

正文凍結後透過既有安全設定呼叫 MiniMax Responses，實際 response.model 均為 MiniMax-M3：3 主旨／3 討論題／1 參考觀點。首輪審查指出一點把「應該」誤寫成確定，僅該點集中修正一次；第二次文字引證審查7點 supported，status=ai-reviewed。原始完整 response、usage、文字 request 及精確 quote/id 留於 summary_model_evidence/，summary_generation.json 綁定雜湊與 sourceDigest=`sha256:f0e50807f5a25a3d216dd97b2c1aa6468e20c1756929fb0085cbde5b6da9ddb1`。正式 validator 零錯誤，GENERATOR_MISMATCH 已解除；未改 gate、未傳音訊。build_summary_04.mjs 只重播核驗模型產物，不會用 writer 文案覆蓋。

course.json 尚未納入 04，因此全庫 summaries audit PASS 不涵蓋本講；本次另外直接 audit 本講成功。共享 course／catalog／grounding／舊 01–03 及 session05 均不改；既有 repo-delta 只供 owner 另批審查，不混入本次待發布 patch。source-first-minimax/04-body-frozen.json 綁定本次真正候選，原 project 01/02 保護引用不改。

正式負評指定 source.receipt.json／body.receipt.json／ledger.receipt.json 在給定路徑均不存在；目前實際可讀者只有 batches/batch-1.receipt.json（approved=false，BLOCKED）。本修復不改 receipt、不宣稱正式終審完成。

本次測試 exit、保護 hash、完整 dirty patch／MANIFEST 與 checkpoint 見 scratch `/home/henry/.hermes/profiles/xiaoguanjia/cache/scratch/zhengjue-bounded-fix/` 及本目錄 CHECKPOINT.md。既有 project 保持唯讀；其舊 CHECKPOINT 不再代表本次 gate 狀態。
