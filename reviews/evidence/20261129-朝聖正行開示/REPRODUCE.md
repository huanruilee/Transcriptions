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

---

# session_05：切句共用起點的修正（詞級時間戳，2026-12-02）

## 問題（Codex P2，PR #555）

`session_05_build/build_session.py` 先在標點層切句，再把「覆蓋到的 ASR 段」的 `start`／`end` 蓋到每一句：

```python
start = segs[covered[0]]['start']
end   = segs[covered[-1]]['end']
```

whisper.cpp 在找不到停頓時會退化成 28–30 秒的粗段，一段裡含好幾句，於是同一段被切出的 `seg-XXXX`、`seg-XXXX-2`… 共用同一個 `start`（第 5 講 38 組、100 句）。`src/composables/useTimeSync.ts::findSentenceIndexByTime` 是 upper-bound 二分搜尋，同一個 start 只會命中最後一句：前面幾句在同步播放時永遠高亮不到，seek 也全部跳到同一位置。第 1–4 講為 0 組，故這是第 5 講切句流程的產物。

## 採用的規則（(b) 由音窗證據取得子句邊界，不是字數比例）

`raw_asr/session_05.raw_asr.json` 只有段級時間戳，段內沒有可用邊界，因此不從它推。改為對同一份已公布音檔（sha256 `cd0790a3…`）重跑詞級辨識：

1. `collect_split_word_timings.py`：對每個共用起點組，用 ffmpeg 切出「母段起點 −0.75s ～ 母段終點 +0.75s」的音窗，交給 GX10 whisper 服務容器內的 faster-whisper large-v3-turbo（`word_timestamps=True`，服務端點本身不輸出詞級時間，故直接驅動同一個模型）。全部音窗寫入單一檔 `session_05_build/timings/words.json`：共同欄位（音檔路徑與 sha256、模型路徑、參數、說明）＋每個 group 的窗界、句子 id、模型的逐段文字與逐詞 `[詞, 起, 訖]`。逐詞機率未保留（未用於邊界計算）。單一審查批次的 staged diff 上限為 256 KB，故證據檔以 minified JSON 提交；`--compact-existing` 可把含完整容器回應的舊檔轉成同一格式。
2. `apply_split_timing.py`：把交付的句子文字（OpenCC t2s）與詞流做單調字元對齊（`difflib`），邊界取「前句最後一個**已匹配且有語音**的字」與「後句首字」之間：
   - 兩詞之間實測間隔 ≥ `SILENCE_MIN` → 取靜默中點，`boundarySource: "silence-midpoint"`（本講 46 句）。
   - 無靜默（詞與詞相連）→ 退到詞交界（後詞 `start`），`boundarySource: "word-edge"`、`gapAfter: 0`，**不宣稱靜默中點**（本講 16 句）。
   - 兩側字落在同一個詞內（不切詞就分不開）→ `fallback` 並記 `sharedWord`（本講 0 筆）。
   - 句尾正文與詞流不一致的字（如正文「成佛」對詞流「成果」、正文「不煩」對詞流「不反／除」）**不跳過**：被跳過的未匹配詞整段留在前句，邊界落在下一個已匹配詞的起點，逐句記於 `unmatchedChars`／`unmatchedWords`。
   - 逐句寫入 `before`／`after`、`boundarySource`、`gapBefore`／`gapAfter`（秒）、錨定詞 `anchor.leftWord`／`anchor.rightWord`，規則記於 `split_timing_ledger.json` 頂層 `rule`。

   落詞內檢查：本卡推導的 **62 個內部句界（124 個端點）落在任何詞的 `[start,end]` 內 = 0**（容差 1e-6 為浮點雜訊；`boundaryChecks.maxInternalWordIntrusionSec = 0.0`）。每組外緣（第一句 start、最後一句 end）維持原 ASR 段起點／終點不變，故 76 個外緣端點中有 40 個仍落在某個詞的發音區間內——這是 ASR 段級時間戳的既有不精確度，本卡未改，數字寫入 `boundaryChecks` 並在公開頁 `readerNotice` 揭露，**不宣稱 200 個邊界全部不在詞內**。
