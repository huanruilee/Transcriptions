#!/usr/bin/env python3
"""Batch0b deterministic draft metrics. Never rewrite rawText or erase prior flags."""
import re
from collections import Counter

def bare(text):
    return re.sub(r'[\W_]', '', text)

def detect_gaps(segments, duration):
    gaps=[]; end=0.0
    for s in segments:
        if s['start']-end>=3:
            gaps.append({'start':round(end,3),'end':s['start'],'seconds':round(s['start']-end,3)})
        end=max(end,s['end'])
    if duration-end>=3:
        gaps.append({'start':end,'end':duration,'seconds':round(duration-end,3)})
    return gaps

def annotate(sentences, segments, duration):
    gaps=detect_gaps(segments,duration)
    counts=Counter(bare(s['rawText']) for s in sentences)
    flagged=[]; loops=[]; overlap=set()
    for i in range(1,len(segments)):
        if segments[i]['start'] < segments[i-1]['end']:
            overlap.update((i-1,i))
    for i,(s,seg) in enumerate(zip(sentences,segments)):
        reasons=['相鄰ASR時間重疊，保留原段待核'] if i in overlap else []; span=s['end']-s['start']; key=bare(s['rawText'])
        if s['start']<0 or s['end']>duration: reasons.append('時間超出音檔界線，原時間未改，待核')
        if seg.get('avg_logprob',0)<-.9: reasons.append('ASR低信度')
        if seg.get('no_speech_prob',0)>.5: reasons.append('非語音機率偏高')
        if seg.get('compression_ratio',0)>2.2: reasons.append('壓縮比偏高／迴圈嫌疑')
        if span>20 and len(key)/max(span,.001)<1: reasons.append('低字速／漏辨嫌疑')
        if len(key)>=6 and counts[key]>=3: reasons.append('全講同句出現≥3次／待辨講者反覆或ASR迴圈')
        if re.search(r'(.{3,}?)\1\1',key): reasons.append('句內三次重複／迴圈嫌疑')
        if any(abs(s['start']-g['end'])<.02 or abs(s['end']-g['start'])<.02 for g in gaps): reasons.append('≥3秒空隙相鄰句')
        if s['start']<28 or s['end']>3256: reasons.append('開場／尾段重點聽核')
        if not s['text'].strip(): reasons.append('純發語或空正文待裁決')
        if reasons:
            s['reviewNeeded']=True
            s['reviewNote']='；'.join(filter(None,[s.get('reviewNote'),*reasons]))+'；機器草稿，未聽核。'
        else: s.setdefault('reviewNeeded',False)
        if s['reviewNeeded']: flagged.append({'id':s['id'],'start':s['start'],'end':s['end'],'reasons':s.get('reviewNote','')})
        if any('迴圈' in r for r in reasons): loops.append(s['id'])
    return gaps,flagged,loops
