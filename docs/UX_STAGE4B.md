# Reader UX Stage 4b：裁決事件本機回寫

本階段延伸 [Stage 4a](UX_STAGE4A.md)，保留事件匯出後備。單人本機工具，不核定正文為已確認版。正式發布仍依 [發布驗收專則](RELEASE_ACCEPTANCE.md)。

## 啟動與操作

在希望回寫的 repo 工作區執行：

```sh
python3 scripts/sync_server.py --host 127.0.0.1 --port 9091
```

後端預設目標是腳本所在 repo；啟動時可用 `ADJUDICATION_REPO_ROOT=/absolute/fixture/repo` 指定隔離目標。請核對工作區與分支，勿在 main 操作。前端僅連 `http://127.0.0.1:9091`。

開啟閱讀器 `?adjudicate=1`，填裁決者、做裁決，按「產生事件 JSON」，再按「送交本機事件後端」。下載、複製與送出使用相同事件快照；再次產生不會重建 ID，變更裁決或裁決者才失效。送出中按鈕停用。結果列出 applied、skipped、rejected 計數與拒絕原因。成功只代表寫入本機工作區，尚未 commit/push；必須檢視 `git diff`。

離線或失敗時保留 JSON。若送出後斷線，回寫狀態未知，先看 diff，再以同一快照重送確認。不能重新產生另一批 ID 來重試。

## CLI 與事件契約

```sh
python3 scripts/adjudication_events.py /path/events.json
python3 scripts/adjudication_events.py /path/events.json --root /absolute/fixture/repo --apply
```

預設 dry-run，無 session 或 ledger 寫入。輸入陣列或僅有 `events` 欄位的物件；HTTP POST `/api/adjudication-events` 只接受陣列。輸出結構化 JSON：success、dryRun、results、changedFiles、recomputeRequired；失敗 CLI exit 1、HTTP 422。

事件必填且只允許：eventId、courseId、sessionId、sentenceId、start、wrong、correct、expectedTextHash、decision、basis、decidedBy、decidedAt。未知欄位拒絕，旁註不進 payload 或 ledger。eventId 為 UUID；decidedAt 為含時區的 ISO 日期時間。decision 為 change、keep、pending-listen；basis 為 listened、lexicon、text。start 只作紀錄，不用來模糊尋句。

courseId 必須唯一對應 catalog 的明確 path；缺 path 不推測。sessionId 僅英數、底線、連字號，精確對應 `sessions/session_<id>.json`；sentenceId 唯一精確比對。所有目標解析後必須在 courses 下，拒絕符號連結。

每筆 expectedTextHash 驗證本批開始前的 text exact UTF-8 SHA-256。同批同句最多一筆新的 change（其餘 keep、pending-listen 可並存）；重複相同事件可略過。change 將所有 wrong 換成 correct，wrong 不得空白、相同或未出現。change 也會拒絕 `config/locked-sessions.json` 列出的鎖定講次。rawText、句界、時間戳與其他資料欄位保持不動。僅改動的 session 以 indent=2、ensure_ascii=False 重新序列化；原有縮排或結尾換行可能產生額外格式差異。

## Ledger、原子性與復原

Ledger：`reviews/adjudication-events/applied-events.jsonl`，每行包含 eventId、event 全文、result、appliedAt、beforeTextHash、afterTextHash。不包含候選上下文或旁註。keep、pending-listen 也記錄，只有 change 改 text。相同 UUID 與相同內容重送為 skipped-duplicate；同 UUID 不同內容整批拒絕。UUID 大小寫變體視為同 ID。

先驗證整批，再寫 session 與 ledger；任一驗證失敗完全不寫。CLI 與後端共用同一 Python 實作，以 repo root 的系統暫存鎖序列化；每檔使用暫存檔、fsync、rename，處理一般寫入錯誤時還原已寫檔案。這不是檔案系統跨檔交易：程序被強殺、斷電或同時有其他工具改檔時，需人工核對 session 與 ledger。操作期間勿另用編輯器或其他 writer 改相同檔案。

先備份匯出 JSON，檢視 session 與 ledger 的 `git diff`。若要撤銷尚未提交的一批，須同時恢復對應 session 及 ledger；單獨刪 ledger 會失去冪等保護。不可為通過 hash 檢查而強制改 hash；正文已改則重新檢查候選並裁決。本變更不提交 ledger 實例與真實課程更動。

## 衍生資料與發布前必做事項

回寫刻意只改目標 text，CLI 與 HTTP 的 `recomputeRequired` 明列後續工作：

- `contentOverview` 引句與 sourceDigest：依 [正式流程](TRANSCRIPTION_WORKFLOW.md) §5 審查並同步；用 `scripts/content_overview_pipeline.mjs` 查核，不得只改 digest 掩蓋過期摘要。
- 候選 sidecar：`node scripts/adjudication_sidecar.mjs /scratch/output`；正式 build 自動重建。
- 閱讀器搜尋資料與發布匯出：`npm run build:v2`；搜尋工具另見 `scripts/search_index.mjs`。講記、來源對齊與匯出引用須逐一核對。
- 日期與發布 metadata：檢查 `scripts/course_correction_dates.mjs` 所需同步，再走正常閱讀預檢與發布流程。

這些是待辦，endpoint 不會冒充已同步。keep、pending-listen 與純重送不產生正文重算工作。

## 安全邊界

新 endpoint 僅接受 loopback peer、正式站 Origin `https://huanruilee.github.io` 或 HTTP localhost/127.0.0.1/IPv6 loopback dev Origin，並要求 `X-Adjudication-Events: 1`。OPTIONS 僅對允許來源回 CORS，不使用星號。缺 Origin 也拒絕。最多 262144 bytes、200 筆事件；不接受 chunked body。這是單人本機瀏覽器邊界，不能抵擋已能執行本機程式的攻擊者。

既有 endpoint 仍預設 bind 0.0.0.0 且 CORS 星號，保留既有用法，未在此階段更改。建議以 `--host 127.0.0.1` 啟動，後續另案收緊舊 endpoint。沒有新增分析、追蹤或第三方請求。
