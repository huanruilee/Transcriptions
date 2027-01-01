# REPORT｜ruzhong 46 支 release spec → 1 支資料驅動 spec 的等價矩陣

卡片：`t_03964117`（S3，共識 R3）；worktree `tr-tests-rebuild`；分支 `fix/reader-tests-rebuild-20270101`；基底 commit `40108b7081e0fe84e9440c518adfffc0dfe8c115`。

## 1. 產物

| 檔案 | 角色 |
| --- | --- |
| `tests/browser/fixtures/ruzhongReleaseManifest.json` | 46 講清單：每講的 session 檔、URL fragment、凍結預期值（原 spec 逐字抽出） |
| `tests/browser/fixtures/ruzhongReleaseCases.ts` | 資料驅動共用 case builder（`defineRuzhongReleaseCases`／`selectRuzhongReleaseLectures`） |
| `tests/browser/ruzhongRelease.spec.ts` | 新 spec：`test.describe(<講>) > test(original URL, … match release)`，manifest 全 46 講 |
| `tests/browser/ruzhong01Release.spec.ts`、`ruzhong60aRelease.spec.ts` | 舊檔名保留（`CORE_MATCH` 硬寫、未改 config），內容改為呼叫同一份 case builder 的單講 wrapper |
| `tests/browser/playwright.ruzhong.config.ts` | 只給新 spec 用的 runner config（繼承原 config 門檻，`testMatch` 指到新 spec；不改 CI 選測） |
| `tests/browser/spec-manifest.json` | 登記 `ruzhongRelease.spec.ts`（full 66→67、on_disk 66→67） |
| `tests/REPORT-ruzhong-release-equivalence.md` | 本報告 |

## 2. 舊 46 支的現況（未刪）

- 舊 46 支 `ruzhong*Release.spec.ts` **全部保留在磁碟**，只有 `ruzhong01`／`ruzhong60a`（CORE 白名單那兩支）改成 wrapper。
- 刪舊檔的閘門：`playwright.reader.config.ts` 的 `FULL_MATCH` 是硬寫檔名，本輪不得改（**需 Lee 核准**）。未核准前一次刪舊 46 支會讓白名單指向缺檔；核准後同一次 commit 內切換 config 讀 manifest 並刪舊 46 支＋本檔的 runner config。
- 新清單 46 講 **含原本孤兒的 `ruzhong59bRelease.spec.ts`**（舊 CI `FULL_MATCH` 錯誤地漏了它）；舊 CI 實跑 45 講 → **+1 講是基線差異**，不是覆蓋縮水。

## 3. 等價矩陣（46 列，每支原 spec 一列）

新 spec 的具名 case 全名：`ruzhongRelease.spec.ts` → `{lecture-id} › original URL, pending labels, full text, raw view and actual download match release`（desktop＋mobile 各一次）。

