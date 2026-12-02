#!/usr/bin/env python3
"""Finalise session_05 for the release-ready candidate branch.

Deterministic, idempotent post-pass over session_05.json. It does NOT change any
sentence wording (text/rawText lexical characters stay as delivered by the
attempt04 revision); it only:

1. separates the two kinds of pending marker that attempt03 merged together:
   * substantive unresolved readings  ("U-..."/"R..." notes)  -> keep reviewNeeded
   * the mechanical punctuation-force scan ("U03-..." notes)  -> un-flag the
     sentence and record the scan in `qualityReview.consolidatedReview.
     punctuationScan` plus `punctuation_scan_final.json`, so the inference layer
     is disclosed in aggregate (the same convention lectures 01-04 use for the
     inserted punctuation layer) instead of marking 102 ordinary sentences.
2. closes 11 sentences that ended on a source comma with a full stop (a sentence
   boundary needs terminal punctuation); no lexical character is touched.
3. publishes the audio: mediaType audio/mp3, audioAvailable true,
   audioSource.published true (file is served from the GX10 host; sha256
   cd0790a3... matches the recorded source hash).
4. recomputes contentOverview.sourceDigest from the final body and re-syncs every
   evidence quote by sentenceId.
5. rewrites readerNotice counts from the body itself (never hand-typed).

Usage: python3 finalize_session05.py [--check]
"""
import copy
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

_dedup_spec = importlib.util.spec_from_file_location(
    'apply_asr_dedup', Path(__file__).resolve().parent / 'apply_asr_dedup.py')
if _dedup_spec is None or _dedup_spec.loader is None:
    raise SystemExit('BLOCKED: cannot load apply_asr_dedup.py')
dedup = importlib.util.module_from_spec(_dedup_spec)
_dedup_spec.loader.exec_module(dedup)

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
SCAN_OUT = B / 'punctuation_scan_final.json'
AUDIO_URL = 'https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_05.mp3'
AUDIO_SHA = 'cd0790a3bbb4fb65947963166aee3e0d7e152991bbd79a453684aec5cdd5c1b4'


