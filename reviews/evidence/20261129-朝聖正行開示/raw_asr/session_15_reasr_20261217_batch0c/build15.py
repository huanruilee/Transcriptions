#!/usr/bin/env python3
"""Batch0b: preserve EVERY raw ASR segment; normalize only text, fresh run evidence."""
import argparse,hashlib,json,re,subprocess,time
from pathlib import Path
from datetime import datetime,timezone,timedelta
from postprocess15 import annotate

def digest(data): return hashlib.sha256(data).hexdigest()
def dump(path,obj):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2)+'\n')
def build(base,asr,rules,convert):
    segs=asr['segments']; converted=convert([s['text'] for s in segs]); sentences=[];hits=[]
    for i,(seg,trad) in enumerate(zip(segs,converted),1):
        text=trad.translate(str.maketrans(',;:?!','，；：？！')).strip()
        text=re.sub(r'(^|[，。！？、；：])(?:呃|嗯|欸|喔|哦)[，、]?',r'\1',text)
        text=re.sub(r'^([，、；：])+','',text)
        for j,r in enumerate(rules):
            if r['anchor'] in text and r['from'] in text:
                n=text.count(r['from']);text=text.replace(r['from'],r['to']);hits.append({'ruleIndex':j,'id':f'seg-{i:04d}','occurrences':n,'from':r['from'],'to':r['to'],'basis':r['basis']})
        # Draft punctuation is explicit; no invented words or deletion of raw text.
        if text and text[-1] not in '。？！…」』）': text+='？' if text.endswith(('嗎','呢')) else '。'
        sentences.append({'id':f'seg-{i:04d}','start':seg['start'],'end':seg['end'],'text':text or trad.strip() or '［待聽核］','rawText':seg['text'],'reviewNeeded':not bool(text),'rawAsrSegmentId':i,'speaker':'如性法師'})
    # Pause/topic transitions guide paragraph boundaries; char/sentence caps remain safety limits.
    groups=[];cur=[];chars=0
    for i,s in enumerate(sentences):
        n=len(s['text']); gap=s['start']-cur[-1]['end'] if cur else 0
        topic=bool(re.match(r'^(接下來|另外|最後|所以我們|再來|回到|剛才|那麼接著)',s['text']))
        if cur and (chars+n>350 or len(cur)>=35 or (chars>=150 and (gap>=1.2 or topic))):
            groups.append(cur);cur=[];chars=0
        cur.append(s);chars+=n
    if cur:groups.append(cur)
    base['paragraphs']=[{'id':f'p-{i:03d}','start':g[0]['start'],'end':g[-1]['end'],'sentences':g} for i,g in enumerate(groups,1)]
    for key in ('contentOverview','sentences','sentencesFromSegments','headings','outline'):base.pop(key,None)
    gaps,flagged,loops=annotate(sentences,segs,asr['duration'])
    return base,{'sentences':len(sentences),'paragraphs':len(groups),'reviewNeeded':len(flagged),'ruleHits':sum(h['occurrences'] for h in hits),'rules':hits,'gaps':gaps,'gapCount':len(gaps),'gapSeconds':round(sum(g['seconds'] for g in gaps),3),'maxGapSeconds':max((g['seconds'] for g in gaps),default=0),'loopSuspects':loops,'reviewList':flagged,'timelineOverlaps':[{'previous':sentences[i-1]['id'],'current':sentences[i]['id'],'seconds':round(sentences[i-1]['end']-sentences[i]['start'],3)} for i in range(1,len(sentences)) if sentences[i]['start']<sentences[i-1]['end']],'bodyHanChars':sum(len(re.findall(r'[\u3400-\u9fff]',s['text'])) for s in sentences),'bodyChars':sum(len(s['text']) for s in sentences),'charsPerSecond':sum(len(s['text']) for s in sentences)/asr['duration'],'openingSegments':[s['id'] for s in sentences if s['start']<28],'tailSegments':[s['id'] for s in sentences if s['end']>3256]}

