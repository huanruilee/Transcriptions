# Agent 一句話指令執行劇本（SSOT Playbook）

當使用者對任何 Agent 下達 **「Review 第 X 講」** 或 **「建立新逐字稿」** 指令時，一律依 [正式流程 v1.15](TRANSCRIPTION_WORKFLOW.md) 與 [發布驗收專則](RELEASE_ACCEPTANCE.md) 執行本頁劇本，**禁止臨場自創 Prompt 或跳過驗收門檻**。角色依可用能力、負載與獨立性分派，不依固定人名、機器或 AGY 身分取得核可權。

**預設交付終點為「實際上線驗收完成並附原始線上閱讀連結」**，不是開 PR 或交給另一 Agent。先訂實際 scope、candidate／strict 模式與授權引用（適用時引用正式流程 §6 常設 candidate 授權；confirmed 仍需使用者明確核定範圍）。完成三線證據 → repo portable gate 獨立 Codex（`gpt-6.1-sol`）終審 → exact-head 必要 CI → 解決合理 findings 並 `--merge` → 同一 main SHA 的 Completion Acceptance／Pages → 真瀏覽器 ORIGINAL URL、日期、公開 JSON、effective annotations、音訊與原生 TXT 全文／狀態／gap ranges 驗收。各步詳見發布驗收專則；不以 HTTP 200 或 auto-merge 啟用宣稱完成。

開工即做真瀏覽器及原生下載按鈕探針、獨立 Codex disclosure 定向檢查，不將它重複當成整套正式終審。缺能力須留下 checkpoint 與 BLOCKED；owner 在授權內持續推進直到新的明確 gate。Repo CLI 是可攜證據工具，不替代授權、實際 source audit、測試執行或 browser capture；不依賴 profile skill 或 `~/scripts`。

---

## 前置共通紀律
1. **同步最新基準並開隔離工作樹（Fail-Closed）**：
   ```bash
   git fetch origin
   # 若 git fetch 失敗，必須立刻回報 BLOCKED；嚴禁退回使用落後的本地舊 main 或重造輪子
   # 嚴禁直接修改 main 或共用的 dirty workspace
   git worktree add -b <feat/branch-name> <isolated-worktree-path> origin/main
   ```
2. **禁止修改鎖定講次**：開工前必查 [config/locked-sessions.json](../config/locked-sessions.json)（例如《釋量論》`session_01.json`、`四念住` `session_08.json` 嚴禁改動）。
3. **能力與獨立分工**：按負載與可用能力分配 content／evidence／reader 三線，各留不同證據。透過 Hermes 派工且需收回結果時，使用 `hermes peer run <peer> --idempotency-key <key>`，避免 `hermes peer dm` 被開啟中的 Bot Chat 攔截回訊；其他 Agent 可用自己的等效派工通道，但不得冒充獨立 reviewer。正式終審一律依發布驗收專則的 repo Codex gate。
4. **防 Compress 與 Context 衛生紀律**：
   - 執行 `npm test`、`npm run test:v2` 等長輸出指令時，保存完整 log、exit code 與來源版本於任務證據／環境允許的 scratch，只回傳摘要；不能用舊 log 冒充新測試。
   - 重度排查、跨檔比對或反覆除錯可用 Subagent 隔離執行；主對話收精煉結論及證據路徑。GX10 算力併發仍遵守正式流程限制。
   - 校對使用 `scripts/onepass_proofread.py`，**禁止自寫合句腳本取代標準流程**。閱讀器驗收必須使用真瀏覽器，文字／DOM 優先，必要時截圖；原生下載按鈕實際 capture 不可由模擬 TXT 或 HTTP 200 代替。
