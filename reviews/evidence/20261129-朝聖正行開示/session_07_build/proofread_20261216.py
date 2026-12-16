#!/usr/bin/env python3
"""Lee 指定高信心校字 overlay：於歷史重建之後套用，不影響切點或 rawText。"""
import hashlib
import json
import re
from pathlib import Path

BUILD = Path(__file__).resolve().parent
REPO = BUILD.parents[3]
SESSION = REPO / 'courses/20261129-朝聖正行開示/sessions/session_07.json'
BASIS = 'Lee 2026-12-16 指定高信心同音校字；未經人工聽核；brief-session07-proofread-20261216.md'
# 每條規則皆具最終句 id 錨點，不對全課廣播。
RULES = []
def rule(ids, old, new):
    RULES.append((ids.split(), old, new))
rule('seg-0011 seg-0015 seg-0016', '淺苦由大減減', '前苦由大漸減')
rule('seg-0014 seg-0015', '聖帝', '聖地')
rule('seg-0018 seg-0019', '因人而已', '因人而異')
rule('seg-0033', '肋瘦', '樂受')
rule('seg-0033', '貪灼', '貪著')
rule('seg-0042 seg-0043', '溶洞', '龍洞')
rule('seg-0049', '歸咎於近', '歸咎於境')
rule('seg-0051', '靜是相同的', '境是相同的')
rule('seg-0052', '什麼樣的靜', '什麼樣的境')
rule('seg-0056 seg-0057', '關待', '觀待')
rule('seg-0062-2', '不是進來幫我選擇', '不是境來幫我選擇')
rule('seg-0063', '被淨牽著走', '被境牽著走')
rule('seg-0065-2', '發怨', '發願')
rule('seg-0069', '怪宿生', '怪宿世')
rule('seg-0070 seg-0071', '撇心關係', '撇清關係')
rule('seg-0097', '支援的政黨', '支持的政黨')
rule('seg-0099', '菩提加耶', '菩提伽耶')
rule('seg-0101 seg-0113 seg-0114', '十輪金剛', '時輪金剛')
rule('seg-0104', '輪回', '輪迴')
rule('seg-0123', '你憂不憂', '你嘔不嘔')
rule('seg-0145', '厭禮', '厭離')
rule('seg-0166', '憎悟', '證悟')
rule('seg-0169', '不進時', '不進食')
rule('seg-0169', '想進時', '想進食')
rule('seg-0175', '你在不控制', '你再不控制')
rule('seg-0177', '你在這樣', '你再這樣')
rule('seg-0179', '撕為苦諦', '思維苦諦')
rule('seg-0179 seg-0191', '三二去', '三惡趣')
rule('seg-0181', '惡丐', '惡業')
rule('seg-0181', '趕果', '感果')
rule('seg-0191', '無償的想法', '無常的想法')
rule('seg-0192 seg-0198 seg-0235', '不是隻', '不是只')
rule('seg-0197', '所取的那個運上', '所取的那個蘊上')
rule('seg-0213 seg-0215', '暫自毀他', '讚自毀他')
rule('seg-0229 seg-0233', '由禁決定', '由境決定')
rule('seg-0251', '屁域', '譬喻')
rule('seg-0264', '淺下去', '潛下去')
rule('seg-0269', '再職遇教法', '再值遇教法')
# 其 reviewNote 只涉及本輪指定錯字（generic 註記已逐句讀取上下文核對）。
RESOLVE = set('0011 0014 0015 0016 0033 0049 0051 0052 0056 0057 0062-2 0063 0065-2 0070 0071 0101 0113 0114 0123 0145 0166 0169 0179 0181 0191 0197 0213 0215 0229 0233 0251 0264 0269'.split())
RESOLVE = {'seg-' + x for x in RESOLVE}
PROTECTED = {'seg-' + x for x in '0004 0031 0061 0065 0075 0116 0196'.split()}


