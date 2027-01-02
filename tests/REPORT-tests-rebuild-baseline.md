# 測試套件重建：S0 基準量測 ＋ S1 spec-manifest（2027-01-01）

- 卡片：`t_805eb23e`（S0＋S1，共識 R8/R9）
- worktree：`/home/henry/Documents/huanruilee-github-repos/Transcriptions/.worktrees/tr-tests-rebuild`
- 分支：`fix/reader-tests-rebuild-20270101`
- **量測基準 commit：`a4a32a64`（origin/main）**，工作樹乾淨（S0 量測在加 S1 檔案之前跑完）
- 環境：Linux 7.0.0-1028-nvidia，node v22.23.1，npm 10.9.8，20 vCPU，121 GB RAM（量測時 used ≈ 89 GB、load ≈ 10），根分割區 98%（可用 19–24 GB）
- `node_modules`：與 `origin/main` 的 `package.json` diff 為空 → 直接沿用鄰近 worktree 複製的 `node_modules`（未跑 `npm ci`）
- 量測方法：每次一個命令、`/usr/bin/time -f "WALL=%e"` 取牆鐘秒數，同機、序列執行（不並行，避免互相搶 CPU）

## S0 基準表

| 入口 | 命令 | run1 | run2 | run3 | 中位數 | 收集 | 通過 | 失敗 | skip |
|---|---|---|---|---|---|---|---|---|---|
| unit+acceptance | `npm test` | 255.18s | 265.81s | 262.06s | **262.06s** | 1510 | 1504 | 1 | 5 |
| vitest | `npm run test:v2` | 150.68s | 157.98s | 155.51s | **155.51s** | 458 tests / 83 files | 457 | 1 | 0 |
| browser artifact full | `bash scripts/test_reader_artifact.sh` | 862.27s（**無效**，見下） | 1071.95s | 1078.79s | **1071.95s**（run2–4） | 262 | 232 | 1 | 29 |
| browser artifact core | `READER_SMOKE_SCOPE=core bash scripts/test_reader_artifact.sh` | 141.32s | 136.48s | 146.96s | **141.32s** | 32 | 32 | 0 | 0 |
| python（npm test 內用） | `python3 -m unittest discover -s tests/python -p 'test_transcription_*.py' -v` | 150.94s | 123.87s | 125.06s | **125.06s** | 178 | 178 | 0 | 0 |
| python（全部 17 檔） | `python3 -m unittest discover -s tests/python -p 'test_*.py' -v` | 130.52s | 119.00s | 128.20s | **128.20s** | 240 | 240 | 0 | 0 |

### browser full 的第 4 次（補跑，取 3 個有效樣本）

| 入口 | run4 | 中位數（run2–4） | 收集 | 通過 | 失敗 | skip |
|---|---|---|---|---|---|---|
| browser artifact full | 883.17s | 1071.95s | 262 | 230 | 3 | 29 |

- 四次中位數（含無效 run1）：(1071.95+1078.79)/2 = **1075.37s**；只用有效 run2–4：**1071.95s**
- run1 **無效原因**：跑到第 189 個測試（`pureReadingMode.spec.ts`）時，`scripts/test_reader_artifact.sh` 起的 `python3 -m http.server 4173` 中段死掉，之後 74 個測試全 `net::ERR_CONNECTION_REFUSED` 秒掛（首個徵兆是 `browserContext.close: ENOENT .../test-results/artifact/.playwright-artifacts-1/traces/...`）。同一天 host 記憶體吃緊（121 GB 中 89 GB used、swap 25/47 GB），非產品或測試邏輯錯誤，屬環境抖動。
- run4 兩筆失敗同樣是環境抖動：`courseVisibility.spec.ts` 2 個測試回 `Error: Target crashed`（Chromium page crash）。

### 基準就有的失敗（不是本卡造成，供後續子卡對照）

1. **`npm test` → `tests/unit/transcriptionReleaseTools.test.js`**：它 spawn `python3 -m unittest discover -s tests/python -p 'test_transcription_*.py'`，Linux timeout 固定 120s；實測該套件要 **123.9–150.9s**（178 tests，單獨跑 3 次皆 OK）。基準 3 次全紅；S1 落地後補跑一次（`npm test` WALL 260.39s、tests 1514／pass 1509／fail 0／skip 5）反而綠 —— 屬 120s 邊界抖動。
2. **`npm run test:v2` → `tests/unit_v2/hiddenSearchIndex.test.ts`**：`公開預設決定性與 hidden 索引分離，壓縮分片可搜尋` 單測 timeout 60s（實測 67.8s），3 次皆紅；同一個索引生成在 `npm test` 端沒有 60s 上限，故只在 vitest 紅。
3. **browser full → `tests/browser/uxStage8b.spec.ts`（mobile）**：50ms longTask 門檻，實測 64ms（run2）、52ms（run3）、52ms（run4），3/3 有效 run 皆紅（`toBeLessThanOrEqual(50)`）；門檻本身不得放寬（品控鐵律），屬基準既有紅。

