#!/usr/bin/env python3
"""Initial source assembly, not the final publication. Apply the reviewed standard
one-pass ranges with apply_standard_25.py before the overview/publication steps.
Never call an external model or rerun ASR in this initial source assembly.
Raw original strings and removed segments remain in raw_asr.json; rawText is
exact concatenation (including Simplified characters), text is the reading track.
The same-talk independent whisper.cpp draft supplies punctuation hints only.
"""
import json,hashlib,re,datetime,difflib,os
from pathlib import Path
from opencc import OpenCC
HERE=Path(__file__).resolve().parent; REPO=HERE.parents[3]; COURSE=REPO/'courses/20261129-朝聖正行開示'
cc=OpenCC('s2twp')
def write(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=1)+'\n')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
d=json.loads((HERE/'raw_asr.json').read_text());segs=d['segments'];assert len(segs)==2429
mdpath=Path(os.environ.get('SESSION25_MD','/home/henry/work/chaosheng-disclosure/out/2026.12.11 印度朝聖法師開示（法師指導與結行心得分享-1）.md'))
md=mdpath.read_text(); md=md[md.index('\n首先'):]
# One pass local alignment: independent draft informs punctuation, never words.
def norm(t):return re.sub(r'[^\u4e00-\u9fffA-Za-z0-9]','',cc.convert(t))
rawchars=''.join(norm(s['text']) for s in segs);mdchars=norm(md)
mdpunct={};pos=0
for c in cc.convert(md):
 if norm(c):pos+=len(norm(c))
 elif c in '。？！?！!，,；;：:':mdpunct[pos]=c
mapping={}
for block in difflib.SequenceMatcher(None,rawchars,mdchars,autojunk=False).get_matching_blocks():
 for k in range(block.size):mapping[block.a+k+1]=block.b+k+1
hints={};pos=0
for s in segs:
 pos+=len(norm(s['text']));m=mapping.get(pos)
 if m in mdpunct:hints[s['id']]=mdpunct[m]
write(HERE/'punctuation_hints.json',dict(sourceSha256=sha(mdpath),method='SequenceMatcher only maps exact-character endpoints; punctuation only, never imports draft words.',hints=hints))
removed={310,2429,2311}|set(range(677,840))
decisions=[]
for ids,why in [([310],'點贊轉發 chunk 交界幻覺'),(list(range(677,826)),'第二次連續150段迴圈，保留 seg-0676 一次，後續149段移除'),(list(range(826,840)),'迪字迴圈及交界碎字，整段無可靠內容，移除、不猜補'),([2311],'chunk 交界重複迴圈，保留 seg-2310 一次'),([2429],'尾端幻覺，超出音檔實際結尾；seg-2428 謝謝大家已保留')]:
 decisions.append(dict(srcs=ids,reason=why,authority='使用者 2026-12-15 orchestrator 裁決及其他迴圈同原則',start=segs[ids[0]-1]['start'],end=segs[ids[-1]-1]['end'],humanListened=False))