3. `finalize_session05.py` 新增兩道 fail-closed 關卡：①正文仍存在共用起點的句子組 → BLOCKED；②逐句比對正文 `start`／`end` 與 `split_timing_ledger.json` 的 `after`（容差 1e-6），不符即非 0 退出（只驗「起點相異」不夠：把某句移到另一個相異起點也會被這道關卡擋下）。相關數字由 ledger 衍生後寫進 `consolidatedReview.changes`。
4. `apply_split_timing.py` 對「已修正的正文」重跑時，先依 ledger 的 `before` 值還原修正前狀態再重放，因此產生器可重複執行：不會因為正文已無共用起點而把 ledger 的 `before` 覆寫成 0 組。`--check` 以此路徑重算，對正文與 ledger 兩者逐位元比對（`idempotent`／`ledgerMatches` 皆須為 true）。
5. 交付後正文已無共用起點，**收集計畫無法再從正文推得**：`collect_split_word_timings.py --from-ledger <split_timing_ledger.json>` 由 ledger 的 `sentenceIds` 把已拆開的子句折回母段，還原同樣的 38 個音窗，並逐窗與已提交的 `timings/words.json` 及 ledger `groups[].window` 核對；`--plan-only` 在核對後停止，不需 GPU 即可重現計畫。

## 重現

```bash
cd <repo>
# (1) 交付後重建收集計畫：不需要 GPU。正文已無共用起點，預設模式會直接退出，必須給 --from-ledger
/home/henry/projects/transcription-web/venv/bin/python \
  reviews/evidence/20261129-朝聖正行開示/session_05_build/collect_split_word_timings.py \
  --from-ledger reviews/evidence/20261129-朝聖正行開示/session_05_build/split_timing_ledger.json \
  --plan-only
# → {"planSource": "split_timing_ledger.json", "windows": 38,
#    "verifiedAgainstCommittedWords": true, "mismatches": []}

# (2) 真的要重跑詞級辨識：需 GPU／docker 存取 whisper-gpu-service 與 ffmpeg，音檔在 GX10 自托管目錄
python3 reviews/evidence/20261129-朝聖正行開示/session_05_build/collect_split_word_timings.py \
  --from-ledger reviews/evidence/20261129-朝聖正行開示/session_05_build/split_timing_ledger.json \
  --audio /var/www/remote-audio/20261129-chaosheng-zhengxing/session_05.mp3

# (3) 套用與驗證（需 opencc：用 transcription-web venv 的 python）
V=/home/henry/projects/transcription-web/venv/bin/python
B=reviews/evidence/20261129-朝聖正行開示/session_05_build
$V $B/apply_split_timing.py && $V $B/apply_split_timing.py --check
$V $B/finalize_session05.py && $V $B/finalize_session05.py --check
$V $B/apply_asr_dedup.py && $V $B/apply_asr_dedup.py --check
$V $B/render_lecture05_review.py courses/20261129-朝聖正行開示/sessions/session_05.json \
  courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html
(cd $B && $V -m unittest -q test_split_timing.py)
node scripts/check_sentence_timeline.mjs courses/20261129-朝聖正行開示
```

## 重複輸出膨脹（ASR dedup）pass

`asr_dedup_audit.json` 記錄 8 個疑似重複句的重跑證據：對每個句子的音窗（`start-0.4s`，長度＝句長＋0.8s）以**同一模型、不同解碼參數**（`beam_size=5`、`vad_filter=False`、固定 `initial_prompt`）在 `whisper-gpu-service` 容器（faster-whisper 1.2.1／CUDA int8）重新辨識一次，再逐句比對。

