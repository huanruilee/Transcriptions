#!/usr/bin/env python3
"""為 session JSON 補齊句內標點（僅加標點，零改字）。

Mac whisper.cpp 備援輸出的段內標點稀疏，長句常整串無停頓。本步驟以本地
Strata（qwen4-35b-a3b）逐句補標點，並用「去標點後字串必須完全相同」的守衛
驗證；驗證失敗者保留原文並標記待聽核，絕不改字。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
from pathlib import Path

PUNCT_RE = re.compile(r'[，。、！？；：「」『』（）()《》〈〉…—\-\s]')
CJK_NEED_PUNCT = re.compile(r'[，、；：]')

PROMPT = """你是繁體中文逐字稿的標點編輯。下列每一句都沒有或缺少標點。
請只加入全形標點（，、。？！；：），讓句子讀起來通順。

嚴格規則：
1. 不得增加、刪除或替換任何文字（包括重複詞、語助詞、錯字一律原樣保留）。
2. 只允許插入標點符號。
3. 輸出必須是 JSON 陣列，元素數量與輸入完全相同，順序相同，每元素為加好標點的字串。
4. 不要輸出任何解釋或程式碼圍籬。

輸入（JSON 陣列）：
"""


def strip_punct(text: str) -> str:
    return PUNCT_RE.sub('', text)


def call_llm(texts: list[str], url: str, model: str, timeout: int = 300) -> list[str]:
    payload = {
        'model': model,
        'temperature': 0,
        'max_tokens': 4000,
        'messages': [
            {'role': 'system', 'content': '你是嚴謹的標點編輯，只加標點，絕不改字。'},
            {'role': 'user', 'content': PROMPT + json.dumps(texts, ensure_ascii=False)},
        ],
    }
    req = urllib.request.Request(url, data=json.dumps(payload).encode('utf-8'),
                                 headers={'Content-Type': 'application/json',
                                          'Authorization': 'Bearer local'})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    content = data['choices'][0]['message']['content'].strip()
    content = re.sub(r'^```(?:json)?|```$', '', content, flags=re.M).strip()
    start = content.find('[')
    end = content.rfind(']')
    if start < 0 or end < 0:
        raise ValueError(f'模型未回傳 JSON 陣列：{content[:200]}')
    return json.loads(content[start:end + 1])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--session', required=True)
    ap.add_argument('--url', default='http://127.0.0.1:18765/v1/chat/completions')
    ap.add_argument('--model', default='qwen4-35b-a3b-balanced')
    ap.add_argument('--report', required=True)
    ap.add_argument('--batch', type=int, default=12)
    args = ap.parse_args()

    path = Path(args.session)
    session = json.loads(path.read_text(encoding='utf-8'))
    sentences = [s for p in session['paragraphs'] for s in p['sentences']]

    # 1) opencc 過度轉換與結巴收斂已在建置階段處理（見 build_session_15.py），此處僅補標點。
    fixed_zhi = 0
    stutter_fixed = 0

    candidates = [s for s in sentences
                  if not CJK_NEED_PUNCT.search(s['text'])
                  and len(strip_punct(s['text'])) >= 18]
    restored, failed = [], []
    for i in range(0, len(candidates), args.batch):
        batch = candidates[i:i + args.batch]
        texts = [s['text'] for s in batch]
        try:
            out = call_llm(texts, args.url, args.model)
        except Exception as exc:  # noqa: BLE001
            failed.extend({'id': s['id'], 'reason': f'模型呼叫失敗：{exc}'} for s in batch)
            continue
        if len(out) != len(texts):
            failed.extend({'id': s['id'], 'reason': f'回傳數量不符（{len(out)}/{len(texts)}）'} for s in batch)
            continue
        for s, original, candidate in zip(batch, texts, out):
            cand = str(candidate).strip()
            if strip_punct(cand) != strip_punct(original):
                failed.append({'id': s['id'], 'reason': '去標點後字串不同（守衛攔下）',
                               'original': original[:80], 'candidate': cand[:80]})
                continue
            if not cand or cand[-1] not in '。？！…」』':
                cand = cand.rstrip('，、；：') + '。'
            s['text'] = cand
            restored.append({'id': s['id'], 'before': original, 'after': cand})

    path.write_text(json.dumps(session, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    report = {'candidates': len(candidates), 'restored': len(restored),
              'failed': failed, 'zhiFixed': fixed_zhi, 'stutterFixed': stutter_fixed,
              'model': args.model, 'guard': '去標點後字串必須完全相同（只准插入標點）'}
    Path(args.report).write_text(json.dumps({'summary': {k: v for k, v in report.items() if k != 'failed'},
                                             'failed': failed}, ensure_ascii=False, indent=2) + '\n',
                                 encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'failed'}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