write(HERE/'source_adjudication.json',decisions)
# Only established same-course / grounding terms; no speculative name restoration.
rules=[('沙咪','沙彌','同課沙彌'),('結醒','結行','本次題名與任務註冊'),('節行','結行','本次題名'),('涉類學','攝類學','grounding terminology 攝類學'),('色類學','攝類學','grounding terminology 攝類學'),('社類學','攝類學','grounding terminology 攝類學'),('設類學','攝類學','grounding terminology 攝類學'),('前後事','前後世','同課前後世名相；seg-0069/0980'),('贪酌','貪著','同課貪著現世安樂'),('貪酌','貪著','同課貪著現世安樂'),('緣起星空','緣起性空','grounding 緣起性空'),('緣起信空','緣起性空','grounding 緣起性空'),('緣起信公','緣起性空','grounding 緣起性空'),('緣起站','緣起讚','grounding R05 緣起讚'),('回向','迴向','同課出版正字'),('文思修','聞思修','grounding 聞思修'),('文思','聞思','grounding 聞思修'),('社心類學','攝心類學','同課攝心類學'),('四聖地','四聖諦','grounding R04 四聖諦'),('三大四','三大寺','同課三大寺'),('紅法','弘法','同課弘法'),('離苦的樂','離苦得樂','同課離苦得樂'),('畢托射納','毗婆舍那','同課毗婆舍那'),('祁樹幾孤獨園','祇樹給孤獨園','同課祇樹給孤獨園'),('祁樹幾孤獨園','祇樹給孤獨園','同課祇樹給孤獨園'),('菩提嘉業','菩提迦耶','同課菩提迦耶'),('菩提伽亞','菩提迦耶','同課菩提迦耶')]
# Narrow rules keyed to source IDs: never global replacement of ambiguous terms.
specific={5:('開始','開示','同講 whisper.cpp md「相關內容的開示」'),23:('人有道','人有到','同講 md 與到場語境'),24:('人有道','人有到','同講 md 與到場語境'),52:('我是開玩笑的','我是開玩笑的','肯否與 md 不同，不改字、待聽核'),68:('不信否','不信佛','同講 md「我不信佛」'),181:('汴京','辯經','同課辯經'),193:('便經廠','辯經場','同課辯經場'),209:('彈竹','貪著','同句 seg-0215/0219 貪著對照'),256:('疤瘋','八風','同課八風'),263:('巴瘋','八風','同課八風'),337:('涉類學','攝類學','grounding 攝類學'),339:('沙咪','沙彌','同課沙彌'),342:('量法比較','兩法比較','同課攝類學兩法比較'),329:('城市','程式','本段機器人改造語境'),349:('城市','程式','本段機器人改造語境'),424:('關帶','觀待','同課觀待'),434:('關帶','觀待','同課觀待'),1451:('老地仁波切','拉諦仁波切','同課拉諦仁波切；未人工聽核'),1468:('雙手核實','雙手合十','同課合十'),1497:('空證件','空正見','同課三主要道空正見'),1498:('空證件','空正見','同課三主要道空正見'),1522:('四地','四諦','grounding R04'),1577:('四地','四諦','grounding R04'),1585:('指揮票價','值回票價','seg-1587 這筆錢沒有白花，固定用語'),1586:('指揮票價','值回票價','同上'),1668:('過度','過渡','知道到運用語境'),2282:('福治','福智','同課福智'),2333:('有一點','還有一點','不採，未確證'),2343:('先中','先種','因果種因語境'),2365:('文法','聞法','同課聞法'),2369:('教界','教誡','同課教誡'),2403:('四聖地','四聖諦','grounding R04')}
# Privacy: replace uncertain lay names with neutral roles only on the reading track.
privacy=['小雨','小宇','小羽','王超宇','慧君','加如','佳如','義安','易安','議案','小光','司翼','寬樹']
specific.update({312:('正絕塔','正覺塔','同課正覺塔；本次前行教材地名'),339:('教的物件','教的對象','OpenCC詞彙轉換誤植，原辨識對象'),426:('物件','對象','OpenCC詞彙轉換誤植'),1646:('供學','共學','同課共學課名語境'),29:('加入','某位同學','隱私中性稱謂；同場人名原形留rawText'),33:('加入','某位同學','同上'),426:('關帶','觀待','同課觀待'),1445:('文法','聞法','同課聞法'),1580:('靜','境','grounding 境與心語境'),1612:('坐上修跟坐間修','座上修跟座間修','同課座上修／座間修')})
# sentence grouping is editorial, not timestamp interpolation; semantic endings
# below override exact punctuation hints in teacher passages and known transitions.
ends=set([3,7,10,14,20,24,29,30,32,35,37,41,44,48,51,52,55,57,60,65,69,75,80,85,89,92,95,98,104,107,111,115,119,121,123,126,129,131,134,136,139,143,147,149,150,153,155,159,164,169,180,186,191,194,197,200,202,206,210,214,217,220,223,226,230,245,248,249,254,258,259,265,270,272,276,278,282,286,292,294,298,299,303,309,315,320,323,326,333,335,336,340,344,346,355,360,362,365,368,369,374,378,381,386,388,391,392,397,400,403,406,411,418,422,425,432,436,438,442,447,450,451,452,459,668,675,676,1440,1441,1445,1447,1453,1455,1457,1459,1461,1463,1465,1467,1471,1473,1475,1476,1480,1482,1488,1489,1493,1494,1495,1499,1501,1507,1509,1513,1518,1521,1526,1528,1530,1533,1537,1542,1544,1547,1550,1553,1556,1561,1565,1570,1575,1583,1585,1587,1591,1594,1598,1600,1604,1607,1611,1614,1620,1622,1626,1629,1630,1634,1638,1642,1643,1647,1649,1651,1654,1656,1657,1662,1664,1666,1669,1672,1675,1682,1685,1689,1692,1694,1696,1699,1701,1702,1704,1706,1707,1718,1742,2201,2202,2206,2212,2217,2220,2223,2228,2230,2237,2240,2247,2250,2257,2264,2269,2273,2276,2278,2287,2290,2294,2297,2301,2304,2309,2310,2313,2315,2318,2320,2324,2325,2328,2332,2339,2341,2351,2353,2356,2358,2363,2370,2373,2376,2381,2384,2387,2391,2396,2397,2400,2406,2409,2417,2421,2423,2424,2428])
# Verse lines are kept individually; source variants unresolved.
ends.update(range(1722,1743));breaks={1,311,460,676,840,1441,1584,1588,1708,1719,1743,2202,2312,2382}
ends.update([1743,1746,1748,1753,1754,1757,1760,1764,1766,1767,1772,1775,1779,1780,1783,1785,1788,1792,1797,1802,1805,1809,1812,1815,1824,1828,1829,1832,1835,1839,1843,1845,1848,1853,1856,1859,1865,1868,1871,1875,1879,1883,1885,1889,1890,1897,1899,1902,1905,1910,1913,1917,1921,1925,1928,1932,1935,1940,1943,1947,1950,1953,1960,1965,1970,1974,1978,1983,1988,1993,1997,1999,2003,2011,2014,2017,2021,2024,2028,2029,2035,2036,2044,2047,2052,2054,2058,2062,2066,2072,2075,2079,2084,2091,2096,2102,2106,2108,2110,2115,2118,2124,2128,2132,2135,2140,2149,2152,2157,2159,2167,2169,2173,2178,2182,2185,2193,2194,2198,2201])
ends.discard(675);breaks.discard(676)
groups=[];group=[];chars=0
for seg in segs:
 i=seg['id']
 if i in removed:continue
 if (i in breaks or (group and seg['start']-group[-1]['end']>3)) and group:groups.append(group);group=[];chars=0
 group.append(seg);chars+=len(norm(seg['text']))
 teacher=i<460 or 1441<=i<=1707 or i>=2202
 endpoint=i in ends or (not teacher and hints.get(i,'x') in '。？！?!' and chars>=12) or (not teacher and chars>=70 and hints.get(i,'x') in '，,；;')
 if endpoint:groups.append(group);group=[];chars=0
