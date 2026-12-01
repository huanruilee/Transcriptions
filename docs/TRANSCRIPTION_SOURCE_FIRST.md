# Source-first：先固定來源，再整編、凍結與送審

Task：T-20261202-SOURCE-FIRST。適用所有後續新講次、翻修與交接；與既有 [逐字稿流程](TRANSCRIPTION_WORKFLOW.md)、[發布驗收專則](RELEASE_ACCEPTANCE.md)、[參考資料規範](REFERENCE_EVIDENCE_PROTOCOL.md) 併用，不改變其權威、品質門檻或發布授權。

## 必守界線

- **來源證據不是內容正確性**：音檔／raw ASR 的 SHA256 只證明檔案身分及後續未變，不證明音訊完整轉寫、說話者正確、法義正確、已聽核或已獲公開授權。清理稿、Mac 校稿草稿不能替代原始辨識輸出。
- **一個 worktree 一個 writer**；其他角色只讀固定快照。不要同時修改另一個 writer 的管線。來源與 session 不改寫；所有本工具產物使用新檔名，既存檔／symlink 一律拒絕覆寫。
- **原音優先、raw 原樣留存**。參考資料仍須依 Step 0 核對同場、版次與角色；其他場講記只是旁證。只針對爭議 ID／時間窗做本地 ASR rescue，不為過關反覆整講重跑或改送未知雲端。
- `humanListened`、`humanProofread`、confirmed 只能依使用者實際確認版本與範圍；程式不推定、不寫回。`reviewNeeded=false` 但有 `uncertainty` 的句子另列，**不偷偷轉成已確認或改旗標**。
- strict／candidate、source/reference、獨立 Codex、exact index/context/mode、exact-head CI、正常 merge、同 main SHA Acceptance／Pages、原入口真瀏覽器與原生下載驗收 **全部保留**。此工具不呼叫 reviewer、不跑音訊、不下載、不上傳、不發布、不認證 evidence 真偽，也不替代 P0 disclosure／ledger／release gates。

## 六階段與停點

| 階段 | 必備產物／動作 |
| --- | --- |
| `source-ready` | 完成來源預檢；固定原音與 raw ASR、引擎／參數／chunks。raw 未到時只能留下 BLOCKED intake，不能產生本工具的 source-ready 證據檔。 |
| `asr-usable` | 操作者核對時間軸、首尾、密度／幻覺與缺口，保留實際報告與限制；只做必要局部救援。 |
| `edited` | 標準單趟整編、專名核字、自然段、來源分歧、待核旗標與 ledger 一次收斂；正文單一 writer。 |
| `body-frozen` | 固定 canonical session JSON、正文與 ledger digest；不先做大量手寫揭露／摘要／正式送審包。 |
| `review-ready` | 從 session 自動衍生待核 JSON／Markdown；凍結後生成摘要，再固定最終 session 快照。既有三線 evidence、實測與 exact-index 送審包備齊後才正式終審。 |
| `released` | 真正完成發布專則所有外部驗收後，才附那些真實證據登記；本工具不自動判定發布成功。 |

`advance` 不可跳階或倒退；有些階段要求非空 evidence 檔，但只驗其存在及 hash，**不解讀成 PASS**。缺能力留 checkpoint／BLOCKED，不造證據。早期 reader／disclosure 定向檢查保留，但不反覆當正式終審。

## 可執行 CLI（Python 3，只有 stdlib）

在 repo 根執行：

```sh
python3 scripts/transcription_checkpoint.py --help
python3 scripts/transcription_checkpoint.py advance --help
python3 -m unittest discover -s tests -p 'test_transcription_checkpoint.py' -v
```

以下 `$EVIDENCE` 必須是 repo 外本機私有目錄；使用實際任務值，不提交來源 manifest、音訊、private paths、草稿或產物。範例不代表已執行 ASR／聽核。工具輸出權限為 `0600`，但父目錄／備份／ACL 的隱私仍由操作者負責。

### 1. 固定本機來源

先以編輯器在 `$EVIDENCE/source-spec.json` 保存真實資料，例如：

```json
{
  "taskId": "T-20261202-CHAOSHENG-04",
  "sessionId": "session_04",
  "origin": "gx10",
  "audio": "/home/henry/work/chaosheng-disclosure/inbox/2026.12.01 印度朝聖法師開示（正覺大塔）.mp3",
  "rawAsr": ["raw/chunk-00.json"],
  "engine": "填實際引擎及版本，不填預定引擎",
  "params": {"record": "填實際參數；歷史缺漏明寫 unknown，不虛構預設值"},
  "chunks": [{"start": 0, "end": 600, "rawIndex": 0, "note": "填真實輸入音窗；此處僅格式示例"}]
}
```