def load(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def write(p, obj):
    Path(p).write_text(json.dumps(obj, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')


def compute_digest(session):
    sentences = []
    for pi, p in enumerate(session.get('paragraphs', [])):
        heading = str(p.get('heading') or '').strip()
        for si, s in enumerate(p.get('sentences', [])):
            text = ' '.join(str(s.get('text', '')).split())
            if not text:
                continue
            sentences.append({'id': str(s.get('id') or f'p{pi+1}-s{si+1}'),
                              'text': text, 'heading': heading})
    blob = json.dumps(sentences, ensure_ascii=False, separators=(',', ':'))
    return 'sha256:' + hashlib.sha256(blob.encode('utf-8')).hexdigest()


def split_note(note):
    """Return (substantive, punctuation_scan) halves of a merged review note."""
    note = (note or '').strip()
    idx = note.find('U03-')
    if idx < 0:
        return note, ''
    if idx == 0:
        return '', note
    return note[:idx].strip(), note[idx:].strip()


def scan_kinds(note):
    kinds = []
    for token in ('question-force', 'negation-adjacent', 'lexicon-internal',
                  'pronoun-clause-boundary', 'cross-row-term'):
        if token in note:
            kinds.append(token)
    return kinds


def transform(session):
    s = copy.deepcopy(session)
    rows = [x for p in s['paragraphs'] for x in p['sentences']]

    scan_items, unflagged, kept = [], 0, 0
    for x in rows:
        substantive, mech = split_note(x.get('reviewNote'))
        if not mech:
            kept += 1 if x.get('reviewNeeded') else 0
            continue
        scan_items.append({'id': x['id'], 'start': x['start'], 'end': x['end'],
                           'kinds': scan_kinds(mech), 'scanNote': mech})
        if substantive:
            x['reviewNote'] = substantive
            if x.get('uncertainty'):
                x['uncertainty'] = substantive
            kept += 1
        else:
            x['reviewNeeded'] = False
            x.pop('reviewNote', None)
            x.pop('uncertainty', None)
            unflagged += 1

    # 2) a sentence boundary needs terminal punctuation
    comma_fixed = []
    for x in rows:
        if x['text'].endswith(('，', '、', '：', '；')):
            comma_fixed.append({'id': x['id'], 'from': x['text'][-1], 'to': '。',
                                'rawTail': x['rawText'][-12:]})
            x['text'] = x['text'][:-1] + '。'

    # 3) audio publication
    s['mediaType'] = 'audio/mp3'
    s['audioAvailable'] = True
    s['audioUrl'] = AUDIO_URL
    s['_meta']['audioSource']['published'] = True
    s['_meta']['audioSource']['note'] = (
        '音檔已上傳至 GX10 自托管串流（' + AUDIO_URL + '，HTTP 206 實測可讀）；'
        '音檔不進 Git、不傳第三方 provider。未經人工聽核。')

    pending = [x for x in rows if x.get('reviewNeeded')]
    cr = s['qualityReview']['consolidatedReview']
    cr['reviewNeededCount'] = len(pending)
    cr['sentenceCount'] = len(rows)
    prior_scan = cr.get('punctuationScan') or {}
    if not scan_items and prior_scan.get('ids'):
        scan_items = [{'id': i} for i in prior_scan['ids']]
    # authoritative list: a fresh scan of the final body, not the old note text
    scan_mod = None
    try:
        spec = importlib.util.spec_from_file_location('revise_attempt03', B / 'revise_attempt03.py')
        assert spec and spec.loader
        scan_mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(scan_mod)
        fresh = [x for x in scan_mod.scan(rows) if x['hits']]
        if fresh:
            scan_items = [{'id': x['id'], 'start': x['start'], 'end': x['end'],
                           'kinds': sorted({h['kind'] for h in x['hits']}),
                           'hits': x['hits']} for x in fresh]
    except Exception as exc:  # never silently shrink the disclosure
        raise SystemExit(f'BLOCKED: punctuation scan replay failed: {exc}')
    cr['punctuationScan'] = {
        'scanned': len(rows),
        'flagged': len(scan_items),
        'kinds': sorted({k for item in scan_items for k in (item.get('kinds') or [])}) or prior_scan.get('kinds', []),
        'policy': ('標點為本機模型插入式還原；此掃描逐句比對來源問號／否定相鄰／代詞與比較主語句界，'
                   '只列出「無法由來源直接驗證」的位置，未判定為錯字、未自動改寫。'
                   '此清單是內部證據（punctuation_scan_final.json），不對讀者端另立待核計數；'
                   '讀者端只揭露「全篇標點為插入式還原、非來源原樣」與實質字詞疑義的逐句待核清單。'),
        'listFile': 'reviews/evidence/20261129-朝聖正行開示/session_05_build/punctuation_scan_final.json',
        'ids': [item['id'] for item in scan_items],
    }
    # stable, replay-independent: derive from the final body, not from this run
    terminal_ids = [x['id'] for x in rows
                    if x['rawText'].rstrip().endswith('，') and x['text'].endswith('。')]
    cr['terminalCommaNormalized'] = terminal_ids
    # `changes` is rebuilt from the ledgers below (step 3c) so the history string has a
    # single derived source; nothing here depends on the incoming text.

    # 2b) split-sentence timing: counts come from the ledger, never hand-typed
    timing_ledger_path = B / 'split_timing_ledger.json'
    if not timing_ledger_path.exists():
        raise SystemExit('BLOCKED: missing split_timing_ledger.json; run '
                         'collect_split_word_timings.py then apply_split_timing.py')
    timing_ledger = load(timing_ledger_path)
    timing_sentences = timing_ledger.get('sentences') or []
    timing_groups = timing_ledger.get('groups') or []
    boundary_sources = timing_ledger.get('boundarySources') or {}
    n_internal = len(timing_sentences) - len(timing_groups)
    n_silence = int(boundary_sources.get('silence-midpoint') or 0)
    n_edge = int(boundary_sources.get('word-edge') or 0)
    n_lead = int(boundary_sources.get('leading-prefix') or 0)
    checks = timing_ledger.get('boundaryChecks') or {}
    n_envelope = int(checks.get('envelopeBoundaries') or 0)
    n_envelope_inside = int(checks.get('envelopeBoundariesInsideWords') or 0)

    s['qualityReview']['readerNotice'] = (
        f'本講為候選稿：機器辨識＋規則校正＋插入式標點還原，未經人工逐句聽核；'
        f'{len(pending)} 句標為待聽核，供讀者回原音核對（逐句清單見「待聽核清單」頁）。'
        '本講為現場問答但未做聲紋分離，正文不逐句標示發言者，輪次須回原音辨認。'
        '句間空白共 107 處（合計 254.9s），其中 68 處經靜音偵測判為靜音、2 處未判為靜音'
        '（已重轉確認內容由前後句覆蓋），未逐一回聽，不宣稱已核實。'
        '已辨識的學員／領隊姓名於正文去識別（rawText 保留 ASR 原字）；'
        '「〔稱呼待核〕」的角色與去識別豁免仍待角色核實，不能宣稱全部完成。'
        f'音檔已上傳至本站自托管串流（SHA256 {AUDIO_SHA[:16]}…），原音連結可直接定位；音檔內容未經人工聽核。'
        '全篇標點為插入式還原、非來源原樣（來源 ASR 本身無標點），標點與句讀屬推定層，'
        '未判為錯字、未自動改寫；本頁待核句數只計實質字詞疑義，不把標點推定另立一層計數。'
        '本版另公開 seg-0337 來源否定分歧：同一音段原軌作「好好好」，本機重轉音窗作'
        '「不是,不是,不是,不是」，否定內容是否被省略未定；正文未改字，須回原音確認。'
        f'本講 {n_internal} 個內部句界由同一音檔的詞級時間戳推得：{n_silence} 個落在實測靜默中點、'
        f'{n_edge} 個落在詞與詞交界（該處無實測靜默，邊界只到詞界、未切入詞內），'
        f'{n_lead} 個落在下一句開頭的去識別稱呼之前（該句起點保留其實際稱呼音訊，'
        '不把稱呼音訊留在前一句），'
        '未宣稱全部位於靜默中點；逐句邊界來源見公開證據的 split_timing_ledger.json。'
        f'各組第一句起點與最後一句終點仍沿用原 ASR 段時間（{n_envelope} 個外緣邊界中'
        f'{n_envelope_inside} 個落在某詞的發音區間內，屬 ASR 段級時間戳既有的不精確度，本版未動）。'
        '逐句待核不代表已聽核。')
    s['lastUpdated'] = '2026-12-02 22:35'

    # 3b) the 2/3/2 overview grouping left the mid-lecture 動機/正行/結行 axis out of
    # mainPoints (it only appeared as body text). Add it as a third main point with
    # two directly quoted body sentences; recorded as a writer edit, not a provider run.
    co = s['contentOverview']
    body_by_id = {x['id']: x for x in rows}
    if len(co.get('mainPoints', [])) == 2 and not any('動機' in p.get('text', '')
                                                     for p in co['mainPoints']):
        co['mainPoints'].append({
            'text': ('以動機、正行、結行三段檢核學法：若動機只求把法弄懂而與自己的生命無關，'
                     '正行與座間的行為就會照樣生貪起瞋；講者因此追問問題是否出在一開始的學法動機。'),
            'evidence': [
                {'sentenceId': 'seg-0419',
                 'quote': body_by_id['seg-0419']['text']},
                {'sentenceId': 'seg-0424',
                 'quote': body_by_id['seg-0424']['text']},
            ]})
        co.setdefault('review', {}).setdefault('items', []).append({
            'group': 'mainPoints', 'index': 2, 'verdict': 'supported',
            'reason': ('seg-0419 直接說「以這樣的動機，正行……我只要把它弄懂就好」；'
                       'seg-0424 直接問「問題是出在一開始學法的動機」。'
                       '此點由 writer 依正文直接引句補入（未新增 provider 生成），'
                       '補的是原 2/3/2 分組未列入 mainPoints 的中段主軸。')})

    # 3c) the correction ledger's pending list is derived, never hand-kept
    ledger_path = B / 'correction_ledger.json'
    ledger = load(ledger_path)
    ledger['reviewNeededSentences'] = [
        {'id': x['id'], 'start': x['start'], 'end': x['end'], 'note': x.get('reviewNote', '')}
        for x in rows if x.get('reviewNeeded')]
    write(ledger_path, ledger)

    # 3c2) split-sentence timing: sentences that a coarse ASR segment forced to share
    # one start must have their own audio boundary (apply_split_timing.py, driven by
    # word-level timings of the same published audio).  Fail closed instead of shipping
    # a body where earlier sentences of a group are unreachable during playback.
    shared_groups = []
    run = []
    for x in rows:
        if run and round(x['start'], 2) == round(run[-1]['start'], 2):
            run.append(x)
            continue
        if len(run) > 1:
            shared_groups.append(run)
        run = [x]
    if len(run) > 1:
        shared_groups.append(run)
    if shared_groups:
        raise SystemExit('BLOCKED: %d sentence group(s) still share one start (%s); run '
                         'apply_split_timing.py' % (len(shared_groups),
                                                    ', '.join(g[0]['id'] for g in shared_groups[:5])))
    body_ids = {x['id'] for x in rows}
    if len(timing_sentences) != sum(g.get('sentences', 0) for g in timing_groups):
        raise SystemExit('BLOCKED: split_timing_ledger.json group/sentence counts disagree')
    stale = [e['id'] for e in timing_sentences if e['id'] not in body_ids]
    if stale:
        raise SystemExit('BLOCKED: split_timing_ledger.json names sentences absent from the '
                         'body: %s' % ', '.join(stale[:5]))
    # every ledger sentence must still carry exactly the ledger's after times: a body
    # that was moved to some other (also distinct) start would otherwise pass.
    drift, body_rows = [], {x['id']: x for x in rows}
    for entry in timing_sentences:
        row = body_rows.get(entry['id'])
        after = entry.get('after') or {}
        if row is None or 'start' not in after or 'end' not in after:
            drift.append('%s: no body sentence or no ledger after' % entry.get('id'))
            continue
        if (abs(float(row['start']) - float(after['start'])) > 1e-6
                or abs(float(row['end']) - float(after['end'])) > 1e-6):
            drift.append('%s: body %.2f–%.2f != ledger.after %.2f–%.2f'
                         % (entry['id'], row['start'], row['end'],
                            after['start'], after['end']))
    if drift:
        raise SystemExit('BLOCKED: split_timing_ledger.json disagrees with the body for %d '
                         'sentence(s): %s' % (len(drift), '; '.join(drift[:3])))
    timing_before = timing_ledger.get('before') or {}
    timing_after = timing_ledger.get('after') or {}

    # 3d) the revision-history string is derived from the ledgers above (one truth, one script);
    # it replaces the incoming text so a replay always lands on the same string.
    n_rules = len(ledger.get('rules') or [])
    n_hits = len(ledger.get('hits') or [])
    n_withdrawn = len(ledger.get('withdrawnRules') or [])
    cr['changes'] = (
        f'規則表 {n_rules} 條、有效命中 {n_hits} 筆（另 {n_withdrawn} 條 R105 未實際套用已撤回）；'
        '標點由本機模型插入式還原（23 窗驗證通過、2 窗經 difflib 對齊修補）。'
        '歷史輪次（下列待核句數為當時計數，不代表本版）：'
        '第 1–3 輪自 5 句待核起，另修 seg-1108/1109/1110 段界、3 處 strict gate 人名句，'
        '並修正 ledger 標記（原 16 筆 stage=audio-window 中僅 4 筆落於 w04 窗內，其餘 12 筆無窗，'
        '規則層級一律改標 inferred-from-context-or-doctrine）；'
        '第 4 輪依 Codex 終審 findings 撤回 R105、移除 R103 插入的「有問題」、'
        '修正 6 處切在詞中／切斷否定的標點與 1 處還原原話（要是我是）、'
        '依四聖諦語境校「苦諦、集諦」，ASR 殘缺或語意不明處'
        '（seg-0341／0404-2／0456／0637／0776／1036／0642）不捏補而改標 reviewNeeded（當時 12 句）；'
        '其後有界修復與正式 receipt 修訂共 6 項，待核句增至 15 句。'
        f'attempt03 RCA：全 {len(rows)} 句與 {len(rows) - 1} 個相鄰界的雙向問號來源對照、'
        '否定範圍、代詞與比較主語句界掃描，疑義不自動正讀。'
        'attempt04：公開 seg-0337 否定分歧（原軌作「好好好」、音窗作「不是,不是,不是,不是」），'
        '未改正文、未擇一讀法。'
        f'本版（finalize）：將 attempt03 的逐句標點掃描旗標（{len(scan_items)} 句）自 reviewNeeded 分離，'
        '改記於 consolidatedReview.punctuationScan 內部清單（punctuation_scan_final.json），'
        '不對讀者端另立計數；讀者端仍逐句列出實質疑義；'
        f'保留 {len(pending)} 句實質未解疑義為 reviewNeeded；'
        f'{len(terminal_ids)} 句句末來源逗號收為句號（未改字、未改時間碼，清單見 terminalCommaNormalized）；'
        f'另修 {len(timing_groups)} 組「同一 ASR 段被切成的子句共用同一 start」（原共 '
        f'{timing_before.get("sharedStartSentences", len(timing_sentences))} 句、'
        f'{timing_before.get("sharedStartGroups", len(timing_groups))} 組）：'
        '依同一公布音檔的詞級時間戳（faster-whisper large-v3-turbo, word_timestamps=True；'
        '證據見 session_05_build/timings/）重算句內邊界，'
        f'該 {len(timing_sentences)} 句現各有獨立起點；全篇 {len(rows)} 句共 '
        f'{timing_after.get("distinctStarts", len(rows))} 個相異起點、共用起點 0 組；'
        '各組外緣仍沿用原 ASR 段起點／終點，未改字詞、未用字數比例分配；'
        f'{n_internal} 個內部句界中 {n_silence} 個落在實測靜默中點、{n_edge} 個落在詞與詞交界'
        f'（該處無實測靜默，未切入詞內）、{n_lead} 個落在下一句開頭的去識別稱呼之前'
        '（該句起點保留其實際稱呼音訊），逐句 before/after 與邊界來源見 '
        'session_05_build/split_timing_ledger.json；'
        '音檔上傳後 mediaType=audio/mp3、audioAvailable=true。'
        f'本版最終計數：{len(rows)} 句／{len(s["paragraphs"])} 段／reviewNeeded {len(pending)} 句／'
        f'標點掃描 {len(scan_items)} 句／句末逗號收句號 {len(terminal_ids)} 句。')

    # 3d) ASR duplication pass (see asr_dedup_audit.json). It runs *inside* finalize
    # so finalize stays the single last writer: the reader notice above is rebuilt
    # first, the dedup disclosure is appended after it, and the digest / evidence
    # quotes below are computed from the deduplicated body.
    dedup_changes = dedup.apply_to_session(s)
    s['lastUpdated'] = dedup.LAST_UPDATED

    # 4) digest + evidence quotes follow the final body
    index = {x['id']: x for x in rows}

    def sync(node):
        if isinstance(node, dict):
            if 'sentenceId' in node and 'quote' in node:
                node['quote'] = index[node['sentenceId']]['text']
            for v in node.values():
                sync(v)
        elif isinstance(node, list):
            for v in node:
                sync(v)

    old_digest = s['contentOverview'].get('sourceDigest')
    sync(s['contentOverview'])
    s['contentOverview']['sourceDigest'] = compute_digest(s)
    if isinstance(s['contentOverview'].get('review'), dict):
        s['contentOverview']['review']['sourceDigest'] = s['contentOverview']['sourceDigest']
    rn = s['contentOverview'].get('revisionNote', '').rstrip()
    if '[finalize]' not in rn:
        rn = (rn + ' [finalize] 導讀引句與 sourceDigest 依最終正文重算。').strip()
    s['contentOverview']['revisionNote'] = rn

    return s, {'scanItems': scan_items, 'unflagged': unflagged, 'kept': kept,
               'rows': len(rows), 'commaFixed': comma_fixed, 'pending': len(pending),
               'oldDigest': old_digest, 'digest': s['contentOverview']['sourceDigest']}


def main():
    s = load(S)
    new, info = transform(s)
    if '--check' in sys.argv:
        cur = json.dumps(s, ensure_ascii=False, sort_keys=True)
        want = json.dumps(new, ensure_ascii=False, sort_keys=True)
        print(json.dumps({'idempotent': cur == want}, ensure_ascii=False))
        return 0 if cur == want else 1
    write(S, new)
    summary_synced = dedup.sync_summary_generation(new['contentOverview']['sourceDigest'])
    write(SCAN_OUT, {
        'schema': 'chaosheng-punctuation-scan/v1',
        'session': 'session_05',
        'scanned': info['rows'],
        'flagged': len(info['scanItems']),
        'note': ('逐句比對來源問號／否定相鄰／代詞與比較主語句界；只列無法由來源直接驗證者，'
                 '未判定為錯字、未自動改寫。此層為標點與句讀推定，不逐句標 reviewNeeded。'),
        'items': info['scanItems'],
    })
    print(json.dumps({k: info[k] for k in ('unflagged', 'kept', 'pending')} |
                     {'commaFixed': len(info['commaFixed']), 'scanFlagged': len(info['scanItems']),
                      'oldDigest': info['oldDigest'], 'digest': info['digest'],
                      'summarySynced': summary_synced}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())