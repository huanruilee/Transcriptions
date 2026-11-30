# Session 01 consolidated candidate (2026-12-01)

Base main: `3d263aeb7d624e453ce871068a460d997e35659a` (merged PR #548).
Henry requested one consolidated release. Xiaoguanjia owns the PR/deployment; xiaofa provides model-audio evidence and independent content acceptance. Publication remains `candidate-review-required`, NOT confirmed-final or human-listened.

## Source and evidence identity

- Original recording SHA-256 independently rehashed locally: `abe8d2c7f5915008b33d601db96eac1b2242ed58ad2f68930ac1589302add9f0`; matches existing `_meta.audioSource.sha256`.
- Source duration metadata: 5742.24 seconds. Audio binaries are local only, not committed.
- Producer: xiaofa, faster-whisper large-v3 (not turbo), reported settings `condition_on_previous_text=false`, `vad_filter=false`, `beam_size=5`, traditional-Chinese initial prompt, WAV 16 kHz mono. Owner inspected results/manifests, not an independent rerun or human listening.
- Each manifest `clipStart` is ffmpeg source `-ss`; WAV time zero maps to that original-file time. `verify` uses clipStart plus sentence boundaries; `verify2/3` use explicit clipStart/clipEnd.
- The six JSON files in verify*/ are unchanged copies of the producer's model results/manifests. Their `currentText`/`suggestion` fields are historical context from different stages, not this release's authoritative text or a command to apply every suggestion. `changes.json` and the actual session diff are authoritative for this round.
- ASR character choice for homophones is not proof of orthography; model agreement is not human verification. verify3 seg-0481 emits `請以繁體中文輸出。`, not an empty string. Neither that output nor failure to transcribe proves physical silence.

## Decisions

- Nine scoped 師長→依師 edits in seg-0150 (2), 0151 (first only), 0157 (1), 0165 (4), 0394 (1). The other two 師長 in 0151 and all legitimate 師長 elsewhere remain. 0165 first occurrence has model lexical support; the remaining three are homophone/context-consistent editorial corrections, not four independently recognized occurrences.
- 菩提邦→菩提幫; 需求解脫→希求解脫 (0201/0202); 心理話→心裡話; 型別→類型; 隻是→只是.
- 0098 duplicated ASR tail removed based on 1040–1140s model window. The once-spoken transition 畢竟 is preserved at the start of 0099 rather than deleted with the duplicate. IDs/rawText/time boundaries are unchanged. This is not a human-listened claim.
- 0164 道次第 and 0171 領納 are already present in base main, so no duplicate text change.
- D3 rejected proposals: no further text edit in 0013 (具體 retained), 0159 (拿來 retained), or 0146 (main's existing `(前綴聽不清)` disclosure retained; no reversion to historical 耳邊老師).
- D6: retain 證量 and existing punctuation in 0171; homophonous 正量/證量 and the question boundary stay unresolved. Extend the existing review note, not a blanket lexical replacement.
- Add reviewNeeded for 0013, 0159 and 0481; preserve all previous eleven flags. 14 pending sentences in both the session notice and course notice. No existing flag is cleared; no human acceptance claim.
- Unresolved personal names in 0002 remain de-identified. 0030, 0024 and 0184 remain pending. Existing 11 missing audio intervals remain fully disclosed, unfilled.

## Scope and invariants

`changes.json`: exact before/after ledger, 13 sentence text objects (includes 0099 transition preservation). `dispositions.json`: disposition of all 26 original findings. `verification.json`: structural count and preservation assertions.

524 sentences; original ID/rawText/start/end tuples are byte-for-byte equivalent as serialized tuples (SHA-256 `18d695ad2d98a5194a70a7a71dec5230190248dbedc68ff9247d3cfa84131ac5`). Full `_meta` unchanged. No source audio or raw ASR is rewritten. Existing correction history is preserved; the old blanket 醫師→師長 interpretation is explicitly superseded only at these nine locations.

Existing overview main points/topics remain the same: owner read the source changes and found no new theme; evidence quotes are synchronized using repository `hydrateEvidenceQuotes`, and `computeSourceDigest` recalculated. Overview edit is recorded, not presented as newly AI-reviewed or human-confirmed doctrine.

## Gates

Local regression/strict/reading-quality/summaries/full npm/v2/golden/build/human-package checks are recorded in owner-local test logs. Local green does not establish hosted CI, deployment, audio accuracy, or independent xiaofa acceptance. Candidate Codex receipt must match the entire new staged tree/diff immediately before commit; #548's receipt is ancestry evidence only. After PR, require independent fixed-head content review, exact-head required CI, normal merge and same-main Pages acceptance, then compare live JSON hash/counts/notices and verify reader/download behavior. No force push or gate bypass.
