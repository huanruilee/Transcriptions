# 第一期 PR1：影子衍生與原始軌守衛

本切片保留全部 tracked 副本，不更改 session／課程內容；影子輸出不參與 deploy，不自動 commit 回分支。
正式編輯與發布權威仍為 [逐字稿流程](TRANSCRIPTION_WORKFLOW.md) 與 [發布專則](RELEASE_ACCEPTANCE.md)。

## 已納管的影子範圍

僅朝聖正行第 01、02 講 quality 頁與本課 correction-dates。

```sh
node scripts/build_derived_artifacts.mjs --course cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770 \
  --source-ref HEAD --out-dir /tmp/derived-shadow \
  --check-baseline HEAD --manifest /tmp/derived-shadow/manifest.json
node --test tests/unit/foundationDerived.test.js tests/unit/foundationRawText.test.js
```

輸入從固定 Git commit 讀取 UTF-8 blobs；manifest 記錄 sourceSha、baselineSha、來源逐檔 SHA-256、inputDigest、rendererVersion、輸出長度／SHA-256／第一個差異 byte。模板使用 LF、不依賴現在時間、網路或 locale。輸入按 code point 排序，講次按數值及 code point 排序。sourceSha 是實際受測 checkout（PR workflow 通常是 merge-test SHA），不能冒稱 PR head。

固定遷移基準為 `3fb3e47ca7f3d4abff96a1ca02453924aaea9d58`；測試從 Git blob 讀取 golden，不更新副本掩蓋差異。新來源影子與現版比較若不同，報告保留分類待審：模板格式／來源欄缺失／現版過時／產生器錯誤。任何不一致都失敗；如屬現版內容錯誤，停止交 Lee 裁決。

## 兩種編輯模式

- **定稿後單句修正**：`transcript-publish-preflight.mjs --strict-sessions --edit-mode finalized-correction`。逐句 ID、順序、start/end、rawText 字串必須完全相等；全講 concat(rawText) 也不可變。不 trim、不正規化、不去空白。
- **結構整理**：維持正式流程 Stage 3 合句／整理要求，須另附來源映射及獨立審查；預檢預設 `--edit-mode structural`，本 PR 僅機械強制全講 concat(rawText) 不變，不宣稱已驗證來源映射完整性。原始軌須保存在合句後 rawText，不得因刪除冗詞正文丟失原始證據。

`RAW_TEXT_*` 錯誤請還原原始軌，將校訂寫入 text；`BOUNDARY_CHANGED` 請還原句界或轉有映射及審查的結構整理。基準缺失 fail closed，先 fetch 精確 SHA。新講無基準不比較舊串接，但檢查原始軌字串存在。此守衛不是音訊忠實度或人工聽核證明。

## 未納管清冊與待裁決

- 本課 quality 03–21、其他課程 quality、PENDING_REVIEW、reading／study guide／TXT、catalog、course metadata 投影均保留現行流程。
- session_21 八句 reviewNotes 空，理由只在 quality HTML；session_14／20 也有歷史理由缺漏。本 PR 僅登記，不回填、不裁決內容。
- 完整 schema、來源映射驗證、writer、postEdits replay 留後續切片。
- overview digest 分級契約待 Lee 裁決；本 PR 不修改 overview pipeline／sourceDigest／review.verdict，不提供或啟用 minorPatchExemptions 豁免。後續如需此介面，須先定義 before/after digest、逐句 diff、授權裁決與失效邊界；不可繼承舊 verdict 冒充新審查。
- 移除副本與 acceptance／deploy 共用 site artifact 屬後續遷移，需所有目標 byte equality、測試改讀生成物及原 URL 驗收。
