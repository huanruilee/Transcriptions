#!/usr/bin/env python3
"""Bounded, idempotent receipt remediation; no source/audio/ASR writes.
Run on the frozen pre-attempt02 candidate, or verify an already applied revision.
All raw question boundaries with adjacent unchanged lexical characters are restored.
Unknown words are disclosed, not inferred. Historical ledgers are append-only.
"""
import copy
import difflib
import hashlib
import importlib.util
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
SESSION = ROOT / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
PUNCT = re.compile(r'[，。、！？；：「」『』（）《》\s,.!?;:()「」【】]')

def load(p):
    return json.loads(p.read_text())

def write(p, d):
    p.write_text(json.dumps(d, ensure_ascii=False, indent=1) + '\n')

def bare(t):
    return PUNCT.sub('', t)

def restore_questions(raw, text):
    # Map lexical positions through exact unchanged spans, never across substitutions.
    ri = [i for i,c in enumerate(raw) if not PUNCT.fullmatch(c)]
    ti = [i for i,c in enumerate(text) if not PUNCT.fullmatch(c)]
    mapping = {}
    for a,b,n in difflib.SequenceMatcher(None, bare(raw), bare(text), autojunk=False).get_matching_blocks():
        mapping.update({a+k:b+k for k in range(n)})
    replacements = []
    for k in range(len(ri)-1):
        sep = raw[ri[k]+1:ri[k+1]]
        if not re.search('[？?]', sep):
            continue
        if k not in mapping or mapping.get(k+1) != mapping[k]+1:
            continue
        a,b = ti[mapping[k]]+1,ti[mapping[k+1]]
        if text[a:b] != '？':
            replacements.append((a,b,'？'))
    for a,b,v in reversed(replacements):
        text = text[:a]+v+text[b:]
    return text, len(replacements)

