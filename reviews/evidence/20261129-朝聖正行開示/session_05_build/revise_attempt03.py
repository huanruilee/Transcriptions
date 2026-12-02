#!/usr/bin/env python3
"""Source-conservative punctuation repair + reproducible risk inventory. No ASR."""
import copy, difflib, hashlib, importlib.util, json, re, sys
from pathlib import Path
B=Path(__file__).resolve().parent
R=B.parents[3]
S=R/'courses/20261129-朝聖正行開示/sessions/session_05.json'
P=re.compile(r'[\W_\s，。？！、：；…（）「」『』〈〉《》—·]',re.UNICODE)
NEG=re.compile(r'(沒有|不是|不會|不能|不一定|不|無|未|別|莫)$')
TERMS=['沒有新的東西','貪的對境','瞋的對境','買一送一','有時候','新的挑戰','大乘種姓','種姓','朋友','四聖諦','緣起性空','牧牛女','牧羊女','一個人','根本不會']
def load(p):return json.loads(p.read_text())
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=1)+'\n')
def bare(t):return ''.join(c for c in t if not P.fullmatch(c))
def positions(t):return [i for i,c in enumerate(t) if not P.fullmatch(c)]
def gaps(t):
    pos=positions(t)
    return [(pos[k-1]+1 if k else 0,pos[k] if k<len(pos) else len(t)) for k in range(len(pos)+1)]
def mapped_gaps(raw,text):
    a,b=bare(raw),bare(text); m={}
    for i,j,n in difflib.SequenceMatcher(None,a,b,autojunk=False).get_matching_blocks():
        m.update({i+k:j+k for k in range(n)})
    rg,tg=gaps(raw),gaps(text)
    out={}
    for k in range(len(a)+1):
        if k==0: j=0 if m.get(0)==0 else None
        elif k==len(a): j=len(b) if m.get(k-1)==len(b)-1 else None
        else:j=m[k] if k in m and m.get(k-1)==m[k]-1 else None
        if j is not None:out[j]={'rawOffset':k,'rawGap':raw[slice(*rg[k])],'textGap':text[slice(*tg[j])]}
    return out

def question_repair(raw,text):
    changes=[]; tg=gaps(text)
    for k,v in mapped_gaps(raw,text).items():
        # Absence of source punctuation is not evidence of declarative force.
        if v['rawGap'] and ('？' in v['rawGap'] or '?' in v['rawGap']) != ('？' in v['textGap'] or '?' in v['textGap']):
            a,b=tg[k];changes.append((a,b,v['rawGap']))
    for a,b,v in sorted(changes,reverse=True):text=text[:a]+v+text[b:]
    return text

def lexicon():
    terms=set(TERMS)
    for rule in load(B/'rules.json')['rules']:
        for key in ['from','to']:
            t=rule.get(key,'')
            if re.fullmatch('[\u3400-\u9fff]{2,12}',t):terms.add(t)
    return sorted(terms)

def scan(rows):
    terms=lexicon(); result=[]
    for n,x in enumerate(rows):
        raw,text=x['rawText'],x['text']; a,b=bare(raw),bare(text); mapped=mapped_gaps(raw,text); tg=gaps(text);hits=[]
        for k,(i,j) in enumerate(tg):
            gap=text[i:j]; source=mapped.get(k)
            if gap and ('？' in gap or '?' in gap or (source and ('？' in source['rawGap'] or '?' in source['rawGap']))):
                if not source or (('？' in gap or '?' in gap)!=('？' in source['rawGap'] or '?' in source['rawGap'])):
                    hits.append({'kind':'question-force','offset':k,'gap':gap,'source':source})
            if 0<k<len(b) and (gap or (source and source['rawGap'])) and (source is None or gap!=source['rawGap']):
                kinds=[]
                if NEG.search(b[max(0,k-5):k]):kinds.append('negation-adjacent')
                if any(b[max(0,k-len(t)+1):min(len(b),k+len(t)-1)].find(t)>=0 and any(b[u:u+len(t)]==t for u in range(max(0,k-len(t)+1),k)) for t in terms):kinds.append('lexicon-internal')
                if source and ('。' in gap or '。' in source['rawGap']) and (b[k-1] in '我你他她它' or b[k] in '我你他她它'):kinds.append('pronoun-clause-boundary')
                for kind in kinds:hits.append({'kind':kind,'offset':k,'context':b[max(0,k-10):k]+'|'+b[k:k+10],'gap':gap,'source':source})
        boundary=[]
        if n+1<len(rows):
            y=rows[n+1];c=bare(y['text'])
            for term in terms:
                for cut in range(1,len(term)):
                    if b.endswith(term[:cut]) and c.startswith(term[cut:]):boundary.append({'kind':'cross-row-term','term':term,'rightId':y['id'],'sourceLeft':raw[-35:],'sourceRight':y['rawText'][:35]})
        result.append({'id':x['id'],'rawAsrSegmentIds':x.get('rawAsrSegmentIds',[x.get('rawAsrSegmentId')]),'start':x['start'],'end':x['end'],'hits':hits+boundary,'nextId':rows[n+1]['id'] if n+1<len(rows) else None})
    return result

