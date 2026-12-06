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

- **開工（改正文之前）**：列出 reviewer 需要直接看的原始 ASR／音訊／底本，記錄檔案大小、來源 revision/digest、允許存取的角色與 provider、唯讀存取方式。以實際可用的審查通道量必要原件與預計 diff／context；能產生 staged 快照時以正式命令重測。若只能提交摘要或 checksum、而 reviewer 需要原件，記為 `BLOCKED_SOURCE_ACCESS`；確定超出現行審查容量則停在送審前，記錄實測與不可刪的證據，不截斷、拆成互不相認的綠燈或重送原包。可先做不依賴終審通道的唯讀準備，不開發布 PR。本機成功重建、reviewer 核對原件、人工聽核須分別記錄。分工與停損依[正式流程](TRANSCRIPTION_WORKFLOW.md#bounded-workflow)。
  ```sh
  python3 scripts/transcription-codex-review.py --repo . --measure-capacity --context "$PLANNED_CONTEXT"
  ```

  以可取得的完整預計 context 檔案量測 UTF-8 bytes。尚未備齊 context 時可省略參數，輸出會把該值列為 `null`。空 staged diff 代表尚無可量的差異。此指令只量目前 staged diff 與指定檔案，開工仍須核對原件的授權及可達性，正式 pack 前用完整快照與 context 重新量測。`BLOCKED_CAPACITY` 代表差異超限、包含二進位 patch 或指定的 context 超限。

- **容量超限時的單次決策**：owner 給最小正式路徑一次 60–90 分鐘的 go/no-go 上限；驗證固定快照的原件、授權通道、跨批依賴，以及同 tree／mode 的正式 `--check`。以合成資料作測試，必驗缺件、跨批矛盾和快照改動會拒絕。若仍無 repo 接受的路徑，或必須先變更驗收規則，記 `BLOCKED`、交最小可重現證據給 owner 決定；在門禁正式採用前，不得以草稿、合成結果或分片預檢取代正式 Codex 憑證。本段不啟用新的分片通道或改變目前的容量限制。
- **`precommit`**：同一 staged tree 的來源／測試、三線驗收、真瀏覽器預覽和原生下載、mode-bound 終審 receipt；沒有正式部署證據是此階段的正常狀態，俱全才可提交。不用未部署阻擋這一關，也不得把預覽標為 `deployed`。
- **`pr`**：exact PR head 的必要 CI、獨立工程 review、未解 findings 與 merge 授權；可驗 PR 產物，不可據此聲稱公開入口已更新。
- **`postdeploy`**：回讀 merge 結果與同一 main SHA 的驗收及 Pages，驗原公開入口、正文版本與實際原生下載；沒有公開站證據就不是發布完成。
- **交接**：留 `phase`、owner／下一手角色、任務／講次／模式／授權、base 與目前 HEAD/index tree 或 PR/main SHA、已過門禁及證據位置、未過門禁／缺件、持續執行中的 run、保護的 dirty 檔、下一條可執行 `next_action`。接手先核對實際版本，從未過門禁繼續；revision 改變才重跑受影響的證據，不重做已固定且仍適用的 ASR。這是操作契約；目前不宣稱 release packet 會自動驗真各階段。

## 2. 可攜工具與環境

從 repo 根目錄執行；只需 Python 3.11+、Git。完整專案驗收另需 package.json 指定的 Node、`npm ci`、ffmpeg／ffprobe、Playwright Chromium 與該課合法音訊／來源權限。真正終審另需已合法登入、支援所用參數的 `codex` CLI 及 `gpt-6.1-sol` 存取權。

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

## 3. 真正測試與送審包

固定修改範圍後，檢查 staged 清單，排除無關 dirty、音檔、dist、node_modules 與衍生 correction-dates.html。從 exact index tree 建立隔離測試 checkout，按同一 lockfile 安裝依賴，確認所測 tracked files 與該 tree 相同；不要在仍有 unstaged 內容的工作區測試卻把 index 說成受測版本。

八個必要 manifest 標籤及實際命令：
- `reading-quality`：`npm run audit:reading-quality -- "$COURSE"`
- `strict`：`node scripts/check_session.mjs --file "$COURSE/$SESSION" --strict`
- `summaries`：`npm run summaries:audit`
- `npm-test`：`npm test`
- `v2`：`npm run test:v2`
- `golden`：`node --test tests/acceptance/goldenStandard.test.js`
- `build`：`npm run build:v2`
- `human-review-package`：`python3 scripts/build_human_review_package.py --check`

另跑課程必要來源／音訊／ledger 稽核。manifest `strict` 是 schema／資料驗證，不是 Codex strict 終審或已人工聽核。

送審前另跑與 CI 相同的變更講次預檢（不取代既有八個 manifest 標籤）：

```sh
node scripts/transcript-publish-preflight.mjs --base "$COMPARISON_BASE_SHA" --head INDEX --strict-sessions
```

`COMPARISON_BASE_SHA` 必須取自已同步並確認的比較基準；預檢只讀該 commit 與 index，未 stage 內容不算。PR CI 比對事件指定的 base 與受測 merge checkout；main CI 比對 push 前後 SHA，取不到真正基準即失敗。預檢涵蓋被改動的標準 session JSON、具 `lecture_<講次>` 檔名的發布物及 `course.json` 中逐講 metadata／課程發布欄位，輸出 `blocking`、`legacy`、`warnings`。加上 `--strict-sessions` 時，直接從兩份 Git 快照檢查新增或修改的標準 session JSON，包括既有 strict 品質條件與 `lastUpdated` 格式及基準日期比對。PR CI 啟用同一參數；發布物與 metadata 單獨變更仍走讀者呈現檢查。Ledger 與全庫導讀稽核各有獨立步驟。新出現或惡化的 >350 字段落（含標點、不計空白）與明顯發語詞阻擋；基準同位置未惡化的問題列為既有缺陷。固定七、八句模式是人工語意複核警訊，不是自動去詞或切段指令。150 字下限等自然段判斷仍由內容線依標準流程查核。未涵蓋的路徑或非標準 schema 仍須按交付範圍補驗。

閱讀器啟用已核可重整版時，以與閱讀器相同的版本驗證與投影核對有效正文；新增無效投影也會阻擋。縮短既有超長段可保留 `legacy`，前提是超長部分只含舊段內連續的句 ID，且字數未增加；不是借用另一段的舊債。
沒有句 ID 的舊長段，只在段落識別與逐句正文完全相同時保留 `legacy`。有穩定句 ID 的舊發語詞按同一句中的詞與次數比對；修正同句其他字詞不會把未增加的發語詞誤算成新缺陷。

`tests.json` 格式如下（此為格式，不是真測試結果；必須用實際命令、exit code、完整非空 log 與真實 Git 值填寫，八個標籤各一筆）：

```json
{
  "head": "<被測的原HEAD完整SHA>",
  "tree": "<git write-tree的完整SHA>",
  "diff_sha256": "<完整staged binary diff的SHA256>",
  "tests": [{"name": "reading-quality", "command": ["npm", "run", "audit:reading-quality", "--", "<實際課程>"], "exit_code": 0, "log": "<實際完整log的路徑>"}]
}
```

可用 repo gate module 的 `state(Path(repo))` 取得完全一致的 head／tree／diff_sha256；它計算的是 `git diff --cached --binary --no-ext-diff --no-textconv --full-index` 的完整 bytes。不得用 pretty JSON、截斷輸出或另一組 Git diff 參數替代。測試 log 不得自行生成 PASS 字樣；這個準備器只檢查輸入，不認證 log 的執行來源。

```sh
python3 scripts/transcription-release-workflow.py pack \
  --repo "$REPO" --contract "$EVIDENCE/contract.json" \
  --tests "$EVIDENCE/tests.json" --source-context "$EVIDENCE/source-evidence.md" \
  --out-dir "$EVIDENCE/attempt-01"
python3 scripts/transcription-release-workflow.py check-packet \
  --packet "$EVIDENCE/attempt-01/packet.json"
```

每輪用新 attempt 目錄。context 從 index 真實 course／session 建立，包含 publicationState、讀者提醒、待核、完整缺文範圍與測試 log hash。`prepared_not_reviewed` 不等於 Codex PASS。必要原音／來源／引用的可追溯核驗放入 source-evidence；未供應或未核驗就誠實揭露，不能刪去唯一證據來湊大小。

**完整 diff 上限 256000 bytes、context 上限 64000 bytes**；超限就有意義地拆分審核範圍，不截斷 diff 或必要來源，不提高上限。只有明示為摘要的 test log 節錄可縮短，完整 log hash 與原檔須保留。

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

**終審必須在 commit 前；PR 的獨立 review 與 CI 在 commit 後。** writer 對必要 reviewer findings 真正修復並重綁版本，再回覆／resolve，不為了能 merge 直接關閉尚未解決的討論。

1. 開 PR：明列 base／head、任務、範圍、模式／授權、三線 evidence、真實測試與 Codex receipt。依 PR template 填寫。
2. 查 required checks 與 repo browser gate；核對它們對應 exact PR head，不只看舊綠燈。review 完成後正常 `--merge`；禁止 squash、force、admin bypass。
3. 回讀 PR merged 狀態、merge parents／tree；追蹤**同一 main SHA** 的 Completion Acceptance 與 Deploy to GitHub Pages。併發新 merge 造成版本前進時，先驗證受測版本可追溯及相關 assets 沒被覆蓋，不偷偷把別人的部署當自己的。
4. 真正打開公開原 URL、公開 JSON／日期頁，核對 staged→commit→main→deployed 的內容 hash 與狀態，再完成第 4 節的實頁／原生下載驗收。
5. 一次最終回報：直接 URL、PR／head／main／部署 run、模式、已過 gate、主要修訂、未解範圍及 OBSERVED／VERIFIED／NOT_RUN。候選上線不是人工已確認。

文件／工具限定的維護 PR 可對課程轉寫 gate 標示 N/A **並說明未改任何 course/audio／渲染內容**，仍須實跑相關測試、全套 repo CI、獨立工程 review 與正常合併。不得把這個例外套用到講次內容或閱讀器行為修改。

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
