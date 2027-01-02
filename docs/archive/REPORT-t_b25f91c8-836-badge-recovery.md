# t_b25f91c8 — Transcriptions #836 badge 已發布：瀏覽器契約修復（本地）

日期：2027-01-01（Asia/Taipei）｜分支：`fix/badge-836-recovery-20270101`｜未 push、未 merge

## 結果

- HEAD（本卡修正）：`08b460a1aba3f1412a5eeb147e697e55b74d51ce`
- 三組瀏覽器 spec 全綠：**26 passed / 0 failed**（desktop + mobile，workers=1，READER_SMOKE_PHASE=artifact）
- 01／13／26 講 badge 已發布＋句級待核標記回歸通過，無過渡旁註

## Commit 清單（origin/main..HEAD，2 commits）

| SHA | 內容 |
|---|---|
| `d9b01c24` | fix(chaosheng): 於最新 main 重放 #836 badge 已發布變更（本地修復分支，未 push） |
| `70c4a904` | test(reader): #836 badge 已發布後瀏覽器契約對齊（待閱校版態以 route 固定，新增 01/13/26 badge 回歸） |
| `08b460a1` | test(reader): 回歸測試等各講 session JSON 載入＋移除誤夾帶檔；run_three.sh 傳遞 exit code（review P1 修正） |

與 origin/main 落差：`git rev-list --left-right --count origin/main...HEAD` = `0  2`（origin/main = `a4a32a64`，本分支領先 2、落後 0）。

## 修復內容（3 檔，皆為測試基準對齊，未動產品碼、CI、門檻）

1. `tests/browser/uxStage4a.spec.ts`：`#836` 之後朝聖正行 26 講 `transcriptStatus=published`，tier 改由 `course.json` 決定。本 spec 驗的是「過渡旁註（僅待閱校版）」契約，故以 `page.route('**/courses/*/course.json')` 把該課程 session 固定回 `candidate-review-required`（不改 repo 內容）。已發布態不出旁註由原有 status 迴圈測試（published/confirmed/unknown）覆蓋。
2. `tests/browser/uxStage6.spec.ts`：同上 route 固定待閱校版態（保留旁註／清單／複製契約）；新增回歸 test「Stage 6: 朝聖正行 01／13／26 已發布 badge 與句級待核標記契約（#836 回歸）」。
3. `run_three.sh`：參數化 `<label> <root> <port>`，改用 `playwright.reader.config.ts`，artifact phase 服務 `_site`（build + courses）。

## 三組測試實測輸出（`bash run_three.sh fix836 <worktree> 4391`）

```
Running 26 tests using 1 worker
 ✓ readerSuggestions.spec.ts × 2 (desktop/mobile)
 ✓ uxStage4a.spec.ts × 11 (desktop) + × 11 (mobile)
 ✓ uxStage6.spec.ts × 2 (desktop) + × 2 (mobile)
   含 Stage 6: 朝聖正行 01／13／26 已發布 badge 與句級待核標記契約（#836 回歸）
26 passed (1.0m)
```
exit code 0；log 全文：`/tmp/run3-fix836.log`。

## badge 回歸實測數字（build artifact `_site/courses/20261129-朝聖正行開示/`）

- `course.json`：26 sessions，全部 `transcriptStatus=published`、`status=published`
- 回歸 test 對 01／13／26 各驗：badge 含 `●`、`已發布`、`文字狀態：已發布`；`.transition-note-toggle` 0 個、`[data-note]` 0 個；`.sentence.has-review-needed` 可見

| session | transcriptStatus | publicationState | sentences | reviewNeeded（句級待核） |
|---|---|---|---|---|
| 01 | published | candidate-review-required | 517 | 20 |
| 13 | published | candidate-review-required | 173 | 19 |
| 26 | published | candidate-review-required | 1357 | 107 |

## 與 #836 head 的關係

- PR #836：OPEN、`mergeStateStatus=DIRTY`（836 commits），head `fix/chaosheng-badge-published-20261231` = `673fdc43`，未含本分支修正；本卡未 push、未 merge、未 admin merge。
- 修復分支基於 origin/main `a4a32a64` + 重放 `673fdc43`（`d9b01c24`）＋ 測試對齊 commit `70c4a904`。

## 獨立 reviewer 共識（agy headless，不同 agent）

- 第一輪（head `70c4a904`）：`VERDICT=CHANGES_NEEDED`，p1 2 項 — (1) 回歸測試同頁 hash 切換未等目標講次載入，13／26 可能假綠；(2) `d9b01c24` 誤夾帶 `courses/金剛般若波羅蜜經/correction-dates.html`。
- 修正：回歸測試改 `waitForResponse(session_${sid}.json 200)` ＋ 斷言各講專屬標題；`git rm` 該夾帶檔；`run_three.sh` 改 `set -euo pipefail`。
- 第二輪 delta（head `08b460a1`）：`VERDICT=APPROVED`，`p1: []`，僅 2 項 P2（TMPDIR 未 mkdir -p；工作區殘留未追蹤的 correction-dates.html 勿再 stage）。
- 重跑三組 spec：**26 passed (1.9m)**（log `/tmp/run3-fix836-b.log`）。

## 禁止事項遵守

未動 Ben 程式（無 `src/` 變更）、未改 CI workflow 或測試門檻、未 push、未 merge #836、逐字稿內容未送雲端（全程本地 build＋headless Playwright）。

## 限制

- `page.route` 只改瀏覽器端回應，repo 內 course.json 仍為 published（刻意，不修改資料）。
- 本輪未重跑 #836 與 main 的完整對照（依 Lee 核准建議 A，範圍縮小為既有 worktree 上的最小修正＋三組驗收）。
- 共識：待獨立 reviewer（不同 agent）覆核本 commit 與測試輸出。

## 第二輪共識（agy + Codex require_provider=codex，2027-01-01）

證據目錄：`~/.gx10/evidence/pr836-badge-tests-20270101/`（brief.md、agy.txt、codex.txt）。

- **Q1 測試失敗性質（兩方一致）**：測試 fixture 假設過時，非產品回歸。`resolveTrustTier` 先讀 `transcriptStatus`（#836 已改 `published`），reader 隱藏 candidate-only 過渡旁註符合設計；4 個失敗都來自兩 spec 借用真實課程 session_07 當待閱校樣本。已發布態不應出旁註。
- **Q2 最小修正（兩方一致 APPROVED）**：保留 `page.route` 固定回 `candidate-review-required` ＋不攔截的 published artifact 測試；不改弱原斷言。唯一要收的殘餘風險：route glob `**/courses/*/course.json` 太寬 → 已改為 URL predicate，只命中目標課程 `20261129-朝聖正行開示/course.json`，其餘課程原樣透傳（commit `6c4d481f`）。重跑三組 spec：**26 passed (1.4m)**。
- **Q3 流程過重（兩方一致）**：原派工把「main/PR artifact 對照＋衝突清理＋測試修正＋三組驗收」綁成一張卡撞 900 秒時間盒，是兩次 gave_up 的主因。切法：① 衝突盤點 10 分 ② 根因＋測試最小修正 20 分 ③ 定向三組驗收 20 分 ④ main/PR 完整對照獨立成卡；每段超時只回報阻塞與已產出物。4 個瀏覽器失敗併入 PR #836 同一分支（同一 PR 造成、拆卡會讓 PR 卡紅燈），DIRTY 未解前不得宣稱 PR 綠。
- 待核：`run_three.sh` 為驗收 helper（非 CI、未改門檻），目前留在修復分支；若要求 PR #836 diff 最乾淨，可於合併前移除。本地 26 passed 不等於 PR #836 已綠。
