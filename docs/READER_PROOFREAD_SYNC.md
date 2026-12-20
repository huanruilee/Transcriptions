# 閱讀器本機校訂與 GitHub 交付

本機修改不會自動上線。閱讀器沒有可寫入的雲端後端，不會上傳使用者文字。同步狀態的「本機已存」只表示此瀏覽器的 localStorage 寫入成功，不表示 GitHub 或正式站已更新。清除網站資料、私密視窗關閉或瀏覽器儲存配額不足，都可能影響本機副本，請及時匯出。

## 校訂、草稿及離線

每句「✎ 編輯」在原位置開啟 textarea；Enter 儲存、Esc 取消、Shift+Enter 換行，Tab 可移到下一操作。原始 rawText 唯讀。原生雙擊會開啟編輯，即使瀏覽器同時選取了單詞。拖曳選字仍可使用：指標移動超過 5px 才視為拖曳，拖曳結束後 650ms 內忽略誤觸的 dblclick；下一次 pointerdown 會清除此保護，允許新的雙擊編輯。亦可直接按編輯或以鍵盤 Enter 開啟。

有內容的改字草稿會自動保存，切換講次再回來可恢復。空白內容不可確認為修正。取消會刪除該講草稿；改字寫入失敗時保留編輯器及文字，使用「重試」或匯出保全。未改字的接受／確認仍可移至下一待核，但寫入失敗會保留警告、離開提醒與 Undo／重試入口。來源正文更新而不再相符的草稿／修正不會自動套用。

狀態顯示圖示及文字，並以 aria-live polite 公告：

| 狀態 | 顯示及意義 |
| --- | --- |
| — | ○ 未修改：該句沒有本機改字或儲存中的草稿（中性顯示，不是未儲存狀態） |
| unsaved | ✎ 未儲存：編輯中的文字與已儲存文字不同 |
| local | ✓ 本機已存（尚未回寫 GitHub） |
| queued | ☷ 離線：已排入本機佇列 |
| syncing | ⟳ 同步中（重試本機儲存） |
| failed | ⚠ 失敗：本機儲存未完成，可重試 |
| synced | 保留型別，沒有可達轉移；沒有後端時不會顯示已存雲端 |

離線修改同時存入本機修正及交付佇列。online 事件與「重試」只重試本機寫入，**不會清空尚未回寫 GitHub 的佇列**。一般線上修正也加入交付佇列，避免把本機儲存誤當完成交付。下載修正 JSON 不會清空佇列；「尚未回寫 GitHub，請匯出 JSON」的文字提醒持續顯示，但已成功寫入本機的修正及佇列不會阻擋導覽。只有真正未儲存的內容（編輯草稿與已存文字不同，含對應的持久草稿）或本機寫入失敗才觸發 beforeunload／切換講次或課程的可取消提示。成功儲存並清除草稿後不再提示；是否顯示原生 beforeunload 對話框由瀏覽器決定。

## 匯出、PR 與上線

1. 按「下載修正 JSON」，或「匯出本機佇列」（含其他講次的未交付修改）。兩者都使用既有 `version:1`、`exportedAt`、`corrections[]` 格式。
2. 將 JSON 交給有授權的 agent，存入 repo 的 `reviews/reader-proofread/<task-id>/` 作為審查來源。這是建議的新交付目錄，尚無自動 ingestion 或自動套用腳本。
3. Agent 核對 course/session/segId、原始正文、來源版本與專名，依 [逐字稿流程](TRANSCRIPTION_WORKFLOW.md) 及 [發布驗收專則](RELEASE_ACCEPTANCE.md) 編修。**不得覆寫 rawText**，不得把「接受」當作已人工回聽核定。
4. Agent 開 PR，CI 綠及獨立審查後依授權正常 merge，再驗正式站。**本機修改不會自動上線**；本機顯示或匯出不是發布證據。

佇列目前沒有自動判定 PR merge 或回寫完成的能力，請保留匯出副本。多講次佇列可交由 agent 按 course/session 分組處理；閱讀器單講匯入只接受目前講次，跨講 JSON 會整份拒絕。

## 可預覽匯入與版本衝突

「匯入修正 JSON」先驗 version、必填字串、非空正文、action、日期、course/session、唯一 segId 及 originalText 與目前 repo 正文一致。錯誤時不套用。匯入的 rawText 或其他額外欄位不會寫入原始資料。

預覽顯示「將覆蓋 N 句」、既有修正數與文字衝突數，可取消。確認後先備份舊版，再套用新版；每句「查看另一版本」可讀取另一版並切換，切換同樣先保留目前版。僅保留目前與另一版兩個槽位，並非完整歷史；再次匯入前應先匯出需要長期保留的版本。儲存失敗會停在失敗處並揭露錯誤，多句匯入不保證跨 key 原子交易。

## 與 PR #680 校核流程整合

本機狀態、草稿、匯入及佇列控制與 pipeline 的底部操作列並存。接受本句或成功儲存後會移至下一待核；「下一待核」只定位與聚焦，「上一句／下一句」則會選句並播放，缺少可靠時間軸時不跳播。原生雙擊、Enter／Esc 與 IME 保護維持有效。定位閃爍使用既有主題高亮色，避免深色主題狀態文字失去對比；手機側欄與遮罩位於底部操作列之上，最後一講仍能實際點選。

底部列保留播放／重播、暫停、單句循環、連續播放及速度控制。速度清單為 0.75／1／1.2／1.25／1.5／2 倍，與播放器偏好雙向反映；播放器回傳更新不會重複發送 rate 事件。音訊失敗顯示該句重試入口。續校位置、篩選、捲動位置、速度與修正 JSON 的下載／複製時間存於獨立的 `reader-proofread-position:v1` 記錄；「繼續」可恢復同講或切回上次講次。已還原的改字草稿仍保留於原位置。

Undo 保留目前面板最後一步決定；回復舊校訂或撤銷第一筆決定時，同時更新舊 correction key、狀態與佇列，其他課程的佇列不受影響。匯入或切換另一版本也可 Undo，會連同另一版本槽位一起還原；多句匯入只 Undo 最後套用的一句。刪除／版本還原寫入失敗會標示失敗並供重試；新的決定會取消已被取代的舊刪除重試。正文寫入警告、草稿清除警告及續校位置警告分開顯示，不互相覆蓋。

「已匯出」只是本機修正 JSON 已下載／複製的紀錄，不代表回寫 GitHub。新決定、Undo、匯入或版本切換會清除該紀錄。續校位置與已存修正、交付佇列一樣，不是阻擋離開的草稿。

## 儲存相容性

| key | JSON 值 |
| --- | --- |
| `reader-proofread:v1:` + `JSON.stringify([course,session,id])` | 既有 correction，欄位不變 |
| `reader-proofread-queue:v1` | `{version:1,corrections:Correction[]}`，跨講交付佇列，以 course/session/segId 更新同項 |
| `reader-proofread-draft:v1:<course>:<session>` | `{version:1,id,text,originalText}`，每講一份草稿 |
| `reader-proofread-alt:v1:` + `JSON.stringify([course,session,id])` | 與既有 correction 格式相同的另一版 |
| `reader-proofread-position:v1` | pipeline 原有的 `{course,session,segId,onlyAwaiting,scrollY,speed,exportedAt,continueRequested?}` 續校記錄 |

`Correction` 欄位仍為 `course/session/segId/originalText/correctedText/action/time`。原有 key、匯出格式及 localStorage 資料可繼續讀取。本次未新增 analytics、第三方 script 或文字上傳 API。
