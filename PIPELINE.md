# 🎙️ Tibetan Buddhist Lecture Transcription & AI Alignment Pipeline

本頁保留本地 ASR／校訂管線與特定課程修復規則，**不是 repo-wide 發布完成標準**。開工必讀 [AGENTS.md](AGENTS.md)、[正式流程 v1.17](docs/TRANSCRIPTION_WORKFLOW.md) 與 [發布驗收專則](docs/RELEASE_ACCEPTANCE.md)。本地路徑不代表所有任務零雲端依賴；正式獨立 Codex 終審及 provider／隱私授權依正式規範，未具能力不得宣稱 PASS。

任何 Agent 依實際能力、負載與獨立性接手；不保證一鍵重現模型結果。原話／實音優先於底本推定，保留 `rawText`，不得因底本不同而補造未講內容。Step 0 聯網奠基、Schema、鎖定講次與課程專屬規則仍全數適用。

發布須完成 scope／mode／授權契約、早期真瀏覽器／原生下載與 Codex disclosure 檢查、content／evidence／reader 三線、mode-bound exact-hash Codex 終審、PR exact-head CI／正常 merge、同一 main SHA Acceptance／Pages 及 ORIGINAL URL、日期、公開 JSON、effective annotations、音訊／原生 TXT 全文狀態與 gap ranges。HTTP 200、開 PR 或 auto-merge 不是完成；可攜工具不代替實際測試、source audit、browser capture 或授權。失敗分類、一次安全重試、通知與 checkpoint 詳見發布專則。

每講完成（merge 且正式站驗收）後另須追加一筆耗時量測到 `~/.gx10/projects/chaosheng-metrics.jsonl`；只量測、不改流程，規格見下節「每講耗時量測」。

---

## 🏛️ 系統架構與本地模型配置

| 元件 | 技術堆疊 / 模型 | 執行環境與端點 | 用途 |
| :--- | :--- | :--- | :--- |
| **本地語音辨識 (ASR)** | `faster-whisper large-v3-turbo` (VAD Filtered) | GX10 本地 GPU / CUDA / Python 3.11 | 零遺漏提取法師完整口述，產生字級/句級毫秒時間戳 |
| **權威真值底本庫** | 《入中論善顯密意疏》285 頁純文字庫 + 250 組偈頌索引 | `courses/入中論善顯密意疏/source_text/` | 提供各講次之標準文言字句、科判與佛學名相真值（Ground Truth） |
| **本地大語言模型 (LLM)** | `Qwen3.8-27B-FP8` (vLLM Engine) | `http://192.168.122.1:8001/v1/chat/completions` | 結合底本進行雙軌校正（文言引文對齊底本、口語開示保留語氣）、結構分析與小標題劃分 |
| **聲學同步盲測驗證** | `scripts/verify_audio_sync.py` (FFmpeg + Whisper) | 本地 / GX10 自動化測試 | 隨機切片音訊盲測，客觀比對 ASR 與文字吻合度（$\ge 75\%$） |
| **前端串流播放** | 原生 HTML5 Audio + `audio_map.json` | 官方原始 Flyday MP3 串流 (`https://buddha.flyday.com.tw/...`) | 網頁端直接載入原始高音質音檔，免自建音訊伺服器 |

---

## 🚀 複製與批次處理工作流程（5 步標準 Grounded Pipeline）

以下是《入中論善顯密意疏》等既有本地管線範例（例如 `01`、`29A`），須先依該課 guide 確認適用；一般校訂使用正式流程的版控標準介面，不以本頁批次範例取代正式流程或發布驗收：

### 步驟 0：課次頁碼切片與底本掛載（Ground Truth Slicing）
* 依據 `course.json` 中的 `pageRange`（例如 `29A`: `p.97-p.100`，`01`: `p.63`），自動載入對應頁碼之論疏文字（`page_097.txt` ~ `page_100.txt`）。
* 自動從底本中抽取該講專屬之佛學專有名相（如「勝義諦」、「正世俗」、「倒世俗」、「損壞根」、「眩翳」等）。

### 步驟 1：完整 ASR 語音轉錄與聲學對齊
```bash
# 在 GX10 上執行 Whisper Large-v3 轉錄
python3 scripts/batch_convert_all.py --sessions 01
```
* **產出目標**：提取完整講述音軌與單調遞增時間戳（`start`, `end`）的句子陣列；是否漏辨仍須依正式流程的密度／幻覺稽核及實音核對，不由 ASR 執行成功保證。

### 步驟 2：動態術語庫注入與標點初修（Pre-polishing）
* **產出**：依據停頓（`gap < 1.1s`）將碎片語音整併為自然全句，加上正體中文標點（`，` `。` `？` `！`），並套用動態佛學詞庫初修同音字。