`audio`／`rawAsr` 相對路徑以 **spec 所在目錄** 為基準；每個 chunk 的 `rawIndex` 為 `rawAsr` 的零起算索引，`start/end` 為秒。原音與 raw 必須是不同的非空檔，raw 不可只有空白；多檔 raw 各自雜湊，engine／params／chunks 缺漏即阻擋。可以在額外欄位記錄完整 coverage、實際 duration、參數未知、原本輸入音窗未知及本次只記辨識段涵蓋範圍，**不得由有 hash 推論音訊已覆蓋**。工具不解碼音訊、不強制特定 ASR JSON 格式；空白以外的檔案格式與內容仍需來源稽核。

Mac fallback 用 `origin: "mac-fallback"`，同樣必備原始 ASR 輸出及真實引擎／參數／chunks；只有備援校稿稿時必須阻擋，不能將修訂稿重新命名成 raw。

```sh
python3 scripts/transcription_checkpoint.py source \
  --spec "$EVIDENCE/source-spec.json" --out "$EVIDENCE/01-source.json"
python3 scripts/transcription_checkpoint.py verify --checkpoint "$EVIDENCE/01-source.json"
python3 scripts/transcription_checkpoint.py advance \
  --previous "$EVIDENCE/01-source.json" --phase asr-usable \
  --evidence "$EVIDENCE/asr-check-report.json" --out "$EVIDENCE/02-asr.json"
```

### 2. 整編前 raw 快照、整編後凍結

```sh
python3 scripts/transcription_checkpoint.py raw-snapshot \
  --session "$SESSION" --out "$EVIDENCE/raw-before.json"
# 按現行標準工具整編，rawText 不改。
python3 scripts/transcription_checkpoint.py check-raw \
  --session "$SESSION" --track "$EVIDENCE/raw-before.json"
# 有合法拆／併句時才加 --allow-resegment，檢查全文 rawText 逐字串接不變。
python3 scripts/transcription_checkpoint.py advance \
  --previous "$EVIDENCE/02-asr.json" --phase edited \
  --evidence "$LEDGER" --out "$EVIDENCE/03-edited.json"
python3 scripts/transcription_checkpoint.py advance \
  --previous "$EVIDENCE/03-edited.json" --phase body-frozen \
  --session "$SESSION" --ledger "$LEDGER" --out "$EVIDENCE/04-freeze.json"
```

`$SESSION` 與 `$LEDGER` 必須是真實非空 JSON。sessionId 必須吻合 source spec；ledger 可為非空 object／array，不代替課程 ledger schema／split 稽核。`check-raw --allow-resegment` 只保證串接文字不變，不驗拆句的原 ASR ID 映射、時碼、說話者；這些仍須專用 split ledger 與來源稽核。不能用它證明已辨識的文字涵蓋整段音訊。

**失效規則**：canonical JSON 採排序 key、無多餘空白、UTF-8、拒絕重複 key／NaN。freeze 同時存完整 session、排除頂層 `contentOverview` 的保守 body 投影、ledger 三個 digest。任一實際值變動（包括 summary、flags、metadata、rawText、時間）都讓 freeze 及其下游失效；單純 JSON 縮排／key 排序不使 freeze 失效。所有 private source／spec／階段 evidence 以原檔 bytes hash 重驗。

**摘要順序**：先凍結正文，才生成摘要 sidecar；整合摘要回 session 後，從仍有效的 `03-edited.json` 建立 **新檔名的最終 freeze**，檢查 `body_sha256` 與舊 freeze 相同；若正文也變了，重新做受影響的整編／稽核。不覆寫舊 freeze、不沿用舊導讀／送審 receipt。這個保守策略讓摘要變動也失效完整 session 快照，但不要求重做原音 ASR。現有摘要工具若提早執行，應先視為草稿，不作正式證據。

### 3. 待核資料單一來源與衍生 receipt

```sh
python3 scripts/transcription_checkpoint.py pending --session "$SESSION" \
  --freeze "$EVIDENCE/04-freeze.json" --out "$EVIDENCE/pending.json"
python3 scripts/transcription_checkpoint.py pending --session "$SESSION" \
  --freeze "$EVIDENCE/04-freeze.json" --format markdown --out "$EVIDENCE/pending.md"
python3 scripts/transcription_checkpoint.py verify-derivative \
  --receipt "$EVIDENCE/pending.md.receipt.json"
```

直接從明示 `reviewNeeded=true`／`reviewRequired=true` 計算去重句數，輸出 ID、起迄、reviewNote／uncertainty；從 `qualityReview.consolidatedReview.sourceDivergences` 複製全部來源分歧，從 `_meta.speakerMarking.untranscribedGaps` 複製缺文區間。**不讀人工快取的 reviewNeededCount、不靠備註猜旗標、不把分歧數加進待核句數**；可將這份輸出提供 P0 context builder／公開揭露工具，不另寫第二份手算統計。

支援三種明確正文 schema：頂層 `paragraphs[].sentences[]`（含朝聖第三講實際 schema）、`transcript.paragraphs[].sentences[]`、頂層 `sentences[]`。多個正文容器／未知 schema／重複 ID／非法時間／非布林旗標 fail closed，請新增明確 adapter 與測試，不改造原 session。非上述欄位的 pending／gap schema 不宣稱已覆蓋。

