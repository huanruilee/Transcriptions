# session_25：法師指導與結行心得分享-1

2026-12-11 錄音；7668.219 秒、46009367 bytes。待閱校版，未經人工逐句聽核。

原始 `raw_asr.json`：13 chunks、2429 段，faster-whisper-large-v3-turbo，本機產生；未重跑。音檔 SHA256：`c96e09eb9ea3a134a50252fac0c1979d146cc413b9f02368b13231eb39f08e62`。

組裝原則：rawText 為原始 ASR 字串直接串接（連簡體與原始標點也不覆寫）；text 才經 OpenCC s2twp、先併碎句再補標點、具錨點校字與姓名中性化。`correction_ledger.json` 逐項記錄 before／after／依據。`source_adjudication.json` 列166個正文移除來源段；所有原文完整留在 raw_asr.json。seg-2110 的包字迴圈切除而保留可分離前半，時間對應待聽核。

正文575句／91段，385句待聽核（66.96%）；多人分享段不能可靠區分具體話者，speaker 留空，未歸屬如性法師。可由上下文辨識的開示標如性法師，但未做聲紋分離。

2168.690–3000.007秒的原ASR重複迴圈造成約13分51秒缺文，不猜補、不用導讀覆蓋。其餘未驗證時間窗、所有待核句、低密度窗、尾端超界與交界併句，詳見正文 qualityReview.readerNotice 與公開 `lecture_25_quality_review.html`。

同講 whisper.cpp md 是獨立機器草稿，非官方底本。`punctuation_hints.json` 僅保存本機逐字對齊所得到的標點提示，不把草稿用字或人名帶入正文。私有原件與日誌留於 `~/.gx10/private-release-evidence/chaosheng-25-20261215/`；不傳外部 provider。

再現（需要本機 OpenCC 與同講 md；不呼叫模型）：

```sh
python3 reviews/evidence/20261129-朝聖正行開示/lecture_25/build_session_25.py
python3 reviews/evidence/20261129-朝聖正行開示/lecture_25/apply_overview_25.py
python3 reviews/evidence/20261129-朝聖正行開示/lecture_25/register_session_25.py
python3 reviews/evidence/20261129-朝聖正行開示/lecture_25/render_quality_page_25.py
node scripts/course_correction_dates.mjs
```

聯網基礎核對沿用課程 grounding.json；公開課程庫與相關經論只作旁證，未找到本講官方定稿。導讀由 eNeural DeepSeek-V4.1-Flash-1214 (GBX-01) 根據已去姓名候選正文生成並經另一請求逐項審核（2026-12-15 使用者授權既有 eNeural DeepSeek 備援；帳戶模型清單已由 1017 更新為 1214），逐項回查引文，evidence 每條最多3筆，分享者心得與法師開示分開敘述。
