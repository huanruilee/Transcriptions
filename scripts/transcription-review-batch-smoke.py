#!/usr/bin/env python3
"""Synthetic-only multi-batch smoke; no release verdict or receipt. Default: offline."""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
VERIFY = HERE / 'transcription-review-batch-verify.py'
PREFLIGHT = HERE / 'transcription-review-shard-preflight.py'
CONTRACT = SimpleNamespace(**runpy.run_path(str(VERIFY)))
REVIEW = CONTRACT.REVIEW
sha = CONTRACT.PREFLIGHT.digest
CONTEXT = (b'SYNTHETIC ONLY: fictional parts ledger, no transcripts or audio. '
           b'Batch-local rows are independently valid. At final review the two JOIN rows '
           b'for SYNTH-PART-42 must have identical seal values. Both originals are required.\n')
EDGE = rb'^\+EDGE (?:BEGIN|END) [0-9a-f]{12}$'
JOIN = rb'^\+JOIN SYNTH-PART-42 seal=[0-9a-f]{12}$'
SCHEMA = {'type': 'object', 'properties': {
    'result': REVIEW.SCHEMA, 'quotes': {'type': 'array', 'items': {'type': 'string'}},
}, 'required': ['result', 'quotes'], 'additionalProperties': False}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def wire(value):
    return (json.dumps(value, sort_keys=True, indent=2) + '\n').encode('ascii')


def put(path, value):
    raw = wire(value)
    CONTRACT.PREFLIGHT.private_write(path, raw)
    return sha(raw)


def emit(**event):
    print(json.dumps({'synthetic_only': True, **event}, sort_keys=True), flush=True)


def generated_rows(batch, count, mismatch):
    def token(label):
        return sha(f'synthetic-ledger/{label}'.encode())[:12]

    return [f'EDGE BEGIN {token(f"{batch}/first")}',
            *(f'FILL {batch}:{i:04d} ' + 'synthetic-padding-' * 4 for i in range(count)),
            f'JOIN SYNTH-PART-42 seal={token("different" if batch == 2 and mismatch else "shared")}',
            f'EDGE END {token(f"{batch}/last")}']


def fixture(root, small, mismatch):
    # Strip inherited Git settings, credentials, hooks, templates and protocols.
    env = {k: os.environ[k] for k in ('PATH', 'HOME') if k in os.environ}
    env.update(LC_ALL='C', GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull,
               GIT_ALLOW_PROTOCOL='', GIT_ATTR_NOSYSTEM='1', GIT_AUTHOR_NAME='Synthetic Fixture',
               GIT_COMMITTER_NAME='Synthetic Fixture', GIT_AUTHOR_EMAIL='fixture@example.invalid',
               GIT_COMMITTER_EMAIL='fixture@example.invalid', GIT_AUTHOR_DATE='2020-01-01T00:00:00+00:00',
               GIT_COMMITTER_DATE='2020-01-01T00:00:00+00:00')
    repo = root / 'fixture'
    repo.mkdir(mode=0o700)

    def git(*args, input=None):
        return subprocess.run(['git', '-C', repo, '-c', 'core.hooksPath=/dev/null', *args],
                              env=env, input=input, check=True, capture_output=True, timeout=20).stdout

    git('init', '-q', '--template=', '--object-format=sha1')
    tree = git('write-tree').strip()
    head = git('commit-tree', tree, '-m', 'Empty synthetic fixture base').strip()
    git('update-ref', 'HEAD', head)
    names, expected = [], []
    for i in (1, 2):
        name = f'synthetic-ledger-{i}.txt'
        rows = generated_rows(i, (3 if small else 2180) - i, mismatch)
        raw = ('\n'.join(rows) + '\n').encode('ascii')
        (repo / name).write_bytes(raw)
        names.append(name)
        expected.append(raw)
    git('add', '--', *names)
    diffs = [git(*CONTRACT.PREFLIGHT.DIFF_ARGS, '--', name) for name in names]
    for raw, name, contents in zip(diffs, names, expected, strict=True):
        # Allow only the exact generated Git patch, including Git's headers.
        # Checking a label or filename alone would not guard arbitrary payloads.
        rows = b''.join(b'+' + line for line in contents.splitlines(keepends=True))
        lines = rows.count(b'\n')
        blob = git('hash-object', '--stdin', input=contents).strip().decode()
        header = (f'diff --git a/{name} b/{name}\nnew file mode 100644\n'
                  f'index {"0" * 40}..{blob}\n--- /dev/null\n+++ b/{name}\n'
                  f'@@ -0,0 +1,{lines} @@\n').encode()
        require(raw == header + rows, 'fixture is not the exact generated synthetic patch')
    require(git(*CONTRACT.PREFLIGHT.DIFF_ARGS) == b''.join(diffs), 'unexpected staged payload')
    require(len(diffs[1]) <= len(diffs[0]) <= CONTRACT.PREFLIGHT.LIMIT and
            (small or sum(map(len, diffs)) > CONTRACT.PREFLIGHT.LIMIT), 'wrong fixture size')
    pins = {'head': head.decode('ascii'), 'tree': git('write-tree').strip().decode('ascii')}
    return repo, env, diffs, pins


