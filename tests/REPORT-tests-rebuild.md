# S5 全量驗收報告（2027-01-01）

- 卡片：`t_7864987e`（S4＋S5，共識 R7／R9）
- worktree：`/home/henry/Documents/huanruilee-github-repos/Transcriptions/.worktrees/tr-tests-rebuild`
- 分支：`fix/reader-tests-rebuild-20270101`，量測 tree = `2908b550`（S4），本報告落在其後的報告 commit（`git rev-parse HEAD`），base `origin/main` = `a4a32a64`，**未 push、未 merge**
- 量測腳本：`~/.gx10/evidence/tr-tests-rebuild-20270101/s5.sh`（與 S0 `baseline.sh` 同一支指令與方法，含 `npx vite build` ＋ `_site` 重組＋ `http.server`＋`scripts/test_reader_artifact.sh` 的 `--workers=1`）
- 量測環境：node v22.23.1、npm 10.9.8、20 vCPU、121 GB RAM；`NODE_OPTIONS=--max-old-space-size=4096`；三入口計時**獨佔機器**（量測前 `ps` 確認無其他 playwright／vitest 程序）
- 量測窗口：2027-01-01 22:12:45 → 23:19:13；logs 在 `~/.gx10/evidence/tr-tests-rebuild-20270101/s5/`

## 1. 三入口 ×3 次中位數：基線 vs 重建後

| 入口 | 基線中位數（S0，`a4a32a64`） | 重建後三次 | 重建後中位數 | 佔基線 | ≤110%？ |
|---|---|---|---|---|---|
| `npm test` | 262.06s | 265／261／251s | **261.0s** | 99.6% | ✅ |
| `npm run test:v2` | 155.51s | 162／166／151s（vitest Duration 161.82／164.68／150.15s） | **162.0s** | 104.2% | ✅ |
| browser artifact core | 141.32s | 141／126／92s | **126.0s** | 89.2% | ✅ |
| browser artifact full | 1071.95s | 758／952／621s | **758.0s** | 70.7% | ✅ |
| （補）python 全部 17 檔 | 128.20s（`unittest discover`，240 pass） | 122.50s（同指令，OK／240） | **122.5s** | 95.6% | ✅ |
| （補）python pytest 入口 | 122.92s（240 passed＋357 subtests） | 103.97s（240 passed＋357 subtests） | **104.0s** | 84.6% | ✅ |

`npx vite build` 41s rc=0（基線 41.9s）。

**browser full 為何變快**：不是減測——收集數從 262 升到 280（見 §2）。99 支共同 test 的逐 test 時間比值中位數為 **0.586**；具名例證 `uxStage8b.spec.ts:3:1`（同一條用例）：desktop 基線 6.0s → 現行 2.5–2.7s；mobile 基線 10.7s → 現行 9.8s（單支獨佔重跑 6.8s）。基線自身四次 full 落在 862–1079s（run1 因 server 死亡作廢），S0 報告與 CONSENSUS 都標記了 19:00–19:36 與 Orchestrator 並行跑的污染窗；S5 三次是獨佔機器。**結論：時間門檻兩輪都通過，但 full 的牆時差比較受主機狀態影響，不是本次改動的函數**（`src/` 零變更，見 §5）。

## 2. 收集／通過計數：不縮水

| 入口 | 基線 | 重建後 | 變化 |
|---|---|---|---|
| `npm test` | 收集 1510／通過 1504／失敗 1／skip 5 | 收集 **1515**／通過 **1509**／失敗 1／skip 5 | +5（S1 `browserSpecManifest.test.js` 4 支＋S4 `player26.test.js` R7 1 支） |
| `npm run test:v2` | 458 tests／83 files／通過 457／失敗 1 | **459 tests／83 files**／通過 458／失敗 1 | +1（S4 `trustStatus.test.ts` R7） |
| browser core | 32 收集／32 通過 | **36 收集／36 通過 ×3** | +4（S2 `uxStage4a` 兩支雙態 test ×2 viewport） |
| browser full | 262 收集／232 通過／1 失敗／29 skip | **280 收集**／249・249・248 通過／1・1・2 失敗／30 skip | +18 |

