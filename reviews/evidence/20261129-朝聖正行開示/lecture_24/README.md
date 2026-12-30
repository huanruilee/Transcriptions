# lecture_24（session_24）證據包 — 2026.12.07 印度朝聖法師開示（臥佛殿迴向）

待閱校候選稿（candidate-review-required）；**未經人工逐句聽核**。

## 來源
- 音檔：`/home/henry/work/chaosheng-disclosure/inbox/2026.12.07 印度朝聖法師開示（臥佛殿迴向）.mp3`
  - bytes: 2489315
  - sha256: 5be45c4a4b2345cdfef64cd69f352a252403bffae17bc1dad297dc6630521dbe
  - duration: 413.4 秒（ASR 時間軸 0–413.4）
- 原始 ASR：`chunk_000.json`（本目錄副本；來源 `/home/henry/work/chaosheng-disclosure/work/cache/2026.12.07 印度朝聖法師開示（臥佛殿迴向）/chunk_000.json`）
  - sha256: e057fe2da89496f6f4740b207b4cf17d8a5685c0582ee11436c7c2044d20b5b7
  - segments: 64、charCount: 809
  - engine: whisper.cpp-large-v3-turbo-q5_0-metal（本機）
- OpenCC s2twp 輸出：`opencc_s2twp_output.md`（sha256 c86bddabfd99d4b8e3ed97dfed777f8bd2f950f2252d1fd267be2dd15ec866a2）

## 產物
- `courses/20261129-朝聖正行開示/sessions/session_24.json`：58 句／8 段；rawText 逐段可回溯：一般句 rawText＝s2twp(segment)，碎片併句（seg-0010、seg-0060）為各段 s2twp 原文串接，重複輸出併句 seg-0053 四段原文逐字相同、rawText 取一份（原始 64 段全數覆蓋）；text 僅套具錨點規則（14 條／53 處）；reviewNeeded 12／58（20.69%）。
- ASR 重複輸出處理：362.46–367.18 秒連續 4 段同句（含 2 段 <1 秒）併為 1 句（時間取首末），原段全數記於 `_meta.reviewFlags.duplicateEmissionMerge`。
- ASR 碎片併句（AGENTS.md 併句要求，共 2 處、3 段併入他句）：(1) 127.00–157.00 秒 seg-0010／seg-0011 兩段（「願我在生生世世中，不論要付出什麼樣的代價。」「為了世尊書上的教法，我們要想盡辦法，讓佛法注釋，並且讓教法能夠弘揚。」）為同一句連續語流（前段是未完成子句），併為 1 句 seg-0010（text「願我在生生世世中，不論要付出什麼樣的代價，為了世尊書上的教法，我們要想盡辦法，讓佛法住世，並且讓教法能夠弘揚。」）；(2) 378.34–400.48 秒 seg-0060–0062 三段（「回去之後」「要牢牢記住」「我們今天在世尊的聖像前所發的這個大願」）併為 1 句 seg-0060（text「回去之後，要牢牢記住我們今天在世尊的聖像前所發的這個大願。」）。兩者 rawText 皆為各段原文串接、時間取首末、原段全數記於 `_meta.reviewFlags.fragmentMerge`。
- `courses/20261129-朝聖正行開示/publications/lecture_24_quality_review.html`：品質頁（待聽核清單、校訂紀錄、偈頌底本對校、空隙）。

## 再現
```
python3 reviews/evidence/20261129-朝聖正行開示/lecture_24/build_session_24.py
python3 reviews/evidence/20261129-朝聖正行開示/lecture_24/register_session_24.py
node scripts/content_overview_pipeline.mjs --session cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770/session_24 --apply
python3 reviews/evidence/20261129-朝聖正行開示/lecture_24/apply_overview_24.py
node scripts/course_correction_dates.mjs
python3 reviews/evidence/20261129-朝聖正行開示/lecture_24/render_quality_page_24.py
```
注意：build 腳本會覆寫 session_24.json（含 contentOverview 以外欄位）；contentOverview 需另以
`node scripts/content_overview_pipeline.mjs --session cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770/session_24 --apply` 生成。

## 已知限制
- 未經人工聽核；底本「捨身命」與 ASR「捨生命」差異未改字（seg-0008 標 reviewNeeded）。
- seg-0001／0002「釋憲」「涅槃向」「信職遇教法」、seg-0006「多擔起世尊聖的聖恩」、seg-0010（併句，原 seg-0011）「世尊書上的教法」辨識不清，無錨點未改字。
- 重複段 seg-0037／0038、seg-0046／0047 與併句段 seg-0052／0059 保留 ASR 輸出次數與段界，實際遍數待聽核。
- 碎片併句（seg-0010–0011、seg-0060–0062）之句讀（「回去之後，」後逗號、前段句末句號改逗號）依語意調整，未經人工聽核；seg-0010 因原 seg-0011 的「世尊書上的教法」辨識疑義仍標 reviewNeeded。

再現說明：四支腳本以自身位置推導 repo 根目錄（可用 TRANSCRIPTIONS_REPO 覆寫）；build 讀本目錄附帶 chunk_000.json；音檔為外部必要輸入（SESSION24_MP3 可指定路徑，預設見腳本），不入 repo。
