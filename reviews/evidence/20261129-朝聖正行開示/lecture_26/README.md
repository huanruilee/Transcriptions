# session_26：八大聖地朝聖結行

2026-12-25 錄音；9893.536 秒、79148397 bytes。待閱校版，未經人工逐句聽核。

原始 `raw_asr.json`：17 chunks、4080 段，faster-whisper-large-v3-turbo，本機產生；未重跑。音檔 SHA256：`84b8cf7c3dca19102af77cebfeb59ace7d58cc856b8fff161412c5f86aa36498`。

組裝原則：rawText 為原始 ASR 字串直接串接（連簡體與原始標點也不覆寫）；text 才經 OpenCC s2twp、具錨點校字與姓名中性化。`correction_ledger.json` 逐項記錄 before／after／ops／依據；`punctuation_units.json` 是本機逐字對齊的標點單元；`suggested_fixes.json` 為本機模型建議，僅在語料錨定過濾後套用（kept 45／rejected 70）。

正文 1357 句／222 段，370 句待聽核（27.27%）。`reviewNeeded` 標在模型校字、低密度長窗、>80 字長句、重複折疊等。無 diarization，speaker 一律留空，不猜人名。

原始 ASR 連續重複輸出移除 20 段（seg-0413 起 15 段、seg-0479、seg-1882、seg-2556、seg-4077 起 2 段）；Whisper 幻覺段 seg-2243（5399.81–5399.99 秒，「請不吝點讚／訂閱」）排除於可讀正文、原文保留 `raw_asr.json`；另有 3 個純冗詞來源段（seg-1367、seg-1369、seg-4071）不列獨立正文句。以上完整內容留在 `raw_asr.json`；未轉寫時間窗 0.000–3.540、1403.280–1408.030、6197.840–6203.830、9869.840–9872.940、9887.020–9890.160 秒，不猜補。

標點與有限校字走本機路由器 `auto-fast`（模型由路由器選派），未使用 agy 或 gx10 Codex 帳號池。`content_overview.json` 導讀由 eNeural DeepSeek-V4.1-Flash-1214 (GBX-01) 依已去姓名的候選正文生成並經逐項審核，evidence 每條最多 3 筆。品質頁 `courses/20261129-朝聖正行開示/publications/lecture_26_quality_review.html`。

再現（需要本機 OpenCC；不重跑 ASR）：

```sh
python3 reviews/evidence/20261129-朝聖正行開示/lecture_26/build_session_26.py
python3 reviews/evidence/20261129-朝聖正行開示/lecture_26/register_session_26.py
python3 reviews/evidence/20261129-朝聖正行開示/lecture_26/render_quality_page_26.py
node scripts/disclosure_sync.mjs --write
node scripts/course_correction_dates.mjs
```

`contentOverview` 由 `scripts/content_overview_pipeline.mjs --session cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770/session_26 --apply` 產生；`toc.json` 的 s26 節點由 `toc_candidates/session_26.candidate.json` 經 `scripts/generate_ai_toc.mjs --sessions 26 --apply-candidates` 套用（14 節，validateNodes 全數通過）。

音檔部署：`/var/www/remote-audio/20261129-chaosheng-zhengxing/session_26.mp3`（root:root 0644，SHA256 同上），URL `https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_26.mp3`。
