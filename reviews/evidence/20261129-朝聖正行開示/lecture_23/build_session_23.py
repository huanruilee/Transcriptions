#!/usr/bin/env python3
"""Session 23 evidence preparation. Raw ASR is immutable; editorial decisions are separate."""
import json, hashlib
from pathlib import Path
HERE=Path(__file__).resolve().parent
REPO=HERE.parents[3]
def prepare():
    source=HERE/'raw_asr.json'
    d=json.loads(source.read_text())
    segs=d['segments']
    assert len(segs)==771
    assert [s['id'] for s in segs]==list(range(1,772))
    assert all(s['start']<=s['end'] for s in segs)
    receipt={k:d[k] for k in ['schema','audioSha256','audioDurationSec','model','chunks','segmentCount','charCount','tailGapSec','suspectedNonSpeechSpans']}
    receipt.update(rawAsrSha256=hashlib.sha256(source.read_bytes()).hexdigest(),baseline='8d134bd8',publicationState='candidate-review-required',humanListened=False,status='PREPARED',rawPreserved=True)
    (HERE/'input_manifest.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
    (HERE/'segments_for_review.tsv').write_text('\n'.join(f"{s['id']}\t{s['start']}\t{s['end']}\t{s['text']}" for s in segs)+'\n')
    print(json.dumps(receipt,ensure_ascii=False))



def build():
    import re, datetime, copy
    from opencc import OpenCC
    cc=OpenCC('s2twp')
    repo=HERE.parents[3]
    course=repo/'courses/20261129-朝聖正行開示'
    d=json.loads((HERE/'raw_asr.json').read_text()); segs=d['segments']
    removed={181,347,348,349,350,617,618,619}
    decisions=[]
    for ids,reason in [([181],'chunk 交界訂閱幻覺'),([347,348,349,350],'1200 秒 chunk 交界重複迴圈；保留 0346 一次'),([617,618,619],'whisper.cpp md 同處無此句；謝謝大家幻覺')]:
        decisions.append(dict(srcs=ids,reason=reason,segments=[segs[i-1] for i in ids],authority='使用者 2026-12-15 orchestrator 裁決',humanListened=False))
    overlap=dict(originalOverlapSec=2.014,priorEnd=1202.027,nextStart=1200.013,handling='移除 0347–0350；0346 原界 1196.027–1198.467 保留；0351 原界不移動。')
    (HERE/'source_adjudication.json').write_text(json.dumps(dict(decisions=decisions,overlap=overlap,pendingGap=[2395.86,2401.27]),ensure_ascii=False,indent=2)+'\n')
    # 先依完整子句界合併 ASR 碎片，之後才加標點。開場偈頌保留段界與次數。
    ends=[1,2,3,4,5,6,7,8,9,11,13,15,18,21,23,26,34,40,44,48,50,51,55,57,61,63,65,71,76,83,87,89,92,98,101,105,109,114,121,132,139,142,144,147,149,150,153,160,161,165,166,173,174,178,182,190,191,192,196,199,202,204,206,210,216,217,218,220,222,223,225,228,231,234,236,239,242,244,247,250,258,261,264,267,269,273,276,282,288,292,297,302,303,307,311,312,315,317,319,322,324,328,332,335,338,340,344,345,346,351,352,353,354,356,357,358,361,364,366,370,372,374,375,376,378,379,381,385,389,392,394,396,399,401,406,410,412,416,421,426,428,432,435,438,440,445,449,454,459,461,463,468,474,482,483,486,490,495,503,506,513,514,516,518,522,523,530,531,532,535,539,542,545,547,548,549,553,556,561,564,566,568,573,575,579,584,587,589,592,595,601,603,610,612,616,621,622,624,626,629,630,636,638,642,645,649,656,659,661,663,665,669,671,674,677,681,689,694,696,697,701,704,707,713,720,723,725,729,731,735,738,740,742,747,748,755,757,760,761,763,767,769,771]
    rules=[('修特魯','修妬路','grounding R02 大智度論卷二原文三藏名'),('皮尼','毘尼','grounding R02 毘尼藏'),('拿摩','南無','同課皈依偈'),('釋迦摩尼','釋迦牟尼','同課佛號'),('為妙法','微妙法','同課開經偈'),('得壽辭','得受持','同課開經偈'),('請放長','請放掌','前句合掌，儀軌語'),('元啟示','緣起是','結集緣起語境'),('大家設','大迦葉','grounding R02 大智度論卷二／第一次結集'),('大家赦','大迦葉','grounding R02'),('木劍連','目犍連','同課名相'),('穆建年','目犍連','同課名相'),('舍利佛','舍利弗','同課名相'),('多文第一','多聞第一','阿難名相，R02'),('送出金藏','誦出經藏','第一次結集，R02'),('送出了金葬','誦出了經藏','第一次結集，R02'),('送出綠藏','誦出律藏','第一次結集，R02'),('幽伯尼','優波離','第一次結集，R02'),('佛陀自戒','佛陀制戒','持戒語境'),('符順','隨順','同課法相'),('行詞','行持','同課法相'),('佛陀世紀','佛陀示寂','佛陀入滅語境'),('佛陀入虐','佛陀入滅','同篇入滅語境'),('節級','結集','第一次結集'),('精進的羞恥','精進地修持','同段修持語境'),('阿難爾','阿難','R02 阿難'),('解解','結集','第一次結集'),('文法者','聞法者','同課名相'),('聽音打','聽音檔','同段看影片語境'),('送出佛陀','誦出佛陀','口誦語境'),('結局','結集','本講結集語境'),('頭頭第一','頭陀第一','大迦葉頭陀，R02'),('頭頭','頭陀','承前頭陀'),('多結之後','多劫之後','同課名相'),('治癒正法','值遇正法','同課名相'),('後人成兩','後人乘涼','種樹乘涼固定語'),('自己可以成兩','自己可以乘涼','種樹乘涼固定語'),('文思','聞思','grounding 聞思修'),('注視','住世','本段佛法住世語境'),('以教正為題','以教正為題','未核定底本，待聽核'),('教正法','教正法','保留教正法'),('正正法','證正法','grounding R01 教證'),('有持說行者死便住世間','有持說行者死便住世間','未核定底本，待聽核'),('反觀自行','反觀自心','同課反觀自心'),('幼幼般','幼幼班','常用語'),('陰檔','音檔','同段音檔上下文'),('教對','校對','文字稿校對語境'),('年輕逝者','年輕侍者','仁波切侍者語境'),('任波切','仁波切','同課名相'),('正德的解脫','證得的解脫','同課證得'),('菩提加野','菩提迦耶','同課地名'),('陸野院','鹿野苑','同課地名'),('為什麼自力','為什麼自利','自利利他對舉'),('一切便知','一切遍知','同課名相'),('持送','持誦','同課名相')]
    applied=[]; sentences=[]; pending=[]; editorial=[]; start=1
    uncertain={80,83,346,372,375,414,442,493,533,538,546,606,721,760}
    for end in ends:
        ids=[i for i in range(start,end+1) if i not in removed]; start=end+1
        if not ids:continue
        raw=''.join(cc.convert(segs[i-1]['text']) for i in ids)
        comma_after={10,12,14,16,17,19,20,24,25,27,28,29,30,32,33,36,37,38,39,41,42,43,45,46,47,49,52,53,54,56,58,59,60,62,64,68,69,70,72,74,75,77,79,80,82,84,85,86,88,94,95,98,99,101,103,104,107,109,111,112,113,115,117,118,120,123,125,126,127,128,131,134,135,136,137,138,141,143,146,148,152,155,156,157,158,159,163,164,168,169,170,171,172,175,176,177,180,183,184,185,186,187,188,189,193,195,198,200,201,203,205,207,208,209,211,214,216,219,221,224,226,227,229,230,233,235,237,238,241,245,246,248,249,251,252,255,257,260,262,263,265,266,268,270,272,274,275,278,279,280,281,283,284,285,286,287,289,291,293,294,296,299,300,304,305,306,309,310,314,318,320,321,323,325,327,329,330,331,333,334,337,339,341,342,343,355,359,360,362,363,365,367,368,370,371,373,374,377,379,380,382,383,384,386,387,388,390,391,393,395,397,398,400,402,403,404,405,407,408,409,411,413,414,415,417,418,420,422,423,424,427,429,430,433,434,436,437,441,442,443,444,446,447,448,450,451,452,453,455,456,457,458,460,462,464,465,467,469,470,471,472,473,475,476,479,480,481,484,485,487,489,491,492,494,496,497,499,500,501,504,505,507,508,510,511,513,515,517,519,520,521,524,525,526,528,529,533,534,536,537,538,540,541,543,544,546,550,551,552,554,555,557,558,559,560,562,564,565,567,569,571,574,576,577,578,580,582,583,585,586,588,590,591,593,594,596,599,600,602,604,606,607,609,611,613,614,615,620,623,625,627,628,631,633,634,635,637,639,640,641,643,644,646,648,650,651,653,654,655,657,658,660,662,664,666,667,668,670,672,673,675,676,678,679,680,682,684,686,688,690,691,692,694,695,698,699,700,702,703,705,706,708,710,711,714,715,716,717,719,721,722,724,726,729,730,732,733,734,736,737,739,741,743,745,746,749,752,755,756,758,759,762,764,765,767,768,770}
        text=''.join(cc.convert(segs[i-1]['text'])+('，' if i in comma_after and i!=ids[-1] else '') for i in ids)
        for before,after,basis in rules:
            if before!=after and before in text:
                applied.append(dict(sentenceId=f'seg-{ids[0]:04d}',before=before,after=after,basis=basis,hits=text.count(before)))
                text=text.replace(before,after)
        anchoredText=text
        # 單獨發語詞與句尾語助詞，原文仍完整保存在 rawText/evidence。
        text=re.sub(r'[啊喔欸嗯呃]', '',text)
        if text in ['好','好好']:continue
        text=text.replace('又聽又聽聞','又聽聞').replace('隻是','只是').replace('隻有','只有').replace('物件','對象').replace('認真的聞聞思修持','認真的聞思修持').replace('認真的聞，聞思修持','認真的聞思修持').replace('承擔承擔起來','承擔起來').replace('承擔，承擔起來','承擔起來').replace('好就這樣','就這樣').replace('那那','那').replace('因為在佛陀還沒有入滅之前因為佛陀還沒有入滅之前','因為佛陀還沒有入滅之前')
        text=text.replace('五百位五百位','五百位').replace('承擔，承擔起來','承擔起來').replace('聞，聞思修持','聞思修持')
        # 依片語與子句接續補逗號；不在詞中間機械插標點。
        for word in ['所以','但是','但因為','換句話說','簡單來說','相反的','而不是','如果','即便','畢竟','不過','除此之外']:
            text=text.replace(word,'，'+word)
        text=re.sub(r'^好，','',text)
        text=text.lstrip('，').replace('，，','，').replace('但，如果','但如果').replace('所以，如果','所以如果').replace('那，如果','如果').replace('那這件事情呢','這件事情').replace('哇，','')
        text+= '？' if (re.match(r'^(為什麼|那會不會|所以為什麼|難道|那請問)',text) or text.endswith(('嗎','呢','什麼事情','可以怎麼做','能做什麼','可以嗎','這樣行嗎'))) else '。'
        flag=bool(set(ids)&uncertain) or ids[0]<=9 or any(segs[i-1]['end']-segs[i-1]['start']>20 for i in ids)
        ss=dict(id=f'seg-{ids[0]:04d}',speaker='如性法師',start=segs[ids[0]-1]['start'],end=segs[ids[-1]-1]['end'],text=text,rawText=raw,reviewNeeded=flag,srcs=ids)
        if re.sub(r'[^\u4e00-\u9fff0-9a-zA-Z]', '', anchoredText)!=re.sub(r'[^\u4e00-\u9fff0-9a-zA-Z]', '',text):
            editorial.append(dict(sentenceId=ss['id'],before=anchoredText,after=text,basis='口語冗詞、結巴及繁化詞彙正規化；非幻覺段刪除。rawText 與全部 srcs 不變'))
        sentences.append(ss)
        if flag:pending.append(dict(sentenceId=ss['id'],reason='辨識疑義／長時低密度段／儀軌遍數未經人工聽核；不猜補',start=ss['start'],end=ss['end']))
    paragraphs=[]; group=[]; chars=0
    themes={'seg-0001':'1. 開場與第一次結集','seg-0084':'2. 阿難證悟與經藏結集','seg-0167':'3. 口耳相傳與依法不依人','seg-0262':'4. 感恩傳承與勇於承擔','seg-0359':'5. 聞思修與正法住世','seg-0487':'6. 校對講記與傳遞教法','seg-0620':'7. 提升能力與從小處承擔'}
    for ss in sentences:
        if ss['id'] in themes and group:
            paragraphs.append(dict(id=f'p_{len(paragraphs)+1:04d}',speaker='如性法師',start=group[0]['start'],end=group[-1]['end'],sentences=group));group=[];chars=0
        group.append(ss); chars+=len(ss['text'])
        if chars>=220:
            paragraphs.append(dict(id=f'p_{len(paragraphs)+1:04d}',speaker='如性法師',start=group[0]['start'],end=group[-1]['end'],sentences=group));group=[];chars=0
    if group:
        if paragraphs and chars<100:
            paragraphs[-1]['sentences']+=group;paragraphs[-1]['end']=group[-1]['end']
        else:paragraphs.append(dict(id=f'p_{len(paragraphs)+1:04d}',speaker='如性法師',start=group[0]['start'],end=group[-1]['end'],sentences=group))
    normalized=[]
    for paragraph in paragraphs:
        size=lambda p:sum(len(x['text']) for x in p['sentences'])
        if normalized and size(paragraph)<150 and paragraph['sentences'][0]['id'] not in themes:
            prev=normalized[-1]
            if size(prev)+size(paragraph)<=350:
                prev['sentences']+=paragraph['sentences'];prev['end']=paragraph['end'];continue
            while size(paragraph)<150 and size(prev)-len(prev['sentences'][-1]['text'])>=150:
                paragraph['sentences'].insert(0,prev['sentences'].pop())
                prev['end']=prev['sentences'][-1]['end'];paragraph['start']=paragraph['sentences'][0]['start']
        paragraph['id']=f'p_{len(normalized)+1:04d}'
        normalized.append(paragraph)
    paragraphs=normalized
    for paragraph in paragraphs:
        sid=paragraph['sentences'][0]['id']
        if sid in themes:paragraph['heading']=themes[sid]
    assert all(a['end']<=b['start'] for a,b in zip(sentences,sentences[1:]))
    assert all(s['rawText']==''.join(cc.convert(segs[i-1]['text']) for i in s['srcs']) for s in sentences)
    gaps=[dict(start=2395.86,end=2401.27,seconds=5.41,reason='移除幻覺後待聽核空隙；不補文')]
    notice=f'待閱校版，未經人工逐句聽核；本機 faster-whisper-large-v3-turbo 轉寫，OpenCC s2twp 繁化；先合併 ASR 碎片再校字及標點。正文 {len(sentences)} 句、{len(paragraphs)} 段，待聽核 {len(pending)}/{len(sentences)} 句（{len(pending)/len(sentences)*100:.2f}%）。原始 771 段完整保留於 evidence/raw_asr.json；依 orchestrator 裁決移除 8 段幻覺：599.90–599.99 秒訂閱文字；1198.467–1202.027 秒重複迴圈（保留 seg-0346 一次，原交界重疊 2.014 秒；seg-0351 起點 1200.013 秒不移動）；2395.86–2398.18 秒「謝謝大家」三次。2395.86–2401.27 秒空隙待聽核，不補文。開場皈依偈／開經偈保留輸出遍數與段界。所有待核句起迄詳見品質頁。'
    now=datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    session=dict(sessionId='session_23',courseId='20261129-朝聖正行開示',title='2026.12.05 印度朝聖法師開示（七葉窟）',mediaType='audio/mp3',publicationState='candidate-review-required',transcriptStatus='candidate-review-required',audioAvailable=True,durationSec=d['audioDurationSec'],audioUrl='https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_23.mp3',paragraphs=paragraphs,lastUpdated=now,sentencesFromSegments=len(sentences),qualityReview=dict(reviewPage='lecture_23_quality_review.html',humanProofread=False,humanListened=None,readerNotice=notice,typoCorrections=dict(ruleCount=len(set(x['before'] for x in applied)),ruleHits=sum(x['hits'] for x in applied),reviewNeededSentences=len(pending),rules=applied)),_meta=dict(pipeline='本機 faster-whisper-large-v3-turbo＋OpenCC s2twp＋具錨點校字＋碎片併句；未人工聽核',pipeline_stage='candidate',candidateReviewRequired=True,noBaseText=True,baseText=None,instructor='如性法師',lectureDate='2026-12-05',humanListened=None,noDiarization=True,audioSource=dict(sha256=d['audioSha256'],durationSec=d['audioDurationSec'],originalFileName='2026.12.05 印度朝聖法師開示（七葉窟）.mp3',bytes=17563745),asrRaw=dict(sha256=hashlib.sha256((HERE/'raw_asr.json').read_bytes()).hexdigest(),segmentCount=771,charCount=d['charCount']),cleanup=dict(removedSegments=8,keptSegments=763,tailGapSec=d['tailGapSec']),sourceAdjudication=decisions,boundaryFix=overlap,untranscribedGaps=gaps,reviewFlags=dict(reviewNeededSentences=len(pending),reviewNeededRatio=round(len(pending)/len(sentences),4),reviewNeeded=pending,fragmentMerge=[dict(sentenceId=s['id'],mergedSegmentSrcs=s['srcs'],span=[s['start'],s['end']]) for s in sentences if len(s['srcs'])>1])))
    session['qualityReview']['readerNotice']+=' 待聽核時間窗：'+'；'.join(f"{x['sentenceId']} {x['start']:.2f}–{x['end']:.2f} 秒" for x in pending)+'。低密度長段的聲音性質與完整度未核定，不補文。'
    session['_meta']['editorialChanges']=editorial
    session['qualityReview']['readerNotice']+=' 正文另清理口語冗詞／結巴及繁化詞彙（'+str(len(editorial))+' 句；'+ '、'.join(x['sentenceId'] for x in editorial)+'），逐句 before／after 見品質頁與 _meta.editorialChanges；與上述移除 8 段幻覺分開記錄，原話全留 rawText。'
    session['_meta']['engine']=d['model']
    session['_meta']['suspectedNonSpeechSpans']=d['suspectedNonSpeechSpans']
    out=course/'sessions/session_23.json'
    if out.exists():
        old=json.loads(out.read_text())
        if 'contentOverview' in old:session['contentOverview']=old['contentOverview']
    (course/'sessions/session_23.json').write_text(json.dumps(session,ensure_ascii=False,indent=1)+'\n')
    (HERE/'reading_draft.txt').write_text('\n'.join(f"{s['id']} {s['start']:.2f} {s['text']}" for s in sentences)+'\n')
    print(f'BUILT {len(sentences)} sentences {len(paragraphs)} paragraphs {len(pending)} pending')
if __name__=='__main__':
    prepare();build()