def apply_corrections(rows, strict=True):
    by_id = {s['id']: s for s in rows}
    changes, missing = [], []
    for ids, old, new in RULES:
        for sid in ids:
            if sid not in by_id:
                if strict:
                    missing.append(dict(id=sid, old=old, reason='missing id'))
                continue
            s = by_id[sid]
            if old not in s['text']:
                missing.append(dict(id=sid, old=old, text=s['text']))
                continue
            assert sid not in PROTECTED
            before = s['text']
            n = before.count(old)
            s['text'] = before.replace(old, new)
            changes.append(dict(id=sid, old=old, new=new, occurrences=n,
                                before=before, after=s['text'], basis=BASIS))
    for sid in {c['id'] for c in changes} & RESOLVE:
        by_id[sid]['reviewNeeded'] = False
        by_id[sid].pop('reviewNote', None)
    # 原版漏標的指定需聽核句：不改正文，只補齊本輪明示的七處待核。
    if 'seg-0116' in by_id:
        by_id['seg-0116']['reviewNeeded'] = True
        by_id['seg-0116']['reviewNote'] = '「辛苦跟離開舒適圈」依 Lee 本輪指定需聽核；原版漏標，保留原文，未代改。'
    if 'seg-0065' in by_id:
        by_id['seg-0065']['reviewNote'] = '「腳掌在我們身上」依 Lee 本輪指定需聽核；保留原文，未代改。'
    if 'seg-0179' in {c['id'] for c in changes} and 'seg-0179-2' in by_id:
        # 後半句原註記僅指向前半句已校正的錯字，不留過期的疑詞引用。
        by_id['seg-0179-2']['reviewNeeded'] = False
        by_id['seg-0179-2'].pop('reviewNote', None)
    return changes, missing


