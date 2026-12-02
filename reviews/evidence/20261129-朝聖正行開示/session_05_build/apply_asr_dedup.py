#!/usr/bin/env python3
"""ASR duplication audit for session_05 — library + standalone CLI.

`asr_dedup_audit.json` records, for every suspicious repetition, a second decoding
pass of the same audio window and the resulting decision. This module applies those
decisions to session_05.json:

  * `remove-duplicate` → delete only the recorded duplicated span (never adds,
    never rewrites wording, never touches timings or `rawText`)
  * `keep-*` / `inconclusive` → leave the sentence untouched

It is used two ways:

  * imported by `finalize_session05.py`, so finalize stays the single last writer
    and the overview digest, evidence quotes and the summary_generation binding all
    follow the deduplicated body in one atomic write;
  * as a standalone CLI (`apply_asr_dedup.py`) for reproduction and `--check`.

Every guard runs in memory before anything is written: an unaudited sentence, a
sentence that grew, or a missing reader disclosure aborts with the source file
untouched.

Usage:
  python3 apply_asr_dedup.py            # apply (idempotent)
  python3 apply_asr_dedup.py --check    # verify only, exit 1 on drift
"""
import importlib.util
import json
import sys
from pathlib import Path

B = Path(__file__).resolve().parent
R = B.parents[3]
S = R / 'courses/20261129-朝聖正行開示/sessions/session_05.json'
AUDIT = B / 'asr_dedup_audit.json'
SUMMARY = B / 'summary_generation.json'
LAST_UPDATED = '2026-12-03 01:35'
NOTICE_MARKER = '本版另依同一音檔的第二次解碼比對'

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


def load_audit(path=None):
    return json.loads(Path(path or AUDIT).read_text(encoding='utf-8'))


def apply_to_session(session, audit=None):
    """Apply the audit decisions in memory; return the list of changes.

    Raises SystemExit — before the caller writes anything — when a sentence
    outside the audited `remove-duplicate` set would change, when any sentence
    would grow, or when the ASR original (`rawText`) is missing.
    """
    audit = audit or load_audit()
    removals = {}
    for item in audit['items']:
        if item['decision'] != 'remove-duplicate':
            continue
        if not item.get('removedSpans'):
            raise SystemExit(f"BLOCKED: {item['id']} is audited remove-duplicate but records no removedSpans")
        removals[item['id']] = item['removedSpans']

    by_id = {r['id']: r for r in rows_of(session)}
    before = {k: v['text'] for k, v in by_id.items()}
    changes = []

    for sid, spans in removals.items():
        row = by_id.get(sid)
        if row is None:
            raise SystemExit(f'BLOCKED: audited sentence {sid} not found in session')
        for span in spans:
            if span['removed'] in row['text']:
                row['text'] = row['text'].replace(span['removed'], span['kept'], 1)
                changes.append({'id': sid, 'action': 'remove-duplicate',
                                'removed': span['removed'], 'kept': span['kept']})
            elif span['kept'] not in row['text']:
                # neither the audited duplication nor its deduplicated form is present:
                # the audit and the body have drifted apart — refuse to guess.
                raise SystemExit(f'BLOCKED: {sid} contains neither {span["removed"]!r} nor '
                                 f'{span["kept"]!r}; audit and body disagree')

    name = audit.get('nameNormalisation') or {}
    name_ids = set()
    if name.get('from') and name.get('to'):
        for row in rows_of(session):
            if name['from'] in row['text']:
                row['text'] = row['text'].replace(name['from'], name['to'])
                name_ids.add(row['id'])
                changes.append({'id': row['id'], 'action': 'normalise-name',
                                'removed': name['from'], 'kept': name['to']})

    # ---- guards (all in memory, before any write) -------------------------
    after = {k: v['text'] for k, v in by_id.items()}
    touched = {k for k in before if before[k] != after[k]}
    unexpected = sorted(touched - set(removals) - name_ids)
    if unexpected:
        raise SystemExit(f'BLOCKED: unexpected sentences modified: {unexpected}')
    grew = sorted(k for k in touched if len(after[k]) > len(before[k]))
    if grew:
        raise SystemExit(f'BLOCKED: sentences grew in length: {grew}')
    for sid in removals:
        if not by_id[sid].get('rawText'):
            raise SystemExit(f'BLOCKED: {sid} has no rawText; the ASR original must stay as evidence')

    notice = session['qualityReview']['readerNotice']
    if NOTICE_MARKER not in notice:
        session['qualityReview']['readerNotice'] = notice.rstrip() + NOTICE
        changes.append({'id': None, 'action': 'reader-notice'})
    return changes


def sync_overview(session):
    """Re-sync contentOverview evidence quotes + sourceDigest to the edited body."""
    index = {r['id']: r for r in rows_of(session)}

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


def summary_needs_sync(digest, path=None):
    """True when summary_generation.json still binds an older source digest."""
    p = Path(path or SUMMARY)
    if not p.exists():
        return False
    return json.loads(p.read_text(encoding='utf-8')).get('currentSourceDigest') != digest


def sync_summary_generation(digest, path=None):
    """Point summary_generation.json at the deduplicated body (idempotent)."""
    p = Path(path or SUMMARY)
    if not p.exists():
        return False
    data = json.loads(p.read_text(encoding='utf-8'))
    old = data.get('currentSourceDigest')
    if old == digest:
        return False
    data.setdefault('sourceDigestHistory', []).append(
        {'digest': old, 'supersededBy': digest,
         'reason': 'session_05 ASR duplication pass (apply_asr_dedup)'})
    data['currentSourceDigest'] = digest
    p.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    return True


def transform(session):
    """In-memory transform shared with finalize_session05.py (no disk writes)."""
    changes = apply_to_session(session)
    digest = sync_overview(session)
    session['lastUpdated'] = LAST_UPDATED
    return changes, digest


def main():
    check = '--check' in sys.argv
    original = json.loads(S.read_text(encoding='utf-8'))
    session = json.loads(S.read_text(encoding='utf-8'))
    changes, digest = transform(session)
    if check:
        drift = (json.dumps(original, ensure_ascii=False, sort_keys=True)
                 != json.dumps(session, ensure_ascii=False, sort_keys=True))
        if drift:
            missing = [c for c in changes if c['action'] == 'reader-notice']
            detail = 'reader disclosure missing' if missing else 'body/overview not in sync'
            print(f'DRIFT: {detail}; run without --check')
            return 1
        if summary_needs_sync(digest):
            print('DRIFT: summary_generation.json currentSourceDigest is stale')
            return 1
        print('OK: dedup pass already applied, no drift')
        return 0
    # every guard passed in memory; only now touch the disk
    S.write_text(json.dumps(session, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    synced = sync_summary_generation(digest)
    print(f'applied: {len(changes)} change(s); digest {digest[:20]}…; summary synced={synced}')
    for c in changes:
        print(f'  {c["id"]}: {c["action"]} — {c.get("removed")!r} → {c.get("kept")!r}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