### 步驟 3：調用本地 Qwen3.8-27B 進行底本雙軌深度校對（Grounded Proofreading）
* **輸入**：當講論疏底本全文 + ASR 句子批次（每批 12 句）。
* **雙軌原則**：
  1. **誦讀論疏/禮讚文時**：嚴格依照底本字句校正 ASR 錯字（如「僕為世間不許多 ➔ 普為世間不請友」、「摩尼塔王 ➔ 牟尼法王」）。
  2. **白話講述開示時**：保持口語對話與開示語氣自然流暢，僅依據底本校正佛學名相，不強行改寫為文言。
* **產出**：嚴格保持 1:1 句數與時間戳的純淨繁體中文逐字稿。

### 步驟 4：調用本地 Qwen3.8-27B 進行文義結構與小標題劃分
* **產出**：大模型研讀全篇內容，依科判與論義轉折劃分 6~10 個核心主題章節小標題，寫入 `paragraphs[].heading`。

### 步驟 5：客觀聲學同步盲測與單元驗收測試
```bash
# 1. 聲學同步盲測
python3 scripts/verify_audio_sync.py 29A audio/29A.mp3 --samples 15

# 2. 全套前端與資料驗收測試
npm test
```

---

## ⏱️ 每講耗時量測（Lecture Metrics）

只記錄事實，不改動上面的處理流程、門檻或放行條件。目的是讓「哪一階段吃掉時間與 token」可被比較，供日後流程檢討。

### 何時寫

- **完成時**：merge 進 `main` 且同一 SHA 的 Pages／正式站驗收完成後，寫一筆 `status: "published"` 的完整記錄。
- **中途**：長工序可在 checkpoint 時先寫 `status: "in_progress"` 快照（未到的階段填 `null`），完成後以 `revision + 1` 追加更新。
- 記錄檔為 append-only：不就地改寫舊行；同一講以 `revision` 最大者為現行版本。`blocked`／中止的講次同樣留記錄。

### 記錄檔與工具

- 記錄檔：`~/.gx10/projects/chaosheng-metrics.jsonl`（一講一行 JSON，`CHAOSHENG_METRICS` 可覆寫）。此檔不進 repo：內容是內部時序，不是可發布證據。
- 工具：`scripts/lecture_metrics.py`（stdlib，唯讀取證）。

```sh
# 1) 從 session 帳本與 agent log 取 API call／token／context 峰值（唯讀）
python3 scripts/lecture_metrics.py collect --profile <profile> \
    --session <session-id> [--session <session-id> ...]

# 2) 追加記錄（自動補秒數、總耗時、門檻判定）
python3 scripts/lecture_metrics.py append --file /tmp/lectureNN.json

# 3) 檢視某講現行版本
python3 scripts/lecture_metrics.py show --lecture 20
```

`collect` 讀 `<profile>/state.db` 的 `sessions`（`api_call_count`、`input_tokens`、`cache_read_tokens`、`output_tokens`）與 `<profile>/logs/agent.log*`（含所有輪替檔）的 `API call #n ... in=` 行取單次 prompt token 峰值；輸出附 `log_coverage`（`complete`／`partial`／`none`），沒有可比對的 log 時 `context_peak_tokens` 為 `null`，不假裝量到 0。若同一講由多個 session 接力（owner 互動 session＋cron worker 輪次），逐一列出，全部計入。

### 欄位（`schema_version: 1`）

| 欄位 | 說明 |
| --- | --- |
| `lecture` / `course` / `course_id` | 講次、課程目錄名、課程 id |
| `lecture_date` / `run_date` | 開示日期、實際處理日期 |
| `status` | `in_progress` / `published` / `blocked` |
| `revision` | 同一講的版本序號，完成時遞增 |
| `stages` | 各階段物件：`start`、`end`、`seconds`、`evidence`、`confidence`（`observed`／`inferred`） |
| `total_seconds` | 各階段秒數合計＝有效工作時間（每次 append 由 `stages` 重算，手填值會被覆寫） |
| `wall_clock_seconds` | 最早階段 `start` → 最晚階段 `end`，含等待（同樣每次重算） |
| `idle_gaps` | 等待區間（cron cadence 空檔等）與原因，不計入 `total_seconds` |
| `api_calls` | 該講所有 session 的 API call 總數 |
| `tokens` | `input_uncached`、`cache_read`、`prompt_total`（= 前兩者相加，含每次重送的快取前綴）、`output` |
| `context_peak_tokens` | 單次 API call 的最大 prompt token 數（真正的 context 用量） |
| `gate_first_pass` / `gate_reruns` | 門禁首輪是否全綠、重跑次數 |
| `over_threshold` / `threshold_reasons` | 是否超標與原因（工具自動判定） |
| `sessions` | 參與的 session id 與角色 |
| `notes` | 超標原因、重跑原因、量測缺口等必須寫明的文字 |
| `evidence` | 可回溯的證據路徑／PR URL |

