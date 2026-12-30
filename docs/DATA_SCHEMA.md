# DATA_SCHEMA.md — 課程數據 JSON 格式標準規格

本文件定義 `Transcriptions` 平台所使用之三大數據 Schema (`course.json`, `toc.json`, `session_XX.json`)，實現課程數據與前端渲染層解耦。

---

## 1. 課程詮釋資料 Schema (`course.json`)

存放於 `courses/[課程名稱]/course.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "CourseMeta",
  "type": "object",
  "properties": {
    "courseId": { "type": "string", "example": "ru-zhong-lun" },
    "title": { "type": "string", "example": "入中論善顯密意疏" },
    "lecturer": { "type": "string", "example": "見無法師" },
    "description": { "type": "string" },
    "coverImage": { "type": "string" },
    "correctionDatesDisclosure": { "type": "string", "enum": ["candidate"], "description": "設為 candidate 時，correction-dates.html 改用待閱校候選稿措辭；未設則維持原措辭（預設）。" },
    "sessions": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sessionId": { "type": "string", "example": "02A" },
          "sessionNum": { "type": "integer", "example": 2 },
          "subSession": { "type": "string", "example": "A" },
          "date": { "type": "string", "format": "date", "example": "2016-05-28" },
          "pageRange": { "type": "string", "example": "p.63-64" },
          "audioUrl": { "type": "string" },
          "jsonUrl": { "type": "string" }
        },
        "required": ["sessionId", "sessionNum", "subSession", "date", "audioUrl", "jsonUrl"]
      }
    }
  },
  "required": ["courseId", "title", "sessions"]
}
```

---

## 2. 科判章節目錄 Schema (`toc.json`)

存放於 `courses/[課程名稱]/toc.json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "CourseTOC",
  "type": "object",
  "properties": {
    "courseId": { "type": "string" },
    "sections": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": { "type": "string", "example": "第六地「現前地」之訓釋" },
          "sessionId": { "type": "string", "example": "01" },
          "timestamp": { "type": "number", "example": 690 },
          "children": {
            "type": "array",
            "items": { "$ref": "#/properties/sections/items" }
          }
        },
        "required": ["title", "timestamp"]
      }
    }
  },
  "required": ["courseId", "sections"]
}
```

---

## 3. 單堂逐字稿 Schema (`session_XX.json`)