- `remove-duplicate` 5 句（`seg-0047`／`0098`／`0295`／`0403`／`0943-2`）：重跑只出現一次，原稿為連續重複或未完成重啟造成的膨脹 → 只刪除重複片段，**不新增、不改寫任何字詞**
- `keep-genuine-repeat` 1 句（`seg-1132`）：重跑同樣出現兩次「或許某一種學習根本不適合你」→ 判定為講者實際重述，保留
- `keep-possible-genuine` 1 句（`seg-0630-3`）：重跑只一次，但 6.52s 音窗容得下兩次短問句，保留
- `inconclusive` 1 句（`seg-0341`）：重跑輸出「词曲 李宗盛」（音樂／噪音幻覺），與原稿「座上的區域」×6 完全不一致 → 正文不動，維持待聽核
- 另將 `seg-1141`「西達多」統一為「悉達多」（本課程其餘 38 處均作「悉達多」），`rawText` 保留原字

邊界：同源重跑不是獨立模型、更不是人耳聽核；`rawText` 保留 ASR 原字作證據，`reviewNeeded` 39 句一句未解除。

```bash
$V $B/apply_asr_dedup.py            # idempotent；只刪不增
$V $B/apply_asr_dedup.py --check    # 已套用則 exit 0
(cd $B && $V -m unittest -q test_asr_dedup.py)
```

## 驗證與邊界

- `node scripts/check_sentence_timeline.mjs courses/20261129-朝聖正行開示`：五講皆 `sharedStartGroups=0`；第 5 講 481 句／481 個相異起點／`childIdSentences=62`（子句 id 保留，未改名）。同一支腳本對修正前的檔案會 FAIL（38 組），見 `tests/unit/sentenceTimelineReachability.test.js` 的正反兩向測試。
- `test_split_timing.py` 由 `split_timing_ledger.json` 的 before 值重建修正前狀態，再從 `timings/` 重放，必須逐位元回到交付的正文；並逐一驗證 62 個內部句界不落在任何詞的 `[start,end]` 內、兩個「正文與詞流句尾不一致」的反例（`seg-0834-4` start 3640.64 = 詞「果」的結束、`seg-0720-2` start 3009.84 = 詞「反」的結束；舊版分別切在詞內 0.11s／0.08s），以及「無靜默者不得宣稱靜默中點」。`test_finalize.py` 另證明把一句移到另一個相異起點會被擋；`test_attempt03.py` 的時間戳 pin 為「只有 ledger 記錄的句子可以移動，且必須等於 ledger 的 after」。
- 未改任何字詞、`rawText`、`reviewNeeded`（39 句不變）、段內句序、段落歸屬；`contentOverview.sourceDigest` 不變。相對已合併的第一輪（`9823c51`／merge `b1b466f`），本輪只改 9 句的時間；相對修正前（ledger `before`）共 100 句。
- 殘留限制（未解，不宣稱已解）：各組外緣仍是 ASR 段級時間戳。76 個外緣端點中有 40 個落在某個詞的發音區間內，若母段起點早於該句第一個詞（如 seg-0833 的「很不方便吧？」），該句時間窗仍比實際語音長；此與全篇其他句子（含第 1–4 講）同一種不精確度，未用字數比例憑空內縮，亦未改動外緣時間。相鄰句 `start < 前句 end`（多段覆蓋造成）在段落內由 85 處降為 29 處、全篇（含跨段）由 100 處降為 38 處，剩餘者不在本卡範圍。全程為模型詞級時間戳，不是人工聽核。

# session_06：第六講（2026.12.02 正覺大塔實修指導）建置（2026-12-03）

## 檔案

- `courses/20261129-朝聖正行開示/sessions/session_06.json`：710 句／89 段，`publicationState=candidate-review-required`
- `courses/20261129-朝聖正行開示/publications/lecture_06_quality_review.html`：讀者可見的待聽核清單（21 句）
- `reviews/evidence/20261129-朝聖正行開示/session_06_build/`：建置腳本與證據
  - `split_sentences.py`：ASR 詞級時間戳 → 句（全域終端標點切分，長跨度於逗號切分，句尾補終端標點）
  - `rules_06.json`／`correction_ledger.json`：98 條校字規則、161 處命中、逐句 ledger
  - `build_session_06.py`：套規則 → 合併純填充句與懸空連接詞 → 分段 → 寫 session
  - `make_overview_06.py`：contentOverview（schema v1，8 條要點，引句由正文填入）
  - `register_course_06.py`：course.json 登錄（totalSessions 5→6、讀者提示）
  - `dup_candidates.json`／`dup_audit_raw.json`／`dup_audit.json`：重複輸出稽核
  - `render_lecture06_review.py`：產生待聽核頁