if group:groups.append(group)
# Independent full-read review: merge incomplete adjacent clauses before punctuation.
merged=[];i=0
while i<len(groups):
 g=groups[i]
 if g[0]['id'] in {603,1336,2076,2119} and i+1<len(groups):
  g=g+groups[i+1];i+=1
 merged.append(g);i+=1
groups=merged
# Local punctuation/cleanup ledger contains every actual reading-track change.
ss=[];ledger=[];pending=[]
for g in groups:
 ids=[x['id'] for x in g];raw=''.join(x['text'] for x in g);parts=[];changes=[]
 for x in g:
  i=x['id'];t=cc.convert(x['text'])
  if i==2110:t='我都會打預防針';changes.append('移除包字迴圈，保留可切分前半；0.14秒段界不可信，待聽核')
  for a,b,why in rules+([specific[i]] if i in specific and specific[i][0]!=specific[i][1] and i!=2333 else []):
   if a in t:
    changes.append(why);ledger.append(dict(sourceId=i,before=a,after=b,basis=why));t=t.replace(a,b)
  if i==426 and '物件' in t:
   ledger.append(dict(sourceId=i,before='物件',after='對象',basis='原始ASR对象，還原OpenCC詞彙誤轉'));t=t.replace('物件','對象');changes.append('還原繁化詞彙')
  for name in privacy:
   if name in t:ledger.append(dict(sourceId=i,before=name,after='某位同學' if name not in ['寬樹'] else '某位法師',basis='真名不公開／不猜還原姓名，原形保留rawText'));t=t.replace(name,'某位同學' if name!='寬樹' else '某位法師');changes.append('姓名中性化')
  t=t.translate(str.maketrans({',':'，','?':'？','!':'！',':':'：',';':'；','“':'「','”':'」','‘':'『','’':'』'}))
  t=re.sub(r'[呃嗯喔哦欸啊齁]', '',t);t=re.sub(r'哈{2,}','',t)
  t=re.sub(r'^(就是|然後|好|那)[，\s]*$', '',t)
  t=re.sub(r'^(好，那|好，|那，|就是說，)','',t)
  t=re.sub(r'^(就是|然後|那就是|那其實|好那)(?=.{4})','',t)
  t=t.replace('就是就是','就是').replace('所以所以','所以').replace('對，對，對','對').replace('非常非常非常','非常').replace('很難很難很難','很難').replace('對於格魯派對於格魯派','對於格魯派')
  t=t.replace('隻有','只有').replace('隻是','只是').replace('那那','那').replace('我我','我').replace('然後然後','然後')
  if t:
   if parts:
    prev=parts[-1]
    if prev==t:continue
    # Adjacent identical partial words: retain once only on reading track.
    if prev.endswith(t) and len(t)<=4:continue
    if (hints.get(i-1,'x') in '，,；;：:' or (len(prev)>=9 and (len(t)>=8 or t.startswith(('我','他','她','各位','其實','這','那','有','沒有','不'))))) and not prev.endswith(('，','。','？','：')):parts[-1]+='，'
   parts.append(t)
 text=''.join(parts).strip('，。；： ')
 text=re.sub(r'([，。？！])\1+',r'\1',text)
 if not text or re.fullmatch(r'(好|對|是|那|哦)[，。？！ ]*',text):continue
 text=text.replace('某位同學師姐','師姐').replace('某位法師法師','某位法師').replace('就問了師姐','就問她')
 text=re.sub(r'([^，。？！]) {1,}([^，。？！])',r'\1，\2',text)
 text=re.sub(r'([\u4e00-\u9fff]{1,4})\1{3,}',r'\1',text)
 # Connectives are clause boundaries only after source fragments are grouped.
 for word in ['所以','但是','不過','畢竟','而不是','換句話說']:
  text=text.replace(word,'，'+word)
 text=text.lstrip('，').replace('，，','，').replace('我之，所以','我之所以').replace('才能夠才能夠','才能夠')
 for a,b in [('這是錯的不','這是錯的。不'),('我希望花我之所以','我之所以'),('像我們聽聽看','我們聽聽看'),('不是什麼苦不是什麼苦','不是什麼苦'),('用字潛詞','用字潛詞'),('好那','那'),('所以，所以','所以'),('哦原來','原來'),('自己的做性','自己的做性')]:text=text.replace(a,b)
 if not text.endswith(('。','？','！','」')):text+='？' if text.endswith(('嗎','呢','如何','對不對')) or text.startswith(('為什麼','難道')) else '。'
 if ids[0] in {31,33,150,1352,1456,1657,1890}:text=text.rstrip('。')+'？'
 teacher=ids[0]<460 or 1441<=ids[0]<=1707 or ids[0]>=2202
 reason=[]
 if not teacher:reason.append('多位分享者：未做聲紋分離，speaker留空；辨識用字及詩偈未逐句聽核，不猜補')
 if changes:reason.extend(sorted(set(changes)))
 if any(x['end']-x['start']>20 for x in g):reason.append('原始低密度長時間窗，內容完整度未核定')
 if set(ids)&{5,15,23,24,28,29,33,52,57,83,135,162,170,176,181,184,193,200,209,232,249,256,263,296,319,321,329,337,342,343,349,356,367,394,424,434,455,457,676,1451,1497,1498,1501,1514,1522,1577,1580,1584,1585,1586,1636,1660,1662,1681,1705,2110,2234,2235,2251,2272,2273,2274,2276,2282,2310,2316,2346,2369,2388,2394,2399,2402,2404,2405}:reason.append('原 ASR 疑似錯字／殘句／引文版本或時間交界，無音訊定案，不依文義猜補')
 s=dict(id=f'seg-{ids[0]:04d}',speaker='如性法師' if teacher else '',start=g[0]['start'],end=min(g[-1]['end'],d['audioDurationSec']),text=text,rawText=raw,reviewNeeded=bool(reason),srcs=ids)
 ss.append(s)
 if reason:pending.append(dict(sentenceId=s['id'],start=s['start'],end=s['end'],reason='；'.join(reason)))
 ledger.append(dict(sentenceId=s['id'],srcs=ids,before=cc.convert(raw),after=text,basis='先合碎句，再刪無實義發語詞／結巴與補標點；校字／姓名處理另逐項列出，原文rawText完整保留'))
