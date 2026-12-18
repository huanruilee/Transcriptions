# 所有 Agent 的專案入口（SSOT 路由）

適用本儲存庫全部路徑。本檔為精簡總入口，完整細節與量化門檻一律以 [最新版逐字稿流程（`docs/TRANSCRIPTION_WORKFLOW.md`）](docs/TRANSCRIPTION_WORKFLOW.md) 為單一事實來源（SSOT），不在此重複複述。

先依[改動範圍](docs/TRANSCRIPTION_WORKFLOW.md#verification-scope)選路。定稿、送審與交接共用[同一輪測試證據](docs/RELEASE_ACCEPTANCE.md#local-checks)。課程專屬要求僅套用於相關任務。

## 開工必走順序
1. **先同步遠端**：詢問專案現況或啟動任何新計畫前，必須先執行 `git fetch origin` 確認 `origin/main` 最新狀態（不可僅憑本地舊分支或過時快取做判斷）。
2. **兩層指導必讀**：
   - 全域層：閱讀 [最新版逐字稿流程](docs/TRANSCRIPTION_WORKFLOW.md)（以 GitHub `main` 最新版為準）、[發布驗收專則（`docs/RELEASE_ACCEPTANCE.md`）](docs/RELEASE_ACCEPTANCE.md)、[一句話指令執行劇本（`docs/AGENT_COMMANDS.md`）](docs/AGENT_COMMANDS.md) 與 [START_HERE.md](START_HERE.md)。
   - 課程層：操作任一課程前，必須讀取 `courses/<課程名>/grounding.json`；若該目錄存在 `courses/<課程名>/COURSE_GUIDE.md`，在不牴觸全域紅線前提下優先遵守。
3. **保護工作區與分支紀律**：保留無關 dirty 檔；不得直接改 `main`；程式行為變更須先有能重現問題的測試；文件修改須檢查規範與連結。
4. **逐字稿接手／發布**：先依[階段門禁與接續契約](docs/RELEASE_ACCEPTANCE.md#stage-checkpoints) 讀取並核對上一個 checkpoint；先確認原件可供授權審查，再編修。送審前對 staged 版本執行與 CI 同一支閱讀預檢；不得把預覽、PR 綠燈或本機重建當作正式站驗收。
   - 角色、疑點帳與回合停損遵循[正式流程 §9.1](docs/TRANSCRIPTION_WORKFLOW.md#bounded-workflow)，不在卡片或 skill 裡複製另一份規範。

## 不可逾越的最高紅線
- **前置實體奠基（Step 0）**：未完成聯網檢索與 `grounding.json` 不得開工；所有專名校對須溯源查證，嚴禁憑空腦補。
- **低 Token 漏斗分工**：90% 無爭議句由本地規則定稿，僅抽取 `reviewRequired=true` 爭議小卡送高階模型仲裁（詳見 `docs/AGENT_HANDOFF_PLAYBOOK.md`）。
- **保真與誠實標記**：100% 保留 `rawText`（不覆寫原始軌）；「待閱校版」不得宣稱已人工確認，但仍須通過 `npm run audit:reading-quality -- courses/<課程名>` 與 `docs/TRANSCRIPTION_WORKFLOW.md` §8 量化門檻，嚴禁以未整編的 Raw ASR 充數。
- **隱私與授權**：禁止將使用者私密資料、音訊或未公開逐字稿轉交未獲授權的 provider。
- **發布不是開 PR 即完成**：先綁定實際範圍、candidate／strict 模式與授權引用（適用時引用流程 §6 常設 candidate 授權；不自動核定 confirmed）。依發布驗收專則完成獨立 Codex 終審、exact-head CI、正常 merge、同一 main SHA 驗收／Pages 與原始線上入口／原生下載驗證。缺能力留 checkpoint、回報 BLOCKED，不得降級為 PASS；AGY 並非唯一或必須的 gatekeeper。

## 地基施工路由
- 衍生物與「定稿後單句修正／結構整理」兩種模式見 [第一期影子範圍](docs/FOUNDATION_PHASE1.md)；正式內容編輯及發布仍依上述 SSOT。影子產物只在 CI／scratch 產生，不 auto-commit；PR1 保留全部現版副本。