### 計數補充

- `tests/unit/*.test.js`：基準 **199** 檔（卡片寫 201，實測 199；S1 新增 1 檔 → 200 檔）。`tests/acceptance/*.test.js` 5 檔。`npm test` 另外顯式帶 4 支根目錄測試（quality、alignment-pipeline、cross-artifact-consistency、required-set-not-truncated）+ `tests/unit/paragraphBoundaryIntegrity.test.js`。
- vitest 實測 **83** 檔（卡片寫 84），458 tests。
- `tests/browser/*.spec.ts`：**66** 支；artifact full 收集 262 tests（desktop+mobile × 各 spec 內 test 數），core 收集 32 tests。
- `tests/python/` **17** 檔（另有 6 支 python 測試散在 `tests/*.py`、`tests/unit/*.py`，無任何 npm script 入口，本輪未納入）。
- 附帶可用入口：`pytest tests/python -q`（系統 `/usr/bin/python3`，pytest 9.0.3）→ `240 passed, 357 subtests passed in 122.92s`（WALL 124.26s）。注意本 shell 的 `python3` 是 Hermes venv 的 python，沒有 pytest 模組，`python3 -m pytest` 會 `No module named pytest`。
- 建置：`npm run build`（= `vite build --base=/Transcriptions/`）**41.9s**、exit 0；`_site` 組裝（`cp -r dist/* _site/` + `cp -r courses _site/courses`，426 MB）未單獨計時，`_site/` 已在 `.gitignore`。

## S1 spec-manifest ＋ 孤兒鎖

- 新增 `tests/browser/spec-manifest.json`：`full` 66 支、`core` 6 支、`counts`、`_orphan_specs`。
  - `full` = `playwright.reader.config.ts` 的 `FULL_MATCH`（59 支）＋ inline extras（`floatingReturnOneTap`、`readerNotice`、`uxStage3`、`uxStage4a`、`uxStage4b`、`uxStage5a`）＋ **孤兒 `ruzhong59bRelease.spec.ts`**（原本不在任何清單）＝ 66 支，與磁碟完全一致。
  - `core` = `CORE_MATCH` 現值（`uxStage4a`、`floatingReturnOneTap`、`readerRelease`、`uxStage2`、`ruzhong01Release`、`ruzhong60aRelease`）＝ 6 支，且 ⊂ `full`。
  - **`playwright.reader.config.ts` 未修改**（git status 可證）。
- 新增 `tests/unit/browserSpecManifest.test.js`（node --test，4 個測試）：
  1. 磁碟上每支 `tests/browser/*.spec.ts` 都在 manifest，未註冊數 === 0（孤兒鎖）
  2. `full` 與磁碟清單完全一致、無重複、`counts.full`／`counts.on_disk` 相符
  3. `core ⊂ full` 且 core 每支都在磁碟、`counts.core` 相符
  4. `ruzhong59bRelease.spec.ts` 在 `full`、`_orphan_specs` 列出的都在 `full`

實測輸出：

```
$ node --test tests/unit/browserSpecManifest.test.js
# tests 4
# pass 4
# fail 0
# duration_ms 86.17
```

反向驗證（證明孤兒鎖真的會咬）：暫時新增 `tests/browser/zzProbeOrphan.spec.ts` → 2 個測試紅並指名
`未登記的 browser spec：zzProbeOrphan.spec.ts`；刪除後回到 4/4 綠。

整合驗證：`npm test` 收集數 1510 → **1514**（+4，新測試被跑到），WALL 260.39s、pass 1509／fail 0／skip 5。

## 未 commit 前的 git status

```
?? courses/金剛般若波羅蜜經/correction-dates.html   （既有測試 correctionDates.test.js 執行時產生的未追蹤檔，非本卡改動）
?? tests/browser/spec-manifest.json
?? tests/unit/browserSpecManifest.test.js
?? tests/REPORT-tests-rebuild-baseline.md
```

（`_site/`、`dist/`、`test-results/` 皆為 gitignore；`playwright.reader.config.ts`、`src/`、`courses/` 無追蹤變更。）
