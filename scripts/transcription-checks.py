#!/usr/bin/env python3
"""Collect local evidence in an exclusive, trusted staged checkout. Never approve or publish."""
import argparse
import fcntl
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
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


def run_checks(repo, contract, base, out, resume=False, execute=subprocess.run):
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
    commands['reading-quality'] = ['npm', 'run', 'audit:reading-quality', '--', c['course']]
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
        for name in order:
            if name in done:
                print('reused', name, flush=True)
                continue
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
            release['save'](path.with_suffix('.json'), entry)
            if result.returncode or not path.read_bytes().strip():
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
    parser.add_argument('--contract', type=Path, required=True)
    parser.add_argument('--base', required=True)
    parser.add_argument('--out-dir', type=Path, required=True)
    parser.add_argument('--resume', action='store_true')
    args = parser.parse_args()
    try:
        run_checks(Path.cwd(), args.contract, args.base, args.out_dir, args.resume)
    except (ValueError, OSError, subprocess.CalledProcessError, KeyError) as exc:
        sys.exit(f'BLOCKED: {exc}')