### 必要階段鍵

`intake`、`asr`、`cleanup`、`correction`、`reader`、`quality_gate`、`pr_ci`、`merge`、`deploy`、`acceptance` 十個鍵必須存在；尚未發生或無法還原者填 `null`，不得省略、不得編造。另可加 `overview`（導讀與品質頁）、`revision`（第二輪內容修訂）、`audio_deploy` 等選用階段。

階段邊界定義（一律用實際檔案 mtime／命令時間／PR 時間，不用印象）：

| 階段 | 起 | 迄 |
| --- | --- | --- |
| `intake` | 來源檔出現／穩定 | 收件佇列寫入 pending |
| `asr` | ASR 程序啟動 | `raw_asr.json` 落地 |
| `cleanup` | raw 落地 | `cleaned_segments.json`（含定向重辨識） |
| `correction` | 清理完成 | 名相校正／ledger 完成 |
| `reader` | 校正完成 | reader 候選／`session_NN.json` 定稿（不含導讀） |
| `quality_gate` | preview 起跑 | 最後一個 gate 通過（含失敗重跑） |
| `pr_ci` | push／開 PR | exact-head CI 全綠 |
| `merge` | CI 綠 | merge commit 完成 |
| `deploy` | merge | 同 SHA Pages workflow 完成 |
| `acceptance` | Pages 完成 | 正式站正文／音訊／原生 TXT 驗收完成 |

### 門檻

- `total_seconds > 3600`（單講有效工作超過 60 分鐘）或 `context_peak_tokens > 60000` → `over_threshold: true`，`threshold_reasons` 由工具填入，`notes` 必須寫明超標原因。
- 超標不是違規、不自動阻擋或放行任何 gate；它是流程檢討的觸發訊號。`wall_clock_seconds` 超標但 `total_seconds` 未超標時，優先檢討等待／排程空檔。

### 紀律

- 只量測：不改流程、不改門檻、不改測試預期。
- 還原不出來的值填 `null` 並標 `confidence`；`inferred` 必須寫出推論依據。
- 每輪 gate 的 log 放獨立目錄（`gates/round-HHMM/`），不得覆寫前輪，否則失敗原因無法回溯（第20講首輪 `npm test` 失敗即被第二輪覆寫，只能從 agent 訊息還原）。
- 不記錄 token 字串、金鑰或個人資料；只記計數與時間。

---

## 📊 成果檢驗標準

1. **論疏引文真值吻合度**：確認屬同一版本且實際誦讀之頌文與論疏，以 `source_text/` 底本 100% 一致為核字目標；實音有異文、省略或無法核定時明列差異／待核範圍，禁止為湊一致而補造原音未講內容。
2. **聲學吻合度**：`verify_audio_sync.py` 盲測通過率需 $\ge 75\%$。
3. **時間戳單調性**：所有句子必須滿足 $s[i].\text{start} \ge s[i-1].\text{end} - 0.05$。
4. **音訊連結**：`audioUrl` 與 `audio_map.json` 指向官方原始 Flyday 串流。
5. **測試套件**：實際執行正式流程 §8 與發布專則要求的測試，保存當次版本、命令、exit code 與 skip 範圍，不沿用歷史測試數；可透過 `TRANSCRIPTIONS_RUN_QUALITY=1` 啟用之品質測試須如實記錄是否執行。`npm test` 綠燈本身不證明音訊全核定或發布完成。

---

## 🧱 段落邊界（Paragraph Boundary）完整性規則

以下為既有《釋量論第二品》資料的最小差異段落／科判修復契約，不是所有課程的「禁止合句」或標題預設。一般校訂仍依正式流程先合句、校字、保留原始軌；不得把這項局部修復擴大成跨課程重寫或略過原音／grounding。

段落劃分只服務「閱讀節奏」與「小標題主題切換」，不得切斷句法。下一段轉錄／校對／結構化步驟都必須遵守以下規則：