def apply_build_overlay():
    session = json.loads(SESSION.read_text())
    rows = [s for p in session['paragraphs'] for s in p['sentences']]
    before = json.loads(json.dumps(rows))
    changes, missing = apply_corrections(rows)
    if missing:
        raise ValueError(f'指定原文未命中，停止同步：{missing}')
    removed = [s['id'] for s, old in zip(rows, before) if old['reviewNeeded'] and not s['reviewNeeded']]
    for s, old in zip(rows, before):
        assert {k:v for k,v in s.items() if k not in ('text','reviewNeeded','reviewNote')} == {k:v for k,v in old.items() if k not in ('text','reviewNeeded','reviewNote')}
        if s['id'] in PROTECTED:
            assert s['text'] == old['text']
            assert s['reviewNeeded'] or s['id'] == 'seg-0116'
    report = json.loads((BUILD / 'build_report.json').read_text())
    ledger = json.loads((BUILD / 'correction_ledger.json').read_text())
    recon = report['reconciliation']
    nz = lambda t: re.sub(r'[\s，。？！、：；…（）「」『』〈〉《》—－·,?!.;:()\[\]\u3000]', '', t)
    parent = lambda sid: re.sub(r'-2$', '', sid)
    for e in ledger:
        edits = [c for c in changes if parent(c['id']) == e['id']]
        if not edits:
            continue
        e['preProofreadFinalText'] = e['finalText']
        e['preProofreadFinalNorm'] = e['finalNorm']
        e['authorizedProofread'] = [{k:v for k,v in c.items() if k not in ('before','after')} for c in edits]
        e['finalText'] = ''.join(s['text'] for s in rows if parent(s['id']) == e['id'])
        e['finalNorm'] = nz(e['finalText'])  # baseNorm is intentionally unchanged.
        e['rules'].extend(dict(**{'from':c['old'], 'to':c['new']}, basis=BASIS) for c in edits)
    for c in changes:
        key = c['old'] + '→' + c['new']
        recon['ruleOccurrences'][key] = recon['ruleOccurrences'].get(key, 0) + c['occurrences']
        recon['ruleSentences'].setdefault(key, []).append(c['id'])
        report['rules'][key] = report['rules'].get(key, 0) + c['occurrences']
    recon['ruleSentences'] = {k:sorted(set(v)) for k,v in recon['ruleSentences'].items()}
    recon['ruleSentenceHits'] = sum(map(len, recon['ruleSentences'].values()))
    recon['substantiveRows'] = sum(nz(e['baseNorm']) != nz(e['finalNorm']) for e in ledger)
    recon['authorizedProofreadSubstantiveRows'] = sum(bool(e.get('authorizedProofread')) and nz(e['baseNorm']) != nz(e['finalNorm']) for e in ledger)
    # Reconcile actual sentence flags against historical 271-sentence build baseline.
    baseline = json.loads((REPO / '.git-baseline-session07.json').read_text())
    base_flags = {s['id'] for p in baseline['paragraphs'] for s in p['sentences'] if s['reviewNeeded']}
    flagged = [s for s in rows if s['reviewNeeded']]
    kept = sorted(i for i in base_flags if any(parent(s['id']) == i for s in flagged))
    resolved = sorted(base_flags - set(kept))
    extra = sum(1 for s in flagged if parent(s['id']) in base_flags) - len(kept)
    newly = [s for s in flagged if parent(s['id']) not in base_flags]
    recon.update(resolved=len(resolved), keptFlaggedBase=len(kept), splitFlaggedExtraSentences=extra,
                 splitKeptIds=sorted({parent(s['id']) for s in flagged if s['id'].endswith('-2') and parent(s['id']) in base_flags}),
                 newlyFlaggedThisRound=sorted({parent(s['id']) for s in newly}), newlyFlaggedThisRoundSentences=len(newly),
                 newlyFlaggedReasons={parent(s['id']):s['reviewNote'] for s in newly},
                 groupHitIds=[i for i in recon['groupHitIds'] if any(parent(s['id']) == i for s in flagged)],
                 groupKeywords=['那個底','你憂不憂','至高點'])
    recon['closureCheck'] = dict(baselineFlagged=len(base_flags), resolved=len(resolved), keptFlaggedBase=len(kept),
        splitFlaggedExtraSentences=extra, newlyFlaggedThisRoundSentences=len(newly), total=len(kept)+extra+len(newly),
        flaggedSentences=len(flagged), closed=len(kept)+extra+len(newly)==len(flagged))
    report['resolved'] = [[i,'規則／音窗／Lee 指定校字（非人工聽核）'] for i in resolved]
    report['kept'] = [[i,'其他疑義保留'] for i in kept]
    report['stats']['reviewNeeded'] = len(flagged)
    report['stats']['maxLen'] = max(len(s['text']) for s in rows)
    proof = dict(authorization=BASIS, changes=changes, missing=missing,
                 beforeReviewNeeded=sum(s['reviewNeeded'] for s in before), reviewNeeded=len(flagged), removedReviewIds=removed,
                 addedReviewIds=['seg-0116'], addedReviewReason='指定七處需聽核中，原版 seg-0116 漏標；本輪只補標，不改正文',
                 protectedIds=sorted(PROTECTED), ruleCount=len(RULES), occurrences=sum(c['occurrences'] for c in changes),
                 changedSentences=len({c['id'] for c in changes}))
    report['proofread20261216'] = proof
    # Update every overview evidence container without changing overview semantics.
    by_id = {s['id']:s for s in rows}
    def quotes(obj):
        if isinstance(obj, dict):
            if 'sentenceId' in obj and 'quote' in obj and obj['sentenceId'] in by_id:
                obj['quote'] = by_id[obj['sentenceId']]['text']
            for value in obj.values(): quotes(value)
        elif isinstance(obj, list):
            for value in obj: quotes(value)
    quotes(session['contentOverview'])
    src = [dict(id=s['id'],text=s['text'],heading=p.get('heading') or '') for p in session['paragraphs'] for s in p['sentences']]
    session['contentOverview']['sourceDigest'] = 'sha256:' + hashlib.sha256(json.dumps(src,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
    SESSION.write_text(json.dumps(session,ensure_ascii=False,separators=(',',':')))
    for name, data in [('build_report.json',report),('correction_ledger.json',ledger),('proofread_20261216.json',proof)]:
        (BUILD/name).write_text(json.dumps(data,ensure_ascii=False,indent=1)+'\n')
    print(json.dumps({k:v for k,v in proof.items() if k not in ('changes',)},ensure_ascii=False))
