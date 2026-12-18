import json,pathlib,hashlib,subprocess
E=pathlib.Path('/home/henry/repair25-asr-evidence-20261218'); W=pathlib.Path('/home/henry/.gx10/projects/chaosheng-25-gapfill-20261218/wt'); L,R=2168.690,3000.007
# Inclusive ASR segment ranges, reviewed against transcript meaning/pauses; no spelling edits.
groups={1:[(23,25),(26,28),(29,33),(34,39),(40,43),(44,50),(51,54),(55,59)],2:[(1,4),(5,9),(10,13),(14,18),(19,24),(25,29),(30,33),(34,38),(39,43),(44,48),(49,54),(55,60),(61,65),(66,73),(74,78),(79,81)],3:[(0,2),(3,12),(13,17),(18,23),(24,27),(28,32),(33,38),(39,45),(46,48),(49,52),(53,58),(59,63),(64,70),(71,75),(76,80)],4:[(0,0),(1,1),(2,2),(3,4),(5,10),(11,17),(18,24),(25,30),(31,37),(38,43),(44,49),(50,56),(57,64),(65,67),(68,72)],5:[(0,2),(3,5),(6,9),(10,13),(14,16),(17,21),(22,26),(27,30),(31,34),(35,37),(38,40),(41,44),(45,48),(49,52),(53,54),(55,56),(57,57)],6:[(0,0),(1,1),(2,2),(3,4),(5,8),(9,10),(11,13),(14,15),(16,19),(20,22)]}
draft=[];mapping=[];excluded=[];kept=[]
for i,gs in groups.items():
 name=f'chunk{i:02}';d=json.loads((E/(name+'.verbose_json')).read_text());ss=d['segments'];offset=2100+(i-1)*160;used=set()
 for a,b in gs:
  selected=ss[a:b+1];used.update(range(a,b+1));start=round(offset+selected[0]['start'],3);end=round(offset+selected[-1]['end'],3)
  draft.append(dict(start=max(L,start),end=min(R,end),rawText=''.join(s['text'] for s in selected),srcChunks=[name]))
  mapping.append(dict(sentenceIndex=len(draft)-1,chunk=name,segmentIds=list(range(a,b+1)),originalStart=start,originalEnd=end))
  for s in selected:kept.append(dict(chunk=name,id=s['id'],start=max(L,round(offset+s['start'],3)),end=min(R,round(offset+s['end'],3)),text=s['text']))
 for s in ss:
  if s['id'] in used:continue
  start=round(offset+s['start'],3);end=round(offset+s['end'],3)
  if end<=L:reason='窗前；含 seg-0658 已有文字及主持交棒，排除'
  elif start>=R:reason='窗後；seg-0840 及後續既有內容，排除'
  elif i==6 and s['id']==23:reason='跨末錨點；「就是社长都会研讨很多内容」對應 seg-0840「車上都會研討很多內容」（社长/車上誤辨），整段去重，未保留前置就是'
  else:reason={1:'chunk01 尾端與 chunk02 起始同一子句之替代辨識；保留 chunk02 seg1',2:'chunk02 尾端「那你還帶我們來…」與 chunk03 seg0 同一話語；保留 chunk03 seg0',3:'chunk03 尾端乞丐敘述與 chunk04 seg0 同一話語；保留 chunk04 seg0',4:'chunk04 尾端反轉兩者／到時候與 chunk05 seg0–1 同一話語；保留 chunk05 seg0–1'}.get(i,'overlap')
  excluded.append(dict(chunk=name,id=s['id'],start=start,end=end,text=s['text'],reason=reason))
assert all(L<=x['start']<x['end']<=R for x in draft)
assert all(a['end']<=b['start'] for a,b in zip(draft,draft[1:]))
for x,m in zip(draft,mapping):
 ss=json.loads((E/(m['chunk']+'.verbose_json')).read_text())['segments'];assert x['rawText']==''.join(ss[j]['text'] for j in m['segmentIds'])
def gaps(spans):
 out=[];cursor=L
 for s in spans:
  if s['start']>cursor+0.001:out.append(dict(start=round(cursor,3),end=s['start'],duration=round(s['start']-cursor,3)))
  cursor=max(cursor,s['end'])
 if cursor<R-0.001:out.append(dict(start=round(cursor,3),end=R,duration=round(R-cursor,3)))
 return out
out=pathlib.Path('/home/henry/repair25-draft-sentences-20261218.json');out.write_text(json.dumps(draft,ensure_ascii=False,indent=2)+'\n')
for name,data in [('sentence-source-map.json',mapping),('excluded-segments.json',excluded),('coverage.json',dict(draftGaps=gaps(draft),sourceSegmentGaps=gaps(kept),firstStart=draft[0]['start'],lastEnd=draft[-1]['end'],count=len(draft))),('quality-review.json',dict(humanListened=False,spellingCorrected=False,notes=['ASR 多處明顯誤辨，原樣保留；本批草稿不代表忠實度已核定。','165 秒 chunk 未檢出 >=5 同文段或單字迴圈，故未觸發60秒重轉。','語意合句僅依可辨識語境與ASR停頓；誤辨密集處需小法下一批核對。'],longSparseSegments=[s for s in kept if s['end']-s['start']>10]))]:
 (E/name).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(dict(count=len(draft),first=draft[0],last=draft[-1],draftGaps=gaps(draft),excluded=len(excluded)),ensure_ascii=False,indent=2))
