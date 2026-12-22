#!/usr/bin/env python3
"""session_24 contentOverview：eNeural DeepSeek-V4.1-Flash-1017 依候選正文起草（pipeline MiniMax-M3 初稿未採用）（引文逐字取自 session JSON）。

用法：先跑 `node scripts/content_overview_pipeline.mjs --session cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770/session_24 --apply`
（生成 sourceDigest／generatedAt），再跑本腳本改寫條目與 review 明細。
本腳本另以 pipeline 的 computeSourceDigest 重算 sourceDigest（正文併句改動後 pipeline 的
--apply 會因 SOURCE_DIGEST_MISMATCH 而不寫回，故在此對現行 sentences 重算並寫入）。
"""
import json, sys, subprocess

import os as _os
REPO = _os.environ.get('TRANSCRIPTIONS_REPO', str(__import__('pathlib').Path(__file__).resolve().parents[4]))
PATH = f'{REPO}/courses/20261129-朝聖正行開示/sessions/session_24.json'
s = json.load(open(PATH, encoding='utf-8'))

# sourceDigest 必須等於 scripts/content_overview_pipeline.mjs computeSourceDigest 對現行 sentences 的計算值
# （正文經併句改動後必須重算；此處直接呼叫 pipeline 的 exported 函式，不自行複製雜湊邏輯）
_digest = subprocess.run(
    ['node', '-e', "import(process.env.OV_PIPE).then(m=>{const fs=require('fs');"
     "const s=JSON.parse(fs.readFileSync(process.env.OV_JSON,'utf8'));"
     "console.log(m.computeSourceDigest(s))})"],
    capture_output=True, text=True, check=True,
    env={**_os.environ, 'OV_PIPE': f'{REPO}/scripts/content_overview_pipeline.mjs', 'OV_JSON': PATH}).stdout.strip()
assert _digest.startswith('sha256:') and len(_digest) == 71, _digest
idx = {x['id']: x['text'] for p in s['paragraphs'] for x in p['sentences']}

def ev(*ids):
    missing = [i for i in ids if i not in idx]
    if missing:
        sys.exit(f'evidence id missing: {missing}')
    return [{'sentenceId': i, 'quote': idx[i]} for i in ids]

co = s['contentOverview']
co['mainPoints'] = [
    {'text': '迴向前的自問：應問自己要以什麼方式報答世尊的聖恩、承擔世尊的聖教。',
     'evidence': ev('seg-0003', 'seg-0004', 'seg-0005')},
    {'text': '法師在臥佛殿引《緣起讚》的偈頌，帶領大眾一起多念幾遍，勉勵發起住持教法、光顯緣起性的大願。',
     'evidence': ev('seg-0007', 'seg-0008', 'seg-0018')},
    {'text': '世尊教法的心要是緣起性空：應把專注力放在聞、思、修，學緣起性空的道理上，並設法將圓滿的教義傳給他人，以弘揚世尊的聖教。',
     'evidence': ev('seg-0012', 'seg-0014', 'seg-0015')},
    {'text': '離殿前的囑咐：要牢牢記住今天在世尊聖像前所發的這個大願，再緩緩起身。',
     'evidence': ev('seg-0060', 'seg-0063')},
]
co['discussionTopics'] = [
    {'text': '報答世尊聖恩與承擔聖教，在今生具體可以落實在哪些事情上？',
     'evidence': ev('seg-0004', 'seg-0005')},
    {'text': '《緣起讚》第56頌的四句（捨生命、住持能仁妙教法、光顯甚深緣起性、雖剎那頃不慢緩）各表達什麼願？',
     'evidence': ev('seg-0008')},
    {'text': '為什麼「緣起性空」是世尊聖教的核心？聞思修與將教義傳給他人，如何相互成立？',
     'evidence': ev('seg-0012', 'seg-0014')},
]
co['referenceViews'] = [
    {'text': '《緣起讚》（宗喀巴造，CBETA B0052 第56頌）：「願一切生捨身命，住持能仁妙教法，光顯甚深緣起性，雖剎那頃不慢緩。」ASR 作「捨生命」，未依底本改字，已於品質頁揭露。',
     'evidence': ev('seg-0007', 'seg-0008', 'seg-0018')},
]
co['generatedBy'] = 'eNeural-DeepSeek-V4.1-Flash-1017'
co['review'] = {
    'reviewedBy': 'eNeural-DeepSeek-V4.1-Flash-1017（逐項引文回查 sentenceId 原文；未經人工聽核）',
    'items': [
        {'group': 'mainPoints', 'index': 0, 'verdict': 'supported', 'reason': 'seg-0003「此時，我們應該要問問自己」、seg-0004 明問「要以什麼樣的方式報答世尊的聖恩」、seg-0005 明問「餘生能多做些什麼事情，承擔起世尊的聖教」。'},
        {'group': 'mainPoints', 'index': 1, 'verdict': 'supported', 'reason': 'seg-0007 明說「就如同緣起讚當中的那個偈頌提到的」；seg-0008 逐字引第56頌；seg-0018「多念幾遍」對應帶領大眾多念。'},
        {'group': 'mainPoints', 'index': 2, 'verdict': 'supported', 'reason': 'seg-0012 明說「最重要的，就是緣起性空的道理」；seg-0014 明說「把專注力放在聞、思、修，學緣起性空的道理上」；seg-0015 明說「將這個圓滿的教義傳給其他的人，以此來弘揚世尊的聖教」。'},
        {'group': 'mainPoints', 'index': 3, 'verdict': 'supported', 'reason': 'seg-0060（併句）「回去之後，要牢牢記住我們今天在世尊的聖像前所發的這個大願。」、seg-0063「接下來可以緩緩地起身」。'},
        {'group': 'discussionTopics', 'index': 0, 'verdict': 'supported', 'reason': 'seg-0004 問報答聖恩的方式、seg-0005 問餘生如何承擔聖教，兩句即本題來源。'},
        {'group': 'discussionTopics', 'index': 1, 'verdict': 'supported', 'reason': 'seg-0008 逐字引第56頌四句，本題只就頌文四句各自內容提問，未主張句間因果次第；底本作「捨身命」、ASR 作「捨生命」，已於 referenceViews 與品質頁揭露。'},
        {'group': 'discussionTopics', 'index': 2, 'verdict': 'supported', 'reason': 'seg-0012 明說緣起性空是世尊教法中最重要的道理；seg-0014 明說聞、思、修學緣起性空，並接 seg-0015 傳給他人。'},
        {'group': 'referenceViews', 'index': 0, 'verdict': 'supported', 'reason': 'seg-0007 明指《緣起讚》；seg-0008 為第56頌引文（CBETA B0052 對校）；seg-0018「多念幾遍」為法師帶領語。'},
    ],
}
co['sourceDigest'] = _digest
co['revisionNote'] = ('本講 contentOverview 由 eNeural DeepSeek-V4.1-Flash-1017 依候選正文起草（pipeline MiniMax-M3 初稿僅供參考、未採用），'
                      '逐項回查 sentenceId 原文，引文與正文逐字相符；generatedBy／reviewedBy 反映此實際來源。'
                      '未經人工聽核；referenceViews 以 CBETA B0052《緣起讚》第56頌為對校本，底本「捨身命」與 ASR「捨生命」差異未改字。'
                      '正文於 2026-12-15 依 AGENTS.md 併句（seg-0010–0011、seg-0060–0062）後，sourceDigest 已依現行 sentences 重算。')
json.dump(s, open(PATH, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('overview applied:', {g: len(co[g]) for g in ('mainPoints', 'discussionTopics', 'referenceViews')})