| # | 原 spec 檔 | 原行數 | 新 spec 具名 case | 保留的 6 類斷言 | 預期值來源 |
| --- | --- | --- | --- | --- | --- |
| 1 | `ruzhong01Release.spec.ts` | 14 | `ruzhong01`（`ruzhong01›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_01.json`）: sentences=81、verbatim=346、待核=146；凍結常數: title=無、outline=下棋；原音連結；dist asset sha256 |
| 2 | `ruzhong38aRelease.spec.ts` | 14 | `ruzhong38a`（`ruzhong38a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_38A.json`）: sentences=87、verbatim=657、待核=241；凍結常數: title=無、outline=唯我；原音連結；dist asset sha256 |
| 3 | `ruzhong38bRelease.spec.ts` | 14 | `ruzhong38b`（`ruzhong38b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_38B.json`）: sentences=46、verbatim=256、待核=0；凍結常數: title=無、outline=現行；dist asset sha256 |
| 4 | `ruzhong39aRelease.spec.ts` | 14 | `ruzhong39a`（`ruzhong39a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_39A.json`）: sentences=74、verbatim=583、待核=0；凍結常數: title=無、outline=遮無；dist asset sha256 |
| 5 | `ruzhong39bRelease.spec.ts` | 15 | `ruzhong39b`（`ruzhong39b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_39B.json`）: sentences=51、verbatim=263、待核=2；凍結常數: title=無、outline=具量施設處；dist asset sha256 |
| 6 | `ruzhong40aRelease.spec.ts` | 14 | `ruzhong40a`（`ruzhong40a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_40A.json`）: sentences=49、verbatim=459、待核=1；凍結常數: title=無、outline=趣生體；dist asset sha256 |
| 7 | `ruzhong40bRelease.spec.ts` | 14 | `ruzhong40b`（`ruzhong40b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_40B.json`）: sentences=45、verbatim=455、待核=0；凍結常數: title=無、outline=密意；dist asset sha256 |
| 8 | `ruzhong41aRelease.spec.ts` | 14 | `ruzhong41a`（`ruzhong41a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_41A.json`）: sentences=48、verbatim=573、待核=0；凍結常數: title=無、outline=安立處；dist asset sha256 |
| 9 | `ruzhong41bRelease.spec.ts` | 14 | `ruzhong41b`（`ruzhong41b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_41B.json`）: sentences=26、verbatim=216、待核=由 reviewNeeded∪uncertainty 計算；凍結常數: title=無、outline=教化；dist asset sha256 |
| 10 | `ruzhong42aRelease.spec.ts` | 14 | `ruzhong42a`（`ruzhong42a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_42A.json`）: sentences=41、verbatim=549、待核=0；凍結常數: title=無、outline=教化；dist asset sha256 |
| 11 | `ruzhong42bRelease.spec.ts` | 14 | `ruzhong42b`（`ruzhong42b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_42B.json`）: sentences=26、verbatim=396、待核=1；凍結常數: title=無、outline=密意；dist asset sha256 |
| 12 | `ruzhong43aRelease.spec.ts` | 14 | `ruzhong43a`（`ruzhong43a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_43A.json`）: sentences=28、verbatim=584、待核=0；凍結常數: title=無、outline=唯識；dist asset sha256 |
| 13 | `ruzhong43bRelease.spec.ts` | 14 | `ruzhong43b`（`ruzhong43b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_43B.json`）: sentences=23、verbatim=342、待核=1；凍結常數: title=無、outline=夢；dist asset sha256 |
| 14 | `ruzhong44aRelease.spec.ts` | 14 | `ruzhong44a`（`ruzhong44a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_44A.json`）: sentences=26、verbatim=492、待核=0；凍結常數: title=無、outline=夢；dist asset sha256 |
| 15 | `ruzhong44bRelease.spec.ts` | 14 | `ruzhong44b`（`ruzhong44b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_44B.json`）: sentences=24、verbatim=379、待核=1；凍結常數: title=無、outline=夢；dist asset sha256 |
| 16 | `ruzhong45aRelease.spec.ts` | 14 | `ruzhong45a`（`ruzhong45a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_45A.json`）: sentences=23、verbatim=386、待核=0；凍結常數: title=無、outline=夢；dist asset sha256 |
| 17 | `ruzhong45bRelease.spec.ts` | 14 | `ruzhong45b`（`ruzhong45b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_45B.json`）: sentences=28、verbatim=444、待核=0；凍結常數: title=無、outline=功能；dist asset sha256 |
| 18 | `ruzhong46aRelease.spec.ts` | 14 | `ruzhong46a`（`ruzhong46a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_46A.json`）: sentences=34、verbatim=550、待核=0；凍結常數: title=無、outline=眼根；dist asset sha256 |
| 19 | `ruzhong46bRelease.spec.ts` | 14 | `ruzhong46b`（`ruzhong46b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_46B.json`）: sentences=26、verbatim=320、待核=0；凍結常數: title=無、outline=比量；dist asset sha256 |
| 20 | `ruzhong47aRelease.spec.ts` | 14 | `ruzhong47a`（`ruzhong47a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_47A.json`）: sentences=35、verbatim=483、待核=0；凍結常數: title=無、outline=不淨觀；toc anchors=2；dist asset sha256 |
| 21 | `ruzhong47bRelease.spec.ts` | 14 | `ruzhong47b`（`ruzhong47b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_47B.json`）: sentences=29、verbatim=431、待核=1；凍結常數: title=無、outline=等事；toc anchors=4；dist asset sha256 |
| 22 | `ruzhong48aRelease.spec.ts` | 14 | `ruzhong48a`（`ruzhong48a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_48A.json`）: sentences=32、verbatim=617、待核=0；凍結常數: title=無、outline=能所；toc anchors=4；dist asset sha256 |
| 23 | `ruzhong48bRelease.spec.ts` | 14 | `ruzhong48b`（`ruzhong48b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_48B.json`）: sentences=22、verbatim=223、待核=0；凍結常數: title=無、outline=能所；toc anchors=4；dist asset sha256 |
| 24 | `ruzhong49aRelease.spec.ts` | 14 | `ruzhong49a`（`ruzhong49a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_49A.json`）: sentences=30、verbatim=502、待核=2；凍結常數: title=無、outline=所現境；toc anchors=4；dist asset sha256 |
| 25 | `ruzhong49bRelease.spec.ts` | 14 | `ruzhong49b`（`ruzhong49b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_49B.json`）: sentences=24、verbatim=312、待核=2；凍結常數: title=有、outline=依他起；toc anchors=4；dist asset sha256 |
| 26 | `ruzhong50aRelease.spec.ts` | 14 | `ruzhong50a`（`ruzhong50a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_50A.json`）: sentences=17、verbatim=462、待核=1；凍結常數: title=有、outline=自證；toc anchors=4；badge 句=sent-461；dist asset sha256 |
| 27 | `ruzhong50bRelease.spec.ts` | 15 | `ruzhong50b`（`ruzhong50b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_50B.json`）: sentences=12、verbatim=397、待核=1；凍結常數: title=有、outline=自證；toc anchors=4；badge 句=sent-396；assets≥2 守衛；dist asset sha256 |
| 28 | `ruzhong51aRelease.spec.ts` | 15 | `ruzhong51a`（`ruzhong51a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_51A.json`）: sentences=32、verbatim=495、待核=3；凍結常數: title=有、outline=自證；toc anchors=3；badge 句=sent-398；assets≥2 守衛；dist asset sha256 |
| 29 | `ruzhong51bRelease.spec.ts` | 15 | `ruzhong51b`（`ruzhong51b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_51B.json`）: sentences=24、verbatim=430、待核=6；凍結常數: title=有、outline=自證；toc anchors=3；badge 句=sent-419；assets≥2 守衛；dist asset sha256 |
| 30 | `ruzhong52aRelease.spec.ts` | 15 | `ruzhong52a`（`ruzhong52a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_52A.json`）: sentences=29、verbatim=523、待核=8；凍結常數: title=有、outline=自證；toc anchors=3；badge 句=sent-522；assets≥2 守衛；dist asset sha256 |
| 31 | `ruzhong52bRelease.spec.ts` | 15 | `ruzhong52b`（`ruzhong52b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_52B.json`）: sentences=20、verbatim=392、待核=8；凍結常數: title=有、outline=自證；toc anchors=3；badge 句=sent-386；assets≥2 守衛；dist asset sha256 |
| 32 | `ruzhong53aRelease.spec.ts` | 15 | `ruzhong53a`（`ruzhong53a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_53A.json`）: sentences=52、verbatim=487、待核=9；凍結常數: title=有、outline=自證；toc anchors=3；badge 句=sent-486；assets≥2 守衛；dist asset sha256 |
| 33 | `ruzhong53bRelease.spec.ts` | 15 | `ruzhong53b`（`ruzhong53b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_53B.json`）: sentences=44、verbatim=426、待核=13；凍結常數: title=有、outline=增益；toc anchors=3；badge 句=sent-425；assets≥2 守衛；dist asset sha256 |
| 34 | `ruzhong54aRelease.spec.ts` | 15 | `ruzhong54a`（`ruzhong54a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_54A.json`）: sentences=44、verbatim=473、待核=19；凍結常數: title=有、outline=外境；toc anchors=3；badge 句=sent-472；assets≥2 守衛；dist asset sha256 |
| 35 | `ruzhong54bRelease.spec.ts` | 15 | `ruzhong54b`（`ruzhong54b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_54B.json`）: sentences=44、verbatim=402、待核=21；凍結常數: title=有、outline=外境；toc anchors=3；badge 句=sent-400；assets≥2 守衛；dist asset sha256 |
| 36 | `ruzhong55aRelease.spec.ts` | 15 | `ruzhong55a`（`ruzhong55a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_55A.json`）: sentences=48、verbatim=377、待核=25；凍結常數: title=有、outline=外境；toc anchors=3；badge 句=sent-376；assets≥2 守衛；dist asset sha256 |
| 37 | `ruzhong55bRelease.spec.ts` | 15 | `ruzhong55b`（`ruzhong55b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_55B.json`）: sentences=44、verbatim=470、待核=25；凍結常數: title=有、outline=外境；toc anchors=3；badge 句=sent-469；assets≥2 守衛；dist asset sha256 |
| 38 | `ruzhong56aRelease.spec.ts` | 15 | `ruzhong56a`（`ruzhong56a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_56A.json`）: sentences=48、verbatim=368、待核=29；凍結常數: title=有、outline=唯名安立；toc anchors=3；badge 句=sent-367；assets≥2 守衛；dist asset sha256 |
| 39 | `ruzhong56bRelease.spec.ts` | 15 | `ruzhong56b`（`ruzhong56b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_56B.json`）: sentences=52、verbatim=557、待核=32；凍結常數: title=有、outline=如來藏；toc anchors=3；badge 句=sent-556；assets≥2 守衛；dist asset sha256 |
| 40 | `ruzhong57aRelease.spec.ts` | 15 | `ruzhong57a`（`ruzhong57a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_57A.json`）: sentences=52、verbatim=519、待核=32；凍結常數: title=有、outline=密意；toc anchors=3；badge 句=sent-518；assets≥2 守衛；dist asset sha256 |
| 41 | `ruzhong57bRelease.spec.ts` | 15 | `ruzhong57b`（`ruzhong57b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_57B.json`）: sentences=52、verbatim=478、待核=36；凍結常數: title=有、outline=不了義；toc anchors=3；badge 句=sent-477；assets≥2 守衛；dist asset sha256 |
| 42 | `ruzhong58aRelease.spec.ts` | 15 | `ruzhong58a`（`ruzhong58a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_58A.json`）: sentences=52、verbatim=541、待核=44；凍結常數: title=有、outline=共生；toc anchors=3；badge 句=sent-540；assets≥2 守衛；dist asset sha256 |
| 43 | `ruzhong58bRelease.spec.ts` | 15 | `ruzhong58b`（`ruzhong58b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_58B.json`）: sentences=52、verbatim=356、待核=39；凍結常數: title=有、outline=正因；toc anchors=3；badge 句=sent-355；assets≥2 守衛；dist asset sha256 |
| 44 | `ruzhong59aRelease.spec.ts` | 15 | `ruzhong59a`（`ruzhong59a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_59A.json`）: sentences=52、verbatim=441、待核=45；凍結常數: title=有、outline=稠雲；toc anchors=3；badge 句=sent-440；assets≥2 守衛；dist asset sha256 |
| 45 | `ruzhong59bRelease.spec.ts` | 15 | `ruzhong59b`（`ruzhong59b›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_59B.json`）: sentences=50、verbatim=414、待核=49；凍結常數: title=有、outline=俱舍；toc anchors=3；badge 句=sent-411；assets≥2 守衛；dist asset sha256 |
| 46 | `ruzhong60aRelease.spec.ts` | 15 | `ruzhong60a`（`ruzhong60a›original URL…match release`） | 1,2,3,4,5,6 | session JSON（`session_60A.json`）: sentences=56、verbatim=459、待核=64；凍結常數: title=有、outline=緣起；toc anchors=3；badge 句=sent-458；assets≥2 守衛；dist asset sha256 |

