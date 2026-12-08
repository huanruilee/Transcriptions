#!/usr/bin/env python3
"""把先前已通過守衛的句內標點重放到重建後的 session JSON（確定性，不再呼叫模型）。

背景：build_session_15.py 只做句界重建與句末標點；45 句長句的句內標點另由
restore_punct.py 呼叫本地模型補上，守衛為「去標點後字串必須完全相同」。重建時
若再呼叫模型，結果可能與已送審版本不同；因此改為逐句比對舊版（上一個已驗證
版本）與新版：

- 去標點後字串相同者：沿用舊版 text（即已驗證過的標點）。
- 去標點後字串不同者（本次是名相校訂造成的改字）：保留新版 text，不硬套舊標點。

任何一句若新舊去標點字串不同、又不是本次規則造成的差異，會被列出供人工核對。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

PUNCT_RE = re.compile(r'[，。、！？；：「」『』（）()《》〈〉…—\-\s]')


def strip_punct(text: str) -> str:
    return PUNCT_RE.sub('', text)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--old', required=True, help='上一個已驗證版本 session JSON')
    ap.add_argument('--new', required=True, help='本次重建的 session JSON（就地更新）')
    ap.add_argument('--report', required=True)
    args = ap.parse_args()

    old = json.loads(Path(args.old).read_text(encoding='utf-8'))
    new_path = Path(args.new)
    new = json.loads(new_path.read_text(encoding='utf-8'))

    old_text = {s['id']: s['text'] for p in old['paragraphs'] for s in p['sentences']}
    replayed, changed, missing = [], [], []
    for p in new['paragraphs']:
        for s in p['sentences']:
            prev = old_text.get(s['id'])
            if prev is None:
                missing.append(s['id'])
                continue
            if strip_punct(prev) == strip_punct(s['text']):
                if prev != s['text']:
                    s['text'] = prev
                    replayed.append({'id': s['id'], 'text': prev})
            else:
                changed.append({'id': s['id'], 'old': prev, 'new': s['text']})

    new_path.write_text(json.dumps(new, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    report = {
        'rule': '去標點後字串相同才沿用舊版標點；不同者保留新版（本次校字）並列出',
        'replayed': len(replayed),
        'textChanged': changed,
        'missingInOld': missing,
    }
    Path(args.report).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({k: v for k, v in report.items() if k != 'textChanged'}, ensure_ascii=False))
    for c in changed:
        print('CHANGED', c['id'], '|', c['old'][:60], '->', c['new'][:60])
    return 0


if __name__ == '__main__':
    sys.exit(main())
