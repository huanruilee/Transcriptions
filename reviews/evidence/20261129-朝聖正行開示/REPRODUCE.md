# session_02／session_03 證據與重現方式

本目錄保存第二講（2026.11.30 初轉法輪塔）與第三講（2026.11.30 第一次問答）從音檔到正文的可核對證據。所有檔案都隨正文同批提交，可由下列步驟重跑驗證。

## 檔案

| 路徑 | 內容 |
|---|---|
| `raw_asr/session_02.raw_asr.json` | whisper large-v3-turbo 原始輸出，512 段，未修改（複辨音窗另用 full large-v3） |
| `raw_asr/session_02.cleaned_asr.json` | 清理後 488 段（去 chunk 重疊、去同文回聲、clamp 起點） |
| `raw_asr/session_02.cleaning_report.json` | 清理統計（repeatRunsRemoved 1、overlapRemoved 48、clampedStarts 6、rescueWindows 1） |
| `raw_asr/session_02.sha256` | raw／cleaned ASR 與 cleaning report 的 sha256（音檔雜湊見課程 `audio_map.json`） |
| `session_02_build/fullv3_windows_{a,b,c}.json` | 30 個 large-v3 複辨音窗（a 15、b 5、c 10）逐字輸出 |
| `session_02_build/rescue_window_3720_4026.json` | 尾段救援窗 3720.5–4026.0s 輸出（removed 14／inserted 41） |
| `session_02_build/correction_ledger.json` | **由 `rebuild_ledgers.py` 生成**：逐句 ASR→正文對照、刪除段、規則表、待核清單 |
| `rebuild_ledgers.py` | 從上列輸入重建 ledger 與 `PENDING_REVIEW` 的 session_02 段 |
| `raw_asr/session_03.raw_asr.json`／`.cleaned_asr.json`／`.cleaning_report.json`／`.sha256` | 第三講原始 ASR 415 段、清理後 415 段、清理報告與雜湊 |
| `session_03_build/qa_fullv3_windows.json`／`qa_fullv3_windows_b.json` | 32 個 large-v3 複辨音窗（22＋10）逐字輸出，含 `srcSha256`／`clipDuration` |
| `session_03_build/correction_ledger.json` | **由 `rebuild_ledgers.py 03` 生成**：87 處句級改動（69 實質改字、18 標點／簡繁）、規則 59 條、32 音窗、38 句待核、6 筆來源與正文差異（①s03_k 1955.10–1982.10s 比較句重複與「辖满一大难得吗」一問；②s03_u 3112.74–3123.8s「名言有，聖義無」整段；③s03_u 3123.8–3130.26s「所以他讲的时候」前段；④s03_v 3183.54–3193.36s 多「所以」二字；⑤尾端 3774.64–3779.396s 無 ASR 段（其中 1.46s 判為非靜音）、重轉作「好，那就這樣」；⑥s03_f 1270.86–1272.58s「其實這個部分」與正文「其實這才算是」語意不同） |

## 重現

```bash
cd <repo>
python3 reviews/evidence/20261129-朝聖正行開示/rebuild_ledgers.py all   # <session>|all；需 opencc：用 transcription-web venv 的 python
node scripts/check_session.mjs --file "courses/20261129-朝聖正行開示/sessions/session_02.json" --strict
node scripts/check_session.mjs --file "courses/20261129-朝聖正行開示/sessions/session_03.json" --strict
npm run audit:reading-quality -- "courses/20261129-朝聖正行開示"
node scripts/content_overview_pipeline.mjs --session "20261129-chaosheng-zhengxing/session_02" --force --apply
node scripts/content_overview_pipeline.mjs --session "20261129-chaosheng-zhengxing/session_03" --force --apply
```

`rebuild_ledgers.py` 只讀輸入、只寫 ledger 與 PENDING_REVIEW，不碰正文；因此它可以重複執行，結果決定於當下的 `session_NN.json`。本版支援 02 與 03，無參數等同 `all`。

## 邊界

- 早期建置腳本（`correct_session_02.py`、`update_course_docs_02.py`）已移除：它們會產出舊的 GitHub Pages 音檔網址與舊待核數，與最終候選不一致。現行唯一重現入口是 `rebuild_ledgers.py`。
- 第三講 `rawText` 保留 cleaned ASR 原字（僅簡→繁 s2twp；標點字元沿用半形原樣，合併段僅在前段以逗號結尾時保留該逗號為段界）；第二講的 rawText 正規化敘述以該講自身 metadata 為準，不在本檔範圍；`text` 的 lexical 改動逐條記於 ledger `sentenceCorrections`，純標點／簡繁改動逐條列於 ledger `scriptPunctuationCorrections`，實詞改動列於 `sentenceCorrections`。
- 未做 diarization；切段與救援窗接縫的秒級空白未回聽確認，故 `untranscribedGapCount`／`untranscribedGapSeconds` 為 null，不宣稱已核實。
- 第三講的 32 個音窗皆由公布音檔 `session_03.mp3`（sha256 `c4103d26…54bc9`）依窗區間裁切重跑，輸入雜湊記於 `qa_fullv3_windows*.json` 的 `srcSha256`；其中 1234–1264s 那一窗剝除提示詞回聲後不足 12 字，記為不可用，不作為改字依據。
- 第三講 cleaned ASR 415 段對應正文 321 句（ledger `segmentCoverage` 逐段字面比對：415／415 段文字完整出現於正文 rawText，0 段漏字）（少 94 段：2 段短促應答併入同句、28 段逗號接續合併、64 段中途斷開合併），差的 2 段是併入同一句的短促應答（「好，」「嗯？」），字面已收入正文，故 `removedSegments` 為 0；來源與正文另有 6 筆差異（ledger `sourceDivergences` 逐筆列出，皆已公開）：①`s03_k` 1955.10–1982.10s 比較句重複與「辖满一大难得吗」一問（正文未收）；②`s03_u` 3112.74–3123.8s「名言有，聖義無」整段（正文未收）；③`s03_u` 3123.8–3130.26s「所以他讲的时候」前段（正文未收）；④`s03_v` 3183.54–3193.36s 多「所以」二字（措辭差異）；⑤尾端 3774.64–3779.396s 無 ASR 段（其中 1.46s 判為非靜音），重轉作「好，那就這樣」，內容未定；⑥`s03_f` 1270.86–1272.58s「其實這個部分」與正文「其實這才算是」語意不同。①–④、⑥ 對應句與 ⑤ 所屬的 seg-0415 皆標 `reviewNeeded`，未自行補寫。