6 類斷言（新 spec 的 case 全部保留，順序與原 spec 一致）：

- **① 逐句 id＋text 全等**：`.paragraph-block > .sentence` 數量＝session `sentences` 數、id＋text 陣列全等
- **② `.verbatim-sentence-item` 抽屜全等**：句數＝session `verbatimSentences` 數、`.verbatim-review-badge` 數＝`reviewNeeded∪uncertainty` 數、逐筆 id＋text 全等（含 `.verbatim-drawer-title`）
- **③ 下載全文逐行**：`[HH:MM:SS] text` 逐行等於 session `sentences`（start 換算）＋ readerNotice／lastUpdated 在文內
- **④ dist asset sha256**：response body sha256 == `dist/<asset>` sha256，逐檔比對（assets 清單取自 `dist/index.html`）
- **⑤ mobile 零橫向捲動**：mobile project：`documentElement.scrollWidth <= innerWidth`
- **⑥ 零 pageerror**：`pageerror` 收集陣列為 `[]`

### 每講差異欄（原 spec 之間唯一的差別，全部進 manifest，沒有留在程式碼裡的分支）

| 欄位 | 出現講數 | 用途 |
| --- | --- | --- |
| `title`（`.session-article-title` 字串） | 22 / 46 | 原 49b–60a 才有此斷言，無此斷言者 manifest 為 `null`、spec 不驗 |
| `sourceOutlineText`（`.source-outline` 必含字串） | 46 / 46 | 逐講凍結字串 |
| `sentenceBadgeMode` | pendingItems=2 / suspicionText=44 | 原 01、38a 用 `source.qualityReview.pendingItems.length`，其餘用 `rows.filter(text 含【存疑】).length` |
| `verbatimSentenceCount`（凍結 346…657） | 46 / 46 | 當 drift 守衛；DOM 期望值本身改用 session `verbatimSentences.length` |
| `verbatimReviewBadgeCount`（凍結 0…241） | 45 / 46（41b 原本就是由 session 計算） | 同上；41b 原 spec 即為 `verbatimSentences.filter(reviewNeeded||uncertainty).length` |
| `verbatimBadgeSentenceId`（`#sent-N .verbatim-review-badge` 可見） | 21 / 46 | 原 50a–60a 才有 |
| `tocAnchors`（`.toc-anchor-page`／`.toc-anchor-title`，含 47a 的 `not.toContainText`） | 27 / 46 | 原 47a–60a 才有，共 87 條斷言 |
| `verbatimDrawerTitle` | 原話校字對照=1 / 機校原話=45 | 01 與其餘不同 |
| `originalAudioLink`（原音抽查連結可見） | 2 / 46 | 原 01、38a 才有 |
| `requireAssets`（`assets.length<2` 直接 throw） | 20 / 46 | 原 50b–60a 才有 |
| `screenshot` | 46 / 46 | 原檔名 `ruzhongNN-reader.png` 逐一保留 |