def prompt_for(instruction, metadata, blocks):
    prompt = (b'SYNTHETIC-ONLY SMOKE. No release verdict. Do not use tools or files. '
              b'Use only the supplied literal data; return schema JSON only.\n' +
              instruction + b'\n' + wire(metadata))
    for label, raw in blocks:
        marker = label.encode('ascii')
        require(raw.endswith(b'\n'), 'original is not LF terminated')
        prompt += b'<ORIGINAL ' + marker + b'>\n' + raw + b'</ORIGINAL ' + marker + b'>\n'
    REVIEW.assert_safe(prompt)
    return prompt


def result_for(verdict, findings=(), missing=()):
    return dict(verdict=verdict, coverage_complete=verdict != 'BLOCKED',
                findings=list(findings), uncertainties=[], accepted_limitations=[],
                evidence_missing=list(missing))


def fake_runner(prompt, _cwd):
    # Derive the answer from the actual transport, not fixture flags or receipts.
    originals = b''.join(re.findall(rb'<ORIGINAL [^\n]+>\n(.*?)</ORIGINAL [^\n]+>\n', prompt, re.S))
    edges = re.findall(EDGE, originals, re.M)
    joins = re.findall(JOIN, originals, re.M)
    if edges:
        quotes, result = edges, result_for('PASS')
    else:
        quotes = joins
        if len(joins) != 2:
            result = result_for('BLOCKED', missing=['batch-000002 original is missing'])
        elif joins[0] != joins[1]:
            result = result_for('CHANGES_REQUESTED', findings=['SYNTH-PART-42 seal mismatch'])
        else:
            result = result_for('PASS')
    return {'quotes': [x.decode('ascii') for x in quotes], 'result': result}, {'exit': 0}


def codex_runner(prompt, cwd, *, cap=12000):
    require(len(prompt) <= cap, 'cloud smoke prompt exceeds the synthetic cap')
    schema, output = cwd / 'schema.json', cwd / 'result.json'
    put(schema, SCHEMA)
    run = subprocess.run([
        'codex', '-a', 'never', 'exec', '--ignore-user-config', '--ignore-rules', '--ephemeral',
        '--sandbox', 'read-only', '--skip-git-repo-check', '--json',
        '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'plugins',
        '--disable', 'hooks', '--disable', 'skill_search', '--disable', 'shell_snapshot',
        '-c', 'web_search="disabled"', '-c', 'project_doc_max_bytes=0',
        '-C', str(cwd), '-m', REVIEW.MODEL, '--output-schema', str(schema),
        '--output-last-message', str(output), '-',
    ], cwd=cwd, input=prompt, capture_output=True, timeout=150)
    require(run.returncode == 0, f'Codex CLI exited {run.returncode}; no fallback')
    events = [json.loads(line) for line in run.stdout.splitlines()]
    threads = [e['thread_id'] for e in events if e['type'] == 'thread.started']
    turns = [e for e in events if e['type'] == 'turn.completed']
    require(len(threads) == len(turns) == 1 and
            all(e['type'] in ('thread.started', 'turn.started', 'turn.completed') or
                (e['type'].startswith('item.') and e['item']['type'] in ('reasoning', 'agent_message'))
                for e in events), 'unexpected Codex events or attempted tool use')
    raw = CONTRACT.read_limited(output, 16000)
    value = json.loads(raw, object_pairs_hook=CONTRACT.unique_object)
    return value, {'exit': run.returncode, 'thread_id': threads[0], 'usage': turns[0]['usage'],
                   'response_sha256': sha(raw), 'events_sha256': sha(run.stdout)}


