#!/usr/bin/env python3
"""Opt-in pre-commit batch gate: no-send capacity preflight, generation or offline check.

Use only the independent reviewer's pins from a trusted installation and run.
This checks local execution evidence, not provider identity or release authorization.
"""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
from types import SimpleNamespace

PLAN = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('transcription-review-plan.py'))))


def _target(repo, course, session):
    if any(k in os.environ for k in (
        'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE',
        'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_REPLACE_REF_BASE',
    )):
        raise PLAN.Blocked('unset Git worktree, index and object store overrides')
    try:
        repo = Path(repo).resolve(strict=True)
        git = PLAN.WORKFLOW.shard_preflight().git
        root = Path(os.fsdecode(git(repo, 'rev-parse', '--show-toplevel').removesuffix(b'\n')))
    except (OSError, subprocess.CalledProcessError):
        raise PLAN.Blocked('--repo must identify an existing Git worktree root') from None
    PLAN.require(root == repo, '--repo must identify the current worktree root')
    return dict(repo=str(repo), source=PLAN.WORKFLOW.scope(course, session))


def _scope(repo, course, session, codex_executable, codex_sha256):
    target = _target(repo, course, session)
    executable = Path(codex_executable)
    PLAN.require(executable.is_absolute() and '..' not in executable.parts
                 and isinstance(codex_sha256, str) and re.fullmatch(r'[0-9a-f]{64}', codex_sha256),
                 'an independent native Codex absolute path and SHA-256 pin are required')
    return dict(target, executable=str(executable), executable_sha256=codex_sha256)


def preflight(*, repo, course, session, **inputs):
    """Verify the pinned plan and report local byte counts, not review approval."""
    target = _target(repo, course, session)
    PLAN._archive_header(inputs['plan_sha256'], inputs['obligations_sha256'], inputs['review_mode'])
    return PLAN.preflight_formal_plan(formal=target, **inputs)


def generate(*, repo, course, session, codex_executable, codex_sha256, packet, obligations,
             obligations_sha256, plan_dir, plan_sha256, review_mode, archive, scratch, authorize_native,
             max_payload_bytes=PLAN.LIMIT, max_prompt_bytes=PLAN.LIMIT):
    """Only this direct native path hands a formal archive pin to the reviewer."""
    PLAN.require(authorize_native is True, 'explicit authorization to send all required originals is needed')
    formal = _scope(repo, course, session, codex_executable, codex_sha256)
    PLAN._archive_header(plan_sha256, obligations_sha256, review_mode, formal)
    _, path = PLAN._archive_path(packet, archive)
    PLAN.require(not os.path.lexists(path), 'archive already exists; use a fresh attempt')
    execution = PLAN._execute_checked(
        packet, obligations, obligations_sha256, plan_dir, plan_sha256, max_payload_bytes, max_prompt_bytes,
        native=True, scratch=scratch, review_mode=review_mode, authorize_native=True, formal=formal)
    if execution['status'] == 'BLOCKED':
        raise PLAN.Blocked(execution['reason'])
    PLAN.require(execution['status'] == 'NATIVE_REVIEW_CANDIDATE', 'review returned CHANGES_REQUESTED')
    return PLAN._archive_native_plan(
        packet=packet, obligations=obligations, obligations_sha256=obligations_sha256, plan_dir=plan_dir,
        plan_sha256=plan_sha256, review_mode=review_mode, archive=archive, execution=execution,
        max_payload_bytes=max_payload_bytes, max_prompt_bytes=max_prompt_bytes, formal=formal)


def check(*, repo, course, session, codex_executable, codex_sha256, **inputs):
    """Rebuild and replay the independently pinned native attempt without Codex."""
    formal = _scope(repo, course, session, codex_executable, codex_sha256)
    replay = PLAN._replay_native_archive(formal=formal, **inputs)
    if replay['status'] == 'BLOCKED':
        raise PLAN.Blocked(replay['reason'])
    PLAN.require(replay['status'] == 'NATIVE_ARCHIVE_REPLAY_VERIFIED' and
                 replay['review_status'] == 'NATIVE_REVIEW_CANDIDATE', 'review returned CHANGES_REQUESTED')
    # Use the existing production predicate, not an envelope's claimed approval.
    records = replay['batch_records']
    PLAN.require(len(records) >= 2 and all(
        record['kind'] == 'native_plan_execution' and PLAN.WORKFLOW.gate.approved(record['result'], inputs['review_mode'])
        for record in (*records, replay['cross_batch_record'])), 'native review did not approve complete coverage')
    return len(records)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    actions = parser.add_subparsers(dest='action', required=True)
    for action in ('preflight', 'generate', 'check'):
        p = actions.add_parser(action, allow_abbrev=False,
                               description=('No send or archive; measures exact batch stdin and minimum cross-batch stdin. '
                                            'Actual reviewer records can make the cross-batch request larger.'
                                            if action == 'preflight' else None))
        for flag in ('repo', 'packet', 'obligations', 'plan-dir'):
            p.add_argument('--' + flag, required=True, type=Path)
        for flag in ('course', 'session', 'obligations-sha256', 'plan-sha256'):
            p.add_argument('--' + flag, required=True)
        p.add_argument('--review-mode', required=True, choices=PLAN.WORKFLOW.gate.REVIEW_MODES)
        for cap in ('max-payload-bytes', 'max-prompt-bytes'):
            p.add_argument('--' + cap, type=int, default=PLAN.LIMIT)
        if action != 'preflight':
            for flag in ('archive', 'codex-executable'):
                p.add_argument('--' + flag, required=True, type=Path)
            p.add_argument('--codex-sha256', required=True)
        if action == 'generate':
            p.add_argument('--scratch', required=True, type=Path)
            p.add_argument('--authorize-native', action='store_true', required=True)
        elif action == 'check':
            p.add_argument('--archive-sha256', required=True)
    args = vars(parser.parse_args())
    action = args.pop('action')
    try:
        if action == 'preflight':
            result = preflight(**args)
            print(json.dumps(result, sort_keys=True))
            return 0 if result['status'] == 'CAPACITY_PREFLIGHT_OK' else 2
        elif action == 'generate':
            sha = generate(**args)
            print(f'ARCHIVED: formal native capture; archive SHA256 {sha}; run check before commit')
        else:
            count = check(**args)
            print(f'PASS: formal batch check ({count} batches and cross-batch)')
        return 0
    except PLAN.Blocked as exc:
        print(f'BLOCKED: {exc}', file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError, RuntimeError, subprocess.SubprocessError) as exc:
        # Avoid exposing paths, source bytes, provider output or exception payloads.
        print(f'BLOCKED: formal batch validation failed ({type(exc).__name__})', file=sys.stderr)
    return 2


if __name__ == '__main__':
    raise SystemExit(main())