def transform(s):
    s=copy.deepcopy(s);rows=[x for p in s['paragraphs'] for x in p['sentences']];index={x['id']:x for x in rows}
    for x in rows:x['text']=question_repair(x['rawText'],x['text'])
    index['seg-0401-4']['text']=index['seg-0401-4']['rawText']
    index['seg-0476']['text']=index['seg-0476']['text'].replace('緣起、性空','緣起性空')
    x=index['seg-0661'];x['text']=x['text'].replace('如果都沒有，新的東西跑出來','如果都沒有新的東西跑出來')
    # Exact, already-existing lexical corrections, not a new source reading.
    # Verify the entire lexical sequence, then retain ALL original clause marks.
    x=index['seg-0866'];text=x['rawText']
    for a,b in [('大聖種信','大乘種姓'),('種信','種姓'),('長法','常法'),('小聖行者','小乘行者'),('大聖道','大乘道')]:text=text.replace(a,b)
    assert bare(text)==bare(x['text']), 'seg-0866 must not gain or lose lexical characters'
    x['text']=text
    index['seg-1149-2']['text']=index['seg-1149-2']['rawText']
    inventory=scan(rows)
    for item in inventory:
        if not item['hits']:continue
        x=index[item['id']]; kinds='、'.join(sorted(set(h['kind'] for h in item['hits'])))
        note='U03-'+x['id']+'：來源標點對照掃描仍有 '+kinds+' 疑義；未判定為錯誤、未自動推定正讀。保留來源證據與原字，實際語氣／詞界／輪次須回原音確認。'
        x['reviewNote']=(x.get('reviewNote','')+' '+note).strip();x['uncertainty']=x['reviewNote'];x['reviewNeeded']=True
    s['qualityReview']['typoCorrections']['method']=s['qualityReview']['typoCorrections']['method'].replace('未取得直接音窗者依語境／法義推定並標待核。','未取得直接音窗的既有校訂包含語境／法義推定，並非每項均逐一標待核（如 seg-0089 又→有、seg-0722-2 交的物件→教的對象）。reviewNeeded 僅標已識別而未解的疑義；false 不代表已人工聽核或取得直接音窗。')
    pending=[{'id':x['id'],'start':x['start'],'end':x['end'],'note':x['reviewNote']} for x in rows if x.get('reviewNeeded')]
    cr=s['qualityReview']['consolidatedReview'];cr['receiptRevision']='attempt03';cr['reviewNeededCount']=len(pending)
    cr['changes']+=' attempt03 RCA有界修復：雙向問號來源對照、否定範圍及代詞／比較主語句界；全481句與480相鄰界掃描，疑義不自動正讀。'
    qr=s['qualityReview'];qr['readerNotice']=re.sub(r'\d+ 句標為待聽核',f'{len(pending)} 句標為待聽核',qr['readerNotice'])+' 本輪對照機器來源還原語氣與詞界；來源標點亦未人工聽核。新增掃描疑義未判為錯誤，未自動改寫；時間仍是粗段界，未移動跨句原字。'
    s['lastUpdated']='2026-12-02 15:42'
    s['_meta']['engineDetail']['punctuation']+='；去標點相同僅證明原字保全，不保證語意；attempt03另比對來源問號／否定／詞界並公開未決疑義。'
    spec=importlib.util.spec_from_file_location('fix',B/'fix_session_05.py')
    assert spec and spec.loader
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    old=s['contentOverview']['sourceDigest'];digest=m.compute_source_digest(s)
    def sync(o):
        if isinstance(o,dict):
            if 'sentenceId' in o and 'quote' in o:o['quote']=index[o['sentenceId']]['text']
            for v in o.values():sync(v)
        elif isinstance(o,list):
            for v in o:sync(v)
    sync(s['contentOverview']);s['contentOverview']['sourceDigest']=digest
    return s,inventory,pending,old,digest

