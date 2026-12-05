#!/usr/bin/env python3
"""Synthetic-only multi-batch smoke; no release verdict or receipt. Default: offline."""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import secrets
import subprocess
import sys
import tempfile
import time
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
VERIFY = HERE / 'transcription-review-batch-verify.py'
PREFLIGHT = HERE / 'transcription-review-shard-preflight.py'
CONTRACT = SimpleNamespace(**runpy.run_path(str(VERIFY)))
TRANSPORT = SimpleNamespace(**runpy.run_path(str(HERE / 'transcription_review_batch_transport.py')))
REVIEW = CONTRACT.REVIEW
sha = CONTRACT.PREFLIGHT.digest
CONTEXT = (b'SYNTHETIC ONLY: fictional parts ledger, no transcripts or audio. '
           b'Batch-local rows are independently valid. At final review the two JOIN rows '
           b'for SYNTH-PART-42 must have identical seal values. Both originals are required.\n')
EDGE = rb'^\+EDGE (?:BEGIN|END) [0-9a-f]{12}$'
JOIN = rb'^\+JOIN SYNTH-PART-42 seal=[0-9a-f]{12}$'
INTRO = (b'SYNTHETIC-ONLY SMOKE. No release verdict. Do not use tools or files. '
         b'Use only the supplied literal data; return schema JSON only.\n')
FILL_UTF8 = '虛構零件資料不含真實課程只用於驗證繁體中文字樣! '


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
            *(f'FILL {batch}:{i:04d} ' + FILL_UTF8 for i in range(count)),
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
        raw = ('\n'.join(rows) + '\n').encode('utf-8')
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


def ask(root, label, task, runner, quotes, verdict, live_cap):
    cwd = root / label
    cwd.mkdir(mode=0o700)
    execution = None
    if live_cap is None:
        prompt, _, _ = TRANSPORT.prepare(**task)
        value, trace = runner(prompt, cwd)
        trace.update(prompt_bytes=len(prompt), prompt_sha256=sha(prompt))
    else:
        task = dict(task, cap=live_cap)
        execution = TRANSPORT.execute(cwd, include_quotes=True, **task)
        evidence = execution.as_dict()
        value = {key: evidence[key] for key in ('result', 'quotes')}
        trace = {'exit': evidence['codex_exit'], 'execution_evidence': evidence}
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
    now = int(time.time())
    reviewed_at = now if execution is None else trace['execution_evidence']['completed_at']
    record = wire(dict(task['binding'], result=result, codex_exit=trace['exit'], reviewed_at=reviewed_at))
    if execution is not None:
        trace['execution_binding'] = TRANSPORT.bind_execution_record(
            execution, record, now=now, include_quotes=True, **task)
    emit(step=label, **value, **trace)
    return record


def exercise(root, runner, *, small, mismatch, live_cap=None):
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
    full_diff = b''.join(diffs)
    manifest, canonical = CONTRACT.PREFLIGHT.describe(pins, full_diff, len(diffs[0]))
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
    source = dict(context=CONTEXT, diff=full_diff, manifest=manifest_bytes, plan=wire(plan))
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
        task = dict(source, binding=envelope, instruction=INTRO +
            b'Check this single batch only; do not compare seals with other batches. '
            b'For a complete batch return PASS, coverage_complete=true, and empty arrays in result. '
            b'In quotes return exactly the two literal +EDGE lines, BEGIN then END, without LF.',
            originals=[dict(batch=name, offset=shard['offset'], bytes=len(raw), sha256=shard['sha256'])])
        receipt = ask(root, name, task, runner, edges, 'PASS', live_cap)
        receipts.append(receipt)
        CONTRACT.PREFLIGHT.private_write(records / f'{name}.json', receipt)
        hashes.append(sha(receipt))
    require((excerpts[0][1] != excerpts[1][1]) == mismatch, 'unexpected fixture join values')

    def final(label, supplied, verdict):
        final_path = records / 'final.json'
        final_path.unlink(missing_ok=True)
        envelope = dict(binding, kind='cross_batch', batch_receipt_sha256s=hashes)
        task = dict(source, binding=envelope, instruction=INTRO +
            b'Compare the seal values for SYNTH-PART-42 using the literal originals for both batches. '
            b'Receipts, locations and hashes are not originals. Do not infer a missing line. '
            b'In quotes return each supplied literal +JOIN line exactly, with its leading + and no LF, '
            b'in batch order, including duplicates if equal. If either original is missing, return BLOCKED, '
            b'coverage_complete=false, and identify the missing batch by its exact label in evidence_missing. '
            b'Otherwise coverage_complete=true; return PASS for equal seals, or CHANGES_REQUESTED and '
            b'a finding naming SYNTH-PART-42 for different seals. Leave all other result arrays empty.',
            originals=[loc for _, _, loc in excerpts], batch_records=receipts,
            missing=[name for name, _, _ in excerpts if name not in {item[0] for item in supplied}])
        record = ask(root, label, task, runner, [raw[:-1] for _, raw, _ in supplied], verdict, live_cap)
        # Independently check original availability before accepting a positive result.
        require(verdict != 'PASS' or len(supplied) == len(excerpts), 'required original absent')
        CONTRACT.PREFLIGHT.private_write(final_path, record)
        final_sha = sha(record)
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
        with tempfile.TemporaryDirectory(prefix='synthetic-batch-smoke-', dir=scratch()) as directory:
            root = Path(directory)
            emit(step='start', runner='codex' if live else 'offline-fake', model=REVIEW.MODEL,
                 capacity_case=args.codex_capacity_smoke)
            live_cap = TRANSPORT.PROMPT_CAP if args.codex_capacity_smoke else 12000 if live else None
            cases = (('mismatch', True),) if args.codex_capacity_smoke else (('match', False), ('mismatch', True))
            for case, mismatch in cases:
                exercise(root / case, fake_runner, small=args.codex_smoke, mismatch=mismatch, live_cap=live_cap)
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        print(f'SYNTHETIC_SMOKE_BLOCKED: {exc}', file=sys.stderr)
        return 2
    emit(step='SYNTHETIC_SMOKE_OK', release_verdict=False)
    return 0


if __name__ == '__main__':
    sys.exit(main())
