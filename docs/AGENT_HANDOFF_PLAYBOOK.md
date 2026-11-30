# Agent 交接與全流程執行手冊（GitHub Handoff Playbook）

本文件為本儲存庫（`huanruilee/Transcriptions`）**任何新進 Agent 讀取 GitHub 即可接手** 的實戰交接手冊。權威依 [正式流程 v1.15](TRANSCRIPTION_WORKFLOW.md)；發布、repo portable CLI 與證據契約依 [發布驗收專則](RELEASE_ACCEPTANCE.md)。以實際來源版本核對工具能力，不假定草稿已合入 `main`，不依賴過期對話、profile skill 或 `~/scripts`。

開工契約先固定實際 scope、candidate／strict、授權引用（適用時引用流程 §6 standing authorization；confirmed 仍只限使用者明確確認範圍）與停點。早做真瀏覽器／原生下載按鈕及獨立 Codex disclosure 定向檢查；分別留下 content／evidence／reader 三線證據，不能互相代替。正式終審只按專則安排一次固定版本的獨立 Codex（`gpt-6.1-sol`）repo gate，綁定 mode、exact index／context／test hashes 與 terminal receipt，完整 diff 256000 bytes／context 64000 bytes 不得 waived；修正後不得沿用失效證據。依能力、負載與獨立性派工，不以 AGY 或固定人名作唯一 gatekeeper。缺能力為 BLOCKED 並留 checkpoint；工具不能代替授權、實際 source audit／測試／browser capture 或全域通知與人工證據核對。

---

## 一、開工必查（5 條鐵則）

1. **獨立 Worktree 隔離開發**：嚴禁直接在 `main` 修改或混用別人未提交的 dirty 檔（例如 `correction-dates.html`、`player_*.json`）。一律從最新 `origin/main` 建立獨立 worktree：
   ```sh
   git fetch origin main
   git worktree add .worktrees/<task-slug> -b feat/<task-slug> origin/main
   ln -s "$(pwd)/node_modules" ".worktrees/<task-slug>/node_modules"
   ```
2. **Pre-flight 鎖定講次檢查（必查）**：執行任何批次改稿前，先檢查 [locked-sessions.json](../config/locked-sessions.json)。目前已鎖定不可修改之講次：
   - `courses/2025釋量論第二品大組共學/sessions/session_01.json`（`tests/unit/studyGroupSession01RemoteReviewBundle.test.js`）
   - `courses/四念住/sessions/session_08.json`（`tests/unit/session08Promotion.test.js`）
   - 任何新寫腳本皆須匯入 `isLockedSession()`（位於 [transcriptGuards.mjs](../scripts/lib/transcriptGuards.mjs)）自動跳過。
3. **Step 0 實體與典據奠基（Grounding Probe）**：開校任何課程前，強制先以聯網搜尋確認「講者、道場/佛學院、年代、核心依止論典、常見同音誤植表」，寫入該課程目錄之 `grounding.json`（參考 [四念住/grounding.json](../courses/四念住/grounding.json)）。
4. **低 Token 漏斗架構（最小差異輸出 `fixes + breaks`）**：
   - **禁止**將整篇逐字稿送給高階雲端模型重寫或整段吐回。
   - **標準做法**：以共用模組 [eneuralClient.mjs](../scripts/lib/eneuralClient.mjs) 透過 **Node IPv4 SSE 串流** 直連 `eNeural / glm53-flash`（`family: 4`、`stream: true`、`reasoning_effort: 'none'`、`response_format: { type: 'json_object' }`），避開 `hermes chat` CLI 的 `state.db` 鎖定與 IPv6 卡頓。
   - GX10 批次依正式流程 §8 採 **15～20 句／批、`max_workers <= 2`**（取代舊 60～80 句敘述），要求模型**僅回傳需要修改的句子 `fixes` 與段落/小標起點 `breaks`**，確保不漏句、不改動 `id / start / end / rawText`。
   - 批次回應快取於環境允許的 scratch／任務證據目錄，支援斷點續跑；先跑 **1 講試點 → 抽查修正腳本 → 依授權範圍分波推展**，不得自行擴大全課。
   - **語音時間密度異常預檢（防片頭／合唱漏辨）**：改版前必跑 `findLowDensitySegments()`（位於 [transcriptGuards.mjs](../scripts/lib/transcriptGuards.mjs)）；凡單句時長 `> 20 秒` 且字速 `< 1.0 字/秒`（常見於《開經偈》合唱遭 ASR 壓縮且官方底本未收錄儀軌），必須切音訊送 GX10 Whisper 重聽還原，不得僅依文字底本跳過。