# No fake interpolation: overlaps are resolved by grouping 1584/1585 only.
assert all(a['end']<=b['start'] for a,b in zip(ss,ss[1:])),[(a['id'],b['id']) for a,b in zip(ss,ss[1:]) if a['end']>b['start']]
assert all(s['rawText']==''.join(segs[i-1]['text'] for i in s['srcs']) for s in ss)
paras=[];group=[];chars=0
for s in ss:
 if group and (s['speaker']!=group[-1]['speaker'] or s['start']-group[-1]['end']>3 or s['srcs'][0] in breaks):
  paras.append(dict(sentences=group));group=[];chars=0
 group.append(s);chars+=len(s['text'])
 if chars>=220:paras.append(dict(sentences=group));group=[];chars=0
if group:paras.append(dict(sentences=group))
for n,p in enumerate(paras,1):p.update(id=f'p_{n:04d}',speaker=p['sentences'][0]['speaker'],start=p['sentences'][0]['start'],end=p['sentences'][-1]['end'])
gaps=[dict(start=a['end'],end=b['start'],seconds=round(b['start']-a['end'],3),reason='原ASR空隙或幻覺移除後缺文，聲音性質與完整度待聽核，不補文') for a,b in zip(ss,ss[1:]) if b['start']-a['end']>=3]
gaps.insert(0,dict(start=0,end=3.9,seconds=3.9,reason='開頭無ASR文字；聲音性質未確認'))
gaps+=[dict(start=7667.8,end=7668.219,seconds=.419,reason='移除尾端超界幻覺後未轉寫尾音')]
notice=(f'待閱校候選稿，未經人工逐句聽核。正文 {len(ss)} 句／{len(paras)} 段，待聽核 {len(pending)}／{len(ss)} 句（{len(pending)/len(ss)*100:.2f}%）。本機 faster-whisper-large-v3-turbo，13 chunks、2429 原始段；raw_asr.json 與正文 rawText 原樣保留；只在 text 繁化、併碎句、去冗詞、具錨點校字，逐項 before/after 見品質頁。多位領隊、法師與學員分享，未做 diarization；可明辨的主持開示依上下文標如性法師，其餘 speaker 留空，不猜人名。真名以中性稱謂處理。無同講官方定稿；whisper.cpp md 是另一機器草稿，僅交叉檢查與標點參考，不當底本。'
 f'原始 ASR 移除 {len(removed)} 段幻覺：1196.8–1197.2 秒點贊；2168.69–2999.99 秒第二次／迪迴圈（保留2167.69–2168.69一次，這段正文缺文不補寫）；7198.89–7200.23 秒交界重複；7667.8–7697.78 秒尾端超界，實際音檔7668.219秒，保留前段謝謝大家。seg-2110 的6599.86–6600.00秒包字迴圈僅保留「我都會打預防針」，段界不足以確證語音，待聽核。4799.0秒交界碎句併入下句，正文時間單調且不超過音檔。')
