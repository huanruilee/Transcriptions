import json,datetime
from pathlib import Path
r=Path.cwd();c=r/'courses/20261129-朝聖正行開示';s=json.loads((c/'sessions/session_25.json').read_text());now=s['lastUpdated']
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=(1 if p.name=='catalog.json' else 2))+'\n')
d=json.loads((c/'course.json').read_text()); marker='第二十五講（2026.12.11 法師指導與結行心得分享-1）';notice=marker+s['qualityReview']['readerNotice']
entry=dict(sessionId='25',displayOrder=20.5,title=s['title'],date='2026-12-11',dateBasis='音檔檔名日期',summary='出家初心、降低現世貪著、多人朝聖心得與學法實踐。待閱校，未人工聽核。',lastUpdated=now,jsonUrl='courses/20261129-朝聖正行開示/sessions/session_25.json',mediaType='audio/mp3',durationSec=s['durationSec'],status='candidate',publicationState='candidate-review-required',transcriptStatus='candidate-review-required')
d['sessions']=[x for x in d['sessions'] if x['sessionId']!='25'];d['sessions'].append(entry);d['totalSessions']=len(d['sessions']);assert d['totalSessions']==25
for obj,key in [(d,'description'),(d['qualityReview'],'readerNotice')]:obj[key]=obj[key].split(marker)[0].rstrip()+' '+notice
d['updatedAt']=now;d['lastCorrectionDate']=now[:10];write(c/'course.json',d)
p=r/'courses/catalog.json';cat=json.loads(p.read_text());e=next(x for x in cat['courses'] if x['id']==d['courseId']);e['totalSessions']=25;e['description']=e['description'].split(marker)[0].rstrip().replace('二十四講音檔','二十五講音檔')+' '+notice;write(p,cat)
p=r/'src/stores/course.ts';t=p.read_text();a=t.index("id: 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'");b=t.index('},',a);block=t[a:b].replace('sessionCount: 24','sessionCount: 25').replace('二十四講音檔','二十五講音檔');p.write_text(t[:a]+block+t[b:])
print('order',[(x['sessionId'],x.get('displayOrder')) for x in sorted(d['sessions'],key=lambda x:x.get('displayOrder',float(x['sessionId']))) if x['sessionId'] in ['20','25','21']])
