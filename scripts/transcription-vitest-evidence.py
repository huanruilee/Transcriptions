#!/usr/bin/env python3
"""Capture and validate a single, unfiltered Vitest run for release evidence."""
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile


ARGV = ['python3', 'scripts/transcription-vitest-evidence.py']
FORMAT = 'transcription-vitest-evidence-v1'
LIMIT = 4 * 1024 * 1024


def invalid(detail):
    return ValueError(f'formal test v2: {detail}')


def require(condition, detail):
    if not condition:
        raise invalid(detail)


def json_object(text, label):
    def pairs(items):
        result = dict(items)
        require(len(result) == len(items), 'duplicate JSON key')
        return result

    def nonfinite(_):
        raise invalid('nonfinite JSON')

    try:
        value = json.loads(text, object_pairs_hook=pairs, parse_constant=nonfinite)
    except (json.JSONDecodeError, RecursionError) as exc:
        raise invalid(f'malformed {label}') from exc
    require(isinstance(value, dict), f'malformed {label}')
    return value


def reporter_totals(report):
    def count(obj, key, expected):
        require(type(obj.get(key)) is int and obj[key] == expected, f'inconsistent reporter {key}')

    require(report.get('success') is True, 'unsuccessful reporter')
    # Vitest's JSON reporter omits runtime errors. If a reporter emits them,
    # reject nonempty fields as well as checking the default reporter below.
    for key in ('errors', 'unhandledErrors'):
        require(key not in report or report[key] == [], f'reporter {key} present')
    if 'numUnhandledErrors' in report:
        count(report, 'numUnhandledErrors', 0)
    snapshot = report.get('snapshot')
    require(isinstance(snapshot, dict) and snapshot.get('failure') is False, 'missing or failed reporter snapshot')
    for key in ('filesUnmatched', 'unmatched'):
        count(snapshot, key, 0)

    files = report.get('testResults')
    require(isinstance(files, list) and files, 'missing reporter file results')
    names, assertions, minimum_suites = set(), 0, len(files)
    for file in files:
        require(isinstance(file, dict) and file.get('status') == 'passed' and file.get('message') == '',
                'non-passing reporter file')
        name, rows = file.get('name'), file.get('assertionResults')
        require(isinstance(name, str) and name.strip() and name not in names, 'invalid or repeated reporter file')
        names.add(name)
        if not isinstance(rows, list) or not rows:
            raise invalid('missing reporter assertions for file')
        ancestors = {}
        for row in rows:
            require(isinstance(row, dict) and row.get('status') == 'passed' and row.get('failureMessages') == [],
                    'non-passing reporter assertion')
            title, lineage = row.get('title'), row.get('ancestorTitles')
            if not isinstance(title, str) or not isinstance(lineage, list) or not all(isinstance(s, str) for s in lineage):
                raise invalid('invalid reporter assertion identity')
            require(row.get('fullName') == ' '.join([*lineage, title] if title else lineage),
                    'invalid reporter assertion identity')
            parent = 0
            for ancestor in lineage:
                parent = ancestors.setdefault((parent, ancestor), len(ancestors) + 1)
        assertions += len(rows)
        minimum_suites += len(ancestors)
    for key in ('numTotalTests', 'numPassedTests'):
        count(report, key, assertions)
    for key in ('numFailedTests', 'numPendingTests', 'numTodoTests', 'numFailedTestSuites', 'numPendingTestSuites'):
        count(report, key, 0)
    # Vitest counts file roots AND describe nodes, not just files. Assertion
    # titles give a lower bound (empty or same-named describes can add suites).
    suites = report.get('numTotalTestSuites')
    require(type(suites) is int and suites >= minimum_suites, 'inconsistent reporter numTotalTestSuites')
    count(report, 'numPassedTestSuites', suites)
    return len(files), assertions, suites