def ask(root, label, prompt, runner, quotes, verdict):
    cwd = root / label
    cwd.mkdir(mode=0o700)
    value, trace = runner(prompt, cwd)
    require(trace['exit'] == 0, f'{label}: reviewer did not complete')
    require(isinstance(value, dict) and value.keys() == {'result', 'quotes'} and
            value['quotes'] == [q.decode('ascii') for q in quotes],
            f'{label}: missing, changed or invented verbatim evidence')
    result = value['result']
    require(isinstance(result, dict) and set(result) == set(REVIEW.SCHEMA['required']) and
            result['verdict'] == verdict and result['coverage_complete'] is (verdict != 'BLOCKED') and
            result['uncertainties'] == result['accepted_limitations'] == [],
            f'{label}: unexpected synthetic verdict or result shape')
    for key, expected, reference in (('findings', verdict == 'CHANGES_REQUESTED', 'SYNTH-PART-42'),
                                     ('evidence_missing', verdict == 'BLOCKED', 'batch-000002')):
        items = result[key]
        require(isinstance(items, list) and bool(items) is expected and
                all(isinstance(x, str) and x.strip() for x in items) and
                (not expected or any(reference in x for x in items)),
                f'{label}: reviewer did not identify the required synthetic finding/gap')
    emit(step=label, prompt_bytes=len(prompt), prompt_sha256=sha(prompt), **value, **trace)
    return result, trace['exit']


def exercise(root, runner, *, small, mismatch):
    root.mkdir(mode=0o700)
    repo, env, diffs, pins = fixture(root, small, mismatch)
    bundle, context, records = (root / name for name in ('bundle', 'context.txt', 'records'))
    records.mkdir(mode=0o700)
    CONTRACT.PREFLIGHT.private_write(context, CONTEXT)
    base = ['--repo', repo, '--bundle', bundle, '--max-shard-bytes', str(len(diffs[0]))]

    def cli(script, *args):
        return subprocess.run([sys.executable, script, *args, *base], env=env,
                              capture_output=True, text=True, timeout=25)

    for action in ('plan', 'verify'):
        run = cli(PREFLIGHT, action)
        require(run.returncode == 0, f'preflight {action} failed: {run.stderr.strip()}')
        emit(step=f'preflight-{action}', output=run.stdout.strip())
    manifest_bytes = (bundle / CONTRACT.PREFLIGHT.MANIFEST).read_bytes()
    manifest, canonical = CONTRACT.PREFLIGHT.describe(pins, b''.join(diffs), len(diffs[0]))
    require(manifest_bytes == canonical, 'bundle manifest changed after preflight')
    shards = manifest['shards']
    require(len(shards) == 2, 'fixture did not split into two logical batches')
    attempt = secrets.token_hex(16)
    common = {k: manifest[k] for k in ('head', 'tree', 'diff_sha256')}
    common.update(version=1, bundle_sha256=sha(manifest_bytes), context_sha256=sha(CONTEXT),
                  attempt_id=attempt, review_mode='strict', model=REVIEW.MODEL,
                  policy_version=REVIEW.POLICY_VERSION)
    plan = dict(common, kind='plan', **{k: manifest[k] for k in ('max_shard_bytes', 'diff_bytes', 'shards')})
    binding = dict(common, plan_sha256=put(records / 'plan.json', plan))
    emit(step='plan-binding', **plan, plan_sha256=binding['plan_sha256'])
    receipts, hashes, excerpts = [], [], []
    for i, (shard, expected) in enumerate(zip(shards, diffs, strict=True), 1):
        name = f'batch-{i:06d}'
        raw = (bundle / shard['file']).read_bytes()
        require(raw == expected and sha(raw) == shard['sha256'], 'shard no longer matches generated original')
        edges = re.findall(EDGE, raw, re.M)
        joins = list(re.finditer(JOIN, raw, re.M))
        require(len(edges) == 2 and len(joins) == 1, 'unexpected fixture evidence layout')
        match, = joins
        excerpt = raw[match.start():match.end() + 1]
        excerpts.append((name, excerpt, dict(batch=name, offset=shard['offset'] + match.start(),
                                            bytes=len(excerpt), sha256=sha(excerpt))))
        envelope = dict(binding, kind='batch', batch_index=i, shard_sha256=shard['sha256'])
        prompt = prompt_for(
            b'Check this single batch only; do not compare seals with other batches. '
            b'For a complete batch return PASS, coverage_complete=true, and empty arrays in result. '
            b'In quotes return exactly the two literal +EDGE lines, BEGIN then END, without LF.',
            dict(envelope=envelope, context=CONTEXT.decode()), [(name, raw)])
        result, code = ask(root, name, prompt, runner, edges, 'PASS')
        receipt = dict(envelope, result=result, codex_exit=code, reviewed_at=int(time.time()))
        receipts.append(receipt)
        hashes.append(put(records / f'{name}.json', receipt))
    require((excerpts[0][1] != excerpts[1][1]) == mismatch, 'unexpected fixture join values')

    def final(label, supplied, verdict):
        final_path = records / 'final.json'
        final_path.unlink(missing_ok=True)
        envelope = dict(binding, kind='cross_batch', batch_receipt_sha256s=hashes)
        prompt = prompt_for(
            b'Compare the seal values for SYNTH-PART-42 using the literal originals for both batches. '
            b'Receipts, locations and hashes are not originals. Do not infer a missing line. '
            b'In quotes return each supplied literal +JOIN line exactly, with its leading + and no LF, '
            b'in batch order, including duplicates if equal. If either original is missing, return BLOCKED, '
            b'coverage_complete=false, and identify the missing batch by its exact label in evidence_missing. '
            b'Otherwise coverage_complete=true; return PASS for equal seals, or CHANGES_REQUESTED and '
            b'a finding naming SYNTH-PART-42 for different seals. Leave all other result arrays empty.',
            dict(envelope=envelope, context=CONTEXT.decode(), batch_receipts=receipts,
                 required_originals=[loc for _, _, loc in excerpts]),
            [(name, raw) for name, raw, _ in supplied])
        result, code = ask(root, label, prompt, runner, [raw[:-1] for _, raw, _ in supplied], verdict)
        # Independently check original availability before accepting a positive result.
        require(verdict != 'PASS' or len(supplied) == len(excerpts), 'required original absent')
        final_sha = put(final_path, dict(envelope, result=result, codex_exit=code, reviewed_at=int(time.time())))
        run = cli(VERIFY, '--records', records, '--context', context, '--review-mode', 'strict',
                  '--attempt-id', attempt)
        if verdict == 'PASS':
            require(run.returncode == 0 and run.stdout.startswith('STRUCTURALLY_VALID:'),
                    f'positive verifier failed: {run.stderr.strip()}')
        else:
            require(run.returncode == 2 and not run.stdout and
                    run.stderr.startswith('BLOCKED: cross-batch result'), 'negative did not fail at final result')
        emit(step=f'{label}-verify', exit=run.returncode, output=(run.stdout or run.stderr).strip(),
             final_sha256=final_sha, batch_receipt_sha256s=hashes,
             supplied_originals=[loc for _, _, loc in supplied])

    final('final-mismatch' if mismatch else 'final-match', excerpts,
          'CHANGES_REQUESTED' if mismatch else 'PASS')
    if mismatch:
        final('final-missing-original', excerpts[:1], 'BLOCKED')


