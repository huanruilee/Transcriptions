# attempt02 failure RCA → bounded revision attempt03 (not a formal review)

## Root cause
The punctuation pipeline proved only that removing punctuation recovers the same characters. That is a character conservation check, not a meaning-preservation check: `沒有，新的東西` changes negation scope; `失去朋友，跟法` moves the comparison subject; `的，我種姓` reattaches a pronoun; a period changed to a question mark changes logical force. All pass the old check. The attempt02 restoration helper restored only internal source question marks, not invented question marks or terminal boundaries. Its five-token blacklist was an example list rather than a complete root-cause check. Metadata also conflated context inference with per-occurrence pending flags.

## Repair contract, written before edits
- Preserve every rawText, raw segment id mapping, start/end, raw/cleaned source file hash and the 481-row order. No ASR, human-listening claim, gate relaxation, commit, push or formal review call.
- Align lexical positions using exact matching spans. Compare source punctuation with candidate punctuation at mapped gaps, including both terminal gaps. Restore source question force in both directions, rather than invent interrogative readings. Disclose unmappable gaps instead of guessing.
- Restore source-supported negation/lexical attachment boundaries, not new words. For reported pronoun/comparison cases retain the complete source clause punctuation with existing lexical corrections, without moving characters between timed rows.
- Scan all rows and every adjacent row boundary for question changes, punctuation adjacent to negation, punctuation inside a reproducible rule-derived/fixture lexicon, and terminal-boundary movement near pronouns. Export exact raw/current gaps and neighbors. A scan hit is not an automatic correct reading; remaining hits must be explicitly listed and publicly pending.
- Freeze the pre-repair candidate as test evidence. Fixture assertions must fail against that real baseline and pass against the repaired artifact; test all repaired question gaps, negative scopes and known term boundaries, source hashes, source concatenation, timing/mapping conservation, summary quotes/digest, ledger and HTML regeneration.
- Builders must not overwrite the bounded candidate with the historical punctuation output. Rebind derived summary evidence honestly: sourceDigest/quotes updated, no new AI summary claimed. Preserve previous genuine pending flags.

## Executed outcome
- Source absence is not a declarative mark: question marks over an empty/unmappable source gap remain explicitly pending, not automatically removed. Nonempty explicit source punctuation is restored in both directions.
- 60 sentence texts changed, punctuation only; no lexical sequence changes or cross-row character transfers. seg-0866 uses an explicit list of existing term substitutions and verifies the entire corrected lexical sequence before restoring ALL raw clause punctuation.
- All 481 rows and 480 adjacent row boundaries scanned. The rule-derived lexicon is finite, not a Chinese word-segmentation oracle; zero lexical hits is not a claim that every possible word boundary is correct. The residual inventory contains 110 unadjudicated rows (76 question-force hits, 40 pronoun-clause-boundary hits, 6 negation-adjacent hits; overlapping rows). They are all publicly pending. Original 38 pending rows retained; total 141.
- Tests replay the frozen real attempt02 baseline; current source fixtures, whole-corpus explicit question-force property and method policy fail before repair and pass after. Additional cases test novel negative-scope and cross-row word splits without asserting an invented reading.

## Limitations
Source punctuation is machine-source evidence, not human confirmation. Source restoration does not adjudicate true speech prosody or speaker turns. Remaining suspicious boundaries are disclosed without an automatic proposed reading; timestamps stay coarse source segment windows.
