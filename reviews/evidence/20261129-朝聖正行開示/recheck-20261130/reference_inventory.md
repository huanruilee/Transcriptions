# 引用來源清單（reference inventory）

校訂日 2026-11-30（第 3 版）。本清單只列本輪實際取用的來源，並標明其**性質**與可核對範圍。

## A. 外部／典籍／同師校稿來源

| # | 來源 | 類型 | 定位 | 用途 | 取用 |
|---|---|---|---|---|---|
| R1 | 如性法師《釋量論第二品》`session_30.json` | 同師已校稿（名相旁證，非本場底本） | sent-413/414/416/419/425 | 偈頌用字 | repo 檔，2026-11-30 |
| R2 | 同上 `session_31.json` | 同師已校稿 | sent-61/sent-71 | 重述同偈 | repo 檔 |
| R3 | 法尊譯《釋量論略解》卷四 | 漢譯典籍 | 成量品釋違教難 | 偈頌底本四句 | book.bfnn.org/books2/1845.htm（Big5→UTF-8） |
| R4 | 《大智度論》卷二 | 漢譯典籍 | 五百結集段 | 阿難「佛滅時未得阿羅漢」 | zh.wikisource.org/zh-hant/大智度論/卷002 |
| R5 | MN26 莊春江譯 | 經 | 「我教誡兩位比丘，三位比丘為了托缽而行…」 | 五比丘乞食輪替（旁證） | suttacentral.net/mn26/zh/zhuang |
| R6 | 如性法師《朝聖前行課程》`session_06.json` | 同師已校稿 | seg-0026 | 般若廣中略（旁證） | repo 檔 |
| R7 | 如性法師《2025釋量論第二品大組共學》`session_37/39.json` | 同師已校稿 | 「苦流轉諸蘊」 | 佐證「苦流」為本傳承名相（seg-0030 參照） | repo 檔 |
| R8 | 本課音檔 `public/audio/20261129-chaosheng-zhengxing/session_01.mp3` | 原始錄音 | sha256 `abe8d2c7…9f0`；5742.240000s | 全部定向重聽 | 本機 docker |

## B. 本目錄檔案的性質分類（不得混稱）

| 檔案 | 性質 | 說明 |
|---|---|---|
| `asr_large-v3/*.json`、`asr_turbo/*.json` | **模型原始輸出**（逐窗） | 每檔含 `id`、`window`（起迄秒）、`model`（模型 snapshot 路徑）、`compute`、`segments`（含逐詞時間）與 `text`。**檔內未保存** `beam_size`／`temperature`／`language`／`vad_filter` 等解碼參數，該等參數記錄於本清單 C 節（`context.md` 為本次 review 用檔案，未納入 staged 範圍） |
| `gaps_vad_large-v3.json`、`gaps_vad_turbo.json` | **模型原始輸出**（缺文窗，vad_filter=True） | 每檔含 `model`（僅記錄來源標籤 `hub`，**未保存 snapshot 路徑**）、`params`（解碼參數字串）與逐窗 `speech_segments`／`text` |
| `gaps_vad_windows.json` | **設定檔** | 缺文窗的視窗定義（id／起迄秒），非模型輸出 |
| `diar_g02.json` | **衍生摘錄**（diarization） | 自 `diar/session_01.segments.json` 摘出 182–194s 及其前後段；附來源 sha256，非原始全檔 |
| `windows.json` | **設定檔** | 定向辨識視窗定義（id／起迄秒），非模型輸出 |
| `ledger.json`、`ledger.md` | **衍生帳冊** | 由基線 commit 與修訂後檔案機械比對產生；before 取自 `git show HEAD:` |
| `gaps_vad_result.json` | **判讀摘要** | 依兩軌 VAD 輸出整理的分類結論（6 段兩軌無語音段／5 段幻覺或殘句） |
| `reference_inventory.md` | **說明文件** | 本檔 |

## C. 定向辨識方法

- 兩軌：large-v3（`Systran/faster-whisper-large-v3` snapshot `edaa852e…`）與 large-v3-turbo（`mobiuslabsgmbh/…-turbo` snapshot `0a363e91…`），`beam_size=10, temperature=0, language=zh, vad_filter=False`。
- 視窗定義 `windows.json`；逐窗輸出 `asr_large-v3/<id>.json`、`asr_turbo/<id>.json`。ledger 引用的每一個視窗（`v0002a`、`v0002b`、`w0023`、`w0030`、`v0112`、`v0146`、`v0146b`、`x2215`、`v0149`、`v0149b`、`v0164`、`v0164b`、`v0171`、`v1710`、`v0184`、`v0184b`、`v0221`、`v0237`、`v0464`、`g02b`）皆已附兩軌檔案。
- 缺文段另以 `vad_filter=True` 逐窗複核：`gaps_vad_large-v3.json`、`gaps_vad_turbo.json`（含每窗語音段數與輸出文字）。

## D. 單軌規則

- 兩軌一致 → 可據以改字，仍標明為**模型辨識**。
- 僅單軌支持 → 一律保留 `reviewNeeded` 待人工聽核（本輪例：`seg-0184`「今天」、`seg-0146` 前綴）。
- 同音不可辨（如偈頌「意」） → 依同師已校稿用字補入，並在 `EDITORIAL_NOTES.md` 明寫「非音訊直接可得」；本場學員是否逐字照誦仍無法確認，故偈頌兩句保留 `reviewNeeded`。
- 兩軌皆無可靠輸出 → 不補文，列待人工聽核（11 段缺文）。
- 以上皆非人工聽核；`humanListened` 保持 null。

## E. 檔案格式與提交範圍

- 本目錄下 `.json` 以單行 compact JSON 儲存（`ensure_ascii=False, separators=(',',':')`）；僅序列化格式改變，欄位與數值與產出時完全相同，未改動任何辨識文字、時間或模型參數。人類可讀摘要見 `ledger.md`、`EDITORIAL_NOTES.md`、`PENDING_REVIEW.md`。
- 依 repo 規範（`docs/TRANSCRIPTION_WORKFLOW.md`：提交前 `git diff --name-only` 排除 `correction-dates.html`），自動生成品 `correction-dates.html` **不納入本次提交**，工作檔保留於工作區，由平台正式產生器於發布流程重生。


## F. Owner 原音追加／候選門檻

新增原音直接送native Gemini，原始回覆不被當成人工聽核或佛法底本；完整文字與來源hash見../recheck-owner-20261130/native_audio_evidence.json。本次owner未改動asr_large-v3/asr_turbo任何原始輸出；ledger、gaps_vad_result與notes是可更新的衍生紀錄，不能套用E節「數值皆未變」至這些衍生檔。候選正文、readerNotice與PENDING_REVIEW以現版為準；舊「今天」等仍不確定者已改可見標記。未找到同場正式逐字底本，外部經論與其他場次講記只作核字／核義旁證。