def scratch():
    setting = os.environ.get('TMPDIR', '')
    require(setting and Path(setting).is_absolute(), 'set TMPDIR to your private profile scratch directory')
    path = Path(setting).resolve(strict=True)
    info = path.stat()
    require(path.is_dir() and info.st_uid == os.getuid() and not info.st_mode & 0o022 and
            not any((p / '.git').exists() for p in (path, *path.parents)),
            'TMPDIR must be user-owned, not group/world writable, and outside Git worktrees')
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--codex-smoke', action='store_true',
                        help='explicitly send only small, self-generated fixtures to Codex (seven calls)')
    modes.add_argument('--codex-capacity-smoke', action='store_true',
                       help='test two large, self-generated shards with Codex (four calls; mismatch and missing evidence)')
    args = parser.parse_args()
    try:
        live = args.codex_smoke or args.codex_capacity_smoke
        require(not live or shutil.which('codex'), 'Codex CLI not found')
        with tempfile.TemporaryDirectory(prefix='synthetic-batch-smoke-', dir=scratch()) as directory:
            root = Path(directory)
            emit(step='start', runner='codex' if live else 'offline-fake', model=REVIEW.MODEL,
                 capacity_case=args.codex_capacity_smoke)
            runner = (lambda prompt, cwd: codex_runner(prompt, cwd, cap=192000)) if args.codex_capacity_smoke \
                else codex_runner if args.codex_smoke else fake_runner
            cases = (('mismatch', True),) if args.codex_capacity_smoke else (('match', False), ('mismatch', True))
            for case, mismatch in cases:
                exercise(root / case, runner, small=args.codex_smoke, mismatch=mismatch)
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        print(f'SYNTHETIC_SMOKE_BLOCKED: {exc}', file=sys.stderr)
        return 2
    emit(step='SYNTHETIC_SMOKE_OK', release_verdict=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