每份衍生檔旁自動保存 `.receipt.json`，綁原 session bytes、canonical session、輸出 bytes，指定 `--freeze` 時另綁 freeze 及 ledger／來源鏈。無 freeze 仍能做早期盤點，但 **不能聲稱已凍結**。原檔 bytes 變動（即使只改縮排）會保守使衍生 receipt 失效。Markdown 用縮排 JSON 保留全部 notes，不將原文注入 HTML。輸出不是已渲染的 readerNotice；公開頁及原生下載仍須真瀏覽器驗收。

### 4. 正式失敗兩次後，先根因 checkpoint

正式 review **之前** 先執行：

```sh
python3 scripts/transcription_checkpoint.py attempt-ready \
  --freeze "$EVIDENCE/04-freeze.json" --revision "$EXACT_REVIEW_REVISION"
# 有既存紀錄必須加 --history "$EVIDENCE/attempt-02.json"；不可換 taskId 或丟棄歷史重置額度。
```

`$EXACT_REVIEW_REVISION` 使用現行送審包的精確版本識別（HEAD＋index tree／diff digest 等）；本工具只綁定字串，Git 真值與獨立 Codex receipt 仍由發布工具核對。每次實際正式結果另存 findings JSON（不是本工具產生的 reviewer 輸出）：

```json
{
  "revision": "精確受審 revision",
  "session_sha256": "freeze.snapshot.session_sha256 的真值",
  "findings": [{"id": "實際 finding ID", "note": "實際缺陷與定位"}]
}
```

```sh
python3 scripts/transcription_checkpoint.py attempt \
  --freeze "$EVIDENCE/04-freeze.json" --revision "$EXACT_REVIEW_REVISION" \
  --findings "$EVIDENCE/findings-01.json" --outcome failed \
  --out "$EVIDENCE/attempt-01.json"
# 第二次加 --history attempt-01.json，寫全新 attempt-02.json。
```

累積兩個未處理正式失敗後，`attempt-ready` 與 `attempt` 都阻擋下一輪，包含企圖直接登記 passed。先保存 root-cause JSON：

```json
{
  "revision": "已修復的精確 revision",
  "failureIds": [1, 2],
  "cause": "具體根因，不是再試一次",
  "action": "定向修正／regression 與 owner／下一條命令",
  "resolution": "修正結果與仍有限制；不可只填 waived",
  "evidence": ["實際修正 diff 或測試 log 的本機路徑"]
}
```

下一次 preflight 與正式結果登記都加 `--history ... --root-cause ...`。failureIds 必須涵蓋全部未處理失敗，revision 必須吻合，cause／action／resolution 非空、evidence 真實存在且非空。根因紀錄只是允許 **下一次嘗試**，不是 waiver／PASS；內容是否具體、修復證據是否成立由 owner／獨立 reviewer 判斷，程式不認證自由文字真偽。後續再累積兩次失敗須新根因 checkpoint。

歷史以逐輪新檔及 predecessor hash 維護，findings／freeze 檔／根因與修復證據被改動即失效。舊輪的 session 可以合法演進，不要求舊 freeze 對今天內容仍有效。缺乏實際計量的 usage 記 unknown；不能將「只重做受影響檔」宣稱成實測成本降幅。

## 覆蓋與交接限制

- 這是本機明示 CLI 與操作契約，**不是不可繞過的 Git hook／CI enforcement**。本變更已加入 `npm run test:checkpoint` 與 Completion Acceptance 的 Python unittest 步驟；CI 只測合成／既有可公開 schema fixture，不讀取私人原音。每份真實逐字稿的 source／freeze／attempt CLI 仍由 owner 依此規約執行、保存及讀回驗證，不能把 unittest 通過冒稱每講自動通關。
- P0 disclosure 是保守靜態檢查，並非瀏覽器 computed-visibility 證明。未支援的 stylesheet／inline CSS 會回 `BROWSER_VERIFICATION_REQUIRED`；須使用真瀏覽器核對後完善受測支援，不能靠移除提示／放寬 gate 略過。
- checkpoint、receipt 不是簽章；可被有檔案寫入權的人重建，不能認證提供者／授權／人工／正式 reviewer。budget 需保留同一 task/session 歷史，不能以刪檔或新工作目錄繞過。
- 來源是私人本機路徑，不做任何 external calls／uploads。manifest、pending 可能含未公開文字，只保存在授權私有目錄；對外僅分享經核准安全摘要。
- 交接附 task／session、精確來源與成果 revision／hash、目前 phase、freeze／derivative 是否有效、待核輸出／根因歷史路徑、實際已過 gates、NOT_RUN／BLOCKED、下一條可執行命令。未來講次先走此路由，不為湊完整而回填虛假歷史 evidence。
