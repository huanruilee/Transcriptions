# START HERE — Transcriptions Project Agent Entrance, GGF & QMS Governance Guide

> 逐字稿、校字、導讀、講記、科判與發布任務，先完整閱讀 [最新版逐字稿流程](docs/TRANSCRIPTION_WORKFLOW.md)、[發布驗收專則](docs/RELEASE_ACCEPTANCE.md) 與 [Agent 交接與全流程執行手冊](docs/AGENT_HANDOFF_PLAYBOOK.md)。正式流程與發布專則優先於本頁舊操作敘述；派工與接續依[分工、疑點帳與停損](docs/TRANSCRIPTION_WORKFLOW.md#bounded-workflow)。執行任何批次腳本前必查 [鎖定講次清冊](config/locked-sessions.json)。

> 開始轉寫／校稿前，完成 [參考資料預檢與 Benchmark 分流](docs/REFERENCE_EVIDENCE_PROTOCOL.md)，留下已找到／查無來源、版本與使用範圍；不得把整編文字一致性宣稱成錄音忠實度。

- Project ID: TRANSCRIPTIONS-CORE-001
- Authority Owner: Henry Lee
- Agent Operator: 依能力、負載與任務契約指定 owner；不限特定 Agent 名稱
- Governance Framework: gx10-governance (**GGF v1.1 Baseline**)
- Quality System Standard: **QMS / ISO 9001 Compliance** (`HERMES-QMS` & `QMS-ISO9001`)
- Primary Repository: https://github.com/huanruilee/Transcriptions
- Official Audio Catalog URL: https://buddha.flyday.com.tw/ViewVoiceList.aspx?flag=68

---

## ⚠️ 音檔與 Git 儲存庫規範 (Audio Asset Policy)

* **🚫 嚴禁將音檔 (.mp3 / .wav) 上傳至 GitHub 或存放於 gdrive**：音檔放置於 `gx10` 伺服器本機工作區 (`/home/henry/audio_files/`)，透過 `transcriptions-audio-proxy.service` (port 39090，僅綁 127.0.0.1) 提供串流。原始音檔目錄可參照：[https://buddha.flyday.com.tw/ViewVoiceList.aspx?flag=68](https://buddha.flyday.com.tw/ViewVoiceList.aspx?flag=68)。
* **📄 GitHub 專用定位**：GitHub 儲存庫**僅存放程式碼 (`src/`)、規格文件 (`docs/`)、Schema (`DATA_SCHEMA.md`)、轉譯 JSON (`courses/`)、腳本 (`scripts/`) 與測試 (`tests/`)**，確保未來任何 Agent 都能遵循技術資料與規範自動復刻與執行。
* **🌐 即時網頁預覽 (Live Web Preview)**：所有正式變更經 PR 合併至 `main` 並通過 `Deploy to GitHub Pages` 後，統一於線上閱讀器驗收：[https://huanruilee.github.io/Transcriptions/](https://huanruilee.github.io/Transcriptions/)（不需另外維護本機 9090 預覽站）。

本儲存庫的核心目標是 **「結合 GGF 治理與 QMS (ISO 9001) 品質管理體系，定義清楚的成果要求 (Deliverables) 與高階運作流程 (Workflow)」**。

* **成果與體驗優先**：定義音文雙向同步、科判 TOC 跳轉、2A/2B 命名、自動換段排版等最終使用者體驗標竿。
* **標準化管線優先**：逐字稿校訂與分段一律使用版控標準介面（`scripts/onepass_proofread.py` + `prompts/onepass_proofread_v2.md` 與 `docs/AGENT_COMMANDS.md`），**禁止臨場自創 Prompt**；僅在處理 `--strict` 標記之剩餘違規或輔助腳本時保有實作裁量權。
* **實際發布才交付**：開工固定 scope、candidate／strict 模式與授權引用（適用時流程 §6 常設 candidate 授權；confirmed 不自動核定）。依發布專則做早期真瀏覽器／原生下載與 Codex disclosure 檢查、content／evidence／reader 三線、mode-bound exact-hash Codex 終審、PR exact-head CI／正常 merge／同 main SHA Acceptance 與 Pages，最後驗證 ORIGINAL URL、日期、公開 JSON、effective annotations、音訊及原生 TXT 全文／狀態／gap ranges。HTTP 200、AGY 接手、auto-merge 均非完成。缺能力留 checkpoint、回報 BLOCKED。

---

## 2. GGF 與 QMS (ISO 9001) 雙重治理標準

任何 Agent 於本儲存庫運作時，必須同時遵循以下治理與品質要求：

### 🏛️ GGF (GX10 Governance Framework) 治理要求
1. **規格驅動 (Policy Before Prompt)**：`SPECIFICATION.md` 與 `DATA_SCHEMA.md` 為權威規範。
2. **審查與決策分離**：依能力指定獨立 reviewer 產生 Verdict；正式 Codex 終審依發布專則，不以特定 Agent 身分豁免；破壞性 Schema 修改屬 Henry Reserved Decisions。
3. **任務邊界控制**：嚴格依據 `docs/TASKS.md` 之 Milestone 與 Task 邊界推進。

### 📋 QMS / ISO 9001 品質管理要求
1. **可追溯性 (Traceability, ISO 9001 §8.5.2)**：所有程式碼變更與數據修改必須對應 `docs/TASKS.md` 中的 Task ID，並具備語意化 Commit 紀錄。
2. **交付驗收與證據化 (Verification Evidence, ISO 9001 §8.6)**：依[改動範圍](docs/TRANSCRIPTION_WORKFLOW.md#verification-scope)驗收。交付前須有當版 `npm test` 零錯誤證據，逐字稿共用[當輪測試紀錄](docs/RELEASE_ACCEPTANCE.md#local-checks)，不另跑第二次。
3. **不合格品控制與矯正 (CAR / CAPA, ISO 9001 §10.2)**：發現 Bug 或測試失敗時，深入分析根本原因（Root Cause）修復，嚴禁使用無掩蓋式 Dummy 補丁。

---

## 3. 讀取順序 (Required Reading Order)

所有 Agent 統一依 [AGENTS.md](AGENTS.md) 兩層架構進入：

1. `AGENTS.md`（超薄總入口：先 `git fetch origin`、確認權威與紅線）
2. `docs/TRANSCRIPTION_WORKFLOW.md`（單向轉稿與品管流程 SSOT，涵蓋 Stage 0～7 與自動化品質門檻）及 `docs/RELEASE_ACCEPTANCE.md`（發布專則與可攜 CLI；不依賴 profile skill 或 `~/scripts`）
3. `courses/<課程名>/COURSE_GUIDE.md`（若存在）與 `grounding.json`（課程專屬規則與底本對齊）
4. `START_HERE.md`（本檔案：GGF / QMS 治理定位與本機預覽環境說明）
5. 按需查閱：`docs/AGENT_GUIDELINES.md`、`docs/SPECIFICATION.md`、`docs/DATA_SCHEMA.md`、`docs/TASKS.md`

**按任務類型另讀**（非全部需讀）：

| 任務 | 另讀 |
|---|---|
| 逐字稿、逐字稿校字、導讀、發布 | `docs/TRANSCRIPTION_WORKFLOW.md`、`docs/RELEASE_ACCEPTANCE.md`、`docs/REFERENCE_EVIDENCE_PROTOCOL.md` |
| 研讀講記之原話對照與抽屜 | `docs/STUDY_GUIDE_CALIBRATION_SOP.md` |
| 藍圖提綱 ↔ 共學提綱 ↔ 法師開示 三層對照 | `docs/OUTLINE_DISCLOSURE_LINK_SPEC.md`（稽核器 `scripts/audit_outline_links.py`） |

---

## 4. 高階運作流程 (Intake Protocol)

```text
1. 依 AGENTS.md 必讀順序與 docs/TASKS.md -> 領取任務、固定授權與交付契約
2. 檢視規格、課程 grounding／guide、鎖定清冊 -> 確認最終驗收標準
3. 依版控標準介面與 provider／隱私授權執行，早查真瀏覽器與 Codex 能力
4. 實跑三線驗證與獨立 Codex 終審 -> 保存實際證據 (QMS §8.6)
5. 僅依授權 Commit／Push／PR -> exact-head CI、正常 merge、同 SHA Acceptance／Pages
6. 原始線上入口與原生下載實際驗收 -> 回報結果／限制；BLOCKED 留可接續 checkpoint
```
