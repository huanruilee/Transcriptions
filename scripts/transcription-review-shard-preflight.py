#!/usr/bin/env python3
"""Plan and verify local raw-byte shards; never produce a review receipt."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys


LIMIT = 256000
MANIFEST = 'manifest.json'
DIFF_ARGS = ('diff', '--cached', '--binary', '--no-ext-diff', '--no-textconv', '--full-index')


def git(repo, *args):
    # Do not let a partial clone fetch missing objects, even on older Git
    # versions that do not honor GIT_NO_LAZY_FETCH.
    env = dict(os.environ, GIT_NO_LAZY_FETCH='1', GIT_ALLOW_PROTOCOL='', GIT_NO_REPLACE_OBJECTS='1')
    return subprocess.check_output(
        ['git', '-C', repo, '-c', 'core.fsmonitor=false', *args],
        env=env, stderr=subprocess.PIPE,
    )


def pins(repo):
    # write-tree fails for unmerged indexes; HEAD must already be a commit.
    return {key: git(repo, *args).strip().decode('ascii') for key, args in (
        ('head', ('rev-parse', '--verify', 'HEAD^{commit}')),
        ('tree', ('write-tree',)),
    )}


def assert_pins(repo, before):
    if pins(repo) != before:
        raise ValueError('HEAD or index tree changed; discard the attempt and retry')


def assert_snapshot(repo, before, diff):
    assert_pins(repo, before)
    if staged_diff(repo) != diff:
        raise ValueError('full staged diff changed; discard the attempt and retry')
    assert_pins(repo, before)


def staged_diff(repo):
    # Keep the release workflow's diff bytes as the source, but refuse Git
    # settings that would quietly omit staged gitlink changes from them.
    scan = ('diff', '--cached', '--raw', '-z', '--no-renames', '--no-ext-diff', '--no-textconv')
    if git(repo, *scan) != git(repo, *scan, '--ignore-submodules=none'):
        raise ValueError('Git configuration hides staged submodule changes')
    return git(repo, *DIFF_ARGS)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def layout(diff, cap):
    """Partition the diff into ordered, contiguous, byte-exact shards.

    A shard boundary normally falls on an LF. When a single diff line is
    longer than the cap there is no LF to cut at, so the shard is cut inside
    that line at the last complete UTF-8 code point instead: the cut keeps
    every byte in order, drops nothing, repeats nothing and never splits a
    code point. A shard is therefore always an exact byte range of the
    original diff, never a rewritten or truncated excerpt.
    """
    if not diff:
        raise ValueError('empty staged diff')
    offset = 0
    while offset < len(diff):
        end = min(offset + cap, len(diff))
        if end < len(diff):
            # Split at LF only. CR and all other bytes are opaque to us.
            boundary = diff.rfind(b'\n', offset, end)
            if boundary >= offset:
                end = boundary + 1
            else:
                # One diff line is longer than the cap: cut inside it at a
                # UTF-8 code point boundary so no shard holds invalid text.
                while end > offset and (diff[end] & 0xC0) == 0x80:
                    end -= 1
                if end <= offset:
                    raise ValueError('shard byte cap cannot hold one UTF-8 code point')
        yield offset, end
        offset = end


def describe(before, diff, cap):
    shards = [
        {'file': f'shard-{i:06d}.diff', 'offset': start, 'bytes': end - start,
         'sha256': digest(diff[start:end]),
         'starts_line': start == 0 or diff[start - 1] == 0x0A,
         'ends_line': diff[start:end].endswith(b'\n') or end == len(diff)}
        for i, (start, end) in enumerate(layout(diff, cap), 1)
    ]
    manifest = {'version': 1, **before, 'max_shard_bytes': cap,
                'diff_sha256': digest(diff), 'diff_bytes': len(diff), 'shards': shards}
    canonical = (json.dumps(manifest, indent=2, sort_keys=True) + '\n').encode('ascii')
    return manifest, canonical


def bundle_path(repo, requested):
    if requested.is_symlink():
        raise ValueError('bundle must not be a symbolic link')
    bundle = requested.resolve()
    protected = [Path(os.fsdecode(git(repo, 'rev-parse', *args).removesuffix(b'\n'))).resolve()
                 for args in (('--show-toplevel',), ('--absolute-git-dir',),
                              ('--path-format=absolute', '--git-common-dir'))]
    if repo != protected[0]:
        raise ValueError('--repo must name the worktree root')
    if any(bundle.is_relative_to(root) for root in protected):
        raise ValueError('bundle must be outside the worktree and Git administrative directories')
    return bundle


def private_write(path, payload):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
        out.write(payload)


def plan(repo, bundle, diff, manifest, canonical):
    # Require a fresh destination. Publish metadata only after all shards and
    # the final pin check; interruption cannot turn a partial bundle into success.
    bundle.mkdir(mode=0o700)
    try:
        for shard in manifest['shards']:
            start = shard['offset']
            private_write(bundle / shard['file'], diff[start:start + shard['bytes']])
        assert_snapshot(repo, manifest_pins(manifest), diff)
        private_write(bundle / MANIFEST, canonical)
    except BaseException:
        shutil.rmtree(bundle)
        raise


def manifest_pins(manifest):
    return {key: manifest[key] for key in ('head', 'tree')}


@contextmanager
def open_bundle(bundle):
    fd = os.open(bundle, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        yield fd
    finally:
        os.close(fd)


def read_exact(directory, name, length):
    # Never follow untrusted names/symlinks or block opening a FIFO. A file
    # that grows after the stat still cannot cause an unbounded read.
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, 'rb') as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size != length:
            raise ValueError('bundle file type or size mismatch')
        data = source.read(length + 1)
    if len(data) != length:
        raise ValueError('bundle file size changed while reading')
    return data


def verify(repo, bundle, diff, manifest, canonical):
    with open_bundle(bundle) as directory:
        expected = {MANIFEST, *(s['file'] for s in manifest['shards'])}
        if set(os.listdir(directory)) != expected:
            raise ValueError('bundle has missing or unexpected files')
        # Do not parse untrusted JSON or use its filenames/bounds. Re-derive
        # the entire canonical manifest from live Git and the caller's cap.
        if read_exact(directory, MANIFEST, len(canonical)) != canonical:
            raise ValueError('manifest does not match the staged snapshot and byte cap')
        offset = 0
        assembled = hashlib.sha256()
        for shard in manifest['shards']:
            raw = read_exact(directory, shard['file'], shard['bytes'])
            end = offset + len(raw)
            if offset != shard['offset'] or raw != diff[offset:end] or digest(raw) != shard['sha256']:
                raise ValueError('shard bytes, hash or coverage mismatch')
            assembled.update(raw)
            offset = end
        if offset != manifest['diff_bytes'] or assembled.hexdigest() != manifest['diff_sha256']:
            raise ValueError('reassembled byte count or full diff hash mismatch')
    assert_snapshot(repo, manifest_pins(manifest), diff)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=('plan', 'verify'))
    parser.add_argument('--repo', required=True, type=Path, help='target Git worktree root')
    parser.add_argument('--bundle', required=True, type=Path, help='private directory outside the worktree')
    parser.add_argument('--max-shard-bytes', type=int, default=LIMIT,
                        help=f'raw byte cap (1–{LIMIT}); use the same cap for plan and verify')
    args = parser.parse_args()
    try:
        if not 1 <= args.max_shard_bytes <= LIMIT:
            raise ValueError(f'shard byte cap must be between 1 and {LIMIT}')
        if any(k in os.environ for k in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR')):
            raise ValueError('unset Git worktree/index overrides before using --repo')
        repo = args.repo.resolve(strict=True)
        bundle = bundle_path(repo, args.bundle)
        before = pins(repo)
        diff = staged_diff(repo)
        assert_pins(repo, before)
        manifest, canonical = describe(before, diff, args.max_shard_bytes)
        action = plan if args.command == 'plan' else verify
        action(repo, bundle, diff, manifest, canonical)
    except subprocess.CalledProcessError:
        print('BLOCKED: Git could not read the staged snapshot (check HEAD, index and local objects)', file=sys.stderr)
        return 2
    except (OSError, RuntimeError):
        # Do not emit filesystem paths or Git stderr to incidental logs.
        print('BLOCKED: cannot access the Git worktree or bundle safely', file=sys.stderr)
        return 2
    except ValueError as exc:
        print(f'BLOCKED: {exc}', file=sys.stderr)
        return 2
    label = 'PLANNED (not reviewed)' if args.command == 'plan' else 'VERIFIED (bytes only; not reviewed)'
    print(f'{label}: {manifest["diff_bytes"]} diff bytes in {len(manifest["shards"])} shards; '
          f'SHA256 {manifest["diff_sha256"]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
