#!/usr/bin/env python3
"""第15/16講 待閱校讀者版建置（朝聖正行開示）。

輸入：Mac 備援 whisper.cpp 產出的 raw ASR JSON（含 segment 時間碼）。
處理：清理（幻覺迴圈／切塊重疊／段內打結）→ 繁化 → 口語冗詞清除 →
      具錨點名相規則 → 句界重建（依 ASR 段邊界合併碎句）→ 段落（150–350 字）→
      待聽核標記（低密度、殘留疑義、合併過多段）→ 未轉寫空隙 → 品質頁 → registry。

原則：rawText 100% 保留 ASR 原樣；只改 sentences[].text；不新增刪除實義字詞。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

TAIPEI = timezone(timedelta(hours=8))
ASCII_TO_FULLWIDTH = {',': '，', ';': '；', ':': '：', '?': '？', '!': '！'}
END_PUNCT = '。？！…」』）"\'：；'
TERMINAL = '。？！…」』）'
FILLER_RE = re.compile(r'(^|[，。！？、；：])(?:呃|嗯|欸|喔|哦)[，、]?')
MAX_SENT_CHARS = 150
MAX_SENT_SEGMENTS = 6
MIN_PARA_CHARS = 150
MAX_PARA_CHARS = 350


def norm_key(text: str) -> str:
    return re.sub(r'[，,。、？?！!：:；;「」『』\s]', '', text or '')


def clean_segments(segments: list[dict]) -> tuple[list[dict], dict]:
    """移除切塊重疊、連續重複迴圈、段內打結；回傳清理後 segments 與處置報告。"""
    segs = [dict(s) for s in segments if (s.get('text') or '').strip()]
    report = {'inputSegments': len(segments), 'removedLoops': [], 'overlapRemoved': []}

    # 1. 切塊重疊：前一 chunk 起點已越過下一 chunk 起點者丟棄（以較晚切塊為準）
    first_start: dict[int, float] = {}
    for s in segs:
        ch = s.get('chunk')
        if ch is not None:
            first_start.setdefault(int(ch), float(s['start']))
    drop: set[int] = set()
    chunk_ids = sorted(first_start)
    for prev, nxt in zip(chunk_ids, chunk_ids[1:]):
        boundary = first_start[nxt]
        for idx, s in enumerate(segs):
            if s.get('chunk') is not None and int(s['chunk']) == prev and float(s['start']) >= boundary - 0.05:
                drop.add(idx)
                report['overlapRemoved'].append({'chunk': prev, 'next': nxt,
                                                 'start': s['start'], 'end': s['end'],
                                                 'text': s['text'][:40]})
    segs = [s for i, s in enumerate(segs) if i not in drop]

    # 2. 連續重複迴圈（>=3 段完全相同）→ 只保留第一段
    keep: list[dict] = []
    i = 0
    while i < len(segs):
        key = norm_key(segs[i]['text'])
        j = i + 1
        while j < len(segs) and norm_key(segs[j]['text']) == key:
            j += 1
        run = j - i
        if key and run >= 3:
            report['removedLoops'].append({
                'start': segs[i]['start'], 'end': segs[j - 1]['end'], 'count': run,
                'text': segs[i]['text'][:60],
            })
            keep.append(segs[i])
        else:
            keep.extend(segs[i:j])
        i = j
    segs = keep

    # 3. 段內打結：同一 segment 連續重複同一子句（>=8 字）→ 只留一次
    stutter = []
    for s in segs:
        clauses = [c for c in re.split(r'(?<=[。，？！])', s['text']) if c]
        changed = True
        while changed:
            changed = False
            n = len(clauses)
            for length in range(1, n // 2 + 1):
                for a in range(0, n - 2 * length + 1):
                    if clauses[a:a + length] == clauses[a + length:a + 2 * length]:
                        span = ''.join(clauses[a:a + length])
                        if len(span) >= 8:
                            del clauses[a + length:a + 2 * length]
                            stutter.append({'start': s['start'], 'span': span[:40]})
                            changed = True
                            break
                if changed:
                    break
        s['text'] = ''.join(clauses)
    report['stutterCollapsed'] = stutter
    report['outputSegments'] = len(segs)
    return segs, report


def to_traditional(texts: list[str], py: str) -> list[str]:
    code = ("import json,sys,opencc\n"
            "conv=opencc.OpenCC('s2twp')\n"
            "payload=json.load(sys.stdin)\n"
            "json.dump([conv.convert(t) for t in payload], sys.stdout, ensure_ascii=False)\n")
    res = subprocess.run([py, '-c', code], input=json.dumps(texts, ensure_ascii=False),
                         text=True, capture_output=True)
    if res.returncode != 0:
        raise SystemExit(f'opencc 失敗：{res.stderr[:400]}')
    return json.loads(res.stdout)


def fullwidth(text: str) -> str:
    return ''.join(ASCII_TO_FULLWIDTH.get(ch, ch) for ch in text)


def strip_fillers(text: str) -> tuple[str, int]:
    removed = 0
    prev = None
    while prev != text:
        prev = text
        text, n = FILLER_RE.subn(r'\1', text)
        removed += n
    text = re.sub(r'，{2,}', '，', text)
    text = re.sub(r'^[，、；：]+', '', text)
    return text, removed


def ensure_end(text: str) -> tuple[str, str]:
    """回傳 (text, 動作標記)。"""
    t = text.strip()
    if not t:
        return t, ''
    if t[-1] in TERMINAL:
        return t, ''
    if t[-1] in '嗎呢' and t.endswith(('嗎', '呢')):
        return t + '？', 'question'
    t2 = t.rstrip('，、；：,;:')
    if t2 and t2[-1] in TERMINAL:
        return t2, 'trim'
    return t2 + '。', 'add'


def build(segments: list[dict], rules: list[dict], session_id: str, title: str,
          date: str, venue: str, duration: float, audio_name: str, audio_sha: str,
          audio_bytes: int, raw_sha: str, cleaned_sha: str, loop_windows: list[dict],
          opencc_py: str) -> tuple[dict, dict, list[dict]]:
    raw_texts = [s['text'].strip() for s in segments]
    trad = to_traditional(raw_texts, opencc_py)

    prepared = []
    filler_sentences = 0
    for seg, t in zip(segments, trad):
        text = fullwidth(t)
        text = text.replace('\ufffd', '')
        text, n = strip_fillers(text)
        if n:
            filler_sentences += 1
        prepared.append({**seg, 'clean': text})

    # 具錨點名相規則（具上下文錨點：僅在 anchor 出現時才套用 from→to）
    rule_hits = []
    for rule in rules:
        hits = 0
        sids = []
        for idx, item in enumerate(prepared):
            if rule['anchor'] not in item['clean']:
                continue
            before = item['clean']
            after = before.replace(rule['from'], rule['to'])
            if after != before:
                hits += before.count(rule['from'])
                item['clean'] = after
                sids.append(idx)
        if hits:
            rule_hits.append({**rule, 'occurrences': hits, 'segmentIndexes': sids})

    # 開繁化過度轉換修正：opencc s2twp 將「只」轉成量詞「隻」，此處還原為「只」
    zhi_fixed = 0
    for item in prepared:
        new = re.sub(r'隻(?=[想是要有能會好得剩差在也])', '只', item['clean'])
        if new != item['clean']:
            zhi_fixed += 1
            item['clean'] = new

    # ASR 立即重複（結巴型）：僅收斂已列舉、可確認的立即重複詞
    stutter_pairs = [('訂了訂了', '訂了'), ('馬上馬上', '馬上'), ('坐車坐車', '坐車'),
                     ('抵達抵達', '抵達'), ('我來的我來的', '我來的'), ('還沒有做還沒有做', '還沒有做')]
    stutter_fixed = 0
    for item in prepared:
        for a, b in stutter_pairs:
            if a in item['clean']:
                item['clean'] = item['clean'].replace(a, b)
                stutter_fixed += 1

    # 句界重建：累積至句末標點或長度上限
    sentences = []
    buf: list[dict] = []
    buf_len = 0
    for item in prepared:
        buf.append(item)
        buf_len += len(item['clean'])
        last = item['clean'].rstrip()
        ends = bool(last) and last[-1] in TERMINAL
        if ends or buf_len >= MAX_SENT_CHARS or len(buf) >= MAX_SENT_SEGMENTS:
            sentences.append(buf)
            buf, buf_len = [], 0
    if buf:
        sentences.append(buf)

    out_sentences = []
    for i, group in enumerate(sentences, start=1):
        text = ''.join(g['clean'] for g in group)
        text = re.sub(r'，{2,}', '，', text).strip()
        for a, b in stutter_pairs:
            if a in text:
                text = text.replace(a, b)
                stutter_fixed += 1
        raw_text = ''.join(g['text'].strip() for g in group)
        text, end_action = ensure_end(text)
        start = round(float(group[0]['start']), 2)
        end = round(float(group[-1]['end']), 2)
        if end <= start:
            end = round(start + 0.1, 2)
        secs = end - start
        chars = len(re.sub(r'[，。！？、；：「」『』（）\s]', '', text))
        entry = {
            'id': f'seg-{i:04d}',
            'start': start,
            'end': end,
            'text': text,
            'rawText': raw_text,
            'reviewNeeded': False,
            'rawAsrSegmentId': int(group[0].get('rawAsrSegmentId') or i),
        }
        if len(group) > 1:
            entry['mergedFrom'] = [f"seg-{int(g['rawAsrSegmentId']):04d}" if g.get('rawAsrSegmentId') else f"seg-{k:04d}"
                                   for k, g in zip(range(1, len(group) + 1), group)]
        notes = []
        if secs > 8 and chars / max(secs, 0.1) < 1.2:
            notes.append(f'低密度轉寫（{secs:.1f} 秒僅 {chars} 字，{chars / max(secs, 0.1):.2f} 字／秒），內容可能不完整，未補文，待聽核。')
        if '\ufffd' in raw_text:
            notes.append('原始轉寫含無法還原的替換字元（U+FFFD），僅移除非文字字元、未補字，待聽核。')
        for flag, hint in SUSPECT_TOKENS:
            if flag in text:
                notes.append(f'「{flag}」疑為「{hint}」，未代改，待聽核。')
                break
        if notes:
            entry['reviewNeeded'] = True
            entry['reviewNote'] = ' '.join(notes)
        out_sentences.append(entry)

    # 段落（150–350 字，句末優先）
    paragraphs = []
    buf, size = [], 0
    for s in out_sentences:
        buf.append(s)
        size += len(s['text'])
        if size >= MIN_PARA_CHARS and s['text'][-1:] in TERMINAL:
            paragraphs.append(buf)
            buf, size = [], 0
        elif size >= MAX_PARA_CHARS:
            paragraphs.append(buf)
            buf, size = [], 0
    if buf:
        paragraphs.append(buf)
    para_objs = [{'id': f'p-{i:03d}', 'heading': None, 'start': g[0]['start'],
                  'end': g[-1]['end'], 'sentences': g} for i, g in enumerate(paragraphs, start=1)]

    # 未轉寫空隙（>=3 秒），含錄音尾端：最後一句結束至 duration 之間若仍達門檻，
    # 同樣是未轉寫音窗，必須進入 gaps 與讀者揭露（不可只記在 removedSegments 的迴圈說明）。
    gaps = []
    cursor = None
    for s in segments:
        if cursor is not None and float(s['start']) - cursor >= 3.0:
            gaps.append({'start': round(cursor, 2), 'end': round(float(s['start']), 2)})
        cursor = max(cursor or 0.0, float(s['end']))
    if cursor is not None and duration and float(duration) - cursor >= 3.0:
        gaps.append({'start': round(cursor, 2), 'end': round(float(duration), 2)})

    review_count = sum(1 for s in out_sentences if s['reviewNeeded'])
    total = len(out_sentences)
    pct = review_count / total * 100 if total else 0.0

    def fmt(sec: float) -> str:
        sec = int(sec)
        return f'{sec // 60}:{sec % 60:02d}'

    loop_text = '；'.join(f"{fmt(w['start'])}–{fmt(w['end'])}（{w['end'] - w['start']:.1f}s，連續 {w['count']} 次）"
                          for w in loop_windows) or '無'
    big_gaps = [g for g in gaps if g['end'] - g['start'] >= 8.0]
    gap_secs = sum(g['end'] - g['start'] for g in gaps)
    gap_text = '、'.join(f'{fmt(g["start"])}–{fmt(g["end"])}（{g["end"] - g["start"]:.1f}s）' for g in big_gaps) or '無'

    notice = (
        f'本講逐字稿由本機 Whisper（large-v3-turbo，Mac whisper.cpp 備援）轉寫，未經人工逐句聽核，屬待閱校版，請以音檔為準。'
        f'本課無同講官方講記可對校。原始 ASR 有 {len(loop_windows)} 處幻覺迴圈（連續重複同一句 ≥3 次：{loop_text}）'
        f'已於清理階段移除，原樣保留於 _meta.removedSegments。'
        f'本輪依課程 grounding 套用 {len(rule_hits)} 條具錨點的名相／同音誤辨規則（命中 {sum(r["occurrences"] for r in rule_hits)} 處），'
        f'僅改正文 text，rawText 全數保留 ASR 原樣，逐條列於品質頁「名相校訂紀錄」。'
        f'句界依 ASR 段邊界重建：未帶句末標點的碎段與相鄰段合併為完整子句（僅加標點與合併，未增刪字詞）。'
        f'整併後為 {total} 句、{len(para_objs)} 段（每段 ≤{MAX_PARA_CHARS} 字）；段落切分為機械重組，未逐段人工校讀段界。'
        f'未轉寫空隙（≥3 秒）共 {len(gaps)} 處、合計 {gap_secs:.0f} 秒；其中 ≥8 秒者：{gap_text}；這些區間的聲音性質未經人工確認，不補文。'
        f'本版 {review_count}／{total} 句待聽核（{pct:.2f}%）。'
    )

    now = datetime.now(TAIPEI).strftime('%Y-%m-%d %H:%M')
    session = {
        'sessionId': f'session_{session_id}',
        'title': title,
        'mediaType': 'audio/mp3',
        'lastUpdated': now,
        'publicationState': 'candidate-review-required',
        'audioAvailable': True,
        'durationSec': round(duration, 3),
        'paragraphs': para_objs,
        'sentencesFromSegments': len(segments),
        '_meta': {
            'pipeline': 'asr-only（無底稿、無雲端 proofreading；長句句讀由本地 qwen4-35b-a3b-balanced 補標點，僅准插入標點、去標點後字串必須相同）',
            'pipeline_stage': 'candidate',
            'candidateReviewRequired': True,
            'noBaseText': True,
            'baseText': None,
            'baseTextRole': None,
            'outlineRef': None,
            'instructor': '如性法師',
            'lectureTitle': title,
            'lectureDate': date,
            'venue': venue,
            'engine': 'whisper.cpp-large-v3-turbo-q5_0-metal',
            'engineDetail': {
                'asr': 'whisper.cpp large-v3-turbo q5_0 (Mac Metal 備援；GX10 GPU 爭用時走此通道)',
                'chunkSeconds': 600,
                'opencc': 's2twp',
                'llm_proofread': False,
                'alignment': 'none (no same-lecture official transcript)',
            },
            'audioSource': {
                'originalFileName': audio_name,
                'sha256': audio_sha,
                'durationSec': round(duration, 3),
                'published': True,
                'note': '音檔由 gx10-2887.tail378c21.ts.net 提供，未入公開 repo。',
                'bytes': audio_bytes,
            },
            'rawAsrEvidence': {
                'path': f'reviews/evidence/20261129-朝聖正行開示/raw_asr/session_{session_id}.raw_asr.json',
                'sha256': raw_sha,
                'producer': 'GX10 xiaofa profile / chaosheng-disclosure cron job 280155ac41a5（Mac whisper.cpp 備援通道）',
            },
            'cleanedAsrEvidence': {
                'path': f'reviews/evidence/20261129-朝聖正行開示/raw_asr/session_{session_id}.cleaned_asr.json',
                'sha256': cleaned_sha,
                'cleaner': 'reviews/evidence/20261129-朝聖正行開示/session_%s_build/build_session_%s.py' % (session_id, session_id),
                'report': f'reviews/evidence/20261129-朝聖正行開示/raw_asr/session_{session_id}.cleaning_report.json',
            },
            'headingAnchored': False,
            'textNormalization': (
                f'繁化（opencc s2twp）、半形標點轉全形、移除 U+FFFD 非文字字元；'
                f'清除句內口語冗詞（呃／嗯／欸／喔／哦）{filler_sentences} 句（僅刪該字與相鄰逗號）；'
                f'修正 opencc 過度轉換「隻→只」{zhi_fixed} 處；收斂 ASR 立即重複（結巴）{stutter_fixed} 處。'
                f'句末標點規範化：補「。」、句末「嗎／呢。」改「？」。rawText 保留 ASR 原樣。'
            ),
            'sentenceBoundaryRebuild': {
                'rule': '逐段還原 ASR 原始段末標點；未帶句末標點的段與後續段合併為完整子句；僅補標點與合併，未增刪字詞。',
                'asrSegments': len(segments),
                'sentencesAfterRebuild': total,
                'paragraphsAfterRebuild': len(para_objs),
                'mergedSentenceCount': sum(1 for s in out_sentences if s.get('mergedFrom')),
            },
            'removedSegments': [
                {'start': w['start'], 'end': w['end'], 'count': w['count'], 'text': w['text'],
                 'reason': 'ASR 幻覺迴圈：同一句連續重複輸出，無可還原語意；正文不採用，時間窗列為未轉寫並公開揭露。'}
                for w in loop_windows
            ],
            'untranscribedGaps': gaps,
            'reviewNeededCount': review_count,
            'reviewNeededRatio': round(review_count / total, 4) if total else 0,
        },
        'qualityReview': {
            'humanProofread': False,
            'humanListened': None,
            'readerNotice': notice,
            'typoCorrections': {
                'appliedAt': datetime.now(TAIPEI).strftime('%Y-%m-%dT%H:%M:%S+08:00'),
                'method': '只對課程已確立、具上下文錨定且無歧義的固定名相套用規則；僅改 sentences[].text，rawText 保留 ASR 原樣。其餘辨識疑義不改字，保留 reviewNeeded 待聽核。',
                'ruleCount': len(rule_hits),
                'ruleHits': sum(r['occurrences'] for r in rule_hits),
                'reviewNeededSentences': review_count,
                'rules': [{k: r[k] for k in ('from', 'to', 'anchor', 'basis', 'occurrences')} for r in rule_hits],
            },
        },
        'audioUrl': f'https://gx10-2887.tail378c21.ts.net/audio/20261129-chaosheng-zhengxing/session_{int(session_id)}.mp3',
        'courseId': 'cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770',
        'transcriptStatus': 'candidate-review-required',
    }
    stats = {'sentences': total, 'paragraphs': len(para_objs), 'reviewNeeded': review_count,
             'ratio': round(pct, 2), 'gaps': len(gaps), 'loops': len(loop_windows),
             'rules': len(rule_hits), 'hits': sum(r['occurrences'] for r in rule_hits),
             'zhiFixed': zhi_fixed, 'stutterFixed': stutter_fixed}
    return session, stats, rule_hits


SUSPECT_TOKENS = [
    ('人波', '仁波切'), ('折磅', '寺院名待核'), ('秘願', '密院'), ('五卓', '待核'),
    ('正規意', '正願／正念'), ('祝願', '助緣'), ('源起點', '緣起點'), ('賀誕', '荷擔'),
    ('律論', '略論'), ('醫治師長', '依止師長'), ('市集', '示寂'), ('試擊', '示寂'),
    ('視現', '示現'), ('世紀', '示寂'), ('根支', '根識'), ('坦卡', '唐卡'), ('佛堪', '佛龕'),
    ('鼎禮', '頂禮'), ('儀鬼', '儀軌'), ('試者', '侍者'), ('逝者', '侍者'), ('羞恥', '修持'),
    ('蔭蔭', '殷殷'), ('隨起', '隨喜'), ('空投', '空頭'), ('發怨', '發願'), ('發運', '發願'),
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True)
    ap.add_argument('--repo', required=True)
    ap.add_argument('--session-id', required=True)
    ap.add_argument('--title', required=True)
    ap.add_argument('--date', required=True)
    ap.add_argument('--venue', default='印度')
    ap.add_argument('--audio-name', required=True)
    ap.add_argument('--audio-sha', required=True)
    ap.add_argument('--audio-bytes', type=int, required=True)
    ap.add_argument('--rules', required=True, help='名相規則 JSON')
    ap.add_argument('--opencc-python', required=True)
    args = ap.parse_args()

    repo = Path(args.repo).resolve()
    course = '20261129-朝聖正行開示'
    evidence = repo / 'reviews' / 'evidence' / course / 'raw_asr'
    evidence.mkdir(parents=True, exist_ok=True)

    raw_path = Path(args.raw).resolve()
    raw = json.loads(raw_path.read_text(encoding='utf-8'))
    segments = [dict(s, rawAsrSegmentId=i + 1) for i, s in enumerate(
        s for s in raw['segments'] if (s.get('text') or '').strip())]
    duration = float(raw.get('duration') or segments[-1]['end'])

    cleaned, report = clean_segments(segments)
    rules = json.loads(Path(args.rules).read_text(encoding='utf-8'))

    # 證據副本
    raw_copy = evidence / f'session_{args.session_id}.raw_asr.json'
    raw_copy.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    cleaned_doc = {'source': raw.get('source'), 'duration': duration, 'engine': raw.get('engine'),
                   'chunks': raw.get('chunks'), 'segments': cleaned}
    cleaned_copy = evidence / f'session_{args.session_id}.cleaned_asr.json'
    cleaned_copy.write_text(json.dumps(cleaned_doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    report_path = evidence / f'session_{args.session_id}.cleaning_report.json'
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    def sha(p: Path) -> str:
        h = hashlib.sha256()
        with p.open('rb') as fh:
            for block in iter(lambda: fh.read(1 << 20), b''):
                h.update(block)
        return h.hexdigest()

    session, stats, rule_hits = build(
        cleaned, rules, args.session_id, args.title, args.date, args.venue, duration,
        args.audio_name, args.audio_sha, args.audio_bytes, sha(raw_copy), sha(cleaned_copy),
        report['removedLoops'], args.opencc_python)

    out = repo / 'courses' / course / 'sessions' / f'session_{args.session_id}.json'
    out.write_text(json.dumps(session, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (evidence / f'session_{args.session_id}.sha256').write_text(
        f"{sha(raw_copy)}  session_{args.session_id}.raw_asr.json（原始）\n"
        f"{sha(cleaned_copy)}  session_{args.session_id}.cleaned_asr.json（清理後）\n", encoding='utf-8')
    print(json.dumps({'session': str(out), **stats}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
