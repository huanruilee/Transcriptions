#!/usr/bin/env python3
"""Local release workflow checks, not cryptographic authorization or browser automation.

No test/review/browser invocation, staging, publication or notification sending. Inputs
are evidence supplied by the operator, not independently authenticated observations.
Use a fresh output directory per pack attempt. Capture visible reader/download-button
behavior in a real browser BEFORE verify-reader; this checks only supplied artifacts.
Preparation is not formal approval; docs/TRANSCRIPTION_WORKFLOW.md is authoritative.
Strict preparation does not require global human-listening/proofreading flags:
user-confirmed reading scope is distinct from full-audio listening. Supply confirmer,
date, version, confirmed scope and remaining limitations for independent final review.
"""
import argparse
import copy
from dataclasses import dataclass
from decimal import Decimal
import importlib.util
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import runpy
import stat
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

_spec = importlib.util.spec_from_file_location('codex_gate', Path(__file__).with_name('transcription-codex-review.py'))
assert _spec is not None and _spec.loader is not None
gate = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gate)
VITEST = runpy.run_path(str(Path(__file__).with_name('transcription-vitest-evidence.py')))
REQUIRED = ['reading-quality', 'strict', 'summaries', 'npm-test', 'v2', 'golden', 'build', 'human-review-package']
VERSION = 1
SHARDED_TYPE = 'sharded_release_packet'
SHARDED_VERSION = 1
SHARD_DIR = 'shards'
DEFAULT_SHARD_BYTES = 192000
LECTURE08_SOURCE = 'courses/20261129-朝聖正行開示/sessions/session_08.json'
TARGET_READING_QUALITY = 'target_session_reading_quality'


class TargetMismatch(ValueError):
    pass


