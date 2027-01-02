# 三主要道 第27講 — 文本層裁決紀錄（§8 人工裁決紀錄之逐句明細）

- 對象：`courses/三主要道/sessions/session_27.json`（69 句，全部未經人工聽核）
- 裁決者：default-orchestrator（agent；依 owner Lee 2027-01-02 Kanban `t_b0b7f2b5` 派工與 2026-07-27 常設授權執行）
- 裁決時間：2027-01-02T14:49:37+08:00
- 授權：docs/TRANSCRIPTION_WORKFLOW.md §6（待閱校版可先上線）＋ §8 紅線表（計數非零需附裁決紀錄）
- owner 核定（2027-01-02T17:08:00+08:00，issue #845 comment https://github.com/huanruilee/Transcriptions/issues/845#issuecomment-8303387691）：Lee（owner）核定本講 §8 文本層裁決紀錄（上列 10 句及開頭 0–20.7 秒疑幻覺不寫入正文之處置）符合 §8 紅線表；比照同課程第 25、26 講先例，代理文本層裁決有效；核准維持 candidate-review-required、humanProofread=false（未經人工逐句聽核）。
- 計數：correctionsPending 10、hallucinationSuspects 1（開頭 0–20.7s 未過濾 ASR「字幕志願者 楊茜茜」，疑幻覺，未寫入正文）

| 句 | 起秒 | 裁決 | 說明 |
|---|---|---|---|
| seg-0002 | 66.66 | kept-as-is | 偈頌引文（實義慧／勝義諦）raw（轉繁） 為「十億會／聖意地」，依偈頌原文校正，須人聽校確認 |
| seg-0004 | 153.88 | kept-as-is | 《釋量論》引文 raw（轉繁）「此等於無為,非極致罰故」，「此等」照 raw 保留（疑「慈等」），須人聽校 |
| seg-0005 | 224.31 | kept-as-is | 《三摩地王經》《四百論》引文 raw（轉繁） 為同音誤辨（三摩帝王經／無二極進門），依經論校正，須人聽校 |
| seg-0025 | 980.5 | kept-as-is | 第二偈頌引文 raw「去入」→「趣入」等，依偈頌原文校正，須人聽校 |
| seg-0030 | 1057.33 | kept-as-is | raw（轉繁）「極地／苦地／道地／滅地」＝集諦／苦諦／道諦／滅諦（同音誤辨），依教理校正，須人聽校 |
| seg-0038 | 1167.98 | corrected-text-layer | raw（轉繁）「也就是盡由自方成立」→「境由自方成立」（同音誤辨，依前後文與教理校正），須人聽校 |
| seg-0043 | 1351.55 | corrected-text-layer | raw（轉繁）「這是由法」→「這是有法」（因明正因公式所討論的主詞；「宗法」為因三相第一相，非討論對象），依教理校正，須人聽校 |
| seg-0048 | 1541.49 | corrected-text-layer | 《略論》引文 raw（轉繁）「只卜特其羅我」→「補特伽羅我」（腳本補「補」字），須人聽校 |
| seg-0054 | 1740.15 | kept-as-is | raw「印成派」→「應成派」（宗義術語推斷），須人聽校 |
| seg-0067 | 2552.84 | corrected-text-layer | raw（轉繁）「五會／自方成立的五」→「我」，依前文用語校正，須人聽校 |

rawText 一律未動；`text` 為公開顯示文字，10 句全標 `reviewNeeded=true` 待人工聽核。
