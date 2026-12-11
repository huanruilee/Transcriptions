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
                "text": { "type": "string" }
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