def encoded(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def seal(obj):
    obj = dict(obj)
    obj['integrity_sha256'] = gate.digest(encoded(obj))
    return obj


def load(path, sealed=False, read=None):
    def pairs(items):
        result = {}
        for k, v in items:
            if k in result:
                raise ValueError('duplicate JSON key')
            result[k] = v
        return result
    obj = json.loads(Path(path).read_bytes() if read is None else read(path), object_pairs_hook=pairs,
                     parse_constant=lambda _: (_ for _ in ()).throw(ValueError('nonfinite JSON')))
    if not isinstance(obj, dict):
        raise ValueError('expected JSON object')
    if sealed:
        raw = dict(obj)
        sha = raw.pop('integrity_sha256', None)
        if sha != gate.digest(encoded(raw)):
            raise ValueError('integrity mismatch (workflow checksum, not authentication)')
    return obj


def safe_path(value):
    if not isinstance(value, str) or not value or '\\' in value or any(ord(c) < 32 for c in value):
        raise ValueError('invalid relative POSIX path')
    p = PurePosixPath(value)
    if p.is_absolute() or p.as_posix() != value or any(x in ('', '.', '..') for x in value.split('/')):
        raise ValueError('invalid relative POSIX path')
    for part in p.parts:
        low = part.lower()
        if low in ('.git', '.env', 'auth.json', 'credentials.json', 'id_rsa', 'id_ed25519') or low.startswith('.env.') or low.endswith(('.pem', '.key')):
            raise ValueError('sensitive filename')
    return p


def scope(course, session):
    c, s = safe_path(course), safe_path(session)
    if len(c.parts) != 2 or c.parts[0] != 'courses' or len(s.parts) != 2 or s.parts[0] != 'sessions' or s.suffix != '.json':
        raise ValueError('expected courses/<folder> and sessions/<file>.json')
    return str(c / s)


def lecture08_candidate(source, mode):
    return source == LECTURE08_SOURCE and mode == 'candidate'


def outside(path, repo):
    path = Path(path).resolve()
    if path.is_relative_to(Path(repo).resolve()):
        raise ValueError('output must be outside source worktree')
    return path


def atomic_bytes(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix='.release-', dir=path.parent)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def save(path, obj):
    atomic_bytes(path, encoded(obj) + b'\n')


def binding(path, read=None):
    path = Path(path).resolve() if read is None else Path(path).absolute()
    safe_path(path.name)
    raw = path.read_bytes() if read is None else read(path)
    gate.assert_safe(raw)
    return {'path': str(path), 'sha256': gate.digest(raw)}


def repository(repo):
    repo = Path(repo).resolve()
    actual = Path(gate.git(repo, 'rev-parse', '--show-toplevel').decode().strip()).resolve()
    if actual != repo:
        raise ValueError('--repo must identify the actual worktree root')
    return repo


def allowed_files(repo, values, git=gate.git):
    """Finite exact indexed file exceptions, under the contract's authorization ref."""
    if not isinstance(values, list):
        raise ValueError('allowed_derivatives must be a list')
    seen = set()
    for value in values:
        safe_path(value)
        if any(c in value for c in '*?[]') or value in seen:
            raise ValueError('duplicate or wildcard allowed path')
        seen.add(value)
        entries = git(repo, 'ls-files', '--stage', '-z', '--', value).decode().split('\0')
        entries = list(filter(None, entries))
        if len(entries) != 1:
            raise ValueError('allowed path must be an exact indexed file')
        metadata, actual = entries[0].split('\t', 1)
        mode, _, stage = metadata.split()
        if actual != value or mode not in ('100644', '100755') or stage != '0':
            raise ValueError('allowed path must be an ordinary indexed file')
    return list(values)


def plan(repo, course, session, mode, authorization_ref, out, allow_path=None):
    repo = repository(repo)
    scope(course, session)
    if mode not in ('candidate', 'strict') or not isinstance(authorization_ref, str) or not authorization_ref.strip():
        raise ValueError('explicit mode and supplied authorization reference required')
    gate.git(repo, 'rev-parse', '--show-toplevel')
    obj = seal({'version': VERSION, 'type': 'release_contract', 'repo': str(repo),
                'course': course, 'session': session, 'mode': mode,
                'allowed_derivatives': allowed_files(repo, [] if allow_path is None else allow_path),
                'authorization_ref': authorization_ref, 'authorization_verified': False,
                'created_at': time.time(), 'required_tests': REQUIRED,
                'reviews': ['content', 'evidence', 'reader'],
                'reader_acceptance': 'early preview and deployed real browser + visible native download capture; artifact checks only',
                'strict_policy': 'No unresolved source gaps/pending sentences; never relaxed by candidate authorization'})
    gate.assert_safe(encoded(obj))
    save(outside(out, repo), obj)
    return obj


def contract(path, repo, read=None, git=gate.git):
    obj = load(path, True, read)
    if obj.get('version') != VERSION or obj.get('type') != 'release_contract' or obj.get('repo') != str(repo) or obj.get('required_tests') != REQUIRED or obj.get('mode') not in ('candidate', 'strict') or not obj.get('authorization_ref', '').strip() or obj.get('authorization_verified') is not False:
        raise ValueError('invalid contract')
    scope(obj['course'], obj['session'])
    allowed_files(repo, obj.get('allowed_derivatives', []), git)
    return obj


def indexed(repo, tree, name, git=gate.git):
    safe_path(name)
    entry = git(repo, 'ls-tree', '-z', tree, '--', name).decode().rstrip('\0')
    if not entry:
        raise ValueError('missing indexed source: ' + name)
    mode, kind, rest = entry.split(' ', 2)
    sha, actual = rest.split('\t', 1)
    # -z prevents Git quotePath escaping of Chinese pathnames.
    if mode not in ('100644', '100755') or kind != 'blob' or actual != name:
        raise ValueError('source must be an ordinary index blob')
    raw = git(repo, 'cat-file', 'blob', sha)
    gate.assert_safe(raw)
    return {'path': name, 'git_blob': sha, 'sha256': gate.digest(raw)}, raw


def sentences(source):
    result = list(source.get('sentences', []))
    for paragraph in source.get('paragraphs', []):
        result.extend(paragraph.get('sentences', []))
    if not result or any(not isinstance(s, dict) or not isinstance(s.get('id'), str) or not isinstance(s.get('text'), str) or not s['text'].strip() for s in result):
        raise ValueError('missing sentence IDs/text')
    if len({s['id'] for s in result}) != len(result):
        raise ValueError('duplicate sentence IDs')
    return result


def clock(value):
    if isinstance(value, bool) or not isinstance(value, (float, int, Decimal)):
        raise ValueError('invalid gap endpoint')
    d = Decimal(str(value))
    if not d.is_finite() or d < 0:
        raise ValueError('invalid gap endpoint')
    minutes = int(d // 60)
    seconds = format(d % 60, 'f')
    if '.' in seconds:
        seconds = seconds.rstrip('0').rstrip('.')
    if d % 60 < 10:
        seconds = '0' + seconds
    return f'{minutes}:{seconds}'


def gap_ranges(gaps):
    result = []
    for gap in gaps:
        start, end = gap['start'], gap['end']
        a, b = clock(start), clock(end)
        if Decimal(str(end)) <= Decimal(str(start)):
            raise ValueError('invalid gap ordering')
        result.append(a + '–' + b)
    return result


def norm(text):
    # Only rendering whitespace changes are tolerated, never punctuation/date repair.
    return re.sub(r'\s+', '', text)


def source_summary(source):
    ss = sentences(source)
    quality = source.get('qualityReview', {})
    if not isinstance(quality, dict):
        raise ValueError('invalid qualityReview')
    notice = quality.get('readerNotice', source.get('readerNotice'))
    if not isinstance(notice, str) or not notice.strip() or not isinstance(source.get('lastUpdated'), str) or not source['lastUpdated'].strip():
        raise ValueError('source requires actual readerNotice and lastUpdated')
    speaker = source.get('_meta', {}).get('speakerMarking', {})
    gaps = speaker.get('untranscribedGaps', [])
    ranges = gap_ranges(gaps)
    if 'untranscribedGapCount' in speaker and (type(speaker['untranscribedGapCount']) is not int or speaker['untranscribedGapCount'] != len(gaps)):
        raise ValueError('inconsistent source gap count')
    pending = [s for s in ss if s.get('reviewNeeded') is True]
    digest_value, digest_location = None, None
    for location, container in (('sourceDigest', source),
                                ('contentOverview.sourceDigest', source.get('contentOverview', {})),
                                ('_meta.sourceDigest', source.get('_meta', {}))):
        if isinstance(container, dict) and 'sourceDigest' in container:
            digest_value, digest_location = container['sourceDigest'], location
            break
    # Bind heading text AND its location to the indexed source, not arbitrary TXT
    # lines. Older packets lack this field and validate_packet requires repacking.
    headings = []
    speaker_fallbacks = {}
    position = len(source.get('sentences', []))
    for paragraph in source.get('paragraphs', []):
        items = paragraph.get('sentences', [])
        heading = paragraph.get('heading')
        if heading is not None and not isinstance(heading, str):
            raise ValueError('unsupported source paragraph heading')
        if items and heading and heading.strip():
            headings.append({'before_sentence': position, 'text': heading.strip()})
        # App.vue supplies sentence.speaker || paragraph.speaker to the exporter.
        # Keep original sentence objects intact; bind only actual fallback values.
        if paragraph.get('speaker'):
            for sentence in items:
                if not sentence.get('speaker'):
                    speaker_fallbacks[sentence['id']] = paragraph['speaker']
        position += len(items)
    return {'publicationState': source.get('publicationState'), 'qualityReview': quality,
            'readerNotice': notice, 'lastUpdated': source['lastUpdated'],
            'sourceDigest': digest_value, 'sourceDigestLocation': digest_location,
            'speakerMarking': speaker, 'gap_ranges': ranges,
            'counts': {'sentences': len(ss), 'pending': len(pending), 'gaps': len(gaps)},
            'pending_sentences': pending, 'sentences': ss, 'paragraph_headings': headings,
            'sentence_speaker_fallbacks': speaker_fallbacks}


def policy(summary, mode, check_disclosures=True):
    pub, q = summary['publicationState'], summary['qualityReview']
    status = pub.get('transcriptStatus') if isinstance(pub, dict) else pub
    if not isinstance(status, str) or not status.strip():
        raise ValueError('missing publication status')
    if mode == 'candidate':
        if status != 'candidate-review-required':
            raise ValueError('candidate status ambiguous or claimed final')
        # Missing humanListened is legitimate, but a positive human claim is not.
        for obj in (q, pub if isinstance(pub, dict) else {}):
            for key in ('humanProofread', 'humanListened', 'humanVerified'):
                if obj.get(key) is not None and obj.get(key) is not False:
                    raise ValueError('candidate conflicts with human verification claim')
        notice = summary['readerNotice']
        if not (re.search(r'(?:尚未|未經|非)人工', notice) and re.search(r'待閱校|候選|candidate', notice, re.I)) and not (re.search(r'not human|not been human|no human', notice, re.I) and re.search(r'candidate', notice, re.I)):
            raise ValueError('candidate requires explicit public no-human and candidate notice')
    elif mode == 'strict':
        if re.search(r'待閱校|候選|candidate|not human|no human|尚未經人工|未經人工|非人工聽核定稿', summary['readerNotice'], re.I):
            raise ValueError('strict public notice conflicts with confirmed status')
        # §6 permits explicit user-confirmed reading scope without full listening.
        # Do not manufacture global flags. This preparer cannot authenticate humans;
        # the independent strict reviewer still requires confirmation provenance.
        if status == 'candidate-review-required' or summary['counts']['pending'] or summary['counts']['gaps']:
            raise ValueError('strict unresolved source; cannot relax')
    else:
        raise ValueError('invalid mode')
    if not check_disclosures:
        return
    notice = norm(summary['readerNotice'])
    for token in summary['gap_ranges'] + [s['id'] for s in summary['pending_sentences']]:
        if norm(token) not in notice:
            raise ValueError('private-only/missing public disclosure: ' + token)


def test_evidence(path, current, read=None):
    obj = load(path, read=read)
    if any(obj.get(k) != v for k, v in current.items()):
        raise ValueError('stale HEAD/tree/diff test evidence')
    entries = obj.get('tests')
    if not isinstance(entries, list) or len(entries) != len(REQUIRED) or sorted(e.get('name', '') for e in entries) != sorted(REQUIRED):
        raise ValueError('all eight tests required exactly once')
    result = []
    for entry in entries:
        cmd = entry.get('command')
        if type(entry.get('exit_code')) is not int or entry['exit_code'] != 0 or not isinstance(cmd, list) or not cmd or any(not isinstance(x, str) or not x.strip() for x in cmd):
            raise ValueError('failed test or missing actual command argv')
        log = Path(entry['log'])
        if not log.is_absolute():
            log = Path(path).resolve().parent / log
        bound = binding(log, read)
        raw = log.read_bytes() if read is None else read(log)
        if not raw.strip():
            raise ValueError('empty test log')
        # Explicitly excerpt logs only. Staged diff and supplied source never truncated.
        excerpt = raw.decode('utf-8', errors='strict')[:700]
        result.append({'name': entry['name'], 'command': cmd, 'exit_code': 0,
                       'log': bound, 'summary_excerpt': excerpt, 'excerpt_only': True})
    return result


@dataclass
class _TapScope:
    rows: int = 0
    pending: str | None = None
    planned: bool = False


def node_tap_totals(output, name):
    """Validate the Node TAP reporter's successful-run format, not arbitrary TAP."""
    keys = ('tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo')
    duration = r'[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?'
    # Node escapes literal hashes and backslashes in names and directive reasons.
    atom = r'(?:\\.|[^\\#])'
    row = re.compile(rf'ok ([1-9][0-9]*) - ({atom}+?)( # SKIP(?: {atom}*)?)?')
    # Reporter diagnostics may start with a summary word (e.g. "tests are starting").
    # Reserve only complete numeric control lines; validate the final block separately.
    summary = re.compile(r'# (?:(?:' + '|'.join(keys) + r') [0-9]+|duration_ms ' + duration + r')')
    lines = [line for raw in output.split('\n') if (line := raw.removesuffix('\r')).strip(' \t')]

    def invalid(detail):
        return ValueError(f'formal test {name}: invalid Node TAP ({detail})')

    def require(condition, detail):
        if not condition:
            raise invalid(detail)

    def diagnostic(line):
        return line.startswith('# ') and not line.startswith('# Subtest:') and not summary.fullmatch(line)

    i = 0
    if name == 'npm-test' and lines and lines[0].startswith('> '):
        require(len(lines) >= 2 and re.fullmatch(r'> \S+ test', lines[0]) and
                lines[1].startswith('> node '), 'invalid npm test preamble')
        i = 2
    while i < len(lines) and diagnostic(lines[i]):
        i += 1
    require(i < len(lines) and lines[i] == 'TAP version 13', 'missing TAP header')
    i += 1

    scopes = [_TapScope()]
    totals = dict.fromkeys(keys, 0)
    while i < len(lines) and not scopes[0].planned:
        indent = len(lines[i]) - len(lines[i].lstrip(' '))
        line = lines[i][indent:]
        i += 1
        if diagnostic(line):
            # File stdout/stderr is reported as root comments even during a subtest.
            continue
        depth = len(scopes) - 1
        level, extra = divmod(indent, 4)
        require(not extra, 'invalid control indentation')
        if level < depth:
            require(level == depth - 1 and scopes[-1].planned and row.fullmatch(line),
                    'nested scope must end with its own plan before the parent result')
            scopes.pop()
        elif level > depth:
            require(level == depth + 1 and scopes[-1].pending is not None and
                    not scopes[-1].planned and line.startswith('# Subtest: '), 'unexpected nested scope')
            scopes.append(_TapScope())
        current = scopes[-1]
        require(not current.planned, 'control after scope plan')
        if line.startswith('# Subtest: '):
            require(current.pending is None and len(line) > len('# Subtest: '), 'unmatched subtest start')
            current.pending = line.removeprefix('# Subtest: ')
        elif line.startswith('1..'):
            require(current.pending is None and current.rows > 0 and line == f'1..{current.rows}',
                    'missing or inconsistent scope results/plan')
            current.planned = True
        else:
            result = row.fullmatch(line)
            if result is None:
                raise invalid('failed result or unexpected control')
            number, title, skipped = result.groups()
            require(title == current.pending and number == str(current.rows + 1),
                    'unmatched or out-of-sequence result')
            current.pending = None
            current.rows += 1

            # Successful Node rows carry a diagnostic block identifying the result as
            # a test (including parents with child tests) or a suite. Suite SKIP
            # directives do not contribute to Node's skipped-test count.
            pad = ' ' * (indent + 2)
            require(i + 3 < len(lines) and lines[i] == pad + '---' and
                    re.fullmatch(pad + r'duration_ms: ' + duration, lines[i + 1]) and
                    lines[i + 2] in (pad + "type: 'suite'", pad + "type: 'test'") and
                    lines[i + 3] == pad + '...', 'missing or invalid result details')
            if lines[i + 2] == pad + "type: 'suite'":
                totals['suites'] += 1
            else:
                totals['tests'] += 1
                totals['skipped' if skipped else 'pass'] += 1
            i += 4

    require(scopes[0].planned and totals['pass'] > 0, 'missing final plan or passing test')
    for key in keys:
        require(i < len(lines) and lines[i] == f'# {key} {totals[key]}', f'inconsistent {key} summary')
        i += 1
    require(i < len(lines) and re.fullmatch(r'# duration_ms ' + duration, lines[i]), 'missing final duration')
    i += 1
    # Some local capture wrappers append a process status. If present, it must
    # agree with the independently required manifest exit code, never replace it.
    require(lines[i:] in ([], ['EXIT_CODE=0']), 'unexpected output or exit status after final summary')
    return totals


READING_METRICS = frozenset('totalSentences emptySentences fillerOnlySentences missingEndPunct '
                            'missingEndPunctRatio shortFragments shortFragmentRatio hallucinationMatches '
                            'trailingConnectiveMatches paragraphCount maxParagraphSentences correctionsPending '
                            'hallucinationSuspects discussionTopicCount warningCount'.split())
READING_RADAR_RULES = {
    'Y1_SUSPECT_CHOPPED_CLAUSE': (set(), {'FIX', 'MERGE_NEXT', 'KEEP'}),
    'Y2_SUSPECT_QUESTION_PERIOD': (set(), {'FIX', 'KEEP'}),
    'Y3_SUSPECT_HEADING_DRIFT': ({'heading', 'paragraphId'}, {'KEEP', 'RELOCATE_HEADING'}),
    'Y4_SUSPECT_HOMOPHONE_TERM': (set(), {'FIX', 'KEEP'}),
    'Y5_SUSPECT_SPEAKER_MIX': ({'paragraphId'}, {'KEEP', 'SPLIT_SPEAKER_PARAGRAPH'}),
}


def validate_target_reading_shape(target, session):
    """Validate only producer-defined fields before serializing them to transport."""
    metrics = target['metrics']
    ratios = {'missingEndPunctRatio', 'shortFragmentRatio'}
    card_keys = {'id', 'ruleCode', 'prev', 'cur', 'next', 'hint', 'allowedActions'}

    def valid_card(card):
        rule_code = card.get('ruleCode')
        if not isinstance(rule_code, str):
            return False
        rules = rule_code.split('+')
        if len(set(rules)) != len(rules) or any(rule not in READING_RADAR_RULES for rule in rules):
            return False
        fields, actions = set(card_keys), set()
        for rule in rules:
            extra, allowed = READING_RADAR_RULES[rule]
            fields.update(extra)
            actions.update(allowed)
        offered = card.get('allowedActions')
        return (set(card) == fields and
                all(isinstance(v, str) for k, v in card.items() if k != 'allowedActions') and
                isinstance(offered, list) and all(isinstance(v, str) for v in offered) and
                len(offered) == len(actions) and set(offered) == actions)

    valid = (target.get('sessionId') == Path(session).stem and set(metrics) == READING_METRICS and
             all((type(v) in (int, float) and 0 <= v <= 1) if k in ratios else
                 (type(v) is int and v >= 0) for k, v in metrics.items()) and
             all(set(x) == {'code', 'sentenceId', 'message'} and x['code'] in READING_RADAR_RULES
                 for x in target['warnings']) and
             all(valid_card(x) for x in target['radarCards']))
    if not valid:
        raise ValueError('formal test reading-quality: invalid target producer schema')


def formal_test_evidence(packet, contract, inputs, git, cap):
    """Derive formal reviewer evidence from the already snapshot-checked logs.

    This validates argv and result controls, not the origin of an operator log.
    """
    course = contract['course']
    session = scope(course, contract['session'])
    commands = {
        'reading-quality': ['node', 'scripts/audit_reading_quality.mjs', course, '--json'],
        'strict': ['node', 'scripts/check_session.mjs', '--file', session, '--strict'],
        'summaries': ['npm', 'run', 'summaries:audit'],
        'npm-test': ['npm', 'test'],
        'v2': ['npm', 'run', 'test:v2'],
        'golden': ['node', '--test', 'tests/acceptance/goldenStandard.test.js'],
        'build': ['npm', 'run', 'build:v2'],
        'human-review-package': ['python3', 'scripts/build_human_review_package.py', '--check'],
    }

    def checked(condition, name, detail='inconsistent or missing success output'):
        if not condition:
            raise ValueError(f'formal test {name}: {detail}')

    def json_output(text, npm_header=None):
        if npm_header and text.lstrip().startswith('>'):
            text = re.sub(r'^\s*> [^\r\n]+\r?\n> ' + re.escape(npm_header) + r'\r?\n', '', text, count=1)
        return load('', read=lambda _: text)

    results = []

    def append_evidence(evidence):
        results.append(evidence)
        checked(len(encoded(results)) <= cap, evidence['name'],
                'required evidence exceeds the prompt byte cap; no truncation')

    for entry in packet['test_evidence']:
        name, bound = entry['name'], entry['log']
        structured_v2 = name == 'v2' and entry['command'] == VITEST['ARGV']
        checked(structured_v2 or entry['command'] == commands[name], name, 'argv does not match the required scoped command')
        checked(type(entry.get('exit_code')) is int and entry['exit_code'] == 0,
                name, 'missing or unsuccessful recorded exit code')
        raw = inputs[Path(bound['path'])]
        text = raw.decode('utf-8')
        evidence: dict = dict(name=name, command=entry['command'], exit_code=entry['exit_code'],
                              log_sha256=bound['sha256'], log_bytes=len(raw))
        if structured_v2:
            evidence.update(VITEST['validate'](text, len(raw)))
            append_evidence(evidence)
            continue
        # Do not let the historical 700-character excerpt hide failure controls.
        output = re.sub(r'\x1b\[[0-9;]*m', '', text)
        checked(not re.search(r'\bHARD[\s_-]+RED\b|\[(?:RED|FAIL)\]|STRICT_CHECK_FAILED|'
                              r'^\s*(?:npm (?:ERR!|error)\b|not ok\b|FAIL\s|Error:)',
                              output, re.I | re.M), name)
        if name == 'reading-quality':
            report = json_output(text)
            directory = report.get('courseDir')
            sessions, sources = report.get('sessions'), report.get('sourceTexts')
            if not (report.get('ok') is True and report.get('errors') == [] and
                    isinstance(directory, str) and directory.endswith('/' + course) and
                    isinstance(sessions, list) and sessions and isinstance(sources, list)):
                raise ValueError('formal test reading-quality: missing or failed course report')
            paths = git(Path(packet['repo']), 'ls-tree', '-r', '--name-only', '-z', packet['state']['tree'],
                        course + '/sessions/', course + '/source_text/').decode().split('\0')
            for reports, folder, pattern in ((sessions, 'sessions', r'session_.*\.json'),
                                             (sources, 'source_text', r'.*\.txt')):
                prefix = f'{course}/{folder}/'
                expected = sorted(p[len(prefix):] for p in paths if p.startswith(prefix) and
                                  '/' not in p[len(prefix):] and re.fullmatch(pattern, p[len(prefix):]))
                checked(all(isinstance(r, dict) and r.get('ok') is True for r in reports) and
                        [r.get('file') for r in reports] == expected, name, 'missing or failed course audit entries')
                if folder == 'sessions':
                    checked(Path(session).name in expected, name, 'selected session was not audited')
            for item in sessions:
                metrics, warnings, cards = (item.get(k) for k in ('metrics', 'warnings', 'radarCards'))
                if not (item.get('violations') == [] and isinstance(cards, list) and
                        isinstance(metrics, dict) and isinstance(warnings, list) and
                        type(metrics.get('warningCount')) is int and metrics['warningCount'] == len(warnings)):
                    raise ValueError('formal test reading-quality: incomplete or failed session report')
                checked(all(isinstance(w, dict) and all(isinstance(w.get(k), str) and w[k] for k in
                            ('code', 'sentenceId', 'message')) for w in warnings) and
                        all(isinstance(c, dict) and all(isinstance(c.get(k), str) and c[k] for k in
                            ('id', 'ruleCode', 'hint')) for c in cards), name)
                checked({(w['sentenceId'], w['code']) for w in warnings} ==
                        {(c['id'], code) for c in cards for code in c['ruleCode'].split('+')},
                        name, 'incomplete warning/radar evidence')
            checked(all(type(r.get('nonNfkcCount')) is int and r['nonNfkcCount'] == 0 and
                        r.get('samples') == [] for r in sources), name)
            if lecture08_candidate(session, contract['mode']):
                # Only project after validating the full original against the index.
                # Bind two different artifacts: the original log and the canonical
                # projection. Only the latter may be put into transport units.
                checked(gate.digest(raw) == bound['sha256'], name, 'original log digest mismatch')
                target = next(item for item in sessions if item['file'] == Path(session).name)
                validate_target_reading_shape(target, session)
                projection = encoded({k: target[k] for k in
                                      ('file', 'sessionId', 'ok', 'metrics', 'violations', 'warnings', 'radarCards')})
                evidence.update(kind=TARGET_READING_QUALITY, text=projection.decode('utf-8'),
                                projection_bytes=len(projection), projection_sha256=gate.digest(projection))
                append_evidence(evidence)
                continue
        elif name == 'strict':
            report = json_output(text)
            checked(report.get('sessionFile') == session, name)
            for key, limit in (('noEndPunctPct', 5), ('shortFragmentPct', 2), ('maxParaOver35', 1)):
                value = report.get(key)
                checked(isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value < limit, name)
            flags = report.get('qualityFlags')
            checked(isinstance(flags, dict) and all(type(flags.get(key)) is int and flags[key] == 0 for key in
                    ('emptyParas', 'missingParaIds', 'missingReviewNeeded', 'simplifiedChars', 'curlyQuotes',
                     'possibleNameLeaks')), name)
        elif name == 'summaries':
            report = json_output(text, 'node scripts/content_overview_pipeline.mjs --audit')
            checked(report.get('complete') is True and type(report.get('total')) is int and report['total'] > 0 and
                    type(report.get('valid')) is int and report['valid'] == report['total'] and
                    all(type(report.get(k)) is int and report[k] == 0 for k in ('missing', 'needsReview', 'invalid')), name)
        elif name == 'build':
            checked(len(re.findall(r'^✓ built in (?:\d+m )?\d+(?:\.\d+)?m?s\s*$', output, re.M)) == 1 and
                    not re.search(r'\bbuild failed\b|\berror during build\b', output, re.I), name)
        elif name == 'human-review-package':
            checked(output.rstrip().split('\n')[-1] == 'verified committed human-review semantics and HTML manifest', name)
        elif name in ('npm-test', 'golden'):
            evidence.update(kind='validated_log_totals', totals=node_tap_totals(output, name))
        else:  # Vitest's two final summary lines, not individual file results.
            checked(not re.search(r'^\s*Errors +\d+ errors?\b|\bUnhandled Errors?\b', output, re.M), name)
            for key, label in (('test_files', 'Test Files'), ('tests', 'Tests')):
                lines = re.findall(r'^\s*' + label + r' +([^\r\n]+)$', output, re.M)
                match = re.fullmatch(r'(\d+) passed(?: \| (\d+) skipped)? \((\d+)\)', lines[0].strip()) if len(lines) == 1 else None
                if match is None:
                    raise ValueError('formal test v2: inconsistent or missing success output')
                passed, skipped, total = (int(n or 0) for n in match.groups())
                checked(passed > 0 and passed + skipped == total, name)
                evidence[key] = dict(passed=passed, skipped=skipped, total=total)
            evidence['kind'] = 'validated_log_totals'
        if evidence.get('kind') == 'validated_log_totals':
            evidence['warning_lines'] = [line for line in text.splitlines()
                                         if re.search(r'\bwarn(?:ing)?s?\b', line, re.I)]
        else:
            evidence.update(kind='complete_log', text=text)
        append_evidence(evidence)
    return results


def assert_staged_scope(repo, c, git=gate.git):
    changed = git(repo, 'diff', '--cached', '--no-renames', '--name-only', '-z').decode().split('\0')
    allowed = set(allowed_files(repo, c.get('allowed_derivatives', []), git))
    # Only two named primary files; course directory is NOT an authorization prefix.
    allowed.update((scope(c['course'], c['session']), c['course'] + '/course.json'))
    for name in filter(None, changed):
        safe_path(name)
        if name not in allowed:
            raise ValueError('staged paths exceed the exact authorized file scope')


def packet_material(repo, c, before, diff, contract_path, tests, source_context, *, read=None, git=gate.git,
                    sharded=False) -> tuple[dict, bytes]:
    assert_staged_scope(repo, c, git)
    evidence = test_evidence(tests, before, read)
    name = scope(c['course'], c['session'])
    bound, raw = indexed(repo, before['tree'], name, git)
    source = json.loads(raw)
    summary = source_summary(source)
    policy(summary, c['mode'])
    # Only the selected course publication metadata; never enumerate unrelated JSON.
    cb, cr = indexed(repo, before['tree'], c['course'] + '/course.json', git)
    course_source = json.loads(cr)
    course_quality = course_source.get('qualityReview', {})
    if not isinstance(course_quality, dict):
        raise ValueError('invalid course qualityReview')
    course_summary = dict(summary, publicationState=course_source.get('publicationState'),
                          qualityReview=course_quality,
                          readerNotice=course_quality.get('readerNotice', course_source.get('readerNotice', '')))
    policy(course_summary, c['mode'], check_disclosures=False)
    course_sources = [{'binding': cb, 'content': course_source}]
    supplied = None
    source_text = 'Source context: not supplied; not verified. Audio listening is not verified.\n'
    if source_context is not None:
        supplied = binding(source_context, read)
        text = Path(source_context).read_text() if read is None else read(source_context).decode('utf-8')
        source_text = 'Supplied source context (complete; operator supplied, not independently verified):\n' + text
    compact = {k: v for k, v in summary.items() if k not in ('sentences', 'qualityReview', 'pending_sentences')}
    compact['course_metadata_status'] = ('supplied from exact index' if any(x['binding']['path'] == c['course'] + '/course.json' for x in course_sources) else 'not supplied; not verified')
    compact['pending_sentences'] = [{k: s[k] for k in ('id', 'start', 'end', 'reviewNote') if k in s} for s in summary['pending_sentences']]
    context_evidence = evidence
    if sharded and lecture08_candidate(name, c['mode']):
        # The checked context itself is sent in plan payloads. Do not duplicate
        # the raw course excerpt or its local path there. The packet still binds both.
        context_evidence = [dict(name=entry['name'], command=entry['command'], exit_code=entry['exit_code'],
                                 log_sha256=entry['log']['sha256'])
                            if entry['name'] == 'reading-quality' else entry for entry in evidence]
    context = ('# Prepared context — NOT reviewed, NOT human acceptance\n'
               'Separate review lanes: content fidelity; evidence completeness; reader/download acceptance.\n'
               'No Codex PASS. Candidate authorization is not a strict waiver.\n' +
               json.dumps({'contract': c, 'state': before, 'session': compact,
                           'course_sources': course_sources, 'tests': context_evidence}, ensure_ascii=False, indent=2) +
               '\n' + source_text).encode()
    if len(context) > gate.MAX_CONTEXT_BYTES:
        raise ValueError('oversize context; split evidence deliberately, never truncate supplied source')
    gate.assert_safe(context)
    return ({'status': 'prepared_not_reviewed', 'created_at': time.time(),
             'repo': str(repo), 'state': before, 'mode': c['mode'],
             'contract': binding(contract_path, read), 'tests_manifest': binding(tests, read),
             'test_evidence': evidence, 'source_context': supplied,
             'source': bound, 'session': summary, 'course_sources': course_sources,
             'context_sha256': gate.digest(context), 'diff_sha256': gate.digest(diff)}, context)


def pack(repo, contract_path, tests, out_dir, source_context=None):
    repo = repository(repo)
    out_dir = outside(out_dir, repo)
    if out_dir.exists() and any(out_dir.iterdir()):
        raise ValueError('nonempty attempt directory; use a fresh attempt')
    c = contract(contract_path, repo)
    before, diff = gate.state(repo)
    gate.assert_safe(diff)
    material, context = packet_material(repo, c, before, diff, contract_path, tests, source_context)
    packet = seal(dict(material, version=VERSION, type='release_packet'))
    gate.assert_safe(encoded(packet))
    if gate.state(repo)[0] != before:
        raise ValueError('index changed during preparation')
    # Recheck mutable inputs before publishing the packet as the last file.
    for b in [packet['contract'], packet['tests_manifest'], packet['source_context']] + [e['log'] for e in packet['test_evidence']]:
        if b and binding(b['path']) != b:
            raise ValueError('input changed during preparation')
    out_dir.mkdir(parents=True, exist_ok=True)
    atomic_bytes(out_dir / 'context.md', context)
    save(out_dir / 'packet.json', packet)
    return packet


def validate_packet(path):
    p = load(path, True)
    if p.get('version') != VERSION or p.get('type') != 'release_packet' or p.get('status') != 'prepared_not_reviewed':
        raise ValueError('invalid packet')
    repo = Path(p['repo'])
    current, diff = gate.state(repo)
    if current != p['state'] or gate.digest(diff) != p['diff_sha256']:
        raise ValueError('stale packet index')
    for b in [p['contract'], p['tests_manifest'], p['source_context']] + [e['log'] for e in p['test_evidence']]:
        if b and binding(b['path']) != b:
            raise ValueError('changed bound input')
    c = contract(p['contract']['path'], repo)
    assert_staged_scope(repo, c)
    if c['mode'] != p['mode'] or scope(c['course'], c['session']) != p['source']['path']:
        raise ValueError('contract scope mismatch')
    bound, raw = indexed(repo, current['tree'], p['source']['path'])
    if bound != p['source'] or source_summary(json.loads(raw)) != p['session']:
        raise ValueError('packet source mismatch')
    policy(p['session'], p['mode'])
    if test_evidence(p['tests_manifest']['path'], current) != p['test_evidence']:
        raise ValueError('packet test/log evidence differs from bound manifest')
    if [item['binding']['path'] for item in p['course_sources']] != [c['course'] + '/course.json']:
        raise ValueError('packet must contain only the selected course metadata')
    for item in p['course_sources']:
        cb, cr = indexed(repo, current['tree'], item['binding']['path'])
        if cb != item['binding'] or json.loads(cr) != item['content']:
            raise ValueError('packet course content mismatch')
    context = Path(path).with_name('context.md').read_bytes()
    if len(context) > gate.MAX_CONTEXT_BYTES or gate.digest(context) != p['context_sha256']:
        raise ValueError('changed context')
    gate.assert_safe(context + diff + encoded(p))
    return p


def shard_preflight():
    if any(k in os.environ for k in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR')):
        raise ValueError('unset Git worktree/index overrides before sharded preparation')
    spec = importlib.util.spec_from_file_location(
        'shard_preflight', Path(__file__).with_name('transcription-review-shard-preflight.py'))
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def private_dir(path):
    path = Path(path).absolute()
    info = path.lstat()
    if (not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid()
            or info.st_mode & 0o077 or path.resolve(strict=True) != path):
        raise ValueError('expected an owned, private, non-symlink directory')
    return path


def private_bytes(root, path, *, artifact=False, limit=None):
    path = Path(path).absolute()
    if not path.is_relative_to(root) or path.resolve(strict=True) != path:
        raise ValueError('input must stay inside the private evidence directory without symlinks')
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_uid != os.geteuid()
                or info.st_mode & (0o077 if artifact else 0o022)):
            raise ValueError('expected a protected, owned regular file without hardlinks')
        if limit is None:
            return stream.read()
        if info.st_size > limit:
            raise ValueError('private input exceeds byte cap')
        raw = stream.read(limit + 1)
        if len(raw) > limit:
            raise ValueError('private input exceeds byte cap')
        return raw


def sharded_material(shard, repo, attempt, contract_path, tests, source_context, cap, created_at=None):
    if type(cap) is not int or not 1 <= cap <= shard.LIMIT:
        raise ValueError('invalid shard byte cap')
    root = private_dir(attempt.parent)
    shard.bundle_path(repo, root)
    shard.bundle_path(repo, attempt)
    inputs = {}

    def read(path):
        path = Path(path).absolute()
        if path not in inputs:
            if path.is_relative_to(attempt):
                raise ValueError('attempt outputs cannot be evidence inputs')
            shard.bundle_path(repo, path)
            inputs[path] = private_bytes(root, path)
        return inputs[path]

    pins = shard.pins(repo)
    diff = shard.staged_diff(repo)
    shard.assert_pins(repo, pins)
    if not diff or b'\0' in diff or re.search(rb'^GIT binary patch$', diff, re.MULTILINE):
        raise ValueError('sharded preparation requires a nonempty text diff')
    diff.decode('utf-8', errors='strict')
    gate.assert_safe(diff)
    before = dict(pins, diff_sha256=gate.digest(diff))
    c = contract(contract_path, repo, read, shard.git)
    material, context = packet_material(repo, c, before, diff, contract_path, tests, source_context,
                                        read=read, git=shard.git, sharded=True)
    if created_at is not None:
        if type(created_at) not in (int, float) or not math.isfinite(created_at):
            raise ValueError('invalid packet timestamp')
        material['created_at'] = created_at
    manifest, canonical = shard.describe(pins, diff, cap)
    packet = seal(dict(material, version=SHARDED_VERSION, type=SHARDED_TYPE,
                       sharding={'max_shard_bytes': cap, 'manifest_sha256': gate.digest(canonical),
                                 'diff_bytes': len(diff), 'shard_count': len(manifest['shards'])}))
    gate.assert_safe(diff + context + encoded(packet))
    return packet, context, diff, manifest, canonical, inputs


def recheck_inputs(root, inputs):
    private_dir(root)
    if any(private_bytes(root, path) != raw for path, raw in inputs.items()):
        raise ValueError('bound evidence changed during sharded preparation/check')


def pack_sharded(repo, contract_path, tests, out_dir, source_context=None, cap=DEFAULT_SHARD_BYTES):
    shard = shard_preflight()
    repo, attempt = Path(repo).resolve(strict=True), Path(out_dir).absolute()
    if attempt.exists() or attempt.is_symlink():
        raise ValueError('sharded attempt directory must be new')
    p, context, diff, manifest, canonical, inputs = sharded_material(
        shard, repo, attempt, contract_path, tests, source_context, cap)
    shard.assert_snapshot(repo, shard.manifest_pins(manifest), diff)
    attempt.mkdir(mode=0o700)
    bundle = attempt / SHARD_DIR
    shard.plan(repo, bundle, diff, manifest, canonical)
    shard.verify(repo, bundle, diff, manifest, canonical)
    shard.private_write(attempt / 'context.md', context)
    if private_bytes(attempt, attempt / 'context.md', artifact=True) != context:
        raise ValueError('changed context')
    recheck_inputs(attempt.parent, inputs)
    shard.assert_snapshot(repo, shard.manifest_pins(manifest), diff)
    # Only publish a packet after its exact bundle and original inputs have been checked.
    save(attempt / 'packet.json', p)
    return p


def validate_sharded_packet(path):
    return validated_sharded_material(path)[0]


def validated_sharded_material(path, *, index_attributes=False, expected_target=None):
    shard = shard_preflight()
    path = Path(path).absolute()
    if path.name != 'packet.json':
        raise ValueError('use the packet.json inside the sharded attempt')
    attempt = private_dir(path.parent)
    raw = private_bytes(attempt, path, artifact=True)
    p = load(path, True, read=lambda _: raw)
    if (type(p.get('version')) is not int or p['version'] != SHARDED_VERSION
            or p.get('type') != SHARDED_TYPE or p.get('status') != 'prepared_not_reviewed'):
        raise ValueError('invalid sharded packet')
    if expected_target is not None:
        repo, source = expected_target
        if p.get('repo') != repo or p['source']['path'] != source:
            raise TargetMismatch('packet does not match independently supplied worktree or course/session')
    if index_attributes:
        tree = p['state']['tree']
        if not re.fullmatch(r'[0-9a-f]{40}(?:[0-9a-f]{24})?', tree):
            raise ValueError('invalid index tree')
        git = shard.git
        # Refuse a legacy packet whose canonical patch relied on unstaged
        # attributes. The legacy validator itself keeps its original behavior.
        setattr(shard, 'git', lambda repo, *args: git(repo, '--attr-source=' + tree, *args))
    repo = Path(p['repo'])
    expected, context, diff, manifest, canonical, inputs = sharded_material(
        shard, repo, attempt, p['contract']['path'], p['tests_manifest']['path'],
        None if p['source_context'] is None else p['source_context']['path'],
        p['sharding']['max_shard_bytes'], p['created_at'])
    if raw != encoded(expected) + b'\n':
        raise ValueError('sharded packet differs from current snapshot or evidence')
    bundle = private_dir(attempt / SHARD_DIR)
    shard.verify(repo, bundle, diff, manifest, canonical)
    recheck_inputs(attempt.parent, inputs)
    if (private_bytes(attempt, attempt / 'context.md', artifact=True) != context
            or private_bytes(attempt, path, artifact=True) != raw):
        raise ValueError('changed context or packet')
    shard.assert_snapshot(repo, shard.manifest_pins(manifest), diff)
    return p, context, diff, manifest, canonical, inputs, shard


def verify_native_body(text, summary):
    """Consume the native export body once, in source order (linear in input size).

    Preamble/overview quotes never satisfy a sentence. Each source occurrence has
    its own timestamp/speaker/text block, including exact multiline continuation
    boundaries. Only inter-block blank lines are optional; headings are source-bound
    blocks at their actual paragraph positions. This does not authenticate capture.
    """
    lines = text.replace('\r\n', '\n').split('\n')
    try:
        cursor = lines.index('---') + 1  # Exact export separator, not a substring.
    except ValueError:
        raise ValueError('download missing native body separator') from None

    def consume(block):
        nonlocal cursor
        while cursor < len(lines) and not lines[cursor].strip():
            cursor += 1
        expected = block.replace('\r\n', '\n').split('\n')
        for line in expected:
            if cursor >= len(lines) or norm(lines[cursor]) != norm(line):
                raise ValueError('download native body differs from ordered source')
            cursor += 1

    headings = iter(summary['paragraph_headings'])
    heading = next(headings, None)
    for index, sentence in enumerate(summary['sentences']):
        if heading is not None and heading['before_sentence'] == index:
            consume(heading['text'])
            heading = next(headings, None)
        start = sentence.get('start_time')
        if start is None:
            start = sentence.get('start')
        if start is None:
            start = 0
        # Numeric finite source values follow formatTranscriptText: nullish
        # start_time/start fallback, floor, then clamp to zero. Other types fail
        # closed rather than guessing JS coercions for unsupported source schemas.
        if isinstance(start, bool) or not isinstance(start, (int, float)) or not math.isfinite(start):
            raise ValueError('unsupported native sentence timestamp')
        seconds = max(0, math.floor(start))
        timestamp = f'{seconds // 3600:02}:{seconds // 60 % 60:02}:{seconds % 60:02}'
        speaker = sentence.get('speaker') or summary['sentence_speaker_fallbacks'].get(sentence['id'])
        if speaker is not None and not isinstance(speaker, str):
            raise ValueError('unsupported native sentence speaker')
        speaker = (speaker or '').strip()
        prefix = f'【{speaker}】' if speaker else ''
        consume(f'[{timestamp}] {prefix}{sentence["text"].strip()}')
    if heading is not None or any(line.strip() for line in lines[cursor:]):
        raise ValueError('download native body has extra content')


def verify_reader(packet_path, page_text, download, page_url, phase, out, all_sentences=False):
    # Invalidate a prior successful receipt before any validation can fail.
    raw_packet = load(packet_path)
    target = outside(out, Path(raw_packet['repo']))
    protected = [packet_path, Path(packet_path).with_name('context.md'), page_text, download]
    for key in ('contract', 'tests_manifest', 'source_context'):
        if raw_packet.get(key):
            protected.append(raw_packet[key]['path'])
    protected.extend(e['log']['path'] for e in raw_packet.get('test_evidence', []))
    if target in {Path(x).resolve() for x in protected}:
        raise ValueError('receipt output must not overwrite evidence inputs')
    save(target, {'version': VERSION, 'status': 'failed_or_incomplete', 'created_at': time.time(),
                  'verification': 'supplied artifacts only; capture origin not verified'})
    p = validate_packet(packet_path)
    url = urlsplit(page_url)
    if phase not in ('preview', 'deployed') or url.scheme not in ('http', 'https') or not url.netloc or url.username or url.password:
        raise ValueError('actual reader URL and phase required')
    s = p['session']
    pub = s['publicationState']
    status = pub.get('transcriptStatus') if isinstance(pub, dict) else pub
    required = [s['readerNotice'], s['lastUpdated']] + s['gap_ranges'] + [x['id'] for x in s['pending_sentences']]
    # Machine status need not render verbatim: candidate/no-human status is already
    # required in the entire actual source notice, which must render on BOTH artifacts.
    if not status:
        raise ValueError('missing publication status')
    for artifact in (page_text, download):
        text = norm(Path(artifact).read_text())
        for token in required:
            if norm(token) not in text:
                raise ValueError('missing/stale public artifact disclosure: ' + token[:80])
    if all_sentences:
        verify_native_body(Path(download).read_text(), s)
    result = seal({'version': VERSION, 'status': 'artifact_checks_passed', 'created_at': time.time(),
                   'verification': 'supplied artifacts only; NOT browser evidence, real-download origin, human listening or review approval',
                   'packet': binding(packet_path), 'page_text': binding(page_text), 'download': binding(download),
                   'page_url': page_url, 'phase': phase, 'state': p['state'],
                   'all_sentence_texts_checked': bool(all_sentences)})
    gate.assert_safe(encoded(result))
    save(target, result)
    return result


def classify_event(state, task, revision, run_id, gate_name, kind, current_revision):
    """Pure transition. monitor_error means monitoring infrastructure, NOT remote CI.

    Caller must serialize read/modify/write (CLI uses an advisory lock). Audit stores
    only identifiers/reasons, never arbitrary error text or source content.
    """
    for token in (task, revision, run_id, gate_name, current_revision):
        if not isinstance(token, str) or not re.fullmatch(r'[\w./:@+-]{1,160}', token):
            raise ValueError('invalid event identifier')
        gate.assert_safe(token.encode())
    if kind not in ('progress', 'monitor_error', 'blocker', 'final'):
        raise ValueError('invalid event kind')
    if not isinstance(state, dict) or set(state) != {'version', 'events'} or type(state['version']) is not int or state['version'] != VERSION or not isinstance(state['events'], list):
        raise ValueError('malformed notification history')
    for e in state['events']:
        if not isinstance(e, dict) or set(e) != {'task', 'revision', 'run_id', 'gate', 'kind', 'notify', 'reason'} or e['kind'] not in ('progress', 'monitor_error', 'blocker', 'final') or type(e['notify']) is not bool or any(not isinstance(e[k], str) for k in ('task', 'revision', 'run_id', 'gate', 'reason')):
            raise ValueError('malformed notification event')
    event = {'task': task, 'revision': revision, 'run_id': run_id, 'gate': gate_name, 'kind': kind}
    duplicate = any(all(e[k] == v for k, v in event.items()) for e in state['events'])
    completed = any(e['task'] == task and e['revision'] == revision and e['kind'] == 'final' and e['notify'] for e in state['events'])
    if revision != current_revision:
        notify, reason = False, 'stale_revision_recorded'
    elif duplicate:
        notify, reason = False, 'duplicate_event'
    elif kind == 'final' and completed:
        notify, reason = False, 'duplicate_task_revision_final'
    elif kind == 'progress':
        notify, reason = False, 'current_progress_recorded'
    elif kind == 'monitor_error':
        notify, reason = False, 'monitor_infrastructure_error_not_remote_ci_failure'
    else:
        notify, reason = True, 'current_' + kind
    event.update(notify=notify, reason=reason)
    result = copy.deepcopy(state)
    result['events'].append(event)
    return result, event


def notify_cli(path, **kwargs):
    import fcntl
    path = Path(path).resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(path) + '.lock', os.O_CREAT | os.O_RDWR, 0o600)
    try:
        os.fchmod(fd, 0o600)
        fcntl.flock(fd, fcntl.LOCK_EX)
        state = load(path) if path.exists() else {'version': VERSION, 'events': []}
        state, event = classify_event(state, **kwargs)
        save(path, state)
        return event
    finally:
        os.close(fd)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='action', required=True)
    p = sub.add_parser('plan')
    for flag in ('repo', 'course', 'session', 'authorization-ref', 'out'):
        p.add_argument('--' + flag, required=True)
    p.add_argument('--mode', choices=('candidate', 'strict'), required=True)
    p.add_argument('--allow-path', action='append', default=[],
                   help='exact indexed file exception authorized by the same authorization reference; repeatable')
    p = sub.add_parser('pack')
    for flag in ('repo', 'contract', 'tests', 'out-dir'):
        p.add_argument('--' + flag, required=True)
    p.add_argument('--source-context')
    p.add_argument('--sharded', action='store_true', help='prepare local sharded packet v1; no review')
    p.add_argument('--max-shard-bytes', type=int, help=f'with --sharded only (default {DEFAULT_SHARD_BYTES})')
    p = sub.add_parser('verify-reader')
    for flag in ('packet', 'page-text', 'download', 'page-url', 'out'):
        p.add_argument('--' + flag, required=True)
    p.add_argument('--phase', choices=('preview', 'deployed'), required=True)
    p.add_argument('--all-sentences', action='store_true')
    p = sub.add_parser('check-packet')
    p.add_argument('--packet', required=True)
    p.add_argument('--sharded', action='store_true', help='check local sharded packet v1; no review')
    p = sub.add_parser('notification')
    for flag in ('state', 'task', 'revision', 'run-id', 'gate', 'current-revision'):
        p.add_argument('--' + flag, required=True)
    p.add_argument('--kind', choices=('progress', 'monitor_error', 'blocker', 'final'), required=True)
    args = vars(parser.parse_args(argv))
    action = args.pop('action')
    sharded = args.pop('sharded', False)
    try:
        if action == 'plan':
            result = plan(**args)
        elif action == 'pack':
            args['contract_path'] = args.pop('contract')
            cap = args.pop('max_shard_bytes')
            if not sharded and cap is not None:
                raise ValueError('--max-shard-bytes requires --sharded')
            result = (pack_sharded(**args, cap=DEFAULT_SHARD_BYTES if cap is None else cap)
                      if sharded else pack(**args))
        elif action == 'verify-reader':
            args['packet_path'] = args.pop('packet')
            result = verify_reader(**args)
        elif action == 'check-packet':
            result = (validate_sharded_packet if sharded else validate_packet)(args['packet'])
        else:
            args['gate_name'] = args.pop('gate')
            result = notify_cli(args.pop('state'), **args)
        if sharded:  # Keep private context and evidence excerpts out of stdout.
            result = {k: result[k] for k in ('type', 'version', 'status', 'state', 'sharding')}
        print(json.dumps({'status': result.get('status', 'recorded'), 'result': result}, ensure_ascii=False))
        return 0
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError) as exc:
        # No raw source/error payloads in summaries.
        print('BLOCKED: workflow input or binding validation failed (' + type(exc).__name__ + ')')
        return 2
    except (AttributeError, RuntimeError) as exc:
        if not sharded:
            raise
        print('BLOCKED: workflow input or binding validation failed (' + type(exc).__name__ + ')')
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