### 缺口檢查

- 原 spec 數：46（磁碟現存 46 支 legacy ＋ 新 1 支）。
- manifest 講數：46；每講在 `ruzhongRelease.spec.ts` 都有 1 個具名 case（`test.describe(<講>) > test(...)`）。
- 未解釋缺口：**0**。
- 預期值全部來自「該講 session JSON」或「原 spec 凍結常數」，無一項取自被測頁面輸出；凍結常數與 session JSON 不符時 case 會在開頭以 `drift:` 訊息紅。

## 4. 實測（artifact 站 `http://127.0.0.1:4173/Transcriptions/`，`--workers=1`，vite build 後 `_site`＋`courses`）

| # | 指令 | 收集 | 結果 | 時間 |
| --- | --- | --- | --- | --- |
| 1 | `npx playwright test --config tests/browser/playwright.ruzhong.config.ts --list` | 92 tests（46 講 × desktop/mobile） | 收集成功 | — |
| 2 | `READER_RUZHONG_LECTURES=01,60A … playwright.ruzhong.config.ts` | 4 | **4 passed** | 12.5s |
| 3 | `… playwright.ruzhong.config.ts`（全 46 講，新 spec） | 92 | **92 passed / 0 failed / 0 skipped** | 4.5m |
| 4 | `READER_SMOKE_SCOPE=core … playwright.reader.config.ts`（原白名單；含 01／60a 兩支 wrapper 跑新實作） | 36 | **36 passed** | 2.4m |
| 5 | `… playwright.reader.config.ts $(ls tests/browser/ruzhong*Release.spec.ts | grep -v ruzhongRelease.spec.ts)`（舊 46 支檔名雙跑；59b 仍被舊 testMatch 濾掉 → 45 檔） | 90 | **90 passed** | 4.4m |

