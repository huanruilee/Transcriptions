# 逐字稿標準流程

版本：1.19。更新：2026-12-21（Asia/Taipei）。適用：所有課程及所有 Agent。
本文件合併至 `main` 後生效；後續一律讀取 [main 最新版](https://github.com/huanruilee/Transcriptions/blob/main/docs/TRANSCRIPTION_WORKFLOW.md)，並與 [逐字稿排版與編輯標準化計劃](EDITORIAL_FORMATTING_PLAN.md) 及 [Agent 交接與全流程執行手冊](AGENT_HANDOFF_PLAYBOOK.md) 保持一致，不要複製一份自行維護。

## 1. 權威與適用順序

1. 使用者對本次任務的明確指示。
2. 課程專屬指導：`courses/<課程名>/COURSE_GUIDE.md`（若存在）與 `courses/<課程名>/grounding.json`，定義該課程獨有的底本用法、名相禁忌、特殊格式與參考文件入口；在不牴觸全域紅線前提下優先適用。
3. 本文件與 [逐字稿排版與編輯標準化計劃](EDITORIAL_FORMATTING_PLAN.md)：Stage 0 ～ Stage 7 單向轉稿與品管流水線、口語冗詞清除與依語意順句規範。
4. [品質契約](TRANSCRIPT_PROOFREADING_QUALITY_CONTRACT.md)、[資料 Schema](DATA_SCHEMA.md)、[專案規格](SPECIFICATION.md) 等領域細節；涉及本流程的舊敘述以本文件與 `EDITORIAL_FORMATTING_PLAN.md` 為準，Schema 不得未經協調直接改動。
5. 舊 SOP、交接、skill 與歷史報告僅作背景和工具參考。Draft 文件／PR 不改變正式流程。

若現有程式、Schema 或文件尚未支援要求，明列缺口並採可稽核的人工步驟；不得宣稱已有自動強制攔截。不得以「測試全綠」代替音訊或論義已人工核定。

## 2. 先確認本次交付

開工或回報專案現況前，**必須先執行 `git fetch origin` 同步遠端最新 `origin/main` 狀態**（不可僅憑本地舊分支或過時快取做判斷），再記錄 Task ID、講次、工作分支／隔離 checkout、來源 commit、來源檔 digest、允許的模型／provider、預期產物及發布範圍。保留別人的未提交內容。不直接改 main、不自動擴大全庫。

發布任務另須於開工時依 [發布驗收專則](RELEASE_ACCEPTANCE.md) 固定交付契約：實際講次／檔案／原始閱讀 URL、candidate 或 strict 驗收模式、授權引用、預期讀者可見狀態及明確停點。candidate 適用時可引用 §6 常設授權，不必虛構逐次人工回聽核可；strict 的證據要求與 confirmed 的使用者確認不可被 candidate 授權代替。先做早期真瀏覽器／原生下載按鈕探針及獨立 Codex 狀態揭露檢查，及早暴露缺能力／狀態缺口；此為定向檢查，不重複安排整套正式終審。

預設交付是**流暢原意閱讀版（不整篇改寫、必除口語冗詞、必合碎句並依語意補順）**。產物定位如下：

| 產物 | 內容規則 | 來源與用途 |
| --- | --- | --- |
| 原始 ASR／原話來源（`verbatim/`） | 原樣保存；不以校字後文字覆蓋 | 追溯、還原、音訊對照 |
| 正式逐字稿（`sessions/session_XX.json`） | 校同音錯字與佛法名相、**徹底清除 `呃／嗯／啊／好，那` 等口語冗詞與結巴、合併被 ASR 切碎的單詞與子句並依語意補順句子**、套用出版級臺灣正體標點；嚴禁整大篇改寫或無中生有，保留全部實義副詞、否定詞及師生問答 | 預設正文（對標《釋量論·成量品 32-1.pdf》版型與品質） |
| 導讀摘要（`contentOverview`） | 導讀明標 AI 摘要，須於正文與 `sent-X` 完全定稿後生成／同步，並鎖定 `sourceDigest` | 學習輔助；與正文句子 ID 及引文嚴格同步 |

檔案位置依課程既有 Schema 使用 `sessions/`、`verbatim/`、`publications/`、`source_outlines/`。不要假設所有課程都有相同格式。既有精煉 session 不得未審查就改成另一種資料結構。

### 2.1 全倉通用原則與課程體裁分流（v1.11）

接手全倉任一課程時，所有 Agent 必須一體遵循以下五項方向性原則：

1. **狀態標記與自動化門檻強綁定、分軌治理歷史舊債**：不得對未通過 `npm run audit:reading-quality -- courses/<課程名>` 的課程整體標記 `published` 或留空 `publicationState`；單講發布按本項 baseline／no-regression 規則判定，不代表全課通過；「待閱校版（`candidate`）」亦須通過基礎閱讀品質門檻，禁止以未整編的 Raw ASR 上線充數。一般單講發布依[發布驗收專則 §3](RELEASE_ACCEPTANCE.md#local-checks)以 exact base／staged course audit 執行 baseline／no-regression：觸及講次必須 PASS、base PASS 不得變 FAIL，未觸及且 base 已 FAIL 的講次如實列為 legacy debt 並保留兩份完整報告，不將歷史 FAIL 洗成 PASS。Agent 接手任一課程前應先完成全課健康度盤點，明確區分「符合現行標準」與「待整編之歷史舊債」講次，避免新舊標準混雜。
2. **課程體裁分流與雙底座前置**：開工前必先備齊該課程之 `grounding.json` 與 `COURSE_GUIDE.md`，並依課程體裁採用對應處理模式：
   - **法師獨講／論典科判型**：重科判對應、官方文字底本正規化與佛法專名強制對齊。
   - **共學／問答型**：先明確區分**法師、主持人、學員**三種說話者角色輪次；`teacherSummary`（法師開示摘要）僅得歸納法師的引導脈絡、破立邏輯與結論，嚴禁混入學員原話或僅截取單句斷言而不留論證脈絡。
3. **終結分段兩極化**：除既有單段 `35` 句硬上限外，亦嚴禁「固定 7～8 句機械切片」或「過度碎段（如全講平均僅 2 句/段）」。所有課程統一以 **150～350 字（約 8～20 句）自然語意段**排版（品質標竿參照《金剛般若波羅蜜經》）。
4. **討論題與小標收斂**：嚴格區分「核心討論題（一級結構）」與「課堂追問（二級對話互動）」。同一核心命題底下的反覆追問必須歸併收斂（每講維持 3～7 題）；一級小標須精煉為可快速掃描的論題，嚴禁將冗長口語發問或短促反問句整段貼成小標。
5. **導讀（`contentOverview`）全講覆蓋與重算區分**：打破固定 2 條摘要的模板慣性。Agent 生成導讀前須先鳥瞰全講起承轉合與各單元骨架，再依講次長度與核心單元數動態產出主旨，確保中後段關鍵論題不被遺漏。**翻修舊講時，若既有 `contentOverview.mainPoints` 未覆蓋中後段核心討論題，必須重新生成導讀內容**，不得僅重算 `sourceDigest` 與更新引句 `sentenceId`。
6. **先合句與校字，再補標點（禁止零改字守衛）**：`sentences[].rawText` 必須 100% 保留不動，但 `sentences[].text` **必須先合併 ASR 換氣碎句、清除口語冗詞並依 `grounding.json` 校對同音誤辨與佛法名相，最後才補齊全形標點**；嚴禁以「漢字正規化後必須逐字相同」為由，跳過校字並對未合併的碎行硬塞句號。
7. **批次腳本與主控流量分流**：執行大講次逐句處理（如全講標點／基礎清洗）之批次腳本，應優先導向 `auto-fast` 或本地推論／規則腳本；將 `auto-smart`（高階雲端模型額度）保留給主控規劃、法師摘要蒸餾與全講導讀生成。

## 3. 前置研讀、參考資料與基礎概念學習（Domain Grounding）

在開始任何講次的校對或轉寫之前，**必須先執行「前置知識萃取與研讀（Pre-flight Grounding）」**，絕不可在對課程主題毫無概念的情況下盲目校對。

### Step 0 前置關卡（Gate）：先找來源，再開工

**未完成本節 Step 0 的三項強制檢索與知識包產出，不得開始任何講次的校對或轉寫。**
本節為**前置關卡**，不是建議；未通過者視為未開工。

**為什麼強制**：2026-11-16 四念住重做實測 —— 缺少 Step 0（未取得同一講的整編講記），
導致 5 個 Stage 5 worker 先後耗盡 output token、零產出；同時規則對照表只能抓已知錯寫，
對「整句亂碼」完全無感（s04 漏報 26 倍）。補上 Step 0 後，以講記為基準的 3-gram 對齊
一次就找出 209 句規則表抓不到的亂碼。

#### 必須產出

| 產物 | 位置 | 說明 |
| --- | --- | --- |
| 課程基礎知識包 | `courses/<course>/grounding.json` | 實體庫、名相對照表、章節對照、來源清單 |
| 課程專屬指導書（有特殊規則時必建） | `courses/<course>/COURSE_GUIDE.md` | 該課程獨有的底本正規化／對齊規則、名相消歧禁忌、講者口語習慣、專用腳本與參考文件入口 |
| 參考資料 inventory | `reviews/evidence/<course>/reference/README.md` | 每份來源：`referenceId`、類型、URL、本機路徑、SHA256、取得日期、核對狀態、允許用途 |

**沒有 `grounding.json` 的課程視為未完成 Step 0。**
（目前已有：菩薩就是這樣成佛、2025釋量論第二品大組共學、**四念住**。）

#### 「先找來源」的搜尋順序（由高到低）

1. **同一講的整編逐字稿／講記／官方字幕** —— 價值最高，是講者原話的定稿，可直接比對用字
2. 該影片說明欄、官方下載頁、附件（講義、課本、勘誤）
3. 教材底本、經論原文（《俱舍論》《瑜伽師地論》等）—— 佐證專名與引文
4. 講者所屬道場／學院的官方網站、傳記、法語珠璣
5. 圖書館、出版者、可追溯的第三方資料（最後手段，須標明版本與缺漏）

#### 搜尋範圍檢查（避免漏掉同名不同物）

- 同名經文的**不同譯本**不可直接當這一講的底本
- **其他年度的同題課程**、同名作者的**另一場**演講不可混用
- 必須核對：課程、講者、講次、錄製日期、影片 ID／音檔、上下半講、版次／頁碼

#### 找到整編講記時（強烈建議，路徑已驗證）

若找到同一講的整編講記，**必須**：

1. 抓取全文存到 `reviews/evidence/<course>/reference/`，附抓取腳本與 SHA256；**若來源為 PDF／OCR 擷取，匯入 `source_text/` 前必須先執行 Unicode NFKC 正規化**（消除康熙部首或 CJK 相容字元如 `教㈻藍圖㆗`，並清理多餘斷行與頁碼雜訊），避免後續對齊失效
2. 寫出**講記章節 ↔ 本課程講次**的對照表
3. 建立**字串對齊工具**（見 `tools/sinianzhu_align_jiangji.py` 的實作），
   以「本講無對應」為指標找出整句亂碼 —— 這是規則對照表抓不到的部分；同時**從官方底本自動抽取本課專有名詞與關鍵術語表，強制比對並攔截 ASR 同音／近音誤植**（例如「二地→二諦」「四地→四諦」「三歸一→三皈依」「十六形象→十六行相」），凡與底本衝突的高頻專名一律列為 `reviewRequired=true` 必檢項目，不得僅靠通用詞表放行
4. 修正後以**法相詞頻對齊**驗證整體貼合度
   （講記是整理稿，逐句吻合率低是正常的，**不可用逐句比對判定好壞**）

#### 步驟與執行規範：
1. **內容概覽與先導研讀**：
   - 快速速讀本講次的粗辨識文字或摘要，抓出本講的核心議題（例如：大乘發心、空性二諦、唯識三性、量學現量/比量）。
2. **自動實體預檢與聯網探針（Step 0: Entity Grounding Probe）**：
   - **強制必查 3 項實體檢索**，杜絕封閉記憶盲猜：
     1. **道場與住持**：搜尋 `"{channel} 住持 法師"`（例如確認高雄法印講堂住持為「見岸法師」，杜絕「見安/按師父」等語音諧音）。
     2. **教材底本與作者**：搜尋 `"{title} 書 講義"`（例如確認教材為達賴喇嘛、圖丹卻準《菩薩就是這樣成佛：達賴喇嘛給初發心修行人的第五個錦囊》）。
     3. **前置與關聯課程**：查閱影片資訊欄中的關聯詞（例如《瑜伽師地論》、印順導師《空之探究》）。
3. **萃取「課程基礎知識包（Course Micro-Knowledge Base）」**：
   - 從課本與參考資料中學習並固化本門課程專屬的：
     - **實體庫（Entities）**：講者法號、住持法號、常隨眾、道場名稱、引用論師（如宗喀巴、月稱、寂天、印順導師）。
     - **專門名相（Terminology）**：本課高頻核心術語（如自性/世俗諦/勝義諦/種姓/自他換/六度/資糧）。
     - **核心論理脈絡（Doctrinal Schema）**：破立架構（自宗、他宗、所破、能立）。
4. **將知識包作為後續全部管線的唯一底本依據**：
   - 萃取出的知識包寫入該課程的 `grounding.json` 或 `course.json`，供確定性規則、本地模型與頂級模型終審時共用。
   - 任何校對修改均必須溯源自此知識包或原典依據，杜絕無來源的憑空捏造。
5. **增量學習之即時回寫與全課廣播（Continuous Sync & Broadcast）**：
   - 當人工或 Agent 修正一處核心實體（如「見安 $\rightarrow$ 見岸法師」），必須同時觸發：
     1. 更新該講次 `session.json`；
     2. 回寫課程 `grounding.json` 與全域消歧規則庫 `config/doctrinal-disambiguation-rules.json`；
     3. 觸發自動廣播檢測，批次掃描該課程其餘所有講次，同步清除同類誤植。

## 4. 單向轉稿與校對流水線（Stage 1 ～ Stage 5）

1. **Stage 1（原始 ASR 轉寫與備份）**：在隔離沙盒跑指定講次，保留原始辨識與時間戳備查。
2. **Stage 2（佛法名相／異常偵測 ＋ GX10 Whisper 局部重辨識與幻覺修復）**：
   - 在進行任何順句之前，必須先執行規則掃描（`dharmaTermAudit.js`）、LLM 語意異常偵測（`llmOmissionAudit.js`）與 **語音時間密度異常偵測**（`findLowDensitySegments()`，於 `scripts/lib/transcriptGuards.mjs`）：凡單句時間跨度 `> 20 秒` 且字速 `< 1.0 字/秒`（常見於片頭大眾合唱《開經偈》或結尾迴向遭原 ASR 壓縮漏辨，如《四法印》`session_09` `32–102s` 壓縮為「聖誠」一詞），以及疑似聽錯名相、頁碼誤辨、連續重複 3 次以上之 Whisper 幻覺或外文亂碼，必須透過 SSH 呼叫 GX10 Whisper（`100.113.144.100:8010`）切出目標音訊窗進行雙軌重辨識並還原正字（即使官方文字底本省略課前儀軌，仍須以實音為準補齊）。
3. **Stage 3（清除口語冗詞、合併破碎短句與依語意補順）**：
   - **不整段改寫、不捏造未講內容，但必須清除口語冗詞並依語意補順句子**：
     - **區分「修辭重複」與「口語冗詞／結巴」**：保留講者為強調義理而刻意反覆的修辭重複；徹底清除 `呃`、`嗯`、`啊`、`喔`、`欸`、句首無實義的 `好，那`、`那，`、`好，`、`就是說，`、以及口吃結巴重複（`這個這個`、`然後，然後呢`）。若某個 `sent-X` 整句僅含發語詞、冗詞或無實義單字應答，直接從 `sentences[]` 移除該物件（嚴禁設為空字串 `""`）。
     - **合併被切碎的單詞與子句**：當同一個詞或同一個連貫子句被 ASR 切成多個 1～4 字碎片（如 `傳，` + `達出去，`），合併為單一完整 `sent-X`，時間軸更新為 `start = 首句.start`、`end = 末句.end`，消除詞語中間的碎逗號。
     - **依語意補順與出版級標點**：將口語半截斷句或倒裝依語意順為自然通順的句子，補齊殘缺名相與連接詞，並套用臺灣繁體出版級標點（《釋量論·成量品 32-1.pdf》標準）。
     - **保護實義詞彙**：時間、程度、邏輯與否定詞（`剛好`、`已經`、`因為`、`所以`、`如果`、`但是`、`沒有`、`不要`）及師生問答必須完整保留。
4. **Stage 4（兩級分段與章節標題規範）**：
   - **一級章節（唯一章節切點與標題）**：只要該講 **YouTube 說明欄附有時間碼提綱**（例如 `1.課程架構 （00:00）`、`2.認識苦苦 （07:07）`），**直接以官方時間碼與標題作為唯一章節切點與 `heading`，停用模型自創標題**（嚴禁增設、改名或覆寫官方提綱標題）。僅在該講無 YouTube 時間碼提綱時，才依課程科判或模型每 3～6 段產生 `1. ...`、`2. ...` 編號義理小標。
   - **二級自然段（正文段落）**：在冗詞清除、碎句合併定型後，由 `paragraphLayoutPlanner.js` 或語意切段規則將各官方章節內正文切分為每段 **150～350 字（約 8～20 句；硬上限 35 句）** 的無標題自然段（同步更新 `paragraph.start = 首句.start`、`paragraph.end = 末句.end`），兼顧「章節標題忠於官方提綱」與「不致數百句擠成同一段落」。
5. **Stage 5（Agent 佛法專家逐段通讀審核）**：
   - 主控 Agent 必須親自逐段通讀全文，同時驗收「佛法名相與義理 100% 正確」及「零發語詞殘留（無 `呃/嗯/啊`）、無破碎逗號斷句、文句自然流暢」。遇有疑義音段立即調用 GX10 Whisper 重聽確認。

### 4.1 Model-Agnostic 單趟校對與 Agent 交接標準介面（v1.14）

為避免執行型 Agent 臨場編寫 Prompt 或反覆以逐句小批次消耗雲端／Router 配額，全倉提供統一的單趟校對 CLI（[scripts/onepass_proofread.py](../scripts/onepass_proofread.py)）與版控雙層 Prompt（[prompts/onepass_proofread_v2.md](../prompts/onepass_proofread_v2.md)）：

- **MiniMax-first 零成本策略（5 小時重置視窗）**：預設 `--provider minimax` 經 GX10 Router `auto-cloud` 呼叫 MiniMax-M3.1-Flash（`max_workers=2`、全講拆 4 塊），單講僅需 4 次請求（約 2 分鐘），不觸發限流且零額外花費。
- **確定性後處理防呆層**：組裝階段自動執行 `speaker` 枚舉歸一（`學員N → 學員`、`維那/主持 → 主持`）、URL 遮罩下之簡轉正與標點正規化（含 `回向 → 迴向`、移除論師名書名號）、超過 35 句段落自動對半拆段、過密小標節流，並強制串接 `study_group_preflight.mjs` 與 `check_session.mjs --strict`。
- **三角色交接契約**：
  1. **操作 Agent（如 `gx10-xiaofa`）**：禁止自創 Prompt，直接執行 `python3 scripts/onepass_proofread.py --course <課程> --session <講次> --provider minimax --apply`，並針對 `--strict` 標記之剩餘少數違規（如疑似人名或結尾輪次）做定向修補。
  2. **聰明模型（MiniMax / Codex / Gemini）**：透過標準 Prompt 負責語意合句、去冗詞、專名校訂與導讀。
  3. **獨立驗證（`gx10-xiaojian` / 主控）**：只看 diff、`check_session.mjs --strict` 報告與抽檢偈頌／人名／開頭結尾輪次，確認通過後合併並驗證 `github.io` 上線。

## 5. Stage 6：導讀摘要（`contentOverview`）與資料同步

**導讀摘要生成與同步必須排在 Stage 5 專家審核定稿之後執行**（且 `_meta.correctionsPending` 與 `hallucinationSuspects` 須先清零或完成人工裁決、正文標點與碎句整併已定型），避免內文修訂或碎句合併導致摘要引文失效與重工：
1. 導讀獨立標示為 AI 整理，引用定稿後之正文 `sent-X` ID 與文字，區分講者主張、他宗批評與學員提問；其中 `discussionTopics`（或 `discussionQuestions`）每講應收斂為 **3～7 題**緊扣法義的核心辨析問題，皆以全形問號 `？` 結尾。
2. 任何講次內文有增刪、合併或修改句子文字時，必須同步更新 `contentOverview` 中所有包含 `evidence[]` 的四個陣列（`mainPoints`、`discussionTopics`、`sections`、`referenceViews`——過濾已刪除或被合併的舊 `sent-id`、更新 `quote` 與現行句子完全一致），並呼叫 `scripts/content_overview_pipeline.mjs` 的 `computeSourceDigest(transcript)` 重新計算寫入 `contentOverview.sourceDigest`。
3. 同步工具先輸出候選，正式同步需對新正文有效的摘要審查；不可只更新 digest 讓驗證通過。例如《入中論》既有工具：

```sh
# 將 SID 換成已指定講次；輸出目錄須為新目錄
python3 scripts/sync_study_guide_to_session.py SID --candidate-dir tmp/workflow/SID/candidate
# 在候選與新摘要審查均完成、獲准正式套用後，二擇一執行
python3 scripts/sync_study_guide_to_session.py SID --overview-file tmp/workflow/SID/reviewed-overview.json
```

`--candidate-dir` 與 `--overview-file` 不可混用。渲染時明列單一 Markdown 路徑，避免無參數批次重寫出版品。新科判需核對原典物理頁／行及當講截止點；不得因提到關鍵詞就掛到未講的後續科判。

### 5.2 學習鷹架（`studyScaffolding`）底本與時間軸強制規範

為杜絕偈頌張冠李戴與時間戳估算偏差，產製或更新 `sessions/session_*.json` 中的 `studyScaffolding` 時，必須遵守以下兩項紅線：

1. **偈頌原文必須逐字取自課程底本（禁止模型憑記憶補寫）**：
   - `studyScaffolding.verses` 內每一首偈頌的中文譯文，必須逐字複製自該課程對應的底本或講記原文（如 `publications/lecture_*_dialogue_transcript.md` 或 `source_text/page_*.txt`），嚴禁由模型憑記憶生成或改寫。
2. **時間戳必須從定稿逐字稿實際句子反查（禁止估算填寫）**：
   - `verseMappings`、`compassMaps` 與 `pauseBoxes` 的所有時間戳（秒數），必須在逐字稿定稿後，從 `sessions/session_*.json` 內實際對應句子的 `start` 時間程式化反查取得，不得憑印象或分段比例估算。
   - 摘要、回歸及閱讀頁驗收併入 [§8 同一輪](#verification-scope)，不在本階段另跑全套。

## 6. 待閱校版可以先上線

使用者已同意：尚未人工完整校稿的成果可以先上線，之後在閱讀中校正。**人工逐句回聽不是待閱校發布的先決條件。** 發布仍需來源可追溯、自動品質通過、修改可檢查、獨立工程 review 及正常 CI／部署。

本節是符合上述範圍之 **standing authorization（常設 candidate 發布授權）**，任務契約應明列引用本節；不是全庫擴權、strict 證據豁免或「已確認版」核定。確認僅及使用者實際明確確認的範圍，不得把全域／全講所有人工旗標自動設為 true。發布操作與讀者狀態證據依 [發布驗收專則](RELEASE_ACCEPTANCE.md)，原話／實音與 grounding 優先、隱私與 provider 授權不變。

| 顯示狀態 | 可以宣稱 | 所需記錄 |
| --- | --- | --- |
| 待閱校版 | 已完成機器處理，尚未人工完整校訂 | 來源版本、生成日期、待核項目與自動驗證 |
| 閱校中 | 已開始閱讀，部分仍待確認 | 已確認範圍、修改紀錄、待回聽項目 |
| 已確認版 | 使用者明確確認的閱讀／聽核範圍 | 核定者、日期、對應版本與剩餘限制 |

這是發布語意，不要求立刻新增三個 Schema enum。沿用現有欄位及可顯示的說明；缺少欄位時用隨產物版本綁定的 manifest／說明保存。不能只在內部報告寫待核：**閱讀頁、獨立 HTML／Markdown 與實際下載都須讓讀者看見待閱校狀態**。若既有 UI／匯出尚無法顯示，先做小範圍功能修正，不能以未顯示的 metadata 宣稱完成。

可用標示：「待閱校版：經 ASR 與 AI 輔助整理，尚未人工完整校訂；疑義請配合原音核對。」未回聽不得填 `humanListened=true`。已閱校也不等於整講逐字聽核。

## 7. 閱讀校正與回歸資料

已有逐字稿可先作「文字參考基準」，但只有綁定相同錄音區間與來源版本、經人工聽核確認的部分，才能作「人工聽核 Benchmark」。是否聽核、是否參與提示／調整，以及評估模式必須分別記錄；已有逐字稿不自動成為 gold。參與開發的案例歸回歸集；盲測留出集須按講次／音源分組，禁止重疊片段洩漏。詳見 [Benchmark 分流與交接](REFERENCE_EVIDENCE_PROTOCOL.md#benchmark-分流)。使用同一參考稿輔助生成再比對它，只能報告 reference-assisted 結果，不稱獨立準確率。

每次人工修改保存來源版本、句子 ID、before／after、音訊區間、時間、修改者及理由；區分「閱讀確認」「音訊回聽確認」「底本核字」「純編輯」。目前未具備自動修訂紀錄的入口，以人工 ledger 補齊；本文件不宣稱後端功能已完成。

一次校正先適用本句，不直接推廣全庫。「長短→常斷」等需上下文的規則必須有正例與一般語境反例；檢查重複執行結果一致。人工修改可成為回歸候選，但開發案例不能稱作未見驗收集。原始 ASR、校字候選與發布修訂均可還原。

### 頂級模型（如 Claude 3.5 Sonnet / GPT-4o）終審提示規範
當管線完成確定性規則與本地模型初篩後，若需請更高階模型進行爭議句終審：
```markdown
【提示給頂級 Agent 的終審 Prompt 範本】
你是一位精通漢傳與藏傳佛學的權威校審仲裁者。
任務：審查以下語音辨識之「佛法名相誤植」與「文義顯然不通處」，做出最終判定。
原則：
1. 嚴禁整大篇改寫或無中生有；但必須清除無實義的口語發語詞（呃、嗯、啊、好，那）並依語意將破碎短句補順。
2. 依上下文義理消歧（如：中觀空性作「自性」，世俗信心作「自信」）。
3. 證據不足或無把握者，一律 REJECT（維持原文）。
背景實體：[課程名稱/講者/傳承/教材名稱]
待審爭議句清單：
[{"id": "sent-xx", "context": "...前後文...", "target": "原辨識", "proposal": "建議修正", "reason": "存疑理由"}]
輸出格式：僅回傳 JSON 陣列：[{"id": "sent-xx", "action": "ACCEPT"|"REJECT"|"REVISE", "final": "修正文字", "code": "HOMOPHONE|DOCTRINE|FLUENT_SMOOTH"}]
```

升級「已確認版」須由使用者明確確認範圍；未解決高風險疑點明列，不能以模型票數或使用者曾開啟頁面自動核定。

## 8. Stage 7：驗證、自動化品質門檻、提交與部署

本節品質紅線維持不變；發布證據格式、可攜 CLI 與完整完成條件依 [發布驗收專則](RELEASE_ACCEPTANCE.md)。分別維護 **content（原話／底本、實義與疑義）／evidence（來源、digest、實際命令與 review）／reader（線上體驗、狀態及原生匯出）三條獨立驗收線**，各有不同證據；測試綠燈不代替任一線，模型評語也不代替瀏覽器或實際測試。

固定最終版本後，獨立 Codex（`gpt-6.1-sol`，透過 repo 內 portable gate）終審須綁定 exact index／context／test hashes 與 terminal receipt、candidate／strict 模式；單包完整 diff 256000 bytes／context 64000 bytes 限制不得豁免。**終審時點依模式分離**：`strict` 必須在 commit 前；`candidate` 依[發布驗收專則 §5.1](RELEASE_ACCEPTANCE.md#candidate-review-timing) 可延後至 postpublish 升級 gate（上線後 14 天內完成，未完成前維持 `candidate-review-required`，不得標 `published`／`confirmed`），但公開揭露、三線驗收、exact-head CI 與獨立 review 一律不可省略。只有[發布驗收專則明列的講次和模式](RELEASE_ACCEPTANCE.md#formal-batch-opt-in)可以改走正式分批驗證，須遵守該路徑的完整原件、容量及重驗要求；obligations 的 span 語意以驗收專則 §3 FORMAL 為準（byte-form 需把所觸及的每個完整 hunk／檔頭區間逐位元組鋪滿，line-form 只需是完整 hunk∩shard 交集、不要求整區鋪滿，同 hunk 內兩段之間的間隙可被接受）。來源或修正改變即更新受影響的證據與 review 綁定，不能沿用不相符的 PASS。缺 Codex、瀏覽器或執行能力即 BLOCKED 並留可接續 checkpoint；工具產物／檢查不自動授權、不代做 browser capture、source audit 或測試執行，也不強制全域通知或人工證據。

### GX10 執行與批次腳本紀律（v1.13 新增）
- **單一 Agent 串行執行**：GX10 本地 Strata（`qwen`）僅有 2 個執行槽，嚴禁同時併發多個 Agent，避免雲端 fallback 時同時搶佔本地算力。
- **批次腳本低併發上限**：校字、補標點與術語修正腳本採 **15～20 句／批**、`max_workers <= 2`；單句守衛失敗最多重試 1 次即轉 `auto-smart` 或規則收斂，嚴禁高併發（如 16 執行緒）重試 `auto-fast` 造成上游 429／斷路器雪崩。
- **進度回報解耦**：長任務將階段摘要寫入工作區 `PROGRESS.md`，由外部排程讀取回報 Telegram，避免頻繁以 `peer dm` 打斷主代理迴圈。

<a id="verification-scope"></a>
### 按改動範圍決定驗證順序

先讀上一份 checkpoint，記下本次改動、可沿用的證據、第一個缺口及下一步。每個工作樹只由一人寫入。接手者先比對來源、規範版本和變更，不重建相同任務或重送相同通知。

| 情況 | 先做 | 可以沿用 | 必須重驗 |
|---|---|---|---|
| 既有講次單句修正、揭露或排版 | 核對句 ID、原音區間、底本與相鄰句，修正有依據的內容 | 未變的原音、ASR、已核實的來源及無關疑點裁決 | 受影響的引文、時間、待核數、日期和衍生頁，定稿後做下方送審 |
| 新講、換軌或時間軸異常 | 先固定來源與時間基準，確認授權及可審容量 | 僅與來源版本和範圍相符的資料 | 受影響的辨識、校訂、對齊與衍生物，遵守 rawText 保真及已核准換軌契約 |
| 僅文件或工具，未動課程、音訊或渲染 | 先補行為回歸或檢查文件連結 | 課程專屬驗收註明 N/A 及原因 | 相關測試、全套 repo CI、獨立工程 review、正常合併及部署確認 |
| 只缺 CI、部署或正式頁證據 | 查固定 SHA 的既有 run，先區分監控失敗與工作失敗 | 仍綁定該版本的本機證據與可用收據 | 只補缺少的階段，正式站須重新實測，不能用預覽代替 |

**迭代只跑相關檢查，送審用一份紀錄。** 正文與段落穩定後才同步摘要、揭露及日期。用 `git diff --cached --name-only` 確認範圍，排除音檔、node_modules、dist 與無關檔。僅依[發布專則 §3](RELEASE_ACCEPTANCE.md#local-checks)納入必要且由產生器重建的本課日期頁。預檢和八項測試使用同一份 staged 版本，指令與續跑規則集中在該節。新講、派工、交接和 PR 表單都引用同一份結果，不另跑一次 build。任何新版本仍須重綁證據，終審與部署依各自時點執行。

另跑本課程所需來源／ledger 稽核；不修改 gate 或測試預期來掩蓋正文錯誤。發現歷史 skip 或門檻只掃部分 engine，報告範圍，不宣稱全庫皆驗證。公開文字要求繁體中文、零適用禁止同音錯字、零殘留純發語詞（`呃/嗯/啊`），且符合下表之最低閱讀品質量化門檻；原始辨識證據（`rawText`）則保留原貌。新訂正規則不能因湊零禁字而誤改實詞。

### 最低閱讀品質量化門檻（Minimum Reading Quality Gate，含「待閱校版」）

即使以「待閱校版（`candidate-review-required`）」先上線，仍須執行 `npm run audit:reading-quality -- courses/<課程名>` 自動化稽核，並依[發布驗收專則 §3](RELEASE_ACCEPTANCE.md#local-checks)的 baseline／no-regression 規則通過發布判定與以下紅線，**不得以「Schema 合法、無空字串」代替閱讀品質驗收，亦禁止以未整編的 Raw ASR 原始段直接套粗綱充數**：

| 檢查項目 | 紅線門檻 | 說明 |
| --- | --- | --- |
| 無句尾標點句比例 | `< 5%` | 杜絕 ASR 原始段未補標點直接上線（如 2026-11-19《四法印》曾高達 60.6%） |
| 1～3 字孤立碎句比例 | `< 2%` | 「第一點」「例如」等未完碎片須與前後子句合併並繼承首尾時間軸 |
| 純冗詞／無實義單字句 | `0` | 「呃」「嗯」「啊」或無實義單字應答句須直接移除該 `sentence` 物件 |
| `_meta.correctionsPending` 與 `hallucinationSuspects` | `0`（或附人工裁決紀錄） | 必須於生成 `contentOverview`（Stage 6）與合併前清零 |
| 單段閱讀粒度 | 目標 150～350 字（硬上限 35 句） | YouTube 粗綱／科判僅作一級章節；章節內一律切分為二級自然段 |
| 官方底本專名對齊（`noBaseText: false`） | NFKC 零相容字元 ＋ 零高頻專名衝突 | 匯入底本先做 Unicode NFKC 正規化，並抽取底本專名強制比對 ASR |
| `discussionTopics` / `discussionQuestions` | 3～7 題且全形 `？` 結尾 | 適用所有課程，嚴禁僅產 1～2 題交差 |

#### 紅黃燈分流與低成本模型複核閉環（v1.9）
- **紅燈（Hard Gate，exit 1，0 假陽性）**：除上表基礎紅線外，另包含 **R1 音視時長落差**（`|audioDurationSec - youtubeDurationSec| > 10s` 且無 `timeAlignment.offsetSec` 校準紀錄）、**R2 Whisper 幻覺片語／3 次以上重複迴圈**、**R3 尾端懸空過渡詞**（如 `，此外。`、`。此時。`、`。因此。`）。本次觸及講次紅燈未過、或 base PASS 變 FAIL，一律阻擋合併；僅未觸及且 base 已 FAIL 的講次依 §2.1 如實揭露 legacy debt，不改其紅燈判定。
- **黃燈（Review Radar，僅輸出爭議小卡，不炸 CI）**：偵測 **Y1 疑似未完子句誤加句號**（排除合法句尾白名單）、**Y2 疑似疑問句誤加句號**、**Y3 一級章節首句與標題脫節**、**Y4 高風險佛法同音陷阱詞**（如 `稱心`/`對峙`/`關帶`/`自信樂`/`淺苦`）。
- **低成本模型兩步閉環**（專為 `glm53-flash` 等低價模型設計，系統提示 `< 250 tokens`，只掃本次新增／修改講次）：
  ```sh
  npm run audit:reading-quality -- courses/<課程名>/sessions/session_XX.json --radar-out /tmp/radar.json
  node scripts/lib/radarAdjudicator.mjs --session courses/<課程名>/sessions/session_XX.json --radar /tmp/radar.json --apply
  ```
  `radarAdjudicator.mjs` 會對小卡輸出 `FIX` / `MERGE_NEXT` / `KEEP` 決議，確定性套用（嚴格保護 `rawText`）並自動呼叫 `syncContentOverview()` 重算 `sourceDigest`。

瀏覽器確認閱讀頁、原話、導讀、待閱校標示、寬窄排版、下載完整性及末句音訊。閱讀器程式與發布路徑依 [閱讀器發布 Test Patterns](../TESTING.md#閱讀器發布-test-patterns2026-10-24) 分別驗證原入口、失敗回退、資料保真、實際下載與部署版本；Pages workflow 的 artifact／deployed smoke 皆通過才算工程部署驗收完成。獨立 reviewer 看固定 commit 與證據；工程 PASS、內容核定、發布與人工聽核分開記錄。

使用新分支。建立 PR 必須帶明列 base、head 及 body 檔，避免互動卡住：

```sh
gh pr create --base main --head codex/TASK-BRANCH --body-file /tmp/TASK-pr-body.md
# 確認本次已有合併授權，且固定版本 review／CI 通過後
gh pr merge PR_NUMBER --merge
```

禁止 squash、force-push。完成須有 PR exact-head 必要 CI 成功、處理合理 review findings 後正常 merge，並核對 **同一 main SHA** 的 Completion Acceptance／Pages 成功；再以真瀏覽器驗證 **原始 ORIGINAL URL**、更新日期、公開 JSON、effective annotations、音訊及原生 TXT 下載的全部文字／狀態／gap ranges。逐項證據依發布驗收專則，不以 HTTP 200、開 PR、AGY 接手或啟用 auto-merge 宣稱完成。有問題用新修正／revert PR。

失敗先區分 infrastructure、content 與 monitor；DNS／TLS 故障不是內容失敗或已發布證明。同症狀只允許一次安全重試，仍失敗即保留命令、症狀與 checkpoint，禁止盲目重跑整套 pipeline／review；詳見發布驗收專則。

## 9. 交接與版本維護

<a id="bounded-workflow"></a>

### 9.1 分工、疑點帳與停損

1. **先預檢，再派校稿。** 啟動每講前固定原音／底本 digest、目標範圍、基準 revision、候選輸出位置、必要證據與可用審查通道，按[驗收專則開工關](RELEASE_ACCEPTANCE.md#stage-checkpoints)實測容量。先核對時間軸，對每個來源註明 `absolute` 或 `clip-relative`；後者才加一次切窗起點，原時間基準與原值需留存。輸出統一為原音絕對時間；檢查起迄、音檔界線、兩端錨點，以及異常倒退、重疊與缺口。來源／時間不可信時不得據此改文字、話者或時間碼；尚未有機械檢查器的項目，以可重現檢查記錄，不宣稱已自動強制。
2. **固定三種角色，共用一份疑點帳。** 每一工作樹由唯一修稿者寫入；獨立驗收者從固定快照唯讀核對，不改稿、不自核；owner 管交接、資源、正式送審與發布。疑點帳綁來源及候選 digest，逐項列句 ID（若無則列時間窗）、原件位置、問題類別、裁決與證據、讀者揭露及是否阻擋發布；新發現不得省略。可對應句子的未決都計入本任務的待核比例，不把說明欄當成豁免；無對應正文的連續缺文另列時間與話者不確定，不虛構句子、不改分母來過門檻。是否可揭露為 candidate 限制，須依 §6 與驗收專則判定，不能只看比例或程式綠燈。
3. **先留下能接手的證據，超時不從頭跑。** 首個可接續 checkpoint 於 5 分鐘內寫入持久任務目錄，含固定快照、已完成項、下一步及不重做項。每個有界工作項預算 15–20 分鐘；同一快照通常只安排一輪修稿交付與一輪獨立驗收，超時交回 checkpoint 與未解清單。若沒有新可驗證證據、修正後的新版本或明確的新缺失，標記 `BLOCKED` 或排程等待明確條件，不自動重試同一工件、不拆出重複卡。下一輪只做發生變動且受影響的驗證；內容／證據變更一律重新綁定驗收。
4. **同一缺口不連續重轉。** 最多兩次有明確差異的定點比對，合計以 10 分鐘為上限；若沒有新增足以改變判斷的證據，停止並記錄未決、不猜補。只有新獨立聲源或可重現的轉碼／時間基準錯誤才重新開啟該窗；原音或必要證據不可用時，仍依 candidate／strict 規範決定是否阻擋。沒有實際人工聽核，不宣稱已做，也不額外把人工聽核列為所有 candidate 的必經關卡。
5. **並行只做不互相污染的工作。** 多講可先各自固定版本，離線整理不依賴修正時軸的名相證據、來源及容量；時間軸共用前置未驗證，不併行套用時間修正。發布仍依相依順序走獨立終審、exact-head CI、同一 main SHA 的部署、原公開入口與原生下載驗收。

交接最少記錄：Task／講次、分支／commit、來源與成果 digest、已過 gate 及證據路徑、待閱校與待回聽範圍、執行中工作、下一條命令、禁止覆寫檔案與授權界線。不要在交接文件保存 token／憑證。

發布交接與通知另依 [發布驗收專則](RELEASE_ACCEPTANCE.md)：附契約／授權引用、三線證據、mode-bound Codex receipt、exact PR head／main SHA、原始 URL／原生下載與未解缺口。stale／重複 final／progress 通知只作 audit，不重新開工或重送 final；final 後真正新 blocker 才通知。owner 持續推進已授權工作直到新的明確 gate，不因監控訊息、交接或通知腳本取代履責；全域通知去重與人工證據仍須操作者實際核對。

交接另附 reference inventory 路徑、每份資料的使用角色與版本核對狀態、Benchmark 的聽核／資料分組／參考暴露狀態。接手者先核對 digest 與缺口，不重做已通過且來源相符的工作。可直接採用 [參考資料交接範本](REFERENCE_EVIDENCE_PROTOCOL.md#交接範本)。

### 9.2 每講耗時量測（Lecture Metrics）

每一講都必須留下可比較的耗時與成本事實；本節只規範量測，不改變任何內容、門檻或放行條件。

- **寫入時點**：merge 進 `main` 且同一 SHA 的 Pages／正式站驗收完成時寫 `status: "published"` 的完整記錄。長工序可在 checkpoint 時先寫 `status: "in_progress"` 快照（未到階段填 `null`），完成後以 `revision + 1` 追加；記錄檔 append-only，同一講以 `revision` 最大者為現行版本。`blocked`／中止的講次同樣留記錄。
- **記錄檔**：`~/.gx10/projects/chaosheng-metrics.jsonl`，一講一行 JSON，不進 repo（內部時序，非發布證據）。
- **工具**：`scripts/lecture_metrics.py`。`collect` 唯讀取 `<profile>/state.db` 與 `logs/agent.log*` 統計 API call、token 與單次 context 峰值；`append` 自動換算階段秒數、總耗時與門檻；`show` 印出現行版本。
- **必要階段鍵**：`intake`、`asr`、`cleanup`、`correction`、`reader`、`quality_gate`、`pr_ci`、`merge`、`deploy`、`acceptance`。尚未發生或無法還原者填 `null`，不得省略或編造；`inferred` 值須寫出推論依據。可另加 `overview`、`revision`、`audio_deploy`。
- **門檻**：`total_seconds > 3600` 或 `context_peak_tokens > 60000` 記 `over_threshold: true` 並在 `notes` 寫明原因；超標只作流程檢討觸發，不自動阻擋或放行任何 gate。
- **紀律**：不改流程、不改門檻、不改測試預期；每輪 gate log 用獨立目錄（`gates/round-HHMM/`）不得覆寫前輪；只記計數與時間，不記 token 字串、金鑰或個人資料。

欄位定義、階段邊界與範例見 [PIPELINE.md「每講耗時量測」](../PIPELINE.md#️-每講耗時量測lecture-metrics)。

維護時修改本檔、更新版本與下表，並同步 `AGENTS.md`／`START_HERE.md` 的入口；舊文件保留歷史，但明示被取代之處。執行中任務綁定來源版本，新版出現時先看差異，不盲目重跑已完成工作。

| 版本 | 日期 | 變更 |
| --- | --- | --- |
| 1.19 | 2026-12-21 | 一般單講 reading-quality 採 exact base／staged baseline 與 no-regression；觸及講次必須 PASS，未觸及 legacy FAIL 如實揭露並保留完整報告，品質門檻不變。 |
| 1.18 | 2026-12-18 | 統一 §8 與發布專則 §3 的送審清單，固定版本可從失敗項續跑。明定單句修正、重轉、工程維護的工作範圍及證據失效條件。 |
| 1.17 | 2026-12-11 | 新增 §9.2 每講耗時量測：每講記錄各階段起訖、API call、token 與 context 峰值，append-only JSONL（`~/.gx10/projects/chaosheng-metrics.jsonl`）＋`scripts/lecture_metrics.py`；60 分鐘／60K context 超標只作流程檢討觸發，不改門檻與放行條件 |
| 1.16 | 2026-12-06 | 容量與時間軸前移；固定修稿／驗收／owner，採版本綁定疑點帳與五分鐘 checkpoint；定點缺口與重試停損，並行前置不提前放行 |
| 1.15 | 2026-12-01 | 納入六項發布教訓：開工契約與 candidate 常設授權／confirmed 範圍分離、早期瀏覽器與 Codex disclosure 檢查、content／evidence／reader 三線、mode-bound exact-hash Codex 終審、故障分類與一次安全重試、通知／owner 接續紀律；以 RELEASE_ACCEPTANCE 專則統一 exact-head CI、同 SHA Pages 與原始入口／原生 TXT 真驗收，取消 AGY 唯一 gatekeeper 與 HTTP 200 完成捷徑 |
| 1.13 | 2026-11-26 | 依第 49 講實戰覆盤新增 GX10 單一 Agent 串行紀律、批次腳本 `max_workers <= 2` 與 15～20 句分批規範、進度回報與 `PROGRESS.md` 解耦、強化 `scripts/check_session.mjs`（`qualityFlags` 檢查空段／`id`／`reviewNeeded`／繁簡混用／講者清單），並要求提交前必跑全套 `npm test` 且排除 `correction-dates.html` |
| 1.12 | 2026-11-25 | 依 PR #498 實戰覆盤補強 §2.1：明訂「先合句與校字，再補標點」（禁止以零改字守衛對碎行硬塞句號）、區分導讀重算與重寫（舊 `mainPoints` 漏段時須重生）、新增批次腳本導向 `auto-fast` 分流原則，並於《2025 釋量論大組共學》`COURSE_GUIDE.md` 頂端補齊快速開工與關聯檔清單 |
| 1.11 | 2026-11-25 | 新增 §2.1 全倉通用原則與課程體裁分流：強制 `publicationState` 與閱讀品質門檻／歷史舊債分軌管理、確立獨講型與共學問答型雙體裁規範（區分法師／主持人／學員角色輪次與 `teacherSummary` 歸納標準）、禁止固定 7～8 句機械切片與過度碎段、收斂核心討論題並禁止長口語貼成小標，以及打破導讀固定 2 條模板改依全講單元動態覆蓋 |
| 1.10 | 2026-11-23 | 確立全課程共同章節規範：只要該講 YouTube 說明欄附有時間碼提綱，直接以官方時間碼與標題為唯一章節切點並停用模型自創標題；章節內仍切分為無標題之 150～350 字二級自然段 |
| 1.9 | 2026-11-20 | 建立「紅黃燈分流」自動化品質稽核與低成本模型複核閉環：`scripts/audit_reading_quality.mjs` 新增 R1（音視時長偏移）、R2（Whisper 幻覺）、R3（尾端懸空過渡詞）硬紅線與 Y1–Y4 黃燈雷達（`--radar-out`）；新增 `scripts/lib/radarAdjudicator.mjs` 支援低價模型（`glm53-flash`）以 `< 250 tokens` 提示批量裁決 `FIX`/`MERGE_NEXT`/`KEEP` 並同步 `sourceDigest` |
| 1.8 | 2026-11-20 | 消除跨檔矛盾與冗餘：`AGENTS.md` 瘦身為 SSOT 路由並移除過時 Draft／重複語句、區分修辭重複與結巴重複、統一兩級分段（150～350 字／硬上限 35 句）、將 `studyScaffolding` 整併入 §5.2 並對齊 Stage 0～7、新增自動化稽核腳本 `scripts/audit_reading_quality.mjs`（`npm run audit:reading-quality`），並下放《入中論》《四法印》《三主要道》專屬規則至各自 `COURSE_GUIDE.md` |
| 1.7 | 2026-11-20 | 新增 Stage 2「語音時間密度異常偵測」紅線（單句跨度 `> 20s` 且字速 `< 1.0 字/秒`，於 `transcriptGuards.mjs` 提供 `findLowDensitySegments()`），防範片頭《開經偈》合唱或尾段遭原 ASR 壓縮漏辨且底本未收錄之盲點 |
| 1.6 | 2026-11-20 | 納入《四法印》成果覆盤教訓：強制開工／查現況前 `git fetch origin`、確立「全域標準＋課程目錄 `COURSE_GUIDE.md`」兩層指導架構、外部底本匯入前 Unicode NFKC 正規化與官方底本專名強制對齊、禁止僅靠 YouTube 粗綱造成超大單段、Stage 6 前清零 `correctionsPending`/`hallucinationSuspects`，並新增「最低閱讀品質量化門檻」（適用待閱校版）與全課程 3～7 題討論問題規範 |
| 1.5 | 2026-11-15 | 正式合入低 Token 漏斗共用模組（`scripts/lib/eneuralClient.mjs`、`scripts/lib/transcriptGuards.mjs`）、`config/locked-sessions.json` 前置鎖定檢查與最小差異輸出（`fixes + breaks`），並新增全流程交接手冊 `docs/AGENT_HANDOFF_PLAYBOOK.md` |
| 1.4 | 2026-11-14 | 對齊 Stage 0～7 單向流水線；廢除「保留口頭禪／禁止刪合碎句」舊規，改為強制清除口語冗詞（呃、嗯、啊、好，那）、合併破碎短句並依語意補順句子，且導讀同步移至 Stage 5 專家終審定稿之後 |
| 1.3 | 2026-11-13 | 納入讀者體驗改進：連續閱讀與對照雙模式、ASR 幻覺收折膠囊標記、講記雙向跳轉與名相懸浮註釋規範 |
| 1.2 | 2026-10-24 | 納入閱讀器發布五層測試契約與 artifact／deployed 瀏覽器 gate |
| 1.1 | 2026-10-24 | 強制先尋找並核對參考資料；區分整編稿、字幕與人工聽核基準；增加 Benchmark 防洩漏、低 Token 分工及來源清單交接 |
| 1.0 | 2026-10-23 | 統一原話優先、精煉另軌、待閱校可發布、保真追溯與驗證交接；取代舊 SOP 相衝突的流程敘述 |

低 Token 漏斗工作流與實戰操作規範已正式收錄於 [Agent 交接與全流程執行手冊](AGENT_HANDOFF_PLAYBOOK.md) 與 [大組共學工作流 v3](STUDY_GROUP_WORKFLOW_V3.md)；PR #271 與 PR #281 若仍屬歷史獨立 Draft，採用前仍須先核對實際合併狀態與程式。
