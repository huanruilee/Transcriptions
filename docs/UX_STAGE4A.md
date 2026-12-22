# Reader UX Stage 4a

任務 `UX-STAGE4A-20261215`。僅新增候選提示與裁決事件匯出，不修改正文、原始軌、句界、session schema 或版權文案；4b 事件接單／寫入器未實作。發布／合併仍依 [正式流程](TRANSCRIPTION_WORKFLOW.md) 與 [發布驗收專則](RELEASE_ACCEPTANCE.md)，本次授權停在 merge gate。

## 詞庫與 sidecar

[詞庫](../config/adjudication-lexicon.json) 依課程限定，統一格式為 `{wrong, correct, confidence, guardKeywords?, negativeExamples?, source}`。本期朝聖正行四條：樂壽→樂受、苦壽→苦受為 unambiguous；苦地→苦諦、醫師→依止為 context-guarded。名相旁證不代表本場已人工聽核。視線→示現暫不收錄，避免在來源／上下文守衛不足時誤標日常視線。

生成器會檢查本課 grounding 存在，僅掃課程列出的 session text，不掃 rawText。定稿／發布講次只抽明確 reviewNeeded／reviewRequired 的句子，其他狀態可供人工裁決。候選採每句每詞一筆，offsets 列出全部出現位置；事件代表該句該詞的裁決。每筆含課程／講次／句 ID、原句、前後文、時間、信心類別、來源與 exact UTF-8 text 的 SHA-256（expectedTextHash）。負例優先於正向關鍵字，並套用 [消歧規則](../config/doctrinal-disambiguation-rules.json) 負例庫；context-guarded 必須有 guardKeywords 命中，且不顯示旁註、不預設勾選。

```sh
node scripts/adjudication_sidecar.mjs /tmp/stage4a-candidates
npm run build:v2
```

Vite dev server 即時計算，正式 build 將 sidecar 寫入 `dist/adjudication/<courseId>.json`。不提交生成檔、不回填 learned_corrections、不改候選詞的原始 session schema。未配詞庫的課程沒有候選提示。

## 閱讀與裁決

過渡旁註只在 resolveTrustTier 等於「待閱校版」時顯示。發布、定稿、初稿及未知狀態都不顯示。正文原詞保留，CSS 偽元素顯示 `[疑:建議詞]`；user-select:none，加上正文選取 copy 清理。引用功能繼續沿用既有清理規則。旁註隱藏設定使用 `transcriptions-reader:v1:transition-notes-hidden`，storage 不可用時仍可當頁切換。

在閱讀網址加 `adjudicate=1` 開啟獨立面板，例如 `?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770&adjudicate=1#session-07`。預設按當前講次查看，可選全課，再依 wrong→correct 分組；次數為詞出現次數，句數另列。勾選後執行批次改／不改／待聽，也可逐筆或整組裁決。未裁決的勾選不會直接匯出。先選依據，再執行裁決；試聽不自動宣稱已聽核。

跨講試聽先載入目標講次，再核對原句與 sidecar 一致。試聽使用媒體時間 `[max(0,start-1),start+2]` 自動停止；近開頭可短於三秒。原生音訊等 metadata 就緒才 seek，失敗／停滯誠實提示。YouTube 使用就緒的 IFrame API；未就緒時提示無法試聽。新試聽、切換講次、離開頁面會清理舊監聽與計時器。

填寫裁決者後產生 JSON，下載與複製使用同一事件快照。事件格式：`{eventId, courseId, sessionId, sentenceId, start, wrong, correct, expectedTextHash, decision, basis, decidedBy, decidedAt}`。decision 為 `change|keep|pending-listen`；basis 為 `listened|lexicon|text`。此期不套用事件，也不呼叫本機 sync server；重新整理前須先匯出。GitHub issue 只提供預填連結；超過 URL 上限改提示附加下載 JSON。repo 目前禁用 blank issue，是否能送出仍受 repo 表單政策限制；本期不新增 4b 表單或 label。

## 驗證

```sh
node --test tests/unit/adjudicationSidecar.test.js
npx vitest run tests/unit_v2/adjudication*.test.ts
READER_SMOKE_SCOPE=stage4a npm run test:reader-smoke
```

瀏覽器測試在 build artifact 執行，桌機 1280×800、手機 390×844，包含實際候選資料、正常選取複製、隱藏重整保留、發布／定稿／未知 fail-closed、事件原生下載，以及 audio／YouTube 的受控時鐘整合測試。受控播放器證明接線與試聽窗，不代表外部音訊／影片當下可達或人工聽核。本期未 merge，不宣稱正式站已驗收。

後續本機事件回寫見 [Stage 4b](UX_STAGE4B.md)。