5. **故障與通知**：依發布驗收專則區分 infrastructure／content／monitor；DNS／TLS 同症狀僅一次安全重試，不盲目重跑。stale、duplicate final／progress 僅 audit；final 後只有真正新 blocker 再通知。通知工具不強制全域去重，操作者仍須核對。
6. **接續與送審**：依[階段門禁與接續契約](RELEASE_ACCEPTANCE.md#stage-checkpoints) 從最後已驗證的 checkpoint 開始，先驗原件能交付 reviewer，再動稿；送審前跑同 CI 的 staged 預檢。記住預覽、PR 與正式站是不同階段。

---

## 指令 A：Review ／ 翻修既有講次（例如「Review 第 2 講」）

1. **檢查現況與奠基**：
   - 讀取 `courses/<課程名>/grounding.json` 與 `courses/<課程名>/COURSE_GUIDE.md`（若存在）。
   - 先跑基準檢查：`node scripts/check_session.mjs --file courses/<課程名>/sessions/session_XX.json --strict`。
2. **執行標準化單趟校對 CLI（MiniMax 優先）**：
   ```bash
   python3 scripts/onepass_proofread.py \
     --course <課程名> \
     --session <XX> \
     --provider minimax \
     --apply \
     --allow-warnings
   ```
   - 腳本會自動套用版控雙層 Prompt（`prompts/onepass_proofread_v2.md`）、確定性防呆（`speaker` 枚舉、`<=35` 句拆段、簡轉正、`lastUpdated` 時分戳）、`study_group_preflight.mjs`、`contentOverview` 引文與 `sourceDigest` 同步，以及 `check_session.mjs --strict`。
   - 若 GX10 Router 上的 MiniMax 在冷卻期，`auto-cloud` 會自動備援至 `DeepSeek-V4.1-Flash` / `Gemini`。
3. **Stage 5 定向人工／高階覆核**：
   - 若 `--strict` 仍有違規（例如 `possibleNameLeaks > 0`），只針對標記句子進行去識別化（`學員1`、`學員2`……）。
   - 共學課程適用的必檢重點：開場保留「`禮敬法師`」（不誤改為 `如性法師`）、開場與結尾迴向歸屬 `主持`、經典偈頌與佛法專名正字（如 `伺意知`、`迴向`）。仍須以該課實音／grounding／guide 核對，不把這些範例硬套所有講者或獨講課程。
4. **全套驗收（全綠才准開 PR）**：
   ```bash
   node scripts/check_session.mjs --file courses/<課程名>/sessions/session_XX.json --strict
   npm run audit:reading-quality -- courses/<課程名>
   npm run summaries:audit   # 必須 complete: true, invalid: 0
   npm run test:v2
   npm test
   node --test tests/acceptance/goldenStandard.test.js
   npm run build:v2
   ```
   另依正式流程 §8 跑本課來源／ledger 稽核，實際執行並保存當次 log／exit code；不可用證據工具產出一份未執行測試的 PASS。
5. **獨立 Codex 終審、合併與實際上線驗收**：
   - 確認 `git -c core.quotePath=false status --short` 僅含目標檔案，僅 stage 本次目標，先固定 index／context 供提交前終審；此時不要先 commit。
   - 依發布驗收專則執行 repo portable Codex gate，保留與 candidate／strict 模式、exact index／context／test hashes 綁定的 terminal receipt，完整 diff 256000 bytes／context 64000 bytes 限制不得 waived。合理 findings 修正後更新受影響證據，不沿用過期 PASS。角色可交接，但 AGY 不是必要或唯一 gatekeeper。**`candidate`（待閱校版）的終審依專則 §5.1 延後至 postpublish 升級 gate**：此時 precommit 只需八標籤全綠、三線證據、公開揭露、`_meta` 宣告 digest 與 index 實檔 sha256 逐一相符（含 `transcript-publish-preflight` 預檢結果）與 PR body 的 `deferred-to-postpublish` 聲明及終審追蹤 issue 編號，不得因此省略任一揭露或驗收項。
   - `strict` 於提交前終審與 `--check` 成功才 commit／push，使用明列 base／head／body 的 `gh pr create` 開 PR。授權與固定版本 review／必要 CI 通過後正常 `--merge`，禁止 squash／force-push。`npm run pr:ship -- <PR_NUM>` 可輔助 auto-merge／監控，**不是發布驗收或完成證明**。必須另核對同一 main SHA 的 Completion Acceptance／Pages 及真瀏覽器原始入口／原生下載證據。
   - 最終回報須附：**原始線上直接閱讀連結（`https://huanruilee.github.io/Transcriptions/?course=<courseId>#session-<XX>`）、PR URL／head 與 main SHA、授權／模式與三線證據、Codex receipt（`candidate` 走專則 §5.1 時明列 `deferred-to-postpublish` 及升級期限）、`check_session --strict` 與 `summaries:audit` 結果、開場前 3 句與結尾後 3 句摘錄、線上日期／JSON／annotations／音訊與原生 TXT 全文／狀態／gap ranges 結果及剩餘限制**。缺任一必要證據不得稱完成；不以可選 bookkeeping 補齊名義上的 PASS。

---

## 指令 B：建立全新講次／新課程逐字稿（例如「建立第 50 講」或「開新課程」）

1. **Step 0 實體奠基與簡短計畫**：確認課程 `grounding.json`、`COURSE_GUIDE.md`、音檔與官方底本（若有）；新課直接用精簡清單對齊分工，**禁止撰寫 40KB 超長計畫檔或重複造輪子**。
2. **Step 1 GX10 本地 Whisper 轉寫（統一共用 CLI）**：下載音訊至 GX10 `/home/henry/.gx10/projects/<slug>/audio/`（嚴禁提交至 GitHub），並依音檔政策佈署 `/var/www/remote-audio/<slug>/`；統一呼叫通用管線（禁止每開一課重寫專用 ASR 腳本）：
   ```bash
   python3 scripts/course_asr_pipeline.py \
     --course <課程名> \
     --audio-dir /home/henry/.gx10/projects/<slug>/audio \
     --sha-file /home/henry/.gx10/projects/<slug>/notes/audio-sha256.txt \
     --write-sha \
     --initial-prompt "<課程與講師專名提示>"
   ```
3. **Step 2 執行標準單趟校對 CLI**：同指令 A 第 2～3 步（`python3 scripts/onepass_proofread.py --course <課程名> --session <XX> --provider minimax --apply`），完成合句、去冗詞、分段、標點與 `--strict` 清零。
4. **Step 3～4 產出講記與註冊清單**：
   - 補齊 `discussionQuestions`（3～7 題，`？` 結尾）、`teacherSummary`、`contentOverview`（自動重算 `sourceDigest`）。
   - 若課程含研讀講記，產出 `publications/lecture_XX_study_guide.md` 並執行 `python3 scripts/render_study_guide_html.py` 產生 `.html` 與 `.txt`。
   - 同步更新 `course.json`、`toc.json`、`courses/catalog.json`、執行 `node scripts/course_correction_dates.mjs` 更新日期總表，並更新相關講次總數單元測試斷言。
5. **Step 5 驗收、獨立 Codex 終審與實際上線**：
   - 跑完指令 A 第 4 步全套驗證＋`npm run build:v2`，再完整執行 A 第 5 步與發布驗收專則；新課程也不得跳過 mode-bound review、same-SHA 部署與原始線上入口／原生 TXT 驗收。
   - 回報實際結果及直接閱讀連結。candidate 上線不代表 confirmed；不得為了「完成」自動把人工聽核旗標設為 true。
