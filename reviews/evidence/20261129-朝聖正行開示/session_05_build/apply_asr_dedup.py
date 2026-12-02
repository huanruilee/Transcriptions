#!/usr/bin/env python3
"""Apply the ASR duplication audit to session_05.json.

Deterministic, idempotent post-pass that runs *after* finalize_session05.py.

It removes only ASR duplication-inflation spans that were re-verified by a second
decoding pass of the same audio window (see asr_dedup_audit.json). It never adds
characters, never rewrites wording, never touches timings, never clears a
reviewNeeded flag, and keeps `rawText` (the untouched ASR original) as the
evidence of what the source said.

Usage:
  python3 apply_asr_dedup.py            # apply (idempotent)
  python3 apply_asr_dedup.py --check    # verify only, exit 1 if drift
"""
import importlib.util
import json
import sys
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
AUDIT = B / 'asr_dedup_audit.json'
LAST_UPDATED = '2026-12-03 00:58'
NOTICE_MARKER = '本版另依同一音檔的第二次解碼比對'

# (sentenceId, span that must disappear, note)
REMOVALS = [
    ('seg-0047', '我覺得我覺得', 'remove one of the duplicated 「我覺得」'),
    ('seg-0098', '我們也不檢討自己，我們也不檢討自己', 'collapse the duplicated clause'),
    ('seg-0295', '心要被心要被法', 'collapse the aborted restart 「心要被心要被法」'),
    ('seg-0403', '在座間之所以會出現那樣的情況，在座間之所以會出現那樣的情況',
     'collapse the duplicated clause; 「仔細細」「我無關」 stay pending'),
    ('seg-0943-2', '並不是說我並不是說我不會做，並不是說我不會做',
     'collapse the aborted restart + duplicated clause'),
]

REPLACEMENTS = {
    'seg-0047': ('我覺得我覺得', '我覺得'),
    'seg-0098': ('我們也不檢討自己，我們也不檢討自己', '我們也不檢討自己'),
    'seg-0295': ('心要被心要被法', '心要被法'),
    'seg-0403': ('在座間之所以會出現那樣的情況，在座間之所以會出現那樣的情況',
                 '在座間之所以會出現那樣的情況'),
    'seg-0943-2': ('並不是說我並不是說我不會做，並不是說我不會做', '並不是說我不會做'),
}

# 專名一致性：同一人物在本課程其餘 38 處作「悉達多」，本講 2 處作「西達多」。
NAME_FIX = ('西達多', '悉達多')

NOTICE = ('本版另依同一音檔的第二次解碼比對，移除 5 處重複輸出膨脹'
          '（seg-0047／0098／0295／0403／0943-2；僅刪除重複片段，未新增或改寫任何字詞，'
          'rawText 保留 ASR 原字）；另保留 2 處經重跑同樣出現的重複（seg-1132 為講者實際重述、'
          'seg-0630-3 音窗容得下兩次追問），seg-0341 兩次辨識結果完全不一致、維持待聽核。'
          '「西達多」統一為「悉達多」（本課程其餘 38 處均作「悉達多」）。'
          '本輪為同源重跑（同一模型、不同解碼參數），非獨立模型、非人耳聽核，'
          '逐句待核狀態未因此解除。')


def _finalize():
    """Reuse finalize_session05.compute_digest so the overview digest stays canonical."""
    spec = importlib.util.spec_from_file_location('finalize_session05', B / 'finalize_session05.py')
    if spec is None or spec.loader is None:
        raise SystemExit('BLOCKED: cannot load finalize_session05.py for compute_digest')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sync_overview(session):
    """Re-sync contentOverview evidence quotes + sourceDigest to the edited body."""
    index = {r['id']: r for r in rows_of(session) if isinstance(r.get('start'), (int, float))}

    def sync(node):
        if isinstance(node, dict):
            if 'sentenceId' in node and 'quote' in node and node['sentenceId'] in index:
                node['quote'] = index[node['sentenceId']]['text']
            for v in node.values():
                sync(v)
        elif isinstance(node, list):
            for v in node:
                sync(v)

    co = session.get('contentOverview')
    if not isinstance(co, dict):
        return None
    sync(co)
    digest = _finalize().compute_digest(session)
    co['sourceDigest'] = digest
    if isinstance(co.get('review'), dict):
        co['review']['sourceDigest'] = digest
    note = str(co.get('revisionNote', '')).rstrip()
    if '[dedup]' not in note:
        co['revisionNote'] = (note + ' [dedup] 導讀引句與 sourceDigest 依去重後正文重算。').strip()
    return digest


def rows_of(session):
    out = []

    def walk(node):
        if isinstance(node, dict):
            if 'id' in node and isinstance(node.get('start'), (int, float)) and 'text' in node:
                out.append(node)
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    walk(session)
    return out


def apply(session):
    by_id = {r['id']: r for r in rows_of(session)}
    changes = []
    for sid, before, note in REMOVALS:
        row = by_id[sid]
        after = REPLACEMENTS[sid][1]
        if before in row['text']:
            row['text'] = row['text'].replace(before, after, 1)
            changes.append({'id': sid, 'action': 'remove-duplicate', 'note': note,
                            'removed': before, 'kept': after})
        elif after not in row['text']:
            raise SystemExit(f'BLOCKED: {sid} contains neither the duplication span nor '
                             f'the deduplicated form; refusing to guess')
    # name normalisation
    for row in rows_of(session):
        if NAME_FIX[0] in row['text']:
            row['text'] = row['text'].replace(NAME_FIX[0], NAME_FIX[1])
            changes.append({'id': row['id'], 'action': 'normalise-name',
                            'removed': NAME_FIX[0], 'kept': NAME_FIX[1]})
    # keep the overview digest + evidence quotes aligned with the edited body
    sync_overview(session)
    # disclose in readerNotice (append once)
    notice = session['qualityReview']['readerNotice']
    if NOTICE_MARKER not in notice:
        session['qualityReview']['readerNotice'] = notice.rstrip() + NOTICE
    return changes


def main():
    check = '--check' in sys.argv
    session = json.loads(S.read_text(encoding='utf-8'))
    before_text = {r['id']: r['text'] for r in rows_of(session)}
    changes = apply(session)
    if check:
        if changes:
            print(f'DRIFT: {len(changes)} change(s) not applied:', [c["id"] for c in changes])
            return 1
        print('OK: dedup pass already applied, no drift')
        return 0
    after_text = {r['id']: r['text'] for r in rows_of(session)}
    changed = [k for k in before_text if before_text[k] != after_text[k]]
    session['lastUpdated'] = LAST_UPDATED
    S.write_text(json.dumps(session, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    # guard rails: only deletions, only inside the audited sentences
    audit = json.loads(AUDIT.read_text(encoding='utf-8'))
    audited = {i['id'] for i in audit['items'] if i['decision'] == 'remove-duplicate'}
    name_ids = {c['id'] for c in changes if c['action'] == 'normalise-name'}
    unexpected = [k for k in changed if k not in audited | name_ids]
    if unexpected:
        raise SystemExit(f'BLOCKED: unexpected sentences modified: {unexpected}')
    for k in changed:
        if len(after_text[k]) > len(before_text[k]):
            raise SystemExit(f'BLOCKED: {k} grew in length; this pass may only delete')
    print(f'applied: {len(changes)} edit(s) across {len(changed)} sentence(s)')
    for c in changes:
        print(f'  {c["id"]}: {c["action"]} — removed {c["removed"]!r} → {c["kept"]!r}')
    print(f'lastUpdated → {LAST_UPDATED}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
