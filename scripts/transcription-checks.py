#!/usr/bin/env python3
"""Collect local evidence in an exclusive, trusted staged checkout. Never approve or publish."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
import tempfile

release = runpy.run_path(str(Path(__file__).with_name('transcription-release-workflow.py')))
gate = release['gate']


def snapshot(repo):
    if gate.git(repo, 'diff', '--name-only', '-z') or gate.git(repo, 'ls-files', '--others', '--exclude-standard', '-z'):
        raise ValueError('use an isolated checkout without unstaged or untracked files')
    diff = gate.staged_diff(repo)
    if not diff:
        raise ValueError('empty staged diff')
    # Measuring this snapshot does not grant a capacity exception or a receipt.
    return {'head': gate.git(repo, 'rev-parse', 'HEAD').decode().strip(),
            'tree': gate.git(repo, 'write-tree').decode().strip(), 'diff_sha256': gate.digest(diff)}


def reading_quality_policy(baseline, staged, touched):
    """Keep session verdicts intact; exempt only untouched baseline failures."""
    def sessions(report, allow_empty=False):
        empty = (allow_empty and isinstance(report, dict) and report.get('sessions') == [] and
                 isinstance(report.get('errors'), list) and len(report['errors']) == 1 and
                 report['errors'][0].get('code') == 'NO_SESSIONS_FOUND')
        if (not isinstance(report, dict) or (report.get('errors') != [] and not empty) or
                not isinstance(report.get('sessions'), list) or (not report['sessions'] and not empty) or
                not isinstance(report.get('sourceTexts'), list)):
            raise ValueError('invalid reading-quality course report')
        result = {}
        for item in report['sessions']:
            name = item.get('file')
            if (not isinstance(name, str) or not re.fullmatch(r'session_[^/]+\.json', name) or
                    name in result or type(item.get('ok')) is not bool):
                raise ValueError('invalid reading-quality session report')
            result[name] = item['ok']
        if any(type(item.get('ok')) is not bool for item in report['sourceTexts']):
            raise ValueError('invalid reading-quality source report')
        return result
    old, new = sessions(baseline, allow_empty=True), sessions(staged)
    touched = set(touched)
    blocking = []
    for name in sorted(touched):
        if new.get(name) is not True:
            blocking.append('touched session must PASS: ' + name)
    for name, passed in sorted(old.items()):
        if name not in new:
            blocking.append('missing baseline session: ' + name)
        elif passed and not new[name]:
            blocking.append('PASS to FAIL: ' + name)
    for name in sorted(new.keys() - old.keys() - touched):
        if not new[name]:
            blocking.append('new failed session: ' + name)
    for item in staged['sourceTexts']:
        if not item['ok']:
            blocking.append('source text must PASS: ' + str(item.get('file')))
    legacy = sorted(name for name in new if not new[name] and old.get(name) is False and name not in touched)
    return dict(ok=not blocking, blocking=blocking, legacyDebt=legacy,
                touchedSessions=sorted(touched))


def reading_quality(repo, course, base, execute=subprocess.run):
    """Audit two Git snapshots with the same staged auditor, retaining raw reports."""
    repo = release['repository'](repo)
    if (not re.fullmatch('[0-9a-f]{40}', base) or
            gate.git(repo, 'cat-file', '-t', base).strip() != b'commit'):
        raise ValueError('expected an exact comparison commit')
    if not re.fullmatch(r'courses/[^/]+', course):
        raise ValueError('expected a course directory')
    tree = gate.git(repo, 'write-tree').decode().strip()
    paths = gate.git(repo, 'diff', '--name-only', '--no-renames', '-z', base, tree).decode().split('\0')
    prefix = course + '/sessions/'
    touched = [p[len(prefix):] for p in paths if p.startswith(prefix) and
               re.fullmatch(r'session_[^/]+\.json', p[len(prefix):])]
    # read-tree into a private alternate index; never reset the caller's index.
    with tempfile.TemporaryDirectory(prefix='reading-quality-') as tmp:
        root = Path(tmp)
        for label, revision in (('base', base), ('staged', tree)):
            folder = root / label
            folder.mkdir()
            env = dict(os.environ, GIT_INDEX_FILE=str(root / (label + '.index')))
            subprocess.run(['git', 'read-tree', revision], cwd=repo, env=env, check=True,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            subprocess.run(['git', 'checkout-index', '--all', '--prefix=' + str(folder) + '/'],
                           cwd=repo, env=env, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        reports = {}
        for label in ('base', 'staged'):
            revision = base if label == 'base' else tree
            inventory = gate.git(repo, 'ls-tree', '-r', '--name-only', '-z', revision,
                                 course + '/sessions/', course + '/source_text/').decode().split('\0')
            empty_base = label == 'base' and not any(
                p.startswith(course + '/sessions/') and
                re.fullmatch(r'session_[^/]+\.json', p[len(course + '/sessions/'):]) for p in inventory)
            if empty_base:
                # The audit needs a directory even when the course is new. Only
                # Git-proven absence may exempt its NO_SESSIONS_FOUND diagnostic.
                (root / label / course).mkdir(parents=True, exist_ok=True)
            argv = ['node', str(root / 'staged/scripts/audit_reading_quality.mjs'),
                    str(root / label / course), '--json']
            with tempfile.TemporaryFile() as stdout, tempfile.TemporaryFile() as stderr:
                result = execute(argv, cwd=root / label, stdout=stdout, stderr=stderr)
                stdout.seek(0)
                stderr.seek(0)
                raw, errors = stdout.read(), stderr.read()
            if result.returncode not in (0, 1):
                raise ValueError('reading-quality auditor failed: ' + errors.decode('utf-8', errors='replace'))
            try:
                report = json.loads(raw)
            except (ValueError, UnicodeDecodeError) as exc:
                raise ValueError('invalid reading-quality audit output') from exc
            if type(report.get('ok')) is not bool or result.returncode != int(not report['ok']):
                raise ValueError('reading-quality exit/report mismatch')
            for key, folder, pattern in (('sessions', 'sessions', r'session_.*\.json'),
                                         ('sourceTexts', 'source_text', r'.*\.txt')):
                prefix = course + '/' + folder + '/'
                expected = sorted(p[len(prefix):] for p in inventory if p.startswith(prefix) and
                                  '/' not in p[len(prefix):] and re.fullmatch(pattern, p[len(prefix):]))
                items = report.get(key)
                if (not isinstance(items, list) or any(not isinstance(i, dict) for i in items) or
                        [i.get('file') for i in items] != expected):
                    raise ValueError('incomplete reading-quality snapshot inventory: ' + key)
            empty_error = (empty_base and report.get('sessions') == [] and
                           isinstance(report.get('errors'), list) and len(report['errors']) == 1 and
                           isinstance(report['errors'][0], dict) and
                           report['errors'][0].get('code') == 'NO_SESSIONS_FOUND')
            if ((report.get('errors') != [] and not empty_error) or
                    any(type(i.get('ok')) is not bool for key in ('sessions', 'sourceTexts') for i in report[key]) or
                    report['ok'] != (not report['errors'] and all(i['ok'] for key in ('sessions', 'sourceTexts') for i in report[key]))):
                raise ValueError('invalid reading-quality aggregate verdict')
            reports[label] = dict(command=argv, exit_code=result.returncode, report=report,
                                  inventory=sorted(p for p in inventory if p),
                                  empty_session_inventory=empty_base,
                                  stdout_sha256=gate.digest(raw))
        policy = reading_quality_policy(reports['base']['report'], reports['staged']['report'], touched)
        return dict(schema='reading-quality-baseline-v1', base=base, tree=tree,
                    course=course, **policy, audits=reports)


PARALLEL_READONLY_GATES = frozenset({
    "preflight", "strict", "reading-quality", "summaries", "human-review-package", "golden"
})


def run_checks(repo, contract, base, out, resume=False, execute=subprocess.run, jobs=1):
    repo = release['repository'](repo)
    out = release['outside'](out, repo)
    if not re.fullmatch('[0-9a-f]{40}', base) or gate.git(repo, 'cat-file', '-t', base).strip() != b'commit':
        raise ValueError('expected an exact comparison commit')
    c = release['contract'](contract, repo)
    release['assert_staged_scope'](repo, c)
    state = snapshot(repo)
    # npm test includes the offline shard planner even on a single-session release.
    try:
        gate.git(repo, '--attr-source=' + state['tree'], 'rev-parse', '--show-toplevel')
    except subprocess.CalledProcessError as exc:
        raise ValueError('npm test requires Git with --attr-source support; check PATH') from exc
    commands = release['test_commands'](c)
    commands['reading-quality'] = ['python3', 'scripts/transcription-checks.py',
                                   '--reading-quality-course', c['course'], '--base', base]
    commands['v2'] = release['VITEST']['ARGV']
    commands['preflight'] = ['node', 'scripts/transcript-publish-preflight.mjs',
                             '--base', base, '--head', 'INDEX', '--strict-sessions']
    order = ['preflight', 'strict', 'reading-quality', 'summaries', 'human-review-package',
             'golden', 'npm-test', 'v2', 'build']
    env = dict(os.environ, TRANSCRIPT_BASE_SHA=base, NODE_OPTIONS='--max-old-space-size=4096')
    pins = dict(state=state, contract=release['binding'](contract), base=base, commands=commands,
                order=order, versions=[subprocess.check_output([cmd, '--version'], cwd=repo, env=env,
                                                              text=True).strip()
                                       for cmd in ('git', 'node', 'npm', 'python3')],
                options={k: env.get(k) for k in ('NODE_OPTIONS', 'CI', 'TRANSCRIPTIONS_RUN_QUALITY',
                                                  'TRANSCRIPTIONS_STRICT_COMPLETENESS', 'REQUIRE_SINIANZHU_RELEASE')})
    if not resume:
        out.mkdir(mode=0o700)
    checkpoint = out / 'checkpoint.json'
    manifest = out / 'tests.json'
    with (out / '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        done = {}

        def save():
            release['save'](checkpoint, release['seal'](dict(pins=pins, completed=done)))

        def verify():
            if snapshot(repo) != state or release['binding'](contract) != pins['contract']:
                raise ValueError('snapshot or contract changed during checks')
            for name, entry in done.items():
                log = out / entry['log']
                if (name not in commands or entry['command'] != commands[name] or entry['exit_code'] != 0
                        or log.is_symlink() or log.resolve().parent != out or
                        release['binding'](log)['sha256'] != entry['sha256']):
                    raise ValueError(f'invalid evidence for {name}')

        if resume:
            saved = release['load'](checkpoint, sealed=True)
            if saved['pins'] != pins:
                raise ValueError('stale evidence; start a fresh directory')
            done = saved['completed']
            verify()
        else:
            save()
        def _run_one(name):
            print('running', name, flush=True)
            with tempfile.NamedTemporaryFile(dir=out, prefix=name+'-', suffix='.log', delete=False) as log:
                err = subprocess.STDOUT
                if name == 'v2':
                    err = None  # Never mix stderr into the structured Vitest envelope.
                if name == 'build':
                    # Vite regenerates course date pages. Never let it dirty the source checkout.
                    with tempfile.TemporaryDirectory(dir=out, prefix='build-') as tmp:
                        gate.git(repo, 'checkout-index', '--all', '--prefix=' + tmp + '/')
                        (Path(tmp) / 'node_modules').symlink_to(repo / 'node_modules', target_is_directory=True)
                        result = execute(commands[name], cwd=tmp, env=env, stdout=log, stderr=err)
                else:
                    result = execute(commands[name], cwd=repo, env=env, stdout=log, stderr=err)
            path = Path(log.name)
            entry = dict(name=name, command=commands[name], exit_code=result.returncode,
                         log=path.name, sha256=gate.digest(path.read_bytes()))
            return name, path, entry, result.returncode

        workers = max(1, min(int(jobs or 1), 4))
        parallel_batch = [n for n in order if n in PARALLEL_READONLY_GATES and n not in done]
        for n in order:
            if n in done:
                print('reused', n, flush=True)
        if workers > 1 and len(parallel_batch) > 1:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(_run_one, n) for n in parallel_batch]
                results = [f.result() for f in futures]
            failures = []
            for name, path, entry, rc in results:
                release['save'](path.with_suffix('.json'), entry)
                if rc or not path.read_bytes().strip():
                    failures.append(f'{name} failed or produced no output: {path}')
                else:
                    done[name] = entry
            if done:
                verify()
                save()
            if failures:
                raise ValueError(failures[0])
        for name in order:
            if name in done:
                continue
            name, path, entry, rc = _run_one(name)
            release['save'](path.with_suffix('.json'), entry)
            if rc or not path.read_bytes().strip():
                raise ValueError(f'{name} failed or produced no output: {path}')
            done[name] = entry
            verify()
            save()

        evidence = dict(state, tests=[done[name] for name in release['REQUIRED']])
        if manifest.exists() and release['load'](manifest) != evidence:
            raise ValueError('changed tests.json')
        release['test_evidence'](manifest, state, read=lambda p: release['encoded'](evidence)
                                 if Path(p) == manifest else Path(p).read_bytes())
        if not manifest.exists():
            release['save'](manifest, evidence)
        print('Local tests only:', manifest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--contract', type=Path)
    parser.add_argument('--reading-quality-course')
    parser.add_argument('--base', required=True)
    parser.add_argument('--out-dir', type=Path)
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--jobs', type=int, default=1,
                        help='Concurrency for independent read-only gates (1=sequential, 2=2-way parallel)')
    args = parser.parse_args()
    try:
        if args.reading_quality_course:
            report = reading_quality(Path.cwd(), args.reading_quality_course, args.base)
            print(json.dumps(report, ensure_ascii=False, indent=2))
            sys.exit(0 if report['ok'] else 1)
        if args.contract is None or args.out_dir is None:
            parser.error('--contract and --out-dir are required for local checks')
        run_checks(Path.cwd(), args.contract, args.base, args.out_dir, args.resume, jobs=args.jobs)
    except (ValueError, OSError, subprocess.CalledProcessError, KeyError) as exc:
        sys.exit(f'BLOCKED: {exc}')