5. **待閱校狀態誠實標示**：
   - 未經人工逐句聽核時，課程 `publicationState` 維持 `"candidate-review-required"`，不得填入 `humanListened: true`。
   - **重要 UX 準則**：整講待閱校由頂部 `publicationState` 呈現即可，**切勿將全講 100% 句子都標成 `reviewNeeded: true`**（會導致閱讀頁每句後方出現橘色 `🔍 待核定` 膠囊干擾閱讀）；`reviewNeeded: true` 僅保留給低信心存疑句。

---

## 二、共用基礎建設清單

| 元件 | 路徑 | 職責 |
| :--- | :--- | :--- |
| 鎖定講次清冊 | [config/locked-sessions.json](../config/locked-sessions.json) | 集中宣告 SHA-256 合約鎖定講次，供批次腳本預檢跳過 |
| eNeural 串流客戶端 | [scripts/lib/eneuralClient.mjs](../scripts/lib/eneuralClient.mjs) | IPv4 SSE 串流呼叫 `glm53-flash`、重試、`extractJsonObject`、快取與並發池 |
| 逐字稿安全護欄 | [scripts/lib/transcriptGuards.mjs](../scripts/lib/transcriptGuards.mjs) | `isLockedSession`、`maskUrls`/`unmaskUrls`、`assertRawTextPreserved`、`syncContentOverview` |
| 紅黃燈品質稽核與雷達裁決 | [audit_reading_quality.mjs](../scripts/audit_reading_quality.mjs) & [radarAdjudicator.mjs](../scripts/lib/radarAdjudicator.mjs) | 紅燈（R1–R4）自動阻擋合併；黃燈（Y1–Y4）輸出精簡小卡交由 `glm53-flash` 低價模型批量裁決並同步 `sourceDigest` |
| 導讀摘要與 Digest | [scripts/content_overview_pipeline.mjs](../scripts/content_overview_pipeline.mjs) | 任何句子增刪改後重新對齊四個 `evidence[]` 與重算 `sourceDigest` |
| 大組共學工作流範本 | [docs/STUDY_GROUP_WORKFLOW_V3.md](STUDY_GROUP_WORKFLOW_V3.md) & [upgrade_study_group_course.mjs](../scripts/upgrade_study_group_course.mjs) | 共學問答型（討論題收斂 3–7 題、`【法師】`/`【學員】`、講記 `.md`/`.html` 原話抽屜） |
| 單人講經工作流範本 | [upgrade_sinianzhu_course.mjs](../scripts/upgrade_sinianzhu_course.mjs) | 單人講經型（`fixes + breaks` 最小差異校字、150–350 字自然段重組與編號小標） |

---

## 三、歷史全系統 6 課程快照（非即時現況或改稿授權）

以下保留為歷史路線圖；接手必以最新 `origin/main`、課程 guide／grounding、鎖定清冊與任務契約重查，不將舊講次數、`published` 或建議動作當成現行驗收證據。