1. **不得在未完成句、詞組或引用續文中建立 paragraph 邊界。** 當一個 paragraph 的最後一個 `sentence.text` 沒有句末標點（`。！？`）且下一個 paragraph 的首句是其語法續文（介詞、連詞、量詞、補語、名詞短語延續等），必須把下一段併入同一 paragraph，不得跨段。
2. **檢出方式**：以 `paragraphs[].sentences` 為單位，比較「上一段末句的 `text` 末尾字元」與「下一段首句的 `text` 開頭字元」。若上一段末句不以句末標點收尾（`[。！？…」』]`），且滿足下列**全部**條件，則視為明確錯斷，須合併：
   - 上一段末句長度 ≤ 14 字元（避免誤把一般段落切分當錯斷）；
   - 上一段末句不以「的是了不在也都就還又但而之」等子句收束常見字元結尾；
   - 下一段首句開頭不是新主題常見起首詞（`所這那一二三四五六七八九十某何為並另再接下不此外然雖當如果即就或乃豈寧`）；
   - 合併後的串接文字語法上明顯比切開更順（例如 `我`+`們`=`我們`、`莊`+`嚴`=`莊嚴`、`所`+`以`=`所以`、`成`+`佛`=`成佛`、`簡`+`單`=`簡單` 等 mid-word / mid-quote 錯斷）。
3. **修復手段**：只允許「把後續 paragraph 的 `sentences` 原順序併入上一段，並把上一段 `paragraphs[i].end` 更新為合併前最末段的 `end`」。**禁止**：
   - 修改任何 `sentence.id`、`sentence.text`、`sentence.start`、`sentence.end`、`sentence.rawText` 或其他音檔對齊欄位。
   - 把多句文字合併成單一 `sentence`（每個 `sentence` 仍須獨立存在）。
   - 新增空白 placeholder sentence。
   - 改動後續 paragraph 的 `id`、內容或順序。
4. **可重現驗收**：`tests/unit/paragraphBoundaryIntegrity.test.js` 至少以 `session_27` 的 `sent-400` / `sent-401` 為 regression fixture，斷言兩者同 paragraph 且拼接後包含「他是在無漏蘊體的聚合體及續流上假立而有」。該測試須覆蓋**全部 32 講**（不限 session_27）：
   - 每講 paragraph 內的 sentence 時間戳單調遞增；
   - 每講 sentence id 不重複、無孤兒 sentence；
   - 每講 paragraph 自身的 `.end` 等於其最末句 `.end`（合併後無殘留）；
   - 每講每個 paragraph 的 `id` 與 `sentences[]` 中 sentence 順序皆未變動。

   測試須可用 `node --test` 獨立執行（`node --test tests/unit/paragraphBoundaryIntegrity.test.js`），並納入 `npm test`。
5. **可審計證據**：每次 paragraph 邊界修復必須在 `reviews/evidence/<course>_<session>_boundary/` 留下 `summary.md`、`before_after.json`、`commands.log`，記錄 baseline/after 雜湊、paragraph/sentence 計數、修改檔案清單與所有執行指令的 exit code。`session_NN` 全 32 講統一在 `reviews/evidence/shiliang_32/` 留下 `upgrade_evidence.json` 與 `summary.md`。

## 🏷️ 科判編號（Heading Ordinal）一致性規則

`paragraphs[].heading` 為閱讀索引、科判導讀、TOC 對齊的主要依據，須遵守以下規則：

1. **權威來源**：`courses/<course>/toc.json` 的 `sections[].children` 為序位權威。每個 child 的 `title` 形如 `一、xxx` / `二、xxx` / …，其中 `一`～`十三` 為中文序位。
2. **格式**：`paragraph.heading` 必須寫成「`【<原分類>】<序位>、<標題>`」格式。`<原分類>` 是 heading 中既有的 `【…】` 標籤（`法義深探`、`名相辨析`、`破邪顯正`、`正理修持`、`教誡結語`、`科判導讀`、`根本頌釋`、`重點總結` 等），不可改寫。`<標題>` 沿用 heading 既有標題文字；當 toc 與現存標題出現 Unicode 異體（例如 `今` vs `㉃今`、`下` vs `㆘`），以**現存 heading 文字為準**，不主動統一。
3. **重複段處理**：同一講內若多個 paragraph 共用同一段標題文字，必須沿用同一序位；不得因重複出現而重新指派。
4. **缺漏處理**：當 toc 的某個 child 在該講找不到任何匹配的 paragraph（標題文字模糊對應失敗），不要憑空補上該序位；改在 `reviews/evidence/shiliang_32/summary.md` 與 `upgrade_evidence.json` 留下 `missingTocOrdinals` 紀錄，待音檔／底本確認後再修。
5. **可重現驗收**：`tests/unit/paragraphBoundaryIntegrity.test.js` 內「`全 32 講 paragraph.heading 必須符合【分類】<ordinal>、標題 格式`」與「`每講重複出現的相同 paragraph.title 必須使用同一 ordinal`」兩個斷言須通過；toc 與 heading 的對齊證據留在 `reviews/evidence/shiliang_32/upgrade_evidence.json`。