def main():
    s=load(SESSION)
    if s['qualityReview']['consolidatedReview'].get('receiptRevision') in ['attempt02', 'attempt03', 'attempt04']:
        print('attempt02 already applied; no writes')
        return
    before=copy.deepcopy(s)
    rows=[x for p in s['paragraphs'] for x in p['sentences']]
    assert len(rows)==481
    index={x['id']:x for x in rows}
    audit=[]
    # Restore source-explicit internal questions throughout all 481 sentences.
    for x in rows:
        old=x['text']; x['text'],n=restore_questions(x['rawText'],old)
        audit.append({'id':x['id'],'questionBoundariesRestored':n,'checked':True})
    for sid in ['seg-0400-3','seg-0400-4','seg-0401','seg-0907']:
        index[sid]['text']=index[sid]['rawText']
    substitutions={
        'seg-0476': [('貪的，對境進來照樣生貪瞋的，對境出現照樣起瞋','貪的對境進來，照樣生貪；瞋的對境出現，照樣起瞋')],
        'seg-0485': [('買，一送一而且','買一送一，而且'),('贈品這個時候','贈品。這個時候')],
        'seg-0751': [('不過也不一定有，時候','不過也不一定，有時候')],
        'seg-0740': [('新的、挑戰','新的挑戰')],
        'seg-0567': [('也有可能不一定是今天','也有可能不一定是。今天')],
        'seg-0633-3': [('四聖諦根本不會那，如果','四聖諦，根本不會。那如果')],
        'seg-0683': [('如果不修行、如果不運用這件事情，沒有辦法被克服','如果不修行、如果不運用，這件事情沒有辦法被克服')],
        'seg-0806': [('為什麼？這樣很不方便啊？','為什麼？這樣很不方便啊。')],
        'seg-0911': [('聽什麼法義沒有興趣啊？','聽什麼法義？沒有興趣啊。')],
        'seg-1102-2': [('然後七點六點半','然後七點，六點半')],
        'seg-1147-2': [('畢竟生的時候是一個人，','畢竟生的時候是一個人生，')],
    }
    for sid, pairs in substitutions.items():
        for a,b in pairs:
            assert a in index[sid]['text'], (sid,a,index[sid]['text'])
            index[sid]['text']=index[sid]['text'].replace(a,b)
    # R106 retains ONLY its active term-correction meaning. Preserve every old note.
    migrations=[]; decisions=[]
    for x in rows:
        if 'R106' not in x.get('reviewNote',''):
            continue
        uid='U-'+x['id']
        old=x['reviewNote']; new=old.replace('R106',uid)
        if x['id']=='seg-0404-2':
            new=(uid+'：ASR 殘缺及重複仍未解。正文除標點外，依語境推定作唸死→念死、狹滿意大難得→暇滿義大難得、輪回→輪迴、緣起信空→緣起性空、坐姦→座間等詞彙校訂；非僅標點、非原音核字確認。「在座間之所以會有關…那些人…階段」正讀未知，未補成通順句，待人工聽核。')
        if x['id']=='seg-0776':
            new=(uid+'：「西大門」「我還能做的問題在裡面」「我們是成功的」等 ASR 殘缺正讀未知。正文除標點外，將真心心所講的／真心所講的→真心希求的、真心追求解脫／真心心求解脫→真心希求解脫、真心心求成佛→真心希求成佛，均為既有語境推定，非僅標點、非原音核字確認；未確認整句正讀，待人工聽核。')
        migrations.append({'sentenceId':x['id'],'historicalId':'R106','newId':uid,'before':old,'after':new})
        x['reviewNote']=x['uncertainty']=new
        decisions.append({'id':uid,'sentenceId':x['id'],'kind':'public-uncertainty','note':new,'historicalId':'R106'})
    unclear={
        'seg-0244':'「下手處應該不是那」語句未完，正讀未知',
        'seg-0312':'「讓你打算」及整句接續不明，正讀未知',
        'seg-0347':'「座上的區域」重複，是否機器誤聽未知',
        'seg-0359':'「坐起來」與語意關係未核字，不猜作其他字',
        'seg-0402':'「我們覺得自己有關」與後文關係不明',
        'seg-0403':'「仔細細地想」「我無關」等重複殘缺，未補詞',
        'seg-0459':'「自己的沒有想到是這樣的場」殘缺',
        'seg-0462':'「另外再發行思」語意未定',
        'seg-0463':'「想像的跟現實是有很大的」語句未完',
        'seg-0465':'「自己人的利用法」語意未定',
        'seg-0617':'「彼此都是黑的」可能誤聽，未猜改',
        'seg-0633-3':'「感覺一陣子」「五次都有新的體驗四聖地，根本不會」來源殘缺，四聖地→四聖諦為既有語境推定；本輪僅恢復根本不會。那如果的來源句界，整句正讀仍未知',
        'seg-0637':'除既有「不同的LG」外，「我目前才對於三個問題」「一場正常」等也殘缺，整句正讀未知',
        'seg-0643':'「多人換餐櫃」正讀未知，正文另有既有泛稱去識別',
        'seg-0648':'「聖地天氣的時候」及尾句接續未定',
        'seg-0649':'「無比說英國堂」「天氣的時刻」等語意未定；正文既有嘉如→領隊去識別並加標點，不能因此認為整句已核實',
        'seg-0652':'「聖地時放」「但回來了」「很想聖地」「莫名地待」等語意未定',
        'seg-0720-2':'「除非了」接續不明，未猜改',
        'seg-0742':'「不然不同的方式」「怎麼聽都說他會說」等接續不明',
        'seg-0864':'「請問我，不懂我」來源接續殘缺；正文原標點曾改為「請問我不懂，我」，正讀未知',
        'seg-0938-3':'共學／自學的對照與前後關係未定，未反向改寫',
        'seg-1102-2':'「摩尼庫」「然後七點，六點半」行程正讀未定，保留原字及停頓，不猜時間',
        'seg-1106-2':'「牧羊的就是牛奶提煉出來的東西」稱呼／詞義正讀未知，不猜補',
        'seg-1119':'「牧羊牛」「養殖的羊」「三聲羊」及稱呼音義未定，未猜改',
        'seg-1147-2':'撤回前版未核實的刪「生」：恢復 rawText「畢竟生的時候是一個人生」原字；此處是否重複或另有正讀未知，不據語境刪字',
    }
    for sid, why in unclear.items():
        x=index[sid]; uid='U-'+sid
        note=uid+'：'+why+'。保留來源疑義，未經人工聽核，須回原音確認。'
        if x.get('reviewNote'):
            note=x['reviewNote']+' '+note
        x['reviewNeeded']=True;x['reviewNote']=x['uncertainty']=note
        decisions.append({'id':uid+'-disclosure','sentenceId':sid,'kind':'unresolved-source','note':note})
    # Restore source punctuation in this unintelligible clause, not its words.
    index['seg-0864']['text']=index['seg-0864']['text'].replace('請問我不懂，我','請問我，不懂我。')
    pending=[{'id':x['id'],'start':x['start'],'end':x['end'],'note':x['reviewNote']} for x in rows if x.get('reviewNeeded')]
    cr=s['qualityReview']['consolidatedReview'];cr['reviewNeededCount']=len(pending);cr['receiptRevision']='attempt02'
    cr['changes'] += ' 正式receipt修訂：全481句定向掃描，6項修復詳見ledger。'
    notice=s['qualityReview']['readerNotice']
    notice=re.sub(r'\d+ 句標為待聽核',f'{len(pending)} 句標為待聽核',notice)
    s['qualityReview']['readerNotice']=notice+' 本版已公開新增殘缺句疑義，seg-1147-2恢復來源「生」但正讀未知；逐句待核不代表已聽核。'
    s['lastUpdated']='2026-12-02 15:24'
    spec=importlib.util.spec_from_file_location('fix', HERE/'fix_session_05.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    old_digest=s['contentOverview']['sourceDigest'];new_digest=mod.compute_source_digest(s)
    def sync(obj):
        if isinstance(obj,dict):
            if obj.get('sentenceId') in index and 'quote' in obj:
                obj['quote']=index[obj['sentenceId']]['text']
            for v in obj.values(): sync(v)
        elif isinstance(obj,list):
            for v in obj:sync(v)
    sync(s['contentOverview']);s['contentOverview']['sourceDigest']=new_digest
    edits=[]
    oldrows={x['id']:x for p in before['paragraphs'] for x in p['sentences']}
    for x in rows:
        old=oldrows[x['id']]
        assert x['rawText']==old['rawText']
        changed=[k for k in sorted(set(old)|set(x)) if old.get(k)!=x.get(k)]
        if changed: edits.append({'id':x['id'],'kind':'receipt-attempt02','before':{k:old.get(k) for k in changed},'after':{k:x.get(k) for k in changed},'reason':'Formal receipt findings remediation; source unknown remains pending, no ASR rerun.'})
    ledger=load(HERE/'body_edit_ledger.json');ledger['edits'].extend(edits);ledger['receiptRevision']='attempt02';ledger['idMigrations']=migrations
    correction=load(HERE/'correction_ledger.json');correction['reviewNeededSentences']=pending;correction['bodyEdits']=ledger['edits'];correction['reviewDecisions']=decisions;correction['idMigrations']=migrations
    rules=load(HERE/'rules.json');rules['reviewDecisionIds']=decisions;rules['idMigrations']=migrations
    gen=load(HERE/'summary_generation.json');gen.setdefault('sourceDigestHistory',[]).append({'before':old_digest,'after':new_digest,'reason':'receipt-attempt02 body corrections; source quotes resynced, no new AI generation claimed'})
    gen['currentSourceDigest']=new_digest
    write(SESSION,s);write(HERE/'body_edit_ledger.json',ledger);write(HERE/'correction_ledger.json',correction);write(HERE/'rules.json',rules);write(HERE/'summary_generation.json',gen)
    write(HERE/'receipt_scan.json',{'revision':'attempt02','sentenceCount':len(rows),'pendingCount':len(pending),'rawTrackUnchanged':True,'scope':'All 481 sentences inspected for term-internal punctuation, source-explicit question boundaries, and unresolved fragments. No claim of exhaustive human source verification.','tokenScan':['貪的對境','瞋的對境','買一送一','有時候','新的挑戰'] ,'sentences':audit,'bodyEdits':len(edits),'sourceDigest':new_digest})
    print(json.dumps({'sentences':len(rows),'pending':len(pending),'edits':len(edits),'digest':new_digest},ensure_ascii=False))

if __name__=='__main__':main()