def validate(text, size):
    require(size <= LIMIT, 'structured log exceeds the local byte cap; no truncation')
    envelope = json_object(text, 'structured log')
    require(set(envelope) == {'format', 'exit_code', 'raw_log', 'report'} and envelope['format'] == FORMAT,
            'invalid structured log envelope')
    require(type(envelope['exit_code']) is int and envelope['exit_code'] == 0, 'unsuccessful nested npm exit code')
    raw, report = envelope['raw_log'], envelope['report']
    require(isinstance(raw, str) and raw.strip(), 'missing raw log')
    require(isinstance(report, str) and report.strip(), 'missing JSON reporter output')
    try:
        raw_bytes, report_bytes = raw.encode(), report.encode()
    except UnicodeEncodeError as exc:
        raise invalid('non-UTF-8 structured log content') from exc
    output = re.sub(r'\x1b\[[0-9;]*m', '', raw)
    # Error: alone is also emitted by browser/test diagnostics. Keep the other
    # legacy controls and check the default reporter's actual failure controls.
    require(not re.search(r'\bHARD[\s_-]+RED\b|\[(?:RED|FAIL)\]|STRICT_CHECK_FAILED|'
                          r'^[ \t]*(?:npm (?:ERR!|error)\b|not ok\b|FAIL\s|'
                          r'(?:Errors +\d+ errors?|Type Errors +\d+ failed|Leaks +\d+ leaks?)\b)|'
                          r'\bVitest caught \d+ unhandled errors?\b|\bUnhandled Errors?\b|'
                          r'^[ \t]*[─⎯-]+[ \t]*(?:Failed (?:Suites|Tests)|Unhandled Rejection|Uncaught Exception)\b',
                          output, re.I | re.M), 'failure or unhandled error in Vitest runner output')
    files, tests, suites = reporter_totals(json_object(report, 'JSON reporter output'))
    for label, total in (('Test Files', files), ('Tests', tests)):
        lines = re.findall(r'^[ \t]*' + label + r'[ \t]+([^\r\n]+)', output, re.M)
        require(len(lines) == 1 and lines[0].strip() == f'{total} passed ({total})',
                f'inconsistent or missing {label} summary')
    return dict(kind='validated_vitest_report', nested_exit_code=envelope['exit_code'],
                test_files=dict(passed=files, skipped=0, total=files),
                tests=dict(passed=tests, skipped=0, total=tests), reporter_suites=suites,
                raw_log_sha256=hashlib.sha256(raw_bytes).hexdigest(), raw_log_bytes=len(raw_bytes),
                report_sha256=hashlib.sha256(report_bytes).hexdigest(), report_bytes=len(report_bytes))


def capture():
    require(len(sys.argv) == 1, 'capture takes no arguments; run from the tested checkout')
    with tempfile.TemporaryDirectory(prefix='transcription-vitest-') as tmp:
        report_path = Path(tmp).resolve() / 'report.json'
        command = ['npm', 'run', 'test:v2', '--', '--reporter=default', '--reporter=json',
                   f'--outputFile={report_path}']
        env = os.environ | {'CI': 'true', 'NO_COLOR': '1', 'FORCE_COLOR': '0'}
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              env=env, start_new_session=True) as child:
            assert child.stdout is not None  # stdout=PIPE above
            try:
                raw = child.stdout.read(LIMIT + 1)
                require(len(raw) <= LIMIT, 'raw log exceeds the local byte cap; no truncation')
                code = child.wait()
            except BaseException:
                try:
                    os.killpg(child.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                raise
        report = None
        if report_path.exists():
            with report_path.open('rb') as stream:
                report_bytes = stream.read(LIMIT + 1 - len(raw))
            require(len(raw) + len(report_bytes) <= LIMIT, 'raw log + report exceed the local byte cap; no truncation')
            report = report_bytes.decode('utf-8')
        text = json.dumps(dict(format=FORMAT, exit_code=code, raw_log=raw.decode('utf-8'), report=report),
                          ensure_ascii=False, separators=(',', ':')) + '\n'
        envelope = text.encode('utf-8')
        require(len(envelope) <= LIMIT, 'structured log exceeds the local byte cap; no truncation')
        sys.stdout.buffer.write(envelope)
        validate(text, len(envelope))


if __name__ == '__main__':
    try:
        capture()
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)