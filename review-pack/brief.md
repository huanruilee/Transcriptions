# 共識 review：朝聖正行 12-31 Lee 裁示三處結案（PR #834）

## 範圍（out of scope 聲明）
- repo/worktree：`/home/henry/.gx10/projects/chaosheng-lee-decisions-1231`（huanruilee/Transcriptions）
- base = `a1e35895`（origin/main），head = `5e9f090095`（PR #834 head）
- 只審 `git diff a1e35895..5e9f0900`；base 之前的 PR #830 內容已審過、不在範圍。
- 唯讀：不要改檔、不要 commit、不要跑 pipeline、不要動 cron。

## Lee 裁示原文
「Lee裁示 session_08 seg-0054 標示聲音小不清楚即可，不猜改。連同 06 赤藏論→釋量論、26→淨罪推定套用，三處結案，共識 review merge 上線驗證回報。」

## 卡片邊界
- 不改 rawText／id／時碼；不新增其他改字；不宣稱人工聽核（humanListened 維持原值）。
- 三處：
  1. session_06 seg-1681：text 已是《釋量論》→ reviewNote 記裁示、reviewNeeded→false。
  2. session_26 seg-1237：清淨→淨罪（2 處）套用 Lee 裁示、reviewNote 記裁示、reviewNeeded→false。
  3. session_08 seg-0054：不改 text、不猜改；reviewNote 追加 Lee 裁示「聲音小不清楚」；reviewNeeded→false。

## 驗收（卡片明列）
- 三講待核數 06: 50→49、08: 86→85、26: 108→107。
- `node scripts/disclosure_sync.mjs --check` pass。
- `npm test` / CI 全綠（本 PR 三個 check 已 SUCCESS）。
- 共識 review（兩位獨立 reviewer 一致）→ merge → Pages 線上驗證三講頁面與 readerNotice。

## 已知外部意見（要獨立判斷，不要照抄）
Codex 在 PR #834 留 1 則 **P2**（path `courses/20261129-朝聖正行開示/sessions/session_08.json`，line 585）：
解除 seg-0054 的 reviewNeeded 後，該句唯一「讀者可見」的不確定性指標消失；`src/App.vue`（約 671／692／2827 行）只把 `reviewNeeded`／`uncertainty`／正文 `【存疑】`／`【待定】` 帶進 reader 徽章，`reviewNote` 不進 reader，所以「聲音小不清楚」只在品質頁與 readerNotice 看得到，閱讀頁上「很想來證據他」「祖父母下祈求」等保留字看起來與一般正文無異。建議：加一個 reader 可見的「聲音小不清楚」標註，同时保留不改字。

## 要你回答的問題（逐項給 verdict）
1. `R1` 三講待核數與所有衍生鏡像（readerNotice、disclosure、PENDING_REVIEW.md、PENDING_LIST_REPORT.md、course.json、品質頁、_meta）是否與 session JSON 的句級 `reviewNeeded` SSOT 完全一致？自己用指令實算，不要信說明文字。
2. `R2` seg-0054 是否需要在 reader（閱讀頁）新增可見的「聲音小不清楚」標註才算符合 Lee 裁示？三個選項選一：
   - A. 需要（P1，merge 前修）
   - B. 需要（P2，可 post-merge 補）
   - C. 不需要（既有 readerNotice／品質頁揭露已足）
   選 A/B 時要指定位移：新增 session 欄位（例 `uncertainty`）＋ App.vue 徽章？還是只改 readerNotice 敘述？並說明對待核計數口徑（`disclosure_sync` 只數 `reviewNeeded===true`；`content_overview_pipeline` 數 `reviewNeeded || uncertainty`）的衝擊。
3. `R3` seg-1237「淨罪」改字與 seg-1681《釋量論》是否只有裁示依據、沒有越權新增其他改字（比對 rawText／id／時碼）？
4. `R4` `humanListened`／`humanProofread` 是否確實未被偽稱人工聽核？
5. `R5` 還有沒有其他阻斷（P1）項目？

## 輸出格式（嚴格）
```
head_sha=5e9f090095285a624d1289104197bd0ab1b082de
R1=agree|amend|reject  理由一句
R2=A|B|C               理由一句＋位移（若 A/B）
R3=agree|amend|reject  理由一句
R4=agree|amend|reject  理由一句
R5=agree|amend|reject  理由一句
p1: [...]      # 空也要印 p1: []
p2: [...]
VERDICT=APPROVED|CHANGES_NEEDED
```
末行必須是 `VERDICT=`。用繁體中文。