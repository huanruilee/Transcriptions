#!/usr/bin/env python3
"""Verify the proposed multi-batch contract locally; never attest to a review."""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import stat
import subprocess
import sys
import time
from types import SimpleNamespace

# Reuse preflight's exact snapshot/bundle checks and the official result predicate,
# but never call the official receipt check or provider runner. run_path does not
# write sibling bytecode caches into the worktree.
HERE = Path(__file__).resolve().parent
PREFLIGHT = SimpleNamespace(**runpy.run_path(str(HERE / 'transcription-review-shard-preflight.py')))
REVIEW = SimpleNamespace(**runpy.run_path(str(HERE / 'transcription-codex-review.py')))
CONTEXT_LIMIT = 64000
RECORD_LIMIT = 16 * 1024 * 1024
MAX_AGE = 86400


def read_limited(path, limit, directory=None):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    with os.fdopen(fd, 'rb') as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or not 1 <= info.st_size <= limit:
            raise ValueError('input is not a regular, nonempty file within the byte limit')
        data = source.read(info.st_size + 1)
    if len(data) != info.st_size:
        raise ValueError('input size changed while reading')
    return data


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate key')
        result[key] = value
    return result


def invalid_number(_):
    raise ValueError('only integer numbers are allowed')


def load_record(directory, name):
    raw = read_limited(name, RECORD_LIMIT, directory)
    try:
        value = json.loads(raw.decode('utf-8'), object_pairs_hook=unique_object,
                           parse_float=invalid_number, parse_constant=invalid_number)
        if not isinstance(value, dict):
            raise ValueError('not an object')
    except (ValueError, RecursionError):
        raise ValueError(f'invalid contract JSON in {name}') from None
    return value, PREFLIGHT.digest(raw)


def check_envelope(record, binding, mode, now, label):
    if (record.keys() != binding.keys() | {'reviewed_at', 'result'}
            or any(type(record[k]) is not type(v) or record[k] != v for k, v in binding.items())):
        raise ValueError(f'{label} envelope does not match the expected binding')
    reviewed_at = record['reviewed_at']
    if type(reviewed_at) is not int or not now - MAX_AGE <= reviewed_at <= now:
        raise ValueError(f'{label} timestamp is invalid, expired or in the future')
    if not REVIEW.approved(record['result'], mode):
        raise ValueError(f'{label} result has incomplete coverage, blockers or invalid limitations')
    return reviewed_at


def limitations(record):
    return {(item['source_gap'], item['public_disclosure'])
            for item in record['result']['accepted_limitations']}


def verify_records(directory, manifest, common):
    shards = manifest['shards']
    names = [f'batch-{i:06d}.json' for i in range(1, len(shards) + 1)]
    if set(os.listdir(directory)) != {'plan.json', 'final.json', *names}:
        raise ValueError('records directory has missing or unexpected files')
    plan, plan_sha = load_record(directory, 'plan.json')
    expected = dict(common, kind='plan', **{k: manifest[k] for k in (
        'max_shard_bytes', 'diff_bytes', 'shards')})
    # Compare JSON values with exact numeric/boolean types, independent of key order.
    try:
        matches = json.dumps(plan, sort_keys=True) == json.dumps(expected, sort_keys=True)
    except RecursionError:
        matches = False
    if not matches:
        raise ValueError('plan does not match the live snapshot, bundle and requested review context')
    binding = dict(common, plan_sha256=plan_sha, codex_exit=0)
    now = int(time.time())
    mode = common['review_mode']
    receipt_hashes, accepted = [], set()
    latest_batch = 0
    for i, (name, shard) in enumerate(zip(names, shards, strict=True), 1):
        receipt, receipt_sha = load_record(directory, name)
        expected = dict(binding, kind='batch', batch_index=i, shard_sha256=shard['sha256'])
        reviewed_at = check_envelope(receipt, expected, mode, now, f'batch {i}')
        latest_batch = max(latest_batch, reviewed_at)
        receipt_hashes.append(receipt_sha)
        accepted.update(limitations(receipt))
    final, _ = load_record(directory, 'final.json')
    expected = dict(binding, kind='cross_batch', batch_receipt_sha256s=receipt_hashes)
    if check_envelope(final, expected, mode, now, 'cross-batch') < latest_batch:
        raise ValueError('cross-batch record predates a bound batch')
    if not accepted.issubset(limitations(final)):
        raise ValueError('cross-batch record drops batch limitations')
    return len(names)


def verify(args):
    if not 1 <= args.max_shard_bytes <= PREFLIGHT.LIMIT:
        raise ValueError(f'shard byte cap must be between 1 and {PREFLIGHT.LIMIT}')
    if not re.fullmatch('[0-9a-f]{32}', args.attempt_id):
        raise ValueError('attempt ID must be 32 lowercase hexadecimal digits')
    if any(key in os.environ for key in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR')):
        raise ValueError('unset Git worktree/index overrides before using --repo')
    repo = args.repo.resolve(strict=True)
    bundle = PREFLIGHT.bundle_path(repo, args.bundle)
    records = PREFLIGHT.bundle_path(repo, args.records)
    context = PREFLIGHT.bundle_path(repo, args.context)
    evidence = read_limited(context, CONTEXT_LIMIT)
    if not evidence.strip():
        raise ValueError('empty global context')
    before = PREFLIGHT.pins(repo)
    diff = PREFLIGHT.staged_diff(repo)
    PREFLIGHT.assert_pins(repo, before)
    manifest, canonical = PREFLIGHT.describe(before, diff, args.max_shard_bytes)
    PREFLIGHT.verify(repo, bundle, diff, manifest, canonical)
    if len(manifest['shards']) < 2:
        raise ValueError('multi-batch contract requires at least two preflight shards')
    common = dict(before, version=1, diff_sha256=manifest['diff_sha256'],
                  bundle_sha256=PREFLIGHT.digest(canonical), context_sha256=PREFLIGHT.digest(evidence),
                  attempt_id=args.attempt_id, review_mode=args.review_mode,
                  model=REVIEW.MODEL, policy_version=REVIEW.POLICY_VERSION)
    with PREFLIGHT.open_bundle(records) as directory:
        count = verify_records(directory, manifest, common)
    if evidence != read_limited(context, CONTEXT_LIMIT):
        raise ValueError('global context changed during verification')
    if diff != PREFLIGHT.staged_diff(repo):
        raise ValueError('full staged diff changed during verification')
    PREFLIGHT.assert_pins(repo, before)
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ('repo', 'bundle', 'records', 'context'):
        parser.add_argument(f'--{flag}', required=True, type=Path)
    parser.add_argument('--review-mode', required=True, choices=REVIEW.REVIEW_MODES)
    parser.add_argument('--attempt-id', required=True, help='expected ID, pinned independently per attempt')
    parser.add_argument('--max-shard-bytes', required=True, type=int, help='same byte cap as preflight')
    try:
        count = verify(parser.parse_args())
    except subprocess.CalledProcessError:
        print('BLOCKED: Git could not read the staged snapshot', file=sys.stderr)
        return 2
    except (OSError, RuntimeError):
        print('BLOCKED: cannot access the Git worktree or inputs safely', file=sys.stderr)
        return 2
    except ValueError as exc:
        print(f'BLOCKED: {exc}', file=sys.stderr)
        return 2
    print(f'STRUCTURALLY_VALID: {count} batch envelopes and one cross-batch record; '
          'provider, evidence and content not verified')
    return 0


if __name__ == '__main__':
    sys.exit(main())