反向驗證（證明新 spec 不是空轉，兩項都在單講 desktop case 上跑完即還原 manifest）：

- manifest 把 `ruzhong60a.verbatimSentenceCount` 改成 999 → 紅在 `drift: ruzhong60a verbatimSentences 總數與凍結常數 999 不符`（drift 守衛有效）。
- manifest 把 `ruzhong60a.sourceOutlineText` 改成不存在的字串 → 紅在 `.source-outline` `toContainText`（DOM 斷言仍然咬得住）。

`node --test tests/unit/browserSpecManifest.test.js`：4 passed（manifest 與磁碟 spec 集合一致，full 67／core 6／on_disk 67）。

## 5. 未解／待核准

1. **刪舊 46 支＋`playwright.reader.config.ts` 改讀 manifest**：需 Lee 核准（config 白名單改動會改 CI 實際選測）。核准後同一次 commit 內切換 `FULL_MATCH`／`CORE_MATCH`（CORE 取 manifest 的 `ruzhong01`＋`ruzhong60a`）、刪 46 支舊檔與 `tests/browser/playwright.ruzhong.config.ts`，並把 `spec-manifest.json` 的 `_orphan_specs` 清空。
2. **FULL 期間 01／60a 會雙跑**（wrapper 檔名＋新 spec 各 1 次，+2 講）；核准並刪舊檔後即消失。CORE 只跑 wrapper（不改 config 的前提下唯一能讓 CORE 走到新實作的方式）。
3. 新 spec 在既有 `FULL_MATCH` 下收集不到（CLI 檔名引數是 testMatch 之後的過濾），所以本輪用 `tests/browser/playwright.ruzhong.config.ts` 跑它；此檔位於 `tests/` 內、CI 不引用，核准後刪掉。