def main():
    t=time.monotonic(); ap=argparse.ArgumentParser()
    for flag in ('repo','course','asr','rules','audio','run-id','base'):ap.add_argument('--'+flag,required=True)
    ap.add_argument('--opencc-py',default='/home/henry/projects/transcription-web/venv/bin/python');a=ap.parse_args()
    repo=Path(a.repo); rel=f'courses/{a.course}/sessions/session_15.json'
    rawbase=subprocess.check_output(['git','show',f'{a.base}:{rel}'],cwd=repo);base=json.loads(rawbase)
    source=subprocess.check_output(['git','rev-parse',a.base],cwd=repo,text=True).strip()
    asr=json.loads(Path(a.asr).read_text());rules=json.loads(Path(a.rules).read_text())['rules']
    ev=repo/'reviews/evidence'/a.course/'raw_asr'/a.run_id
    if ev.exists():raise RuntimeError('refuse to overwrite run evidence')
    ev.mkdir(parents=True)
    previous={'sourceCommit':source,'ssotPath':rel,'rawTextConcat':''.join(s['rawText'] for p in base['paragraphs'] for s in p['sentences'])}
    dump(ev/'previous_raw_track.json',previous)
    asr['rawTextConcat']=''.join(s['text'] for s in asr['segments']);dump(ev/'replacement_raw_track.json',asr)
    def convert(texts):
        result=subprocess.run([a.opencc_py,'-c',"import json,sys,opencc; c=opencc.OpenCC('s2twp'); json.dump([c.convert(x) for x in json.load(sys.stdin)],sys.stdout,ensure_ascii=False)"],input=json.dumps(texts),text=True,capture_output=True,check=True)
        return json.loads(result.stdout)
    base,stats=build(base,asr,rules,convert);meta=base['_meta'];now=datetime.now(timezone(timedelta(hours=8)))
    # Remove stale claims and old-ID derived data, retaining original immutable evidence separately.
    for k in ('cleanedAsrEvidence','cleaningReport','removedSegments','sentenceBoundaryRebuild','speakerMarking','ruleSweep','correctionsPending','hallucinationSuspects','qualityFlags','outlineRef'):
        meta.pop(k,None)
    audio=Path(a.audio);audiohash=digest(audio.read_bytes());assert audiohash==meta['audioSource']['sha256']
    meta.update({'engine':asr['engine'],'pipeline_stage':'batch0-machine-draft','pipeline':'local full large-v3 re-ASR → deterministic draft; no LLM proofreading','engineDetail':{'asr':asr['engine'],'params':asr['params'],'opencc':'s2twp','llm_proofread':False,'alignment':'none; same-name Markdown not used'},'llm_proofread':False,'headingAnchored':False,'headingsStatus':'pending-reanchor','contentOverviewStatus':'pending-regeneration-after-text-finalized','textNormalization':'rawText = exact original ASR segment text including whitespace; text only: OpenCC s2twp, scoped rules, filler cleanup and draft punctuation. Paragraphs use pauses/topic transitions with 350-character cap; editorial review pending.','reviewNeededCount':stats['reviewNeeded'],'reviewNeededRatio':stats['reviewNeeded']/stats['sentences'],'untranscribedGaps':stats['gaps'],'untranscribedGapCount':stats['gapCount'],'untranscribedGapSeconds':stats['gapSeconds'],'ruleSweep':{'path':str(ev.relative_to(repo)/'build_metrics.json'),'hits':stats['ruleHits']}})
    oldpath=ev/'previous_raw_track.json';newpath=ev/'replacement_raw_track.json';params=asr['params']
    meta['rawTrackReplacement']={'previous':{'sourceCommit':source,'ssotPath':rel,'rawTextConcatSha256':digest(previous['rawTextConcat'].encode()),'evidencePath':str(oldpath.relative_to(repo)),'evidenceSha256':digest(oldpath.read_bytes())},'replacement':{'engine':'faster-whisper','model':'large-v3','computeType':'float16','beam':params['beam_size'],'vad':{'minSilenceMs':params['vad_min_silence_ms'],'padMs':params['vad_speech_pad_ms']},'promptDigest':digest(params['initial_prompt'].encode()),'generatedAt':now.isoformat(),'audioSha256':audiohash,'evidencePath':str(newpath.relative_to(repo)),'evidenceSha256':digest(newpath.read_bytes()),'rawTextConcatSha256':digest(asr['rawTextConcat'].encode()),'reason':'舊軌117處≥3秒未轉寫空隙合計817.6秒；全講重新辨識試點機器草稿','scope':'full-lecture-re-asr','humanProofread':False}}
    meta['rawAsrEvidence']={'path':str(newpath.relative_to(repo)),'sha256':digest(newpath.read_bytes()),'producer':'GX10 local whisper-gpu-service / run-isolated asr15.py'}
    n,p,r=stats['sentences'],stats['paragraphs'],stats['reviewNeeded']
    base['qualityReview']={'humanProofread':False,'humanListened':None,'readerNotice':f'本講因舊版存在117處≥3秒未轉寫空隙、合計817.6秒，以本機 faster-whisper 完整 large-v3 全講重新辨識。此為批0機器草稿，未經人工逐句聽核，亦尚未完成逐句校訂；新軌共{n}句、{p}段，本版{r}／{n}句待聽核；舊原始軌已另存證據。科判待重錨、導讀待正文完成後重生。新軌≥3秒未轉寫空隙{stats["gapCount"]}處、合計{stats["gapSeconds"]}秒，全部時間窗見_meta.untranscribedGaps；聲音性質未人工確認。同名Markdown僅核實檔名及metadata，未作正文來源；官方性質待裁決。自然段依停頓／主題轉折初分，仍待編校。請以音檔為準。'}
    base['lastUpdated']=now.strftime('%Y-%m-%d %H:%M');base['publicationState']='candidate-review-required';base['transcriptStatus']='candidate-review-required'
    stats['buildWallSeconds']=time.monotonic()-t;dump(ev/'build_metrics.json',stats)
    dump(ev/'rules_applied_source.json',{'sourceFile':a.rules,'sha256':digest(Path(a.rules).read_bytes()),'rules':rules})
    for name in ('build15.py','postprocess15.py','asr15.py','asr15_prompt.txt'):
        (ev/name).write_bytes((Path(__file__).parent/name).read_bytes())
    dump(repo/rel,base)
    print(json.dumps({k:v for k,v in stats.items() if k not in ('rules','gaps','reviewList')},ensure_ascii=False,indent=2))
if __name__=='__main__':main()