def main():
    s=load(S)
    if s['qualityReview']['consolidatedReview'].get('receiptRevision') in ('attempt03', 'attempt04'):
        if '--refresh' not in sys.argv:print('attempt03 already applied; no writes');return
        s=load(B/'attempt03_before.json')
    rows=[x for p in s['paragraphs'] for x in p['sentences']]
    if '--scan' in sys.argv:
        inv=scan(rows);write(B/'attempt03_scan_before.json',inv);print(json.dumps({'rows':len(inv),'flaggedRows':sum(bool(x['hits']) for x in inv),'hits':sum(len(x['hits']) for x in inv)}));return
    before=copy.deepcopy(s);s,inv,pending,old,digest=transform(s)
    newrows=[x for p in s['paragraphs'] for x in p['sentences']];edits=[]
    for a,b in zip(rows,newrows):
        for key in ['id','rawText','start','end','rawAsrSegmentId','rawAsrSegmentIds']:assert a.get(key)==b.get(key),(a['id'],key)
        assert bare(a['text'])==bare(b['text']),a['id']
        keys=[k for k in sorted(set(a)|set(b)) if a.get(k)!=b.get(k)]
        if keys:edits.append({'id':a['id'],'kind':'receipt-attempt03','before':{k:a.get(k) for k in keys},'after':{k:b.get(k) for k in keys},'reason':'Source punctuation restoration or unadjudicated risk disclosure; no lexical/time/source writes'})
    # Baseline is the actual attempt02 working candidate, not a synthetic failing example.
    write(B/'attempt03_before.json',before)
    ledger=load(B/'body_edit_ledger.json');ledger['edits']=[x for x in ledger['edits'] if x.get('kind')!='receipt-attempt03'];ledger['edits'].extend(edits);ledger['receiptRevision']='attempt03'
    correction=load(B/'correction_ledger.json');correction['reviewNeededSentences']=pending;correction['bodyEdits']=ledger['edits']
    gen=load(B/'summary_generation.json');gen['sourceDigestHistory']=[x for x in gen.get('sourceDigestHistory',[]) if not x.get('reason','').startswith('attempt03 ')];gen['sourceDigestHistory'].append({'before':old,'after':digest,'reason':'attempt03 punctuation/source quote rebind, no new AI generation'});gen['currentSourceDigest']=digest
    matrix=[]; offset=0
    clean=load(R/s['_meta']['cleanedAsrEvidence']['path'])['segments'];spans=[];cursor=0
    for n,c in enumerate(clean):
        spans.append({'segmentId':n+1,'startOffset':cursor,'endOffset':cursor+len(c['text']),'start':c['start'],'end':c['end']});cursor+=len(c['text'])
    for n,(a,b) in enumerate(zip(rows,newrows)):
        end=offset+len(a['rawText'])
        if a['text']!=b['text']:
            matrix.append({'id':a['id'],'raw':a['rawText'],'before':a['text'],'after':b['text'],'rawAsrSegmentIds':a.get('rawAsrSegmentIds',[a.get('rawAsrSegmentId')]),'start':a['start'],'end':a['end'],'rawConcatRange':[offset,end],'sourceSegments':[c for c in spans if c['startOffset']<end and c['endOffset']>offset],'previousRaw':rows[n-1]['rawText'] if n else None,'nextRaw':rows[n+1]['rawText'] if n+1<len(rows) else None,'lexicalSequenceUnchanged':bare(a['text'])==bare(b['text'])})
        offset=end
    assert ''.join(x['rawText'] for x in rows)==''.join(x['text'] for x in clean)
    write(S,s);write(B/'body_edit_ledger.json',ledger);write(B/'correction_ledger.json',correction);write(B/'summary_generation.json',gen)
    write(B/'attempt03_scan.json',{'scope':'481 rows, all 480 adjacent boundaries; risk inventory, not automatic adjudication; source-gap mapping uses exact lexical spans only','lexicon':lexicon(),'sentenceCount':len(newrows),'boundaryCount':len(newrows)-1,'sentences':inv,'unresolvedIds':[x['id'] for x in inv if x['hits']],'sourceDigest':digest})
    write(B/'attempt03_source_matrix.json',{'sourceEvidence':s['_meta']['cleanedAsrEvidence'],'changes':matrix,'noCrossRowCharacterMoves':True,'rawAndTimesUnchanged':True})
    print(json.dumps({'textEdits':len(matrix),'unresolvedRows':sum(bool(x['hits']) for x in inv),'pending':len(pending),'digest':digest},ensure_ascii=False))
if __name__=='__main__':main()