## ASR

```bash
# 音檔已在 whisper-gpu-service 容器內（GPU, faster-whisper large-v3-turbo, CUDA int8）
docker cp asr.py whisper-gpu-service:/tmp/asr.py
docker cp "<音檔>" whisper-gpu-service:/tmp/s06.mp3
docker exec whisper-gpu-service python3 /tmp/asr.py /tmp/s06.mp3 /tmp/s06_asr.json
docker cp whisper-gpu-service:/tmp/s06_asr.json s06_asr.json
# → 1938 segments／13349 words／6287.75s／RTF 遠低於 1
```

`beam_size=5`、`vad_filter=True`（min_silence 500ms／pad 200ms）、`condition_on_previous_text=True`、`word_timestamps=True`，`initial_prompt` 固定為本課程術語句。句的 `start`／`end` 取自該句第一個／最後一個詞的時間，非段級近似。

## 校字

`rules_06.json` 98 條規則，全部在正文命中至少一次（`build_session_06.py` 對 0 命中的規則直接 BLOCKED）。主要類別：術語同音（弘法、四聖諦、苦諦／集諦、禮敬、毗婆舍那、依止、宿生、供品、隨喜、七支、瞋、淨化、增上生、四力懺悔）、成語（了無新意、一蹴可及、滾瓜爛熟、百思不得其解）、經論引文（色不異空／空不異色、聽聞不能持文／思惟不能解義／修習相續不生）。`rawText` 一律保留 ASR 原字，未改。

無法判定者不改字、只標待核（`reviewOnly`，14 句），連同規則 `flag=true` 的句子共 21 句 `reviewNeeded`。

## 重複輸出稽核

`find_dups_06.py` 找出 14 處重複（3 處連續同句、11 處句內重複），逐一以**同一模型、不同解碼參數**（`beam_size=1`、`vad_filter=False`、`condition_on_previous_text=False`）重轉同一音窗：

- `keep-genuine-repeat` 14 處：第二次解碼全部重現同樣的重複 → 判為講者原話重複，**未刪任何字**
- `remove-duplicate` 0 處
- 2 處（`seg-1014`／`seg-0020-2`）自動判定無法收斂（去標點後僅 3 字低於門檻；以及講者先說「刀利王」再自行更正為「歌利王」造成兩次讀法不同），改以人讀判定並在 `dup_audit.json` 記錄理由

邊界：同源重跑不是獨立模型、也不是人耳聽核。

## 重現

```bash
B=reviews/evidence/20261129-朝聖正行開示/session_06_build
$V $B/split_sentences.py /path/to/s06_asr.json $B/sentences_draft.json
$V $B/build_session_06.py        # 規則 0 命中即 BLOCKED
$V $B/make_overview_06.py
$V $B/register_course_06.py
$V $B/find_dups_06.py            # 只報告，不改檔
$V $B/make_dup_audit_06.py
$V $B/render_lecture06_review.py courses/20261129-朝聖正行開示/sessions/session_06.json \
   courses/20261129-朝聖正行開示/publications/lecture_06_quality_review.html
```

## 驗證與邊界

- `check_session.mjs … 06 --strict`：`noEndPunctPct=0`、`shortFragmentPct=0`、`maxParaOver35=0`、`simplifiedChars=0`、`missingReviewNeeded=0`
- `check_sentence_timeline.mjs`：710 句／710 個相異起點／`sharedStartGroups=0`／`minStartGap=0.1`／`paragraphEnvelopeMismatches=0`
- `audit_reading_quality.mjs`：六講全 PASS
- `content_overview_pipeline.mjs --audit`：394/394 valid
- 音檔：GX10 自托管 `session_06.mp3`（37,726,569 B，sha256 `e9c4f42a…`），HTTP Range 206 實測可讀；音檔不進 Git
- 未做說話者分離；問答處提問者與主講者無法區分；`humanListened=false`、`humanProofread=false`，非定稿
