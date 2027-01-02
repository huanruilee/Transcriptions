# 逐字稿發布驗收專則（所有 Agent 共用）

Task: T-20261201-AGENT-RELEASE。2026-12-06。本文是 [正式流程](TRANSCRIPTION_WORKFLOW.md) §2／§6／§8／§9 的操作專則，不另立衝突權威。適用所有 Agent、課程與既有講次翻修；不得依賴特定 profile、GX10 本機 skill 或某位 Agent 的口頭交接。

## 0. 完成的定義與授權

**完成 = 固定成果與獨立審核 + PR exact-head 必要 CI + 正常 merge + 同一 main SHA 的 Acceptance／Pages + 原公開入口與實際下載驗收。** 產生 JSON、測試全綠、開 PR、啟用 auto-merge、HTTP 200 任一項都不是完整交付。

- 開工記錄任務、課程／講次、worktree／branch、來源 revision、允許改動的精確檔案、來源／provider 許可、交付 URL、candidate／strict 與真實授權參照。
- candidate 適用正式流程 §6 的常設待閱校發布許可時，可引用該條及本次任務，不反覆索取相同授權；不得把它擴成已確認版、其他 provider 許可或未知資料的上雲授權。
- confirmed 僅依使用者實際核定的版本與範圍。閱讀確認不等於全講人工逐句聽核，不要求為了過關虛填 `humanListened=true`。
- 原音優先；保留 rawText、來源、句 ID、時間及修訂 before／after／理由。其他場講記只能作旁證；不猜補缺文、不反轉否定、不以模型票數代替人工確認。
- 新課程仍須完成 Step 0、課程體裁分流、標準校訂、摘要與 catalog／toc 註冊。不得因採用本文就跳過原有閱讀品質量化門檻、locked sessions 或課程專屬規則。
- 一個 worktree 一個 writer；owner 可委派但持有責任，直到完成或碰到新的明確授權／能力／人工 gate。不得以「已交給另一 Agent」結案。

## 1. 六項必走控制

1. **先定案**：模式、範圍、授權、產物與驗收記入契約；必要測試或 CI 修復檔須逐檔列入，不藉目錄前綴擴張。
2. **早驗讀者**：第一份候選就起隔離預覽，真正開原 course＋session 入口、點可見的下載按鈕。讓獨立 Codex 早看狀態／揭露／下載契約，避免最後才發現 metadata 沒渲染；這不產生或重用正式終審 receipt。
3. **三線驗收**：content 看原意／法義／否定／名相；evidence 看來源／rawText／時間／ledger／缺文；reader 看實際入口／校注／日期／下載。三線各留 revision、執行者、範圍、真實 evidence 與限制；不能三人都只讀同一份摘要。獨立 reviewer 與 writer 不共用可被覆寫的成果區。
4. **固定送審包**：完整 staged diff、HEAD、index tree、diff SHA256、context SHA256、當次真實測試及公開揭露必須一致。更改任一內容／index／context／模式，舊 PASS 不得沿用。
5. **失敗分類**：內容／來源／讀者缺陷先補 regression 再修；依賴、DNS／TLS、服務與監控錯誤先找權威狀態。相同症狀最多一次相同安全重試，再失敗就診斷替代路徑，不盲跑、不停 TLS、不亂改全機 DNS，不外傳憑證。監控程序退出不代表遠端 CI 失敗。
6. **收斂通知**：stale revision、重複事件、重複完成與 routine progress 保存 audit，不重複通知；新 blocker、必要人工決策與一次最終結果才通知。結案後真的新回歸仍須回報，不得被去重吞掉。

<a id="stage-checkpoints"></a>

### 1.1 階段門禁與接續契約

