"""Apply reviewed ranges from the repository standard one-pass output.

This adapter preserves source anchors and pending flags; it does not infer text,
assign speakers, or replace the standard proofreading/paragraph planner.
"""
import copy, datetime, hashlib, json, re, subprocess
from pathlib import Path
H = Path(__file__).resolve().parent
R = H.parents[3]
P = R / 'courses/20261129-朝聖正行開示/sessions/session_25.json'
s = json.loads(P.read_text())
old = [x for p in s['paragraphs'] for x in p['sentences']]
rows = json.loads((H / 'standard_reviewed_ranges.json').read_text())
if s['_meta'].get('standardOnepassRepair'):
    raise SystemExit('Standard repair already applied; rebuild the local assembly first for reproduction.')
selected = {x['first']: x for x in rows}
ledger = json.loads((H / 'correction_ledger.json').read_text())
result = []
i = 1
while i <= len(old):
    row = selected.get(i)
    if not row:
        result.append(copy.deepcopy(old[i - 1])); i += 1; continue
    source = old[row['first'] - 1:row['last']]
    assert [x['id'] for x in source] == row['sourceIds']
    assert [x['text'] for x in source] == row['before']
    assert len({x['speaker'] for x in source}) == 1
    item = copy.deepcopy(source[0])
    item.update(text=row['text'], rawText=''.join(x['rawText'] for x in source),
                srcs=[n for x in source for n in x['srcs']], end=source[-1]['end'],
                reviewNeeded=True)
    result.append(item)
    ledger.append(dict(sentenceId=item['id'], srcs=item['srcs'],
                       before=''.join(row['before']), after=item['text'], basis=row['basis']))
    i = row['last'] + 1
assert ''.join(x['rawText'] for x in result) == ''.join(x['rawText'] for x in old)
assert [n for x in result for n in x['srcs']] == [n for x in old for n in x['srcs']]
# Use the version-controlled paragraph planner within the existing speaker/gap boundaries.
blocks = []
for item in result:
    if not blocks or item['speaker'] != blocks[-1][-1]['speaker'] or item['start'] - blocks[-1][-1]['end'] >= 3:
        blocks.append([])
    blocks[-1].append(item)
js = """import fs from 'node:fs';import {mergeParagraphsByLayout} from './scripts/lib/paragraphLayoutPlanner.js';
const blocks=JSON.parse(fs.readFileSync(0,'utf8'));const paragraphs=blocks.flatMap(sentences=>mergeParagraphsByLayout({paragraphs:[{sentences}]},{minChars:150,maxChars:350}).paragraphs);
paragraphs.forEach((p,i)=>{p.id=`p_${String(i+1).padStart(4,'0')}`;p.speaker=p.sentences[0].speaker;delete p.heading});console.log(JSON.stringify(paragraphs));"""
s['paragraphs'] = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', js], input=json.dumps(blocks, ensure_ascii=False), text=True, cwd=R))
prior = {x['sentenceId']: x['reason'] for x in s['_meta']['reviewFlags']['reviewNeeded']}
pending = [dict(sentenceId=x['id'], start=x['start'], end=x['end'], reason=prior.get(x['id'], '標準流程校訂提案定向採用，原文未經人工聽核') + ('；局部原文待辨（標記所在句時間窗適用，未猜補）' if '〔' in x['text'] else '')) for x in result if x['reviewNeeded']]
f = s['_meta']['reviewFlags']
f.update(reviewNeeded=pending, reviewNeededSentences=len(pending), reviewNeededRatio=round(len(pending)/len(result),4), fragmentMerge=[dict(sentenceId=x['id'],mergedSegmentSrcs=x['srcs'],span=[x['start'],x['end']]) for x in result if len(x['srcs'])>1])
s['_meta']['standardOnepassRepair'] = dict(tool='scripts/onepass_proofread.py', provider='Codex', sourceReaderSentences=len(old), sourceCoverage=1.0, adoptedRanges=len(rows), reviewedRangeSha256=hashlib.sha256((H / 'standard_reviewed_ranges.json').read_bytes()).hexdigest(), source='reviews/evidence/20261129-朝聖正行開示/lecture_25/standard_reviewed_ranges.json', note='完整標準提案經主控逐項排除猜測；保留全部rawText/srcs及原speaker，未清除待核旗標。標記只表示來源文字待辨，不宣稱已判定原音品質。')
s['_meta']['pipeline'] = '本機ASR與來源組裝；標準onepass Codex提案經逐項覆核定向套用；未人工聽核'
s['sentencesFromSegments'] = len(result)
s['qualityReview']['typoCorrections']['reviewNeededSentences'] = len(pending)
notice = s['qualityReview']['readerNotice'].split('待聽核逐句時間窗：')[0]
notice = re.sub(r'正文 \d+ 句／\d+ 段，待聽核 \d+／\d+ 句（[\d.]+%）', f'正文 {len(result)} 句／{len(s["paragraphs"])} 段，待聽核 {len(pending)}／{len(result)} 句（{len(pending)/len(result)*100:.2f}%）', notice)
notice += '標準onepass校訂已定向處理分享段與偈頌亂碼；〔原文待辨〕等標記表示該句時間窗內部分文字尚無法可靠恢復，原始辨識完整保留，不以猜測人物、地名、教派、偈頌或法義補文。沒有人工聽核。待聽核逐句時間窗：' + '；'.join(f"{p['sentenceId']} {p['start']:.3f}–{p['end']:.3f} 秒" for p in pending) + '。另有1個純冗詞來源段未列獨立正文句（原文仍完整保存在raw_asr.json）：seg-0259。'
s['qualityReview']['readerNotice'] = notice
s['lastUpdated'] = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y-%m-%d %H:%M')
P.write_text(json.dumps(s, ensure_ascii=False, indent=1)+'\n')
(H/'correction_ledger.json').write_text(json.dumps(ledger, ensure_ascii=False, indent=1)+'\n')
(H/'reading_draft.txt').write_text('\n'.join(f"{x['id']} {x['start']:.2f}–{x['end']:.2f} [{x['speaker'] or '未定'}] {x['text']}" for x in result)+'\n')
print(len(result),len(s['paragraphs']),len(pending))