存放於 `courses/[課程名稱]/sessions/session_[sessionId].json`

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "SessionTranscript",
  "type": "object",
  "properties": {
    "sessionId": { "type": "string", "example": "02A" },
    "title": { "type": "string", "example": "第 2A 堂 (上) | 2016-05-28 | p.63" },
    "audioUrl": { "type": "string" },
    "paragraphs": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": { "type": "string", "example": "p-1" },
          "start": { "type": "number", "example": 0.0 },
          "end": { "type": "number", "example": 14.5 },
          "sentences": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "start": { "type": "number" },
                "end": { "type": "number" },
                "text": { "type": "string" },
                "figures": { "type": "array", "description": "選用的句後插圖；每項遵循下方 ReaderFigure 契約。", "items": { "type": "object" } }
              },
              "required": ["start", "end", "text"]
            }
          }
        },
        "required": ["id", "start", "end", "sentences"]
      }
    }
  },
  "required": ["sessionId", "paragraphs"]
}
```


### 3.1 句後插圖（選用 `sentences[].figures`）

`figures` 為附加陣列；省略或空陣列時維持既有閱讀。每項必要欄位如下；無效項目略過，不產生圖片或外連。僅在明確獲准使用的圖片上新增此欄位，不能由 metadata 推定版權授權或人工聽核。

| 欄位 | 型別與契約 |
| --- | --- |
| `id` | 非空英數、底線、連字號識別碼；同句內唯一，不改句 ID |
| `image` | 相對課程根目錄的本地點陣圖：`figures/<目錄>/<檔名>.webp`（亦支援 png/jpg/jpeg）；路徑各節只允許英數、底線、連字號。拒絕外部 URL、絕對路徑、穿越、百分比編碼、反斜線、查詢字串及片段 |
| `width`, `height` | 1–10000 正整數，為圖片固有尺寸；第 26 講均為 1280 × 720 |
| `caption` | 非空圖說，同時作為 alt（已知取捨：螢幕閱讀器會讀圖說與 figcaption 兩次；保留是為了圖片本身有非視覺等價文字，見下）；描述圖片身分與脈絡，不將 OCR 當作已核定文字 |
| `videoTimeSec` | 有限且非負的影片秒數；來源連結取向下整秒 |
| `transcriptTimeSec` | 有限且非負的逐字稿對照秒數；僅供溯源，不作音訊 seek 或限制在句內／音訊長度內 |
| `source.videoId` | 11 字元 YouTube ID，僅英數、底線、連字號；保留大小寫 |
| `source.label` | 非空來源標籤 |
| `frameSha256` | 原始 JPEG frame 的 SHA-256，64 個小寫十六進位字元；不是加浮水印後 WebP 的 hash |

閱讀器在每句 span 後依陣列順序插入同層 `<figure>`，維持 `.paragraph-block > .sentence` 及既有 ID。圖片帶尺寸、`loading="lazy"`、`decoding="async"`，窄螢幕不溢出；載入失敗顯示替代訊息並保留圖說及來源。來源以 `target="_blank" rel="noopener noreferrer"` 開啟 YouTube 影片時間碼，不觸發句子播放。圖說保留「版權屬原作者，此處僅自學參考用，禁止轉載。」。匯出及儲存鍵維持原契約。

第 26 講範例：

```json
{
  "id": "fig-26-001",
  "image": "figures/session_26/fig-26-001.webp",
  "width": 1280,
  "height": 720,
  "caption": "第26講投影片 01：1. 煩惱生起時如何正確思惟",
  "videoTimeSec": 31.61,
  "transcriptTimeSec": 10.81,
  "source": {
    "videoId": "HAiJ0WAWB_s",
    "label": "來源：YouTube 如來法性影音頻道 第26講"
  },
  "frameSha256": "3113a2d1987f3bcafea8a1973cda1ba044dac86db37447913f1296e17dbca621"
}
```

此講使用既定 `videoTimeSec - transcriptTimeSec = 20.8`，取核准 mapping 的第一個 `sentences` ID 作錨點，保留 `seg-0002` 的兩張圖片。最後一張保留 `transcriptTimeSec: 2439.2`／`videoTimeSec: 2460` 並錨定 `seg-0129`；其逐字稿時間超出原音長度，這是已知映射，不能宣稱精準句內對齊或改用音訊跳轉。

---

## 4. 講次標題的權威來源與已知偏差（accepted deviation）

### 4.1 權威來源

- **`course.json.sessions[].title` 是講次標題的唯一權威來源。**
- `session_XX.json.title` 為相容欄位（舊版資料與部分內部工具仍會讀），**閱讀器不讀它**：
  - 閱讀器講次清單／麵包屑／頁首：`src/App.vue` 以 `data.sessions` 映射 `title: s.title`（缺 title 時退回「第 N 講」），來源僅 `course.json`（見 `src/App.vue:2056-2059` 附近的 sessions 映射）。
  - `correction-dates.html`：`scripts/course_correction_dates.mjs` 以 `s.title || t.title` 取標題，優先 `course.json`（`scripts/course_correction_dates.mjs:38`）。
- 因此**當 `course.json.sessions[].title` 存在時**，讀者看到的是它的值；`session_XX.json.title` 只在 `course.json` 該筆缺 title 時，才成為 `correction-dates.html` 的公開 fallback（`s.title || t.title`），閱讀器本身則退回「第 N 講」。其餘直接讀 `session_XX.json` 的內部工具（稽核／潤稿腳本、LLM prompt 組裝）會拿到該檔自帶的 title。
- 本節 §4.2 登記的偏差不落在上述 fallback 路徑：本課程 `course.json` 的 s08 title 存在，故讀者看到的是權威值。
- 新增或修訂講次標題時，**以 `course.json` 為準**；同步 `session_XX.json.title` 屬可選的相容性維護。

### 4.2 已知偏差登記（accepted deviation）

目前全庫登記一筆：

| 欄位 | 內容 |
|---|---|
| 位置 | `courses/20261129-朝聖正行開示/sessions/session_08.json` 的 `title` |
| 現值 | `第三次問答` |
| 權威值（`course.json.sessions[7].title`） | `2026.12.03 印度朝聖法師開示（第三次問答）` |
| 判定 | **接受，不修** |
| 核准者／日期／依據 | owner `xiaoguanjia`／2026-12-11／kanban `t_347dd64d`（執行卡 `t_3c19410b`） |
| 理由 | 讀者不可見（閱讀器與 `correction-dates.html` 皆優先讀 `course.json`，已用真瀏覽器與程式路徑雙重驗證）；該檔為 251,304 B **單行 minified**，只改 title 一行即產生 503,088 B diff，超過 Codex 單包 256,000 B 上限，需 FORMAL 分片雙邊協議，修正成本與影響面不成比例 |
| 再評估觸發 | **下次 `session_08.json` 因任何其他原因變更時，於同一 packet 內順帶修正 `title`**，不得再另開一次大 diff 審查 |

明文禁止：

- 不得因此提高 Codex 單包上限、截斷 diff，或以非 Codex 的審查結果冒充 PASS。
- 不得以本節的 accepted deviation 當作其他講次 title 不一致的豁免；新出現的不一致一律按缺陷處理。

回歸測試：`tests/unit/chaoshengCourseMetadata.test.js` 只鎖 `course.json` 的日期／講數／檔案與品質頁一致性，**刻意不**斷言 `session_XX.json.title === course.json` 的 title，以免把本節已接受的偏差變成紅燈。