| 課程 ID | 講次數 | 目前狀態 | 下一步建議動作 |
| :--- | :---: | :--- | :--- |
| `shi-liang-lun-study-group-2025`（2025 釋量論大組共學） | 47 | 已於 `main` 完成 Workflow v3 升級上線 | 維持現況；若有局部勘誤直接改單講並重跑 `render_study_guide_html.py` |
| `si-nian-zhu`（四念住） | 8 | 第 1–7 講已完成奠基校字、自然段重組與 `sourceDigest` 同步上線（第 8 講鎖定） | 後續可做視覺精修：將非疑義句的 `reviewNeeded: true` 降為只標存疑句，並視需要生成講記 |
| `san-zhu-yao-dao`（三主要道） | 21 | `published`；0 發語詞殘留，但 21 講合計僅 27 個小標 | **第一優先（輕量）**：每講僅需補齊 6–10 個編號義理小標並重算 `sourceDigest` |
| `shi-liang-lun-er`（釋量論第二品） | 32 | 段落結構穩定（平均 194 字/段），僅 8 講共 10 段殘留零星發語詞 | **第一優先（輕量）**：清除 10 段發語詞並同步 `sourceDigest` |
| `pusa-jiu-shi-zhe-yang-cheng-fo`（菩薩就是這樣成佛） | 26 | 段落密度佳（平均 178 字/段、362 小標），15 講共 26 段含零星發語詞 | **第二優先（中量）**：確認 `grounding.json`、清除 26 段發語詞與對照底本名相 |
| `ru-zhong-lun`（入中論善顯密意疏） | 219（含 220 檔） | 段落偏碎（平均 57 字/段），176 講（1,741 段）仍含發語詞 | **第三優先（大體量分波）**：套用 `eneuralClient` + `fixes + breaks` 以每波 25–30 講分波整併自然段與清零發語詞 |

---

## 四、上線驗收標準 SOP（Commit → PR → GitHub Pages → 實頁抽查）

1. **本地四道驗證全綠（缺一不可）**：
   ```sh
   npm run summaries:audit   # 必須 complete: true, invalid: 0
   npm run test:v2
   npm test
   npm run build:v2
   ```
   另跑正式流程 §8 的 `check:session`／`--strict`、`audit:reading-quality`、golden acceptance 及課程所需來源稽核；以上四道不縮減正式門檻。
2. **固定證據、獨立終審與 PR 合併**：只 `git add` 本次明確變更檔；依發布專則完成 mode-bound exact-hash Codex 終審，修正合理 findings，確認授權及 PR exact-head 必要 CI 成功後使用 Merge commit 合併（禁止 squash/rebase／force-push）：
   ```sh
   gh pr checks <PR> --watch
   gh pr merge <PR> --merge
   ```
3. **追蹤 `main` 部署（避開 `skipped` 假警報）**：
   - PR 合併後，GitHub Actions 會先為舊 commit 產生一筆 `skipped` 的 `deploy.yml`，屬正常現象。
   - 以明確 merge SHA 查出對應 `Completion Acceptance`（Run A）及 `Deploy to GitHub Pages`（Run B）並追蹤至 success；查詢不足須擴大／分頁，不以最近三筆未找到就判定成功或失敗。兩者必須同一 main SHA；auto-merge 啟用不是完成。
4. **原始線上實頁與原生下載驗收**：真瀏覽器以文字／DOM 優先開啟原始 ORIGINAL URL `https://huanruilee.github.io/Transcriptions/?course=<courseId>#session-<sid>`，核對日期、段落小標、無 `\ufffd` 破字、0 JS 執行期錯誤、公開 JSON、effective annotations 與末句音訊。按原生 TXT 下載按鈕保存實際檔案，核對全文／狀態／gap ranges；不可改造 URL、模擬下載或只驗 HTTP 200。完整證據依發布專則，不能把 PR／AGY 接手視為交付。
5. **故障、通知與接續**：區分 infrastructure／content／monitor；DNS／TLS 同症狀僅一次安全重試，仍失敗留命令、症狀、缺口、下一步與 BLOCKED，不盲目重跑 pipeline／review。交接附契約、三線證據、mode-bound receipt、exact head／main SHA 與原始 URL／下載路徑。stale／duplicate final／progress 僅 audit，final 後真正新 blocker 才通知；owner 在原授權內繼續直到新的明確 gate，不以通知或交接替代履責。