- **開工（改正文之前）**：列出 reviewer 需要直接看的原始 ASR／音訊／底本，記錄檔案大小、來源 revision/digest、允許存取的角色與 provider、唯讀存取方式。以實際可用的審查通道量必要原件與預計 diff／context；能產生 staged 快照時以正式命令重測。若只能提交摘要或 checksum、而 reviewer 需要原件，記為 `BLOCKED_SOURCE_ACCESS`；確定超出現行審查容量則停在送審前，記錄實測與不可刪的證據，不截斷、拆成互不相認的綠燈或重送原包。可先做不依賴終審通道的唯讀準備，不開發布 PR。**惟該講為 `candidate` 且依 §5.1 走 postpublish 升級 gate 者，容量超限不構成停工理由**：可開 candidate 上線 PR，但須在 PR body 與終審追蹤 issue 記錄實測超限值與預計分批路徑；容量上限本身不變，不得截斷、不得拆成互不相認的綠燈來假裝合格。本機成功重建、reviewer 核對原件、人工聽核須分別記錄。分工與停損依[正式流程](TRANSCRIPTION_WORKFLOW.md#bounded-workflow)。
  ```sh
  python3 scripts/transcription-codex-review.py --repo . --measure-capacity --context "$PLANNED_CONTEXT"
  ```

  以可取得的完整預計 context 檔案量測 UTF-8 bytes。尚未備齊 context 時可省略參數，輸出會把該值列為 `null`。空 staged diff 代表尚無可量的差異。此指令只量目前 staged diff 與指定檔案，開工仍須核對原件的授權及可達性，正式 pack 前用完整快照與 context 重新量測。`BLOCKED_CAPACITY` 代表差異超限、包含二進位 patch 或指定的 context 超限。

- **容量超限時的單次決策**：owner 給最小正式路徑一次 60–90 分鐘的 go/no-go 上限；驗證固定快照的原件、授權通道、跨批依賴，以及同 tree／mode 的正式 `--check`。以合成資料作測試，必驗缺件、跨批矛盾和快照改動會拒絕。若仍無 repo 接受的路徑，或必須先變更驗收規則，記 `BLOCKED`、交最小可重現證據給 owner 決定；在門禁正式採用前，不得以草稿、合成結果或分片預檢取代正式 Codex 憑證。本段不啟用新的分片通道或改變目前的容量限制。**`candidate` 依 §5.1 延後終審者，同一次 go/no-go 決策隨升級 gate 執行**：正式 `--check` 仍必須做，只是時點移到上線後的升級 gate；不得因此省略 `check`、降低證據要求或提高容量上限。
- **`precommit`**：同一 staged tree 的來源／測試、三線驗收、真瀏覽器預覽和原生下載；`strict` 另需 mode-bound 終審 receipt。`candidate` 的終審 receipt 依 [§5.1](#candidate-review-timing) 延後至 postpublish 升級 gate，但須同時具備公開揭露（待聽核句數與比例、每個未驗證時間窗、無人工聽核）與 PR body 的終審狀態聲明。沒有正式部署證據是此階段的正常狀態，俱全才可提交。不用未部署阻擋這一關，也不得把預覽標為 `deployed`。
- **`pr`**：exact PR head 的必要 CI、獨立工程 review、未解 findings 與 merge 授權；可驗 PR 產物，不可據此聲稱公開入口已更新。
- **`postdeploy`**：回讀 merge 結果與同一 main SHA 的驗收及 Pages，驗原公開入口、正文版本與實際原生下載；沒有公開站證據就不是發布完成。
- **交接**：留 `phase`、owner／下一手角色、任務／講次／模式／授權、base 與目前 HEAD/index tree 或 PR/main SHA、已過門禁及證據位置、未過門禁／缺件、持續執行中的 run、保護的 dirty 檔、下一條可執行 `next_action`。接手先核對實際版本，從未過門禁繼續；revision 改變才重跑受影響的證據，不重做已固定且仍適用的 ASR。這是操作契約；目前不宣稱 release packet 會自動驗真各階段。

## 2. 可攜工具與環境

從 repo 根目錄執行；只需 Python 3.11+、Git。完整專案驗收另需 package.json 指定的 Node、`npm ci`、ffmpeg／ffprobe、Playwright Chromium 與該課合法音訊／來源權限。全套 `npm test` 包含分批驗證測試，先用 `git --attr-source=HEAD rev-parse --show-toplevel` 確認 Git 支援此選項。macOS 若預設 Git 太舊，可用 `"$(xcrun --find git)" --attr-source=HEAD rev-parse --show-toplevel` 檢查 Xcode 的版本，再於任務環境讓支援的 Git 優先。真正終審另需已合法登入、支援所用參數的 `codex` CLI 及 `gpt-6.1-sol` 存取權。

```sh
python3 scripts/transcription-release-workflow.py --help
python3 scripts/transcription-codex-review.py --help
node --test tests/unit/transcriptionReleaseTools.test.js
```

這些腳本不安裝依賴、不替你跑 ASR／測試／瀏覽器、不發布、不驗真授權、不認證人工旗標。沒有 Codex／音訊／瀏覽器／GitHub 權限時，回報 BLOCKED 與可恢復 checkpoint；不得用另一模型或合成輸出冒充。

設置任務環境變數（值須取自實際任務）：

```sh
REPO="$(git rev-parse --show-toplevel)"
# EVIDENCE 必須為 repo 外、環境允許的持久任務目錄；不提交 secrets、音訊或私有 log。
# COURSE 為 courses/<實際課程資料夾>；SESSION 為 sessions/<實際講次檔>.json。
python3 scripts/transcription-release-workflow.py plan \
  --repo "$REPO" --course "$COURSE" --session "$SESSION" \
  --mode candidate --authorization-ref "$ACTUAL_AUTHORIZATION_REF" \
  --out "$EVIDENCE/contract.json"
# 若需必要衍生檔，逐個加 --allow-path 精確 repo 相對檔名。
```

預設只允許選定 session 與精確的同課 `course.json`；其他同課講次、grounding、校注、toc、catalog 或測試檔也須逐檔列入 `--allow-path`，不以整個課程目錄放行。`--allow-path` 目前要求檔案已存在 index，目的是拒絕萬用字元、目錄與 symlink；新測試檔可先明確 stage 再更新契約，不代表先取得任意改檔授權。`authorization_verified=false` 是誠實限制；契約 checksum 不是簽章，不能替代 owner 核對真實授權。

portable helper 支援現行 course.json／sessions JSON 的候選公開欄位、`qualityReview.readerNotice`、`contentOverview.sourceDigest`、`reviewNeeded` 與 `_meta.speakerMarking.untranscribedGaps`。其他既有 Schema 不得強行改成這個格式；明列不支援原因，採固定版本的等價 manifest／人工步驟並驗證渲染，不能宣稱工具已自動覆蓋。strict 準備會阻擋未解項與候選狀態；最終確認來源與範圍仍由正式終審和 owner 核驗。

<a id="local-checks"></a>
## 3. 真正測試與送審包

固定修改範圍後，檢查 staged 清單，排除無關 dirty、音檔、dist、node_modules。衍生 `correction-dates.html` 只在該課新增／變更講次而頁面必須重生時納入 staged 清單，且必須是正式產生器 `scripts/course_correction_dates.mjs` 的輸出（不得手改）；其他情況一律排除。從 exact index tree 建立隔離測試 checkout，按同一 lockfile 安裝依賴，確認所測 tracked files 與該 tree 相同；不要在仍有 unstaged 內容的工作區測試卻把 index 說成受測版本。

**一般單講送審**可用[本機執行器](../scripts/transcription-checks.py)一次收集下列八項及 staged 預檢。在獨占的乾淨隔離工作樹，完成 §2 契約和 `npm ci` 後執行。先核實比較基準，`ROUND` 指向私有任務目錄下尚未存在的目錄。

```sh
ROUND="$EVIDENCE/round-01"
python3 scripts/transcription-checks.py --contract "$EVIDENCE/contract.json" \
  --base "$COMPARISON_BASE_SHA" --out-dir "$ROUND"
```

- 先檢查範圍、staged 預檢、strict、閱讀品質、導讀與人工審查包，再做 golden、全套測試、結構化 Vitest 和 build。build 使用 index 的臨時副本，避免 Vite 的日期產生器污染送審工作樹，結束後不保留 dist。每項獨立保存 argv、exit code 與完整 log，失敗即停。只有全數成功才產生 `$ROUND/tests.json`。預檢紀錄在 `$ROUND/checkpoint.json` 內，與八標籤分開。手動收集與此工具擇一，勿照下表再跑一遍。
- **接續同一輪**時先確認原工作樹、依賴、執行環境及來源未變，排除原故障後在相同指令末尾加 `--resume`。程式核對 HEAD、index tree、完整 diff、base、契約、指令、工具版本、部分環境選項與完成項目的 log 雜湊。失敗的項目重跑並另存 log，已通過的項目不重跑。拒絕未 stage 的變更與未追蹤檔。發現不符、換機、重裝依賴或輸入改變時用新目錄，不複製舊 PASS。
- 此命令只在受信的本機環境執行專案測試，需支援 POSIX 檔案鎖。無法認證操作者、外部原件或忽略檔。不得從他人提供的目錄直接續跑。不同 context、review mode、來源或封包需依專則重綁，不重用終審收據。FORMAL 分批仍用下方專用 argv 和驗證，不能套用本捷徑。獨立 review、課程稽核、實際瀏覽器與部署仍分開驗收。

一般單講的 reading-quality 以 exact base commit 與 staged tree 各跑完整 course audit，兩份資料均使用 staged tree 的同一份 auditor 與門檻。直接執行 `npm run audit:reading-quality -- "$COURSE"` 仍忠實回報全課 PASS／FAIL；不得修改其原始 verdict。發布判定為：(a) base 至 staged diff 觸及的 session 必須 PASS；(b) base PASS 的 session 不得變 FAIL 或消失；(c) base 已 FAIL 且未觸及的 session 列為 `legacyDebt`，不阻擋本次發布。新增 FAIL、缺失報告、執行錯誤及 source_text FAIL 仍阻擋。新課首講若 Git base inventory 證明無 session，可保留並僅豁免 baseline 的 `NO_SESSIONS_FOUND`（含僅有 Step 0 metadata 的課程）；仍執行 baseline audit、保留 inventory 與原始錯誤，staged 的新講必須 PASS，source_text 檢查不豁免。揭露與 rawText 等既有紅線不變。

當輪 reading-quality log 必須保留 base SHA、index tree、觸及清單、blocking、legacyDebt，以及 base／staged 完整原始報告（含每講 violations、warnings、radar cards）、真正 exit code 與輸出雜湊；不得把 legacy FAIL 改寫成 session PASS。PR body 說明歷史舊債範圍及本次目標講結果。FORMAL 分批的原 argv／完整全課 PASS 驗證保持不變，不能將本 baseline wrapper 冒充 FORMAL 報告；需要 FORMAL 的升級仍須符合該段要求。

八個必要 manifest 標籤及實際命令：
- `reading-quality`：`python3 scripts/transcription-checks.py --reading-quality-course "$COURSE" --base "$COMPARISON_BASE_SHA"`（一般單講 baseline／no-regression；FORMAL 分批仍依下方專用完整課程報告）
- `strict`：`node scripts/check_session.mjs --file "$COURSE/$SESSION" --strict`
- `summaries`：`npm run summaries:audit`
- `npm-test`：`npm test`
- `v2`：`npm run test:v2`（純文字）或下方的結構化證據命令
- `golden`：`node --test tests/acceptance/goldenStandard.test.js`
- `build`：`npm run build:v2`
- `human-review-package`：`python3 scripts/build_human_review_package.py --check`

另跑課程必要來源／音訊／ledger 稽核。manifest `strict` 是 schema／資料驗證，不是 Codex strict 終審或已人工聽核。

手動收集時另跑與 CI 相同的變更講次預檢（不取代既有八個 manifest 標籤）：

```sh
node scripts/transcript-publish-preflight.mjs --base "$COMPARISON_BASE_SHA" --head INDEX --strict-sessions
```

`COMPARISON_BASE_SHA` 必須取自已同步並確認的比較基準；預檢只讀該 commit 與 index，未 stage 內容不算。PR CI 比對事件指定的 base 與受測 merge checkout；main CI 比對 push 前後 SHA，取不到真正基準即失敗。預檢涵蓋被改動的標準 session JSON、具 `lecture_<講次>` 檔名的發布物及 `course.json` 中逐講 metadata／課程發布欄位，輸出 `blocking`、`legacy`、`warnings`。加上 `--strict-sessions` 時，直接從兩份 Git 快照檢查新增或修改的標準 session JSON，包括既有 strict 品質條件與 `lastUpdated` 格式及基準日期比對；strict 品質項目沿用同一 baseline／no-regression 語義：基準同講已存在同一違規且頭端未惡化（比率同時比較次數與分母，`maxParaOver35` 須同一段落且句 ID 連續、句數未增），列為 legacy 不阻擋；新出現、惡化或基準原本 PASS 者一律阻擋。聚合計數器（`emptyParas`／`missingParaIds` 等）僅比較總數不增，同講內互換不逐句追蹤。rawText 完整性與 `lastUpdated` 仍無 legacy 例外。PR CI 啟用同一參數；發布物與 metadata 單獨變更仍走讀者呈現檢查。Ledger 與全庫導讀稽核各有獨立步驟。新出現或惡化的 >350 字段落（含標點、不計空白）與明顯發語詞阻擋；基準同位置未惡化的問題列為既有缺陷。固定七、八句模式是人工語意複核警訊，不是自動去詞或切段指令。150 字下限等自然段判斷仍由內容線依標準流程查核。未涵蓋的路徑或非標準 schema 仍須按交付範圍補驗。

閱讀器啟用已核可重整版時，以與閱讀器相同的版本驗證與投影核對有效正文；新增無效投影也會阻擋。縮短既有超長段可保留 `legacy`，前提是超長部分只含舊段內連續的句 ID，且字數未增加；不是借用另一段的舊債。
沒有句 ID 的舊長段，只在段落識別與逐句正文完全相同時保留 `legacy`。有穩定句 ID 的舊發語詞按同一句中的詞與次數比對；修正同句其他字詞不會把未增加的發語詞誤算成新缺陷。

手動收集也將 manifest 放在當輪 `$ROUND/tests.json`。`tests.json` 格式如下（此為格式，不是真測試結果；必須用實際命令、exit code、完整非空 log 與真實 Git 值填寫，八個標籤各一筆）：

```json
{
  "head": "<被測的原HEAD完整SHA>",
  "tree": "<git write-tree的完整SHA>",
  "diff_sha256": "<完整staged binary diff的SHA256>",
  "tests": [{"name": "reading-quality", "command": ["python3", "scripts/transcription-checks.py", "--reading-quality-course", "<實際課程>", "--base", "<實際完整base SHA>"], "exit_code": 0, "log": "<實際完整log的路徑>"}]
}
```

可用 repo gate module 的 `state(Path(repo))` 取得完全一致的 head／tree／diff_sha256；它計算的是 `git diff --cached --binary --no-ext-diff --no-textconv --full-index` 的完整 bytes。不得用 pretty JSON、截斷輸出或另一組 Git diff 參數替代。測試 log 不得自行生成 PASS 字樣；這個準備器只檢查輸入，不認證 log 的執行來源。

Vitest 若有瀏覽器診斷印出一般 `Error:`，可在受測的 exact checkout 根目錄選用結構化 `v2` 證據：

```sh
python3 scripts/transcription-vitest-evidence.py > "$EVIDENCE/v2.json"
```

manifest 的 `command` 必須是 `["python3", "scripts/transcription-vitest-evidence.py"]`，記錄實際外層 exit code，`log` 指向未改寫的 `v2.json`；不要把 wrapper 的 stderr 併入 JSON。此命令只跑一次未篩選的 `npm run test:v2`，同時啟用預設及 JSON reporters；同一封套保留完整 stdout/stderr、原始 JSON report 及內層 npm exit code。正式檢查同時核對兩個 reporters 的檔案和測試數、逐項狀態、未處理錯誤及兩層 exit code；skip、todo、失敗、缺件、矛盾或超限都不接受。送審請求只帶核驗總數、位元組數及 SHA-256；原始診斷與 report 留在原本綁定 exact snapshot 的封套。原有純文字模式的檢查不變。

```sh
python3 scripts/transcription-release-workflow.py pack \
  --repo "$REPO" --contract "$EVIDENCE/contract.json" \
  --tests "$ROUND/tests.json" --source-context "$EVIDENCE/source-evidence.md" \
  --out-dir "$EVIDENCE/attempt-01"
python3 scripts/transcription-release-workflow.py check-packet \
  --packet "$EVIDENCE/attempt-01/packet.json"
```

每輪用新 attempt 目錄。context 從 index 真實 course／session 建立，包含 publicationState、讀者提醒、待核、完整缺文範圍與測試 log hash。`prepared_not_reviewed` 不等於 Codex PASS。必要原音／來源／引用的可追溯核驗放入 source-evidence；未供應或未核驗就誠實揭露，不能刪去唯一證據來湊大小。

**正式單包完整 diff 上限 256000 bytes、context 上限 64000 bytes**；正式送審超限就有意義地拆分審核範圍，不截斷 diff 或必要來源，不提高上限。只有明示為摘要的 test log 節錄可縮短，完整 log hash 與原檔須保留。

**完整課程 metadata 分離證據**：單包 `pack --split-context` 可將完整 indexed
`course_sources` 序列化為獨立 `course-context-000001.json.part` 等證據；每片至多
64000 bytes，依 UTF-8 字元邊界切分，不刪除任何欄位或揭露。`context.md` 仍至多
64000 bytes，保留本講完整 readerNotice、待核、來源原文及測試綁定，並列出完整
metadata 的大小／SHA256、各片順序／offset／bytes／SHA256。packet 仍保留完整
metadata；`check-packet` 從當下 index 與原件重建，逐片逐位元組核對，拒絕缺片、
多片、截斷、重排或竄改。未加旗標時仍以原上限 fail closed；來源本身放不進
context 時仍阻擋。本模式不與 `--sharded` 混用，不改 diff 上限或其他 gates。
這是完整證據準備，不是正式終審 receipt：獨立審查必須實際讀取全部分離證據及
packet 原件；不得只把短 context 或 digest 送入既有單包 Codex gate 冒充完整審核。
所有產物僅存本機，不提交或上傳；candidate 的終審追蹤仍依 §5.1。

**選用本機分片準備 v1（不是正式送審）**：在上例 `pack` 與 `check-packet` 都加 `--sharded`。`pack` 可加 `--max-shard-bytes`（預設 192000，最多 256000）；完整 context 仍限 64000 bytes。`--out-dir` 必須是工作樹及 Git 管理目錄之外、本人持有的私有目錄（例如 `0700`）下的新子目錄；契約、測試 manifest、log 與選用來源都放在同一私有父目錄下，使用無連結且不可供群組或他人寫入的本人檔案。測試 manifest 仍使用當下 HEAD／index tree 與上文完整 Git diff 命令所得 SHA256，不用單包 `state()` 跨過上限。

分片檢查重讀原件、完整 diff、context、canonical manifest 與每片原始位元組。請獨占工作樹與證據目錄；若失敗，使用新 attempt。即使檢查成功也只回傳 `prepared_not_reviewed`；不得提交、上傳、當成 receipt 或替代正式 Codex／讀者驗收。分片準備本身不改任何發布條件。

**分片包後續：離線 review plan（仍未審查）**。使用 [plan helper](../scripts/transcription-review-plan.py) 重新驗證至少兩片的 `--sharded` packet；需要支援 `git --attr-source` 的 Git。`obligations.json` 和新的 `review-plan` 目錄須與 packet 的 attempt 目錄同層，並遵守其私有檔案規則。由獨立審查方先定義所需原件、核對並另行保存 obligations 原始檔的 SHA256；重驗不得從待驗 plan 反推這個值。`prepare` 及 `check` 使用相同輸入和上限：

```sh
python3 scripts/transcription-review-plan.py prepare \
  --packet "$EVIDENCE/attempt-01/packet.json" --plan-dir "$EVIDENCE/review-plan" \
  --obligations "$EVIDENCE/obligations.json" --obligations-sha256 "$EXPECTED_OBLIGATIONS_SHA256"
python3 scripts/transcription-review-plan.py check \
  --packet "$EVIDENCE/attempt-01/packet.json" --plan-dir "$EVIDENCE/review-plan" \
  --obligations "$EVIDENCE/obligations.json" --obligations-sha256 "$EXPECTED_OBLIGATIONS_SHA256"
```

Obligations v1 頂層只允許 `version: 1`、`files`、`dependencies`、`unresolved`。尚有未知語意依賴或取不到必需原件時，記入 `unresolved` 並停止；非空會阻擋。

- `files` 每筆為 `{path, role, ranges}`，必須包含 packet 的 session（`session`）、同課 `course.json`（`publication`）與契約逐檔註冊的 derivatives（獨立指定 `evidence`、`publication` 或 `support`，即使未變更也要列）。`ranges` 每筆為 `{first_line, last_line, batches}` 或 `{byte_offset, byte_bytes, sha256, batches}`；行與批次均從 1 起，行範圍含首尾。位元組形式用於單一原檔行比任何上限都長的原件（例如 minified JSON）：`byte_offset`／`byte_bytes` 是從原檔第 0 位元組起的完整區間，`sha256` 必須等於該區間實際位元組的雜湊，且起訖都要落在 UTF-8 code point 邊界；該 range 只證明這些位元組被逐位送達，行號不再能描述它。兩種形式都依位元組序完整覆蓋原檔，不得有缺口或重疊。每個收到該檔 patch 的批次至少收到一個該檔 range；同一 range 可送給遞增列舉的多批次。
- `dependencies` 每筆為 `{id, spans}`，`id` 唯一且只用小寫英數及連字號。每個 span 為 `{source, path, batch, first_line, last_line}` 或 `{source, path, batch, byte_offset, byte_bytes, sha256}`；`source: "index"` 表示原檔（位元組形式須與該批已排定的同一個完整 range 逐位元組相同），`source: "patch"` 表示該路徑的 patch（行形式以 `diff --git` 為第 1 行；位元組形式的 `byte_offset` 從該檔 `diff --git` 起算，由 obligations 自己的 SHA256 綁定完整 diff 位元組），原件須在該批次 shard 內。組內按 `(batch, source, path, first_line)` 排序且不可重疊，必須跨至少兩批。行形式的 patch span 只可宣稱完整的 hunk／file-header 與 shard 交集，**不要求鋪滿所觸及的整個 region**：同一 hunk 內不同 shard 的交集可分開宣稱，兩段 line-form 之間若有未宣稱的間隙仍會被接受；位元組形式則相反，必須把所觸及的每個完整區間逐位元組鋪滿（缺一段、重複或只給節錄即拒絕），所以超長單行的 shard 交界可由獨立核對的位元組區間交付，而不把局部節錄當成完整證據。每個跨批 patch 切點、分派到不相交批次的相鄰原檔區間，須在同一組中附上切點兩側所需原件；session 與 `course.json` 若無同批，須有一組連結兩者的原檔節錄。其餘跨檔語意須由獨立審查方明列，不能從路徑或雜湊推論。
- `plan.json` 綁定 packet、HEAD／index tree、完整 diff、shard manifest、context、obligations，列出有效改動路徑、各批 patch 區間與原檔區間。每個 `batch-*.payload` 附完整 shard、packet context、已提供的 source context 原件及該批原檔區間；`cross-batch.payload` 附有序批次雜湊、context 及每組需要的原始位元組。完整跨批原件放得進單一請求時一律逐位元組附上；放不進時，同一批原件切成有序、完整、以 offset／bytes／SHA256 綁定的切片，每個相鄰切片之間的切點（含同一原件上不同批次之間的批次交界，交界不得沒有成對審查）由恰好一個 `reconcile-*.payload` 請求審查，該請求同時附上切點兩側的完整原件（成對可見，不得只給 digest 或摘錄），並以 digest 綁定已完成的各批次紀錄（不重送批次紀錄本文）；不屬於任何切點的切片由自己的完整請求送達。最後的 `cross-batch.payload` 只附有序切片 manifest、切點 manifest 與各 reconcile 的 payload／紀錄雜湊，由它整合已完成且逐片、逐切點驗證的 reconcile 紀錄；每個切點必須恰好被裁決一次、切片不得重複或漏送、切片位元組聯集必須等於原件區間聯集（中段缺片、整段缺片或越界即拒絕）、切點兩側無法同框或紀錄與 payload 不符即 fail closed。`.payload` 第一行是 JSON，`reads[].payload_offset` 從其後的原始資料起算；`offset` 從原檔或完整 diff 起算。切行只認 LF，不改寫 CRLF 或末行。`check` 從同一份 packet、Git 快照及獨立 obligations 重建並逐檔比對內容、順序、長度及 SHA256，拒絕多檔、缺件、移位或篡改。

每份 `.payload` 含標頭預設且最多 **192000 bytes**，可用 `--max-payload-bytes` 調低；建立 packet 時應預留 context／原件空間，超限一律阻擋、不截短。只匯出已註冊的普通 UTF-8 檔案；不讀取工作樹中的原檔，也不提供任意檔案查詢。若 canonical diff 依賴未 stage 的 Git attributes、涉及刪除／改名／非普通檔案，或必要原音／外部原件無法用這個契約交付，須停下安排等價審查，不得用說明或 checksum 冒充。計畫只證明已知範圍的原件可重建，**不證明語意涵蓋、授權、人工核閱、provider 收件或完整 prompt 大小**；不呼叫 Codex，也不產生正式 receipt 或發布結論。

**同快照模擬執行（Python API，僅合成資料）**：`runpy.run_path('scripts/transcription-review-plan.py')['execute_plan']` 接受 `packet`、`obligations`、獨立保留的 `obligations_sha256`、`plan_dir`、`prepare/check` 輸出的 `plan_sha256`，以及可信的本機 `reviewer(prompt: bytes) -> bytes`（回傳 reviewer schema 的 JSON）。若準備時調過 `max_payload_bytes`，執行時須用相同值。runner 會重建並核對 plan／payload，於每次呼叫前重新核對快照及輸入，最後再核對一次。跨批請求同時帶有原始依賴節錄、依序排列的批次結果與紀錄 SHA256；所回傳的本機紀錄含完整 prompt、原始回應與正規化結果的雜湊，不是 Codex 執行證據。紀錄可能含私有 findings，不宜公開。

`max_prompt_bytes` 另計 **完整 UTF-8 prompt**（含指令、框架及跨批紀錄，最多 192000 bytes，不是 provider token 保證）：首次呼叫前，任何批次或最短可能跨批 prompt 超限即 `BLOCKED`；取得實際批次結果後重新計量，不截短。`SIMULATED_REVIEW_COMPLETE` 只表示合成執行完成；發現問題回 `CHANGES_REQUESTED`，缺件、快照改變、畸形回應或跨批 PASS 否定先前 findings 均回 `BLOCKED`。CLI 仍只有 `prepare/check`。對真實資料開啟線上審查前，需確認接收方與資料傳送授權、獨立確認全部語意義務及必要原件可供審查，並驗證真實傳輸與收件／執行證據契約、確立正式 gate 的驗收規則；不得以模擬紀錄替代 §5 receipt。

**實驗性原生執行與封存（Python API，非發布門禁）**：`execute_native_plan` 不從模擬 API 自動轉入，無重試或 fallback。須另行指定預期 `review_mode`、工作樹外的傳輸 `scratch`，且取得所有原件及衍生批次紀錄的傳送授權後，才可明示 `authorize_native=True`。它使用既有原生 Codex 傳輸；`archive_native_plan` 可另存唯一次、私有的 capture 封存，`replay_native_archive` 可離線重建，但不做正式時效驗收。`NATIVE_REVIEW_CANDIDATE` 或完整性重播成功都不是正式終審。既有實驗封存不可改寫或升格為下方 FORMAL 封存。

<a id="formal-batch-opt-in"></a>

**FORMAL 分批驗證（僅核准第 08 講待閱校版）**。預設仍走 §5 單包；此處限《朝聖正行開示》`cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770`／`sessions/session_08.json`／`candidate`，依 owner 的明確許可採用經獨立工程 review、exact-head CI、正常合併的工具（#566、#570）。不擴及其他講次、strict 或 confirmed。合成測試、結構預檢或 generate 封存都不能取代最終 `check` 的 `PASS`。採用本路徑不等於資料傳送授權，也不省略三線、實頁或部署驗收；本講只允許送審稿件與必要文字證據，未授權傳送原音檔，若完成審查必須傳送原音檔，應停止。

- 由獨立審查方核准 obligations、所需原件、跨批語意依賴和授權。FORMAL 必須提供非空 `--source-context` 原件及至少一組原始跨批 dependency spans；其餘必要原件仍須列齊。若純文字契約無法提供必需音訊／外部原件，或完整 prompt 含原件、指令與跨批紀錄超過 192000 bytes（或選用更低上限），記 `BLOCKED`，不截短、不 fallback。
- FORMAL 同組所指的同一原檔／patch 區間不得重複或重疊，換批號不會使位元組變成另一份原件；不同有效組可重用共同上下文。`index` span 必須是完整已分派 range，`patch` span 必須由完整的 hunk 與 shard 交集組成（第一個 hunk 包含檔頭）；行形式（line-form）只要求每個 span 落在 hunk／檔頭與 shard 的交集邊界，**不要求鋪滿所觸及的整個 region**——同一 hunk 內兩個 line-form span 之間若有未宣稱的間隙仍會被接受。以 `{byte_offset, byte_bytes, sha256}` 形式宣稱時（單一 diff 行超過分片上限即須改用），`byte_offset` 從該檔 `diff --git` 起算，且同一份原件在所屬組內的位元組區間必須恰好鋪滿所觸及的每個完整 hunk／檔頭區間（缺一段、重複或只給節錄即拒絕，不得只給切點旁的節錄）。不能用切點旁任意一行頂替兩側所需原件。結構檢查不代替獨立判斷 range 是否包含完整語意。
- 只有原生 FORMAL 最終 `cross_batch` prompt 將各批及 reconcile 紀錄表示為有序的 `{index, result}`，保留完整 `result`，不重送執行封套。`batch_record_sha256s`／`reconcile_record_sha256s` 仍按同一順序綁定完整本機紀錄，不是精簡項目的雜湊。原件 payload、reconcile 請求、完整本機封存及驗證要求不變；`check` 仍重建全紀錄並核對精確 stdin，舊格式最終 prompt 的 FORMAL 封存不能沿用。
- FORMAL 另驗 §3 八個標籤的實際 argv，使用相同的課程／講次相對路徑；唯一命令差異是 `reading-quality` 必須用 `node scripts/audit_reading_quality.mjs "$COURSE" --json` 取得含每講 violations、warnings 和 radar cards 的完整報告。從 exact-tree 隔離 checkout 以非互動方式保留各命令的 UTF-8 完整輸出及真正 exit code；`npm test` 和 `golden` 使用 TAP、`v2` 使用預設 Vitest totals。審查請求帶入完整閱讀報告、strict、summaries、build、human-review-package 輸出；較長的測試框架輸出帶入經驗證的 totals 和含 `warn`／`warning` 的行，另綁定原 log 的長度及 SHA256。成功 exit code 與輸出矛盾、結果不完整或超限均阻擋，不把舊 context 的 700 字元摘錄當正式證據。工具不重跑或認證操作者提供的測試，也不能確認報告是否由可信環境產生。FORMAL v1 封存不適用於此政策，須重新產生。
- 同單包收據一樣，須信任獨立審查方的本機執行環境與保管流程。由審查方從已核對來源的安裝取得 **原生 Codex 可執行檔的 canonical 絕對路徑與 SHA256**（不接受 npm／shell launcher），另行固定 repo／課程／講次、mode、obligations SHA256、已核對的 plan SHA256。用受信工具、經授權的 Codex 帳號／設定與私有目錄親自執行 `generate`；此命令不讀入事件檔、模擬 callback 或其他 provider。`--authorize-native` 是操作者確認，不驗真授權。`ARCHIVED` 不是 `PASS`；只將此次命令輸出的 archive SHA256 另存／經受信管道交給驗證方。**不可對收到的待驗檔自行算出預期 pin，或信任同一批不受信輸入給的「正確」值。** 自行編造 archive 及 pin 並不構成證據。
- `check` 不呼叫 Codex。它重建目前 worktree 的 HEAD／index tree／完整 staged diff、packet、context、plan、原件及有序 request，核對整份封存 SHA256、每個 capture 的原生 argv（指定 `gpt-6.1-sol`／OpenAI）與獨立 executable pin，以及本機完成時間（每筆最多 24h、不可在未來、不得逆序）。只有各批和跨批都依現有正式結果判定通過、保留合法 candidate 揭露且完整覆蓋才回 `PASS`（0）；缺漏、變更、過期、`CHANGES_REQUESTED`（即使跨批宣稱 PASS）一律不放行。檢查不輸出正文或 findings，也不認證遠端 provider／伺服器側模型、實際人工聽核或義務清單的語意完整性。封存可能含私有資料，禁止上傳或提交。

```sh
# 在已完成 --sharded packet 與已核對的離線 plan 上，兩步沿用相同的 pins／上限。
formal_batch() {
  python3 scripts/transcription-review-batch-gate.py "$@" \
    --repo "$REPO" --course "$COURSE" --session "$SESSION" --review-mode "$EXPECTED_REVIEW_MODE" \
    --packet "$EVIDENCE/attempt-01/packet.json" --plan-dir "$EVIDENCE/review-plan" \
    --obligations "$EVIDENCE/obligations.json" --obligations-sha256 "$EXPECTED_OBLIGATIONS_SHA256" \
    --plan-sha256 "$EXPECTED_PLAN_SHA256" --archive "$EVIDENCE/formal-01.jsonl" \
    --codex-executable "$TRUSTED_CODEX_EXECUTABLE" --codex-sha256 "$TRUSTED_CODEX_SHA256"
}
formal_batch generate --scratch "$PRIVATE_SCRATCH" --authorize-native
# EXPECTED_ARCHIVE_SHA256 取自獨立審查方信任的此次 generate，不從待驗檔補算。
formal_batch check --archive-sha256 "$EXPECTED_ARCHIVE_SHA256"
```

封存與 packet attempt 目錄同層，必須是新檔；不得覆寫。失敗或重送用新的 attempt／plan／封存及 pins，不沿用上一輪 PASS。在正式採用後，選用時仍須在 commit 前立即執行 `check`，並全程獨占工作樹與證據目錄；惟該講為 `candidate` 且依 §5.1 走 postpublish 升級 gate 者，`check` 改於上線後的升級 gate 執行，並依 §5.1「postpublish 終審如何對齊已合併 commit」重建等價 staged tree，不得因此省略 `check`。遇容量、證據、授權或執行來源無法驗證，則維持 `BLOCKED`。

**本機分片預檢（僅驗位元組，不是發布核准）**：獨立的 `scripts/transcription-review-shard-preflight.py` 可先確認超限 staged diff 是否能完整分割、逐片對帳並依順序還原。指定工作樹外、已存在的私有父目錄下的新 bundle；兩次使用相同的位元組上限：

```sh
python3 scripts/transcription-review-shard-preflight.py plan \
  --repo "$REPO" --bundle "$EVIDENCE/shard-preflight-01" --max-shard-bytes 192000
python3 scripts/transcription-review-shard-preflight.py verify \
  --repo "$REPO" --bundle "$EVIDENCE/shard-preflight-01" --max-shard-bytes 192000
```

每片預設至多 256000 bytes，優先只在 LF 後切分；只有單一 diff 行本身超過上限時，才在該行內以 UTF-8 code point 邊界切成連續、不重疊的位元組區間（上限不因此放寬；無法容下一個 code point 的上限直接阻擋）。切片仍是原始位元組，可能跨檔、拆開 hunk 或落在單行中間，也可能包含二進位 patch，不能視為各自可審核的完整 patch。manifest 記錄 HEAD、index tree、完整 diff SHA256、片段順序／範圍／雜湊，以及每片起訖是否落在 LF 後（`starts_line`／`ends_line`）；下游 plan 只把行對齊的切片當成完整 hunk／file-header 區間，超長行的切點一律由 obligations 的明確位元組區間與成對 reconcile 審查。`.diff` 才含原始內容，僅留本機、不可提交或上傳。預檢期間請獨占工作樹與 bundle；驗證比對當下的 Git 快照，既非簽章也不能替代來源／權限檢查。降低上限只預留空間，不驗 context 或 prompt。工具不呼叫 provider、不產生或核准 receipt、不授權發布；**不相容於正式 reviewer 輸入，亦不改變正式 gate 的上限及要求**。

### 3.1 實驗性多批次契約：本機結構驗證

[結構驗證器](../scripts/transcription-review-batch-verify.py) 只讀取現有輸入，不建立計畫／收據、不啟動 Codex。使用工作樹外的私有 bundle、契約紀錄目錄及全域 context 檔，驗證期間維持輸入與工作樹不變。預期模式、位元組上限及每輪獨立記錄的新 attempt ID（32 個小寫十六進位字元）須從呼叫端提供，不能從待驗的紀錄反推。全域 context 不可空白且至多 64000 bytes；bundle 至少有兩片。

```sh
python3 scripts/transcription-review-batch-verify.py \
  --repo "$REPO" --bundle "$EVIDENCE/shard-preflight-01" \
  --records "$EVIDENCE/batch-contract-01" --context "$EVIDENCE/context.md" \
  --review-mode "$EXPECTED_REVIEW_MODE" --attempt-id "$EXPECTED_ATTEMPT_ID" \
  --max-shard-bytes 192000
```

契約 v1 的紀錄目錄只能有下列 UTF-8 JSON（每檔至多 16 MiB，拒絕重複鍵或額外欄位）：

| 檔案 | 共用欄位以外的必要欄位 |
| --- | --- |
| `plan.json` | `kind: "plan"`、`max_shard_bytes`、`diff_bytes`、`shards`；後三者須完全符合從當下 Git 快照重建並驗過實際片段的 preflight manifest。 |
| `batch-000001.json` 等 | `kind: "batch"`、`plan_sha256`、`batch_index`、`shard_sha256`、`reviewed_at`、`codex_exit`、`result`。依 manifest 順序從 1 起每片恰一筆；兩片內容相同仍須有各自的索引及紀錄。 |
| `final.json` | `kind: "cross_batch"`、`plan_sha256`、`batch_receipt_sha256s`、`reviewed_at`、`codex_exit`、`result`。清單須依批次索引逐一對上所有收據，不能改序、重複或遺漏。 |

共用欄位為 `version: 1`、`head`、`tree`、`diff_sha256`、`bundle_sha256`、`context_sha256`、`attempt_id`、`review_mode`、`model`、`policy_version`。`head`／`tree`／`diff_sha256` 分別綁定 HEAD、index tree 與完整 staged diff；`bundle_sha256` 是已驗證的原始 `manifest.json` 位元組 SHA256，即 bundle 的內容識別，不綁目錄名。context、plan 及各批收據均以原始位元組計算 SHA256，不重新序列化。`model`／`policy_version` 必須等於現行 reviewer 常數，但這兩欄不是執行證明。

批次與跨批次紀錄都要求整數 `codex_exit: 0`、最近 24 小時內且非未來的 Unix 秒數 `reviewed_at`，最終紀錄不得早於任一批。`result` 沿用現行 reviewer 的結果格式：`verdict: "PASS"`、`coverage_complete: true`、`findings`／`uncertainties`／`evidence_missing` 皆為空陣列；strict 的 `accepted_limitations` 也須為空，candidate 則允許同時有非空 `source_gap` 與 `public_disclosure` 的條目，最終紀錄不得省略批次已列的條目。這只驗欄位，不驗揭露是否真的公開。

成功僅輸出 `STRUCTURALLY_VALID`（exit 0）；不符則 `BLOCKED`（exit 2）。雜湊能辨識與已綁定輸入不符的變更，但不是簽章，不能排除整組紀錄遭重寫。結果不能證明 provider 實際執行、原件已送達或已核閱、逐字稿正確或已獲發布核准，不得用於 §5 正式終審。下一道門檻是先用非敏感合成資料驗證分批輸入與跨批次審查能確實交付全部必要原件、保留可查證的執行來源與順序，並能阻擋缺件；在獨立驗收前不接正式 gate。

### 3.2 僅限合成資料的多批次煙霧測試

[煙霧測試腳本](../scripts/transcription-review-batch-smoke.py) **不可用於逐字稿、原音、真實審核或發布**，也不接受 `--repo`、輸入檔或自訂 prompt。先將 `TMPDIR` 指向自己 profile 專用、非群組／全域可寫且位於 Git 工作樹外的 scratch 目錄。腳本建立並清除自己的私有臨時目錄，不讀取呼叫端工作樹的 staged 內容；只有要送出的原始位元組與自產 Git fixture 完全相符時才走審查。

```sh
# 預設離線：真 Git、真 preflight plan/verify、真 batch verifier，僅 reviewer 是程式化替身。
python3 scripts/transcription-review-batch-smoke.py
# 選用：明確同意將小型合成資料送至 Codex，需已登入且能存取 gpt-6.1-sol。
python3 scripts/transcription-review-batch-smoke.py --codex-smoke
# 選用：以相同流程送出兩個接近 192000-byte 請求上限的自產合成 shard（4 次呼叫）。
python3 scripts/transcription-review-batch-smoke.py --codex-capacity-smoke
```

離線跑兩個各超過 256000 bytes、各含兩個邏輯批次的 staged diff。`--codex-smoke` 用同一管線跑兩個小 fixture，共七次 Codex 呼叫；`--codex-capacity-smoke` 只跑一個大型 fixture 的跨批矛盾及缺件測試，共四次 Codex 呼叫。兩種雲端模式皆不接受外部資料、不 fallback。每批直接收到完整原始 shard，且須逐字回傳僅存在於該片的起訖 `+EDGE` 行。跨批次 reviewer 收到帶 byte 位置、長度、SHA256 的原始 `+JOIN` 行、批次紀錄及有序雜湊；收到雜湊與紀錄不能取代原件。相同 seal 應得到合成 `PASS` 並由結構驗證器回傳 `STRUCTURALLY_VALID`（0）；不同 seal 應索引並引述雙方原件、得到 `CHANGES_REQUESTED`；扣留第二批節錄（保留其位置、雜湊和批次紀錄）應得到 `BLOCKED` 並點名缺件。兩種拒絕均須由結構驗證器在最終紀錄階段回傳 2。若 reviewer 誤判、亂引或執行失敗，煙霧測試本身失敗。

stdout 為帶 `synthetic_only: true` 的 JSONL，可重導向到 profile scratch 留下輸入／紀錄雜湊、回引、驗證器結果及 Codex 執行識別；臨時 Git fixture、prompt 相關工作檔及契約紀錄不保留，勿提交或發布煙霧測試產物。`SYNTHETIC_SMOKE_OK` 只表示所選合成案例的結果符合預期；沒有驗真模型對整片的理解，沒有驗證真實來源／音訊，也不是簽章或 §5 正式 receipt，不改變正式上限或授權。

兩種選用雲端模式共用 [Codex 傳輸模組](../scripts/transcription_review_batch_transport.py)，不新增可送任意資料的命令列入口。若 `PATH` 上的 `codex` 是 shell/npm 啟動器，須由操作者以 `TRANSCRIPTION_CODEX_EXECUTABLE` 指向可信原生 CLI 的絕對路徑；模組不繼承 proxy 或 provider 環境覆寫，也不改用其他執行器或模型。`execution_evidence` 記錄任務綁定、實際 stdin 雜湊、原始 diff 與 prompt 的 byte 位置、執行檔／命令識別、正規化結果及 CLI 事件雜湊。這是本機執行證據，不能認證 Codex 帳號、服務端收件或審查涵蓋率；必要跨批原件由上層判定，尚未接入正式核准。

使用傳輸模組的合成煙霧測試會在寫入每批與跨批紀錄前呼叫 `bind_execution_record`：以獨立指定的 attempt、快照、plan、指令及原件位置逐位元組重建 stdin，並用同次執行保留在記憶體的原始輸出核對事件順序、雜湊、正規化回應與完成時間。跨批紀錄另核對已綁定的批次紀錄位元組、序號與時間。成功的 `execution_binding` 只配對紀錄與執行封套的 SHA-256；原始捕捉不隨封套輸出，單獨一份封套 JSON 無法重做這項驗證。這些非金鑰雜湊不是簽章，不能排除整組資料遭重寫。預設離線假 reviewer 不產生此配對；舊結構驗證器及正式發布 gate 均未改動。

## 4. 預覽與上線的讀者驗收

真瀏覽器文字／DOM 優先。每次實測記錄 phase、URL、時間、受測 revision、DOM、原生下載及 SHA256；不能用自行組裝的 HTML／TXT 假裝捕捉證據。

- 打開原課程與講次入口，不以替代 URL 迴避原入口失效。
- 讀者看得到 candidate／未完整人工聽核狀態、日期、每個缺文起迄與待核位置；不能只藏在私有 context／metadata，不能指向已被覆寫的舊提醒。
- 原音可載入並驗開頭／結尾定位；核對說話者與必要問答。
- 校注與待核清單有實際可存取的入口；僅 JSON 有檔名或伺服器 200 不能證明可用。
- 點可見的正式下載按鈕，保存瀏覽器原生檔案；驗完整預期正文、時間碼、日期、狀態、全部缺文與限制。`--all-sentences` 僅消費原生 `---` 分隔線後的正文，逐次核對每一個句子出現、順序、時間碼、實際說話者及段標／多行文字；摘要中出現同文、重複句缺次、順序顛倒或正文多漏字均不得算完整。工具更新後舊 packet 須重新 pack，不沿用缺少新來源欄位的驗收包。

```sh
python3 scripts/transcription-release-workflow.py verify-reader \
  --packet "$EVIDENCE/attempt-01/packet.json" \
  --page-text "$EVIDENCE/preview-dom.txt" --download "$EVIDENCE/preview-native.txt" \
  --page-url "$ACTUAL_PREVIEW_URL" --phase preview --all-sentences \
  --out "$EVIDENCE/preview-artifact-check.json"
```

部署後重做捕捉，用公開原 URL 與 `--phase deployed` 再跑。此 checker 只驗提供的 artifact，不證明捕捉來源、不代查音訊／校注可用性、不代查 GitHub／部署。它綁 precommit index；commit 後保留原隔離 snapshot 供驗證，或建立與 committed revision 有明確證據鏈的獨立驗收包；不要在已空 index 的工作區重用 precommit packet。

## 5. 真正 Codex 終審與發布

下列是預設單包門禁。[FORMAL 分批工具](#formal-batch-opt-in) 不會自動啟用；僅前節核准的講次／模式可用同一快照的正式分批 `check` 成功結果作為此門禁憑據。

```sh
python3 scripts/transcription-codex-review.py --repo "$REPO" \
  --context "$EVIDENCE/attempt-01/context.md" --report "$EVIDENCE/codex-receipt.json" \
  --review-mode candidate
python3 scripts/transcription-release-workflow.py check-packet \
  --packet "$EVIDENCE/attempt-01/packet.json"
python3 scripts/transcription-codex-review.py --repo "$REPO" \
  --context "$EVIDENCE/attempt-01/context.md" --report "$EVIDENCE/codex-receipt.json" \
  --review-mode candidate --check
# 只有以上成功、三線驗收齊全且有本次提交授權才 commit。
```

strict 任務兩次都用 strict（亦為預設），不跨 mode 重用 receipt。固定真正 `gpt-6.1-sol`、read-only sandbox、ignore-user-config；AGY／其他模型不能冒充這道終審。candidate 的 accepted_limitations 只能對應實際公開揭露，不容許硬閱讀品質錯誤、虛假人工宣稱或缺必要證據。

**終審時點依模式分離**：`strict` 的終審必須在 commit 前；`candidate` 依 [§5.1](#candidate-review-timing) 可在上線後補，PR 的獨立 review 與 CI 仍在 commit 後。writer 對必要 reviewer findings 真正修復並重綁版本，再回覆／resolve，不為了能 merge 直接關閉尚未解決的討論。

1. 開 PR：明列 base／head、任務、範圍、模式／授權、三線 evidence、真實測試與 Codex receipt（`candidate` 走 §5.1 時明列終審狀態 `deferred-to-postpublish` 與待核數量）。依 PR template 填寫。
2. 查 required checks 與 repo browser gate；核對它們對應 exact PR head，不只看舊綠燈。review 完成後正常 `--merge`；禁止 squash、force、admin bypass。
3. 回讀 PR merged 狀態、merge parents／tree；追蹤**同一 main SHA** 的 Completion Acceptance 與 Deploy to GitHub Pages。併發新 merge 造成版本前進時，先驗證受測版本可追溯及相關 assets 沒被覆蓋，不偷偷把別人的部署當自己的。
4. 真正打開公開原 URL、公開 JSON／日期頁，核對 staged→commit→main→deployed 的內容 hash 與狀態，再完成第 4 節的實頁／原生下載驗收。
5. 一次最終回報：直接 URL、PR／head／main／部署 run、模式、已過 gate、主要修訂、未解範圍及 OBSERVED／VERIFIED／NOT_RUN。候選上線不是人工已確認。

文件／工具限定的維護 PR 可對課程轉寫 gate 標示 N/A **並說明未改任何 course/audio／渲染內容**，仍須實跑相關測試、全套 repo CI、獨立工程 review 與正常合併。不得把這個例外套用到講次內容或閱讀器行為修改。

<a id="candidate-review-timing"></a>

### 5.1 candidate 的終審時點

**規則**：`candidate`（待閱校版）的 mode-bound Codex 終審 receipt 不再是 commit／merge／deploy 的前置條件，改列 **postpublish 升級 gate**；`strict` 不適用本節，終審仍在 commit 前。

**理由**：終審通道本身是一條獨立工程鏈（容量、分批工具、送審包範圍、portable gate）。把它綁在 `precommit` 會讓「修終審工具」反覆成為「內容上線」的前置條件——工具每一次修正都產生新的獨立 review／CI／合併需求，內容即使已達候選揭露標準也無法上線。實際後果是本課程第 08 講在內容已備妥、機械門檻可過的情況下卡住數日，阻塞點全部落在工具鏈而非轉寫品質。候選揭露模式的目的正是讓已通過機械門檻並公開揭露限制的版本先供讀者使用，把終審移到升級時點才符合此模式的語意。

**candidate 上線仍必須全部滿足（不可省略）**：

1. 同一 staged tree 的八項標籤實測全綠（reading-quality／strict／summaries／npm-test／v2／golden／build／human-review-package），並保留機讀結果與 log 雜湊。
2. 三線驗收（content／evidence／reader）各自的證據齊備；測試綠燈不代替任一線。
3. 公開揭露讀者可見：待聽核句數與比例、每個未驗證時間窗、缺文起迄、無人工聽核、候選狀態；不得只藏在私有 metadata。
4. 證據綁定一致：`_meta` 宣告的每個 digest 與 index 內實際檔案的 sha256 相符；音訊來源 digest 相符。
5. exact-head CI 與獨立工程 review；PR body 明列 `review_mode: candidate`、**終審狀態 `deferred-to-postpublish`**、待核數量與未驗證時間窗。

**postpublish 終審如何對齊已合併 commit**：merge 後 index 已清空，不得以「無 staged tree 可綁定」為由跳過。執行者須在隔離 worktree 重建等價 staged tree：`git checkout --detach <merge commit> && git reset --soft <base>`（HEAD 落在 `<base>`、index 停在 `<merge commit>`，`git diff --cached` 即等價於 merge 前的 staged tree；亦可用 `git checkout --detach <base> && git diff --binary <base> <merge commit> | git apply --cached`）。**不得**在已 `checkout <merge commit>` 的工作樹上直接對該正向 diff 執行 `git apply --cached`：index 已是 merge 後狀態，套用必然失敗。重建後以現行 portable gate 綁定該 index／context／test hashes 執行 `check`；重建後的 staged diff SHA256 必須等於 merge 前記錄值，不符即 `BLOCKED`，不得改綁部分範圍。若工具尚不支援，記 `BLOCKED` 並補工具，不得以說明文字代替 receipt。

**升級 gate 的義務（postpublish，有到期日與逾期後果）**：

- **起算點**：該 merge commit 的 Pages 部署成功時間（UTC）。**到期日**：起算點 + 14 天。
- **強制追蹤**：**先**開立 GitHub issue（標題含講次與到期日），欄位至少含負責人、起算點、到期日、執行路徑（單包或該講核准的分批）、重建 staged tree 的 commit 範圍；PR body 必須引用該 issue 編號（先開 issue、後開 PR，順序不可顛倒）。沒有 issue 就不算完成上線交接。
- **起算點回填**：部署成功後，以 Pages 部署成功時間（UTC）回填 issue 的起算點與到期日；回填前該欄位須標明「待部署成功後回填」，不得預填推測值當作已定案。
- 14 天內完成 mode-bound 終審，結果寫入 repo 外證據目錄並回填該 issue 與原 PR。
- 未完成前，`publicationState` 與 `transcriptPublicationState` 必須維持 `candidate-review-required`，不得標 `published`、`confirmed` 或「已確認版」。
- 終審回 `BLOCKED` 或 `CHANGES_REQUESTED`：7 天內修訂重送，或將該講回退／下架；不得靜默留在線上假裝已驗。
- **逾期（第 15 天起仍未完成終審）**：該課程凍結後續候選發布（不得再開新的 candidate 上線 PR），並在公開品質頁掛上「終審逾期未完成」警示。
- **逾期滿 30 天**：將該講下架回 `candidate-hidden`，或由 owner 書面延長**一次**並記錄新到期日，單次延長上限 +14 天（不得以延長繞過下架）；不得無限期留在線上。
- 本節不放寬任何資料傳送授權、provider 許可、揭露義務、隱私要求或三線驗收；也不授權把原音檔或未授權講次內容送交外部模型。

## 6. 交接、通知與可執行範圍

```sh
python3 scripts/transcription-release-workflow.py notification \
  --state "$EVIDENCE/notification-state.json" --task "$CANONICAL_TASK_ID" \
  --revision "$EVENT_REVISION" --current-revision "$CURRENT_REVISION" \
  --run-id "$RUN_ID" --gate "$GATE_NAME" --kind final
```

使用統一主任務 ID；key = task／revision／run／gate／kind。helper 對 stale／重複 final／progress／monitor_error 留 audit，不直接發訊，也不接管 Hermes／Kanban／其他平台的全域通知。操作者必須採用分類結果；`monitor_error` 不是遠端 CI 失敗。真正新 blocker 用 blocker（即使 final 已送）；需要人工介入的監控能力故障也不能永遠靜音，應如實升級 blocker。

Checkpoint 最少含 current revision、模式／授權、已過 gate 與 evidence、目前失敗類別、未解項、執行中程序、保護檔案及下一條可執行命令。只延續已驗證 checkpoint，避免重做或覆寫他人工作。

## 7. 自動化覆蓋與界線

- `npm test` 自動包含 repo portable tools 的 Python regressions（Node wrapper）與規範路由／連結 regression；現有 Completion Acceptance 必跑這些測試。
- 現有 reader-browser job 驗證 reader release contract；它不是每講原音／人工確認或所有公開校注的驗收。
- 目前沒有全域 Git hook／GitHub branch rule 自動驗真本機 Codex receipt、授權、三線證據或每份人工下載來源。這些仍由 owner 與獨立 reviewer 核對；不把可攜 checker 或文件宣稱成不可繞過的安全機制。
- 任何 Agent 讀取 repo 就有同一入口、工具、命令與完成標準；缺能力則明確交接／BLOCKED，不能以未執行的合理推測宣稱已上架。