**+18 的逐項來源**（以標題集合 diff 驗證，`baseline/bfull.run1.log` vs 現行 `--list`）：9 支新 test title ×2 viewport。

| spec | 新增 |
|---|---|
| `p2AcceptanceMatrix.spec.ts` | 已發布態：段級 badge 翻已發布、無過渡旁註，句級待核徽章維持凍結值 |
| `proofreadMode.spec.ts` | tier 凍結（candidate）／tier 凍結（published） |
| `readerSuggestions.spec.ts` | 已發布態仍顯示建議徽章與句級待核徽章，且無過渡旁註 |
| `uxStage4a.spec.ts` | candidate tier／published tier keeps the frozen sentence review badges |
| `uxStage4b.spec.ts` | candidate and published tier boundary on frozen session 09／candidate tier still shows 待閱校版 |
| `uxStage6.spec.ts` | Stage 6 published tier：list badges flip to 已發布, notes off |

標題集合 diff 的「lost 2」是**歸屬檔名改變、不是消失**：`ruzhong01Release.spec.ts`／`ruzhong60aRelease.spec.ts` 改成呼叫共用 builder 後，這 2 支 test 在 `--list` 中顯示為 `fixtures/ruzhongReleaseCases.ts › ruzhong01 › original URL, pending labels, full text, raw view and actual download match release`（標題文字逐字相同）。262 + 18 = 280 ✅。

## 3. 孤兒數與收集覆蓋率

- 孤兒鎖：`node --test tests/unit/browserSpecManifest.test.js` → **4 passed**；`spec-manifest.json` counts = `{full: 67, core: 6, on_disk: 67}`，`_orphan_specs = ["ruzhong59bRelease.spec.ts"]`（歷史孤兒的登記，非現況孤兒）。**disk − manifest(full) = ∅ → 孤兒數 0** ✅
- core 收集：**6／6 = 100%** ✅（`CORE_MATCH` 6 支全跑；`ruzhong01`／`60a` 經 builder 歸屬）
- full 收集：**65／67 = 97.0%**（`--list` → `Total: 280 tests in 64 files`；64 = 63 支 spec ＋ 1 支 builder 歸屬檔）。未被 `playwright.reader.config.ts` 選到的 2 支：
  1. `ruzhongRelease.spec.ts` — S3 新增的資料驅動 spec（92 tests），本輪靠 `tests/browser/playwright.ruzhong.config.ts` 跑
  2. `ruzhong59bRelease.spec.ts` — 基線既有孤兒（從未被 CI 選測）
  → 两支都卡在**需 Lee 核准 #2**（`FULL_MATCH` 改讀 manifest）。核准前這 2 支不进 CI 選測，屬登記在案的缺口，不是新破口。

## 4. 門檻零放寬（git diff 逐條）

| 門檻 | 基線 | 現行 | 證據 |
|---|---|---|---|
| 50ms longTask | `toBeLessThanOrEqual(50)` | 同 | `uxStage8b.spec.ts` 不在 diff 檔單內 |
| `timingBudget` | 30000／90000 | `FIRST_BATCH_TIMEOUT_MS=30000`、`CONVERGE_TIMEOUT_MS=90000` | `fixtures/timingBudget.ts` 不在 diff 檔單內 |
| `expect.timeout` | 15000 | 15000 | `playwright.reader.config.ts` 不在 diff 檔單內 |
| `test.skip`／`test.fixme` | 14 | **15**（+1，0 刪除） | 新增的那支是 S2 新 test 自帶的 viewport 守衛 `test.skip(info.project.name !== 'mobile', 'matrix covers mobile widths only')`（`p2AcceptanceMatrix.spec.ts:262`），與同檔既有 5 支守衛同款；不是放寬既有 test |
| `test.only` | 0 | 0 | `git grep` 兩 ref 皆 0 |

## 5. 零影響證據

`git diff --name-only origin/main...HEAD` → **23 檔，全部在 `tests/` 之下**（含本輪兩份報告）：

