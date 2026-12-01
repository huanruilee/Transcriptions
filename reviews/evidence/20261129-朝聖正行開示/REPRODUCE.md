# session_02 證據與重現方式

本目錄保存第二講（2026.11.30 初轉法輪塔）從音檔到正文的可核對證據。所有檔案都隨正文同批提交，可由下列步驟重跑驗證。

## 檔案

| 路徑 | 內容 |
|---|---|
| `raw_asr/session_02.raw_asr.json` | whisper large-v3-turbo 原始輸出，512 段，未修改（複辨音窗另用 full large-v3） |
| `raw_asr/session_02.cleaned_asr.json` | 清理後 488 段（去 chunk 重疊、去同文回聲、clamp 起點） |
| `raw_asr/session_02.cleaning_report.json` | 清理統計（repeatRunsRemoved 1、overlapRemoved 48、clampedStarts 6、rescueWindows 1） |
| `raw_asr/session_02.sha256` | raw／cleaned ASR 與 cleaning report 的 sha256（音檔雜湊見課程 `audio_map.json`） |
| `session_02_build/fullv3_windows_{a,b,c}.json` | 30 個 large-v3 複辨音窗（a 15、b 5、c 10）逐字輸出 |
| `session_02_build/rescue_window_3720_4026.json` | 尾段救援窗 3720.5–4026.0s 輸出（removed 14／inserted 41） |
| `session_02_build/correction_ledger.json` | **由 `rebuild_ledger.py` 生成**：逐句 ASR→正文對照、刪除段、規則表、待核清單 |
| `rebuild_ledger.py` | 從上列輸入重建 ledger 與 `PENDING_REVIEW` 的 session_02 段 |

## 重現

```bash
cd <repo>
python3 reviews/evidence/20261129-朝聖正行開示/rebuild_ledger.py   # 需 opencc：用 transcription-web venv 的 python
node scripts/check_session.mjs --file "courses/20261129-朝聖正行開示/sessions/session_02.json" --strict
npm run audit:reading-quality -- "courses/20261129-朝聖正行開示"
node scripts/content_overview_pipeline.mjs --session "20261129-chaosheng-zhengxing/session_02" --force --apply
```

`rebuild_ledger.py` 只讀輸入、只寫 ledger 與 PENDING_REVIEW，不碰正文；因此它可以重複執行，結果決定於當下的 `session_02.json`。

## 邊界

- 早期建置腳本（`correct_session_02.py`、`update_course_docs_02.py`）已移除：它們會產出舊的 GitHub Pages 音檔網址與舊待核數，與最終候選不一致。現行唯一重現入口是 `rebuild_ledger.py`。
- `rawText` 保留 ASR 原字（僅標點正規化與簡繁轉換）；`text` 的 lexical 改動逐條記於 ledger `sentenceCorrections`，純標點／簡繁差異只計數（`scriptOrPunctuationOnly`）；其中語意仍有疑者同步標 `reviewNeeded`，例行正字不標）。
- 未做 diarization；切段與救援窗接縫的秒級空白未回聽確認，故 `untranscribedGapCount`／`untranscribedGapSeconds` 為 null，不宣稱已核實。