notice+=' 未轉寫時間窗：'+'；'.join(f"{g['start']:.3f}–{g['end']:.3f} 秒" for g in gaps)+'。待聽核逐句時間窗：'+'；'.join(f"{p['sentenceId']} {p['start']:.3f}–{p['end']:.3f} 秒" for p in pending)+'。'
now=datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
session=dict(sessionId='session_25',courseId='20261129-朝聖正行開示',title='2026.12.11 印度朝聖法師開示（法師指導與結行心得分享-1）',mediaType='audio/mp3',publicationState='candidate-review-required',transcriptStatus='candidate-review-required',audioAvailable=True,durationSec=d['audioDurationSec'],audioUrl='https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_25.mp3',paragraphs=paras,lastUpdated=now,sentencesFromSegments=len(ss),qualityReview=dict(reviewPage='lecture_25_quality_review.html',humanProofread=False,humanListened=None,readerNotice=notice,typoCorrections=dict(ruleCount=len(set(x.get('before','') for x in ledger if 'sourceId' in x)),ruleHits=sum('sourceId'in x for x in ledger),reviewNeededSentences=len(pending),rules=[x for x in ledger if 'sourceId' in x])),_meta=dict(pipeline='本機確定性腳本併句／校字；無外部provider；未人工聽核',pipeline_stage='candidate',candidateReviewRequired=True,noBaseText=True,humanListened=None,instructor='如性法師及多位分享者',lectureDate='2026-12-11',engine=d['model'],noDiarization=True,audioSource=dict(originalFileName=Path(d['audio']).name,bytes=46009367,sha256=d['audioSha256'],durationSec=d['audioDurationSec']),asrRaw=dict(path=str((HERE/'raw_asr.json').relative_to(REPO)),sha256=sha(HERE/'raw_asr.json'),segmentCount=2429,charCount=d['charCount']),cleanup=dict(removedSegments=len(removed),keptSegments=2429-len(removed),tailGapSec=.419),sourceAdjudication=decisions,suspectedNonSpeechSpans=d['suspectedNonSpeechSpans'],untranscribedGaps=gaps,speakerMarking=dict(method='上下文可明辨開示標如性法師，其餘留空，無聲紋分離',untranscribedGaps=gaps,note='多位分享者無法可靠分辨，不把所有心得歸屬如性法師'),reviewFlags=dict(reviewNeededSentences=len(pending),reviewNeededRatio=round(len(pending)/len(ss),4),reviewNeeded=pending,fragmentMerge=[dict(sentenceId=s['id'],mergedSegmentSrcs=s['srcs'],span=[s['start'],s['end']]) for s in ss if len(s['srcs'])>1])))
represented={i for x in ss for i in x['srcs']}
session_missing=sorted(set(range(1,2430))-removed-represented)
session['_meta']['cleanup']['fillerOnlySourceIds']=session_missing
session['qualityReview']['readerNotice']+=f' 另有{len(session_missing)}個純冗詞來源段未列獨立正文句（原文仍完整保存在raw_asr.json）：'+ '、'.join(f'seg-{i:04d}' for i in session_missing)+'。'
write(COURSE/'sessions/session_25.json',session);write(HERE/'correction_ledger.json',ledger)
(HERE/'reading_draft.txt').write_text('\n'.join(f"{s['id']} {s['start']:.2f}–{s['end']:.2f} [{s['speaker'] or '未定'}] {s['text']}" for s in ss)+'\n')
print('BUILT',len(ss),len(paras),'pending',len(pending),'removed',len(removed),'gaps',gaps)