| 路徑 | 檔數 |
|---|---|
| `tests/`（報告） | 4（`REPORT-ruzhong-release-equivalence.md`、`REPORT-tests-rebuild-baseline.md`、`REPORT-unit-audit.md`、`REPORT-tests-rebuild.md`） |
| `tests/browser/` | 11 |
| `tests/browser/fixtures/` | 5 |
| `tests/unit/` | 2（`browserSpecManifest.test.js`、`player26.test.js`） |
| `tests/unit_v2/` | 1（`trustStatus.test.ts`） |
| `src/`・`index.html`・`vite.config.ts`・`courses/`・`_site/`・`public/`・`.github/`・`package.json`・`playwright.reader.config.ts` | **0** |

行數：3366 insertions／58 deletions，deletions 集中在 `ruzhong01`／`ruzhong60a` 兩支 wrapper 改呼叫 builder（各 −14／−15）與 `p2`／`uxStage4a`／`uxStage6` 的重構。

**線上 reader 不受影響**：`courses/入中論善顯密意疏/course.json` repo sha256 `5ef972ae0474` = live `5ef972ae0474`；`courses/金剛般若波羅蜜經/course.json` repo `d261972c1feb` = live `d261972c1feb`。**本輪未部署**（無產品碼變更，無需部署）。

## 6. 殘留失敗與 P2

三入口的紅全部落在 S0 基線既有家族，**無新家族**：

| 失敗 | S5 實測 | 基線 | 判定 |
|---|---|---|---|
| `transcriptionReleaseTools`（python 子套件 120s 上限） | 3／3 紅 | 3／3 紅 | P2-3 既有 |
| `hiddenSearchIndex`（vitest 60s 上限） | 3／3 紅（69.1／74.0s） | 3／3 紅 | P2-1 既有 |
| `uxStage8b` mobile longTask | run1 56ms、run3 60ms 紅；run2 綠；獨佔重跑 6.8s 綠 | 64／52／52ms 紅 | P2-4 既有邊界抖動 |
| `Target crashed`（Chromium page crash） | run2 `readerSuggestions`、run3 `uxStage4a` published；獨佔重跑 29 passed | run4 曾 2 支 | 環境抖動（新記錄為 P2-5） |

browser core 三次 **0 失敗**；`uxStage4a`／`readerSuggestions`／`uxStage8b` 獨佔重跑（port 4179，`--workers=1`）→ 29 passed／1 failed（僅 longTask 邊界）。

## 7. 需 Lee 核准（本輪未動）

1. `.github/workflows/acceptance.yml` 任何改動（S6 才碰）
2. `playwright.reader.config.ts` 白名單改讀 manifest → 解鎖三件事：舊 46 支 ruzhong spec 可刪、`ruzhongRelease.spec.ts`＋`ruzhong59bRelease.spec.ts` 進 CI 選測、`tests/browser/playwright.ruzhong.config.ts` 可刪
3. 刪 `chaoshengConsolidatedCandidate.test.js` 的 20 個歷史 seg-ID 斷言

## 8. 契約矩陣

- S3 等價矩陣：`tests/REPORT-ruzhong-release-equivalence.md` 46 列、**0 未解釋缺口**（每原 spec ≥1 具名 case）
- S5 收集缺口：2 支（97.0%），全數对应核准項 #2 → **無未登記缺口**

## 9. 重現指令

```sh
cd /home/henry/Documents/huanruilee-github-repos/Transcriptions/.worktrees/tr-tests-rebuild
git checkout fix/reader-tests-rebuild-20270101 && git rev-parse HEAD   # 報告 commit（量測 tree 為其父 2908b550）
bash ~/.gx10/evidence/tr-tests-rebuild-20270101/s5.sh                   # 三入口 ×3（約 66 分）
node --test tests/unit/browserSpecManifest.test.js                      # 孤兒鎖 4 passed
npx playwright test --config playwright.reader.config.ts --list | tail -1  # Total: 280 tests in 64 files
git diff --name-only origin/main...HEAD                                 # 23 檔全在 tests/
```