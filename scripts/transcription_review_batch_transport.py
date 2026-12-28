"""Direct Codex batch transport; no CLI, approval predicate or release receipt.

The trusted caller must authorize disclosure, pin the live snapshot and choose all
semantically required excerpts. Evidence describes local stdin/stdout, not a
provider signature, authenticated account, or proof of model-side coverage.
"""
import base64
from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import shutil
import subprocess
import tempfile
import time
from types import SimpleNamespace

_CONTRACT = SimpleNamespace(**runpy.run_path(str(Path(__file__).with_name('transcription-review-batch-verify.py'))))
_REVIEW = _CONTRACT.REVIEW
MODEL = _REVIEW.MODEL
POLICY_VERSION = _REVIEW.POLICY_VERSION
PROMPT_CAP = 192000
_EVENT_CAP = 1024 * 1024
_ARCHIVE_STDERR_CAP = 65536
_RESPONSE_CAP = 16000
_TIMEOUT = 150
_DIGEST = _CONTRACT.PREFLIGHT.digest
_DISABLED = ('shell_tool', 'shell_snapshot', 'apps', 'plugins', 'hooks', 'skill_search',
             'browser_use', 'computer_use', 'multi_agent', 'multi_agent_v2', 'goals',
             'memories', 'image_generation', 'request_permissions_tool', 'step_model_switching')
_run = subprocess.run


@dataclass(frozen=True, slots=True)
class _Capture:
    argv: tuple[str, ...]
    executable_sha256: str
    codex_exit: int
    completed_at: int
    stdin: bytes
    stdout: bytes
    stderr: bytes
    response: bytes


@dataclass(frozen=True, slots=True)
class ExecutionEvidence:
    canonical_json: bytes
    _capture: _Capture = field(repr=False)

    def as_dict(self):
        return json.loads(self.canonical_json)


def _require(ok, message):
    if not ok:
        raise ValueError(message)


def _wire(value):
    return (json.dumps(value, sort_keys=True, indent=2, ensure_ascii=False,
                       allow_nan=False) + '\n').encode('utf-8')


def _json(raw):
    try:
        value = json.loads(raw.decode('utf-8') if isinstance(raw, bytes) else raw,
                           object_pairs_hook=_CONTRACT.unique_object,
                           parse_float=_CONTRACT.invalid_number, parse_constant=_CONTRACT.invalid_number)
        _require(isinstance(value, dict), 'expected object')
        return value
    except (ValueError, RecursionError):
        raise ValueError('invalid transport JSON object') from None


def _hex(value, pattern):
    return isinstance(value, str) and re.fullmatch(pattern, value) is not None


def _bind(binding, diff, context, manifest, plan):
    common = {'version', 'kind', 'head', 'tree', 'diff_sha256', 'bundle_sha256', 'context_sha256',
              'plan_sha256', 'attempt_id', 'review_mode', 'model', 'policy_version'}
    kind = binding.get('kind')
    extra = {'batch_index', 'shard_sha256'} if kind == 'batch' else {'batch_receipt_sha256s'}
    _require(kind in ('batch', 'cross_batch') and set(binding) == common | extra and
             type(binding['version']) is int and binding['version'] == 1 and
             binding['model'] == MODEL and binding['policy_version'] == POLICY_VERSION and
             binding['review_mode'] in _REVIEW.REVIEW_MODES and _hex(binding['attempt_id'], r'[0-9a-f]{32}') and
             all(_hex(binding[k], r'(?:[0-9a-f]{40}|[0-9a-f]{64})') for k in ('head', 'tree')) and
             all(_hex(binding[k], r'[0-9a-f]{64}') for k in ('bundle_sha256', 'plan_sha256')) and
             _DIGEST(diff) == binding['diff_sha256'] and _DIGEST(context) == binding['context_sha256'] and
             _DIGEST(manifest) == binding['bundle_sha256'] and _DIGEST(plan) == binding['plan_sha256'],
             'invalid task binding or snapshot digests')
    cap = _json(manifest).get('max_shard_bytes')
    _require(type(cap) is int and 1 <= cap <= _CONTRACT.PREFLIGHT.LIMIT, 'invalid manifest byte cap')
    expected, canonical = _CONTRACT.PREFLIGHT.describe({k: binding[k] for k in ('head', 'tree')}, diff, cap)
    _require(manifest == canonical and len(expected['shards']) >= 2, 'manifest does not bind the exact multi-batch diff')
    expected_plan = {k: binding[k] for k in common - {'kind', 'plan_sha256'}}
    expected_plan.update(kind='plan', **{k: expected[k] for k in ('max_shard_bytes', 'diff_bytes', 'shards')})
    _require(_wire(_json(plan)) == _wire(expected_plan), 'plan does not match the task and manifest')
    return expected['shards']


def prepare(*, binding, instruction, context, diff, manifest, plan, originals, missing=(), batch_records=(), cap=PROMPT_CAP):
    """Assemble exact UTF-8 stdin and checked diff-relative/prompt-relative byte references.

    `originals` lists required diff slices in batch order (including withheld ones).
    `missing` names deliberately withheld batches; only cross-batch BLOCKED is then
    accepted by execute. Batch records are raw bytes, not reserialized before hashing.
    """
    _require(type(cap) is int and 1 <= cap <= PROMPT_CAP and isinstance(instruction, bytes) and
             0 < len(instruction) <= cap and isinstance(context, bytes) and 0 < len(context) <= 64000 and
             context.strip() and isinstance(diff, bytes) and isinstance(manifest, bytes) and isinstance(plan, bytes),
             'invalid prompt inputs or cap')
    # Snapshot mutable caller structures before using them for both stdin and evidence.
    binding = _json(_wire(binding))
    shards = _bind(binding, diff, context, manifest, plan)
    originals = [_json(_wire(ref)) for ref in originals]
    missing = tuple(missing)
    cross = binding['kind'] == 'cross_batch'
    metadata = {'envelope': binding, 'context': context.decode('utf-8')}
    if cross:
        hashes = binding['batch_receipt_sha256s']
        _require(isinstance(hashes, list) and len(hashes) == len(shards) == len(batch_records) and
                 all(isinstance(raw, bytes) and _DIGEST(raw) == h for raw, h in zip(batch_records, hashes)),
                 'batch record bytes or order do not match binding')
        metadata.update(batch_receipts=[_json(raw) for raw in batch_records], required_originals=originals)
    else:
        _require(len(originals) == 1 and not missing and not batch_records and
                 type(binding['batch_index']) is int and 1 <= binding['batch_index'] <= len(shards),
                 'batch requires exactly one complete original')
    prompt = bytearray(instruction + b'\n' + _wire(metadata))
    _require(not _marker(prompt), 'ambiguous original delimiters')
    checked = []
    previous = (0, 0)
    for ref in originals:
        _require(set(ref) == {'batch', 'offset', 'bytes', 'sha256'} and
                 _hex(ref['batch'], r'batch-[0-9]{6}') and type(ref['offset']) is int and
                 type(ref['bytes']) is int and ref['bytes'] > 0, 'invalid original reference')
        label, offset, size = ref['batch'], ref['offset'], ref['bytes']
        index, end = int(label[6:]), offset + size
        _require(1 <= index <= len(shards) and (index, offset) >= previous, 'unordered or overlapping originals')
        shard = shards[index - 1]
        _require(shard['offset'] <= offset < end <= shard['offset'] + shard['bytes'], 'reference outside named shard')
        raw = diff[offset:end]
        _require(_DIGEST(raw) == ref['sha256'], 'original byte digest mismatch')
        _require(cross or (index == binding['batch_index'] and offset == shard['offset'] and
                           size == shard['bytes'] and ref['sha256'] == binding['shard_sha256']),
                 'original is not the bound complete batch')
        _require(not _marker(raw), 'ambiguous original delimiters')
        previous = (index, end)
        position = None
        if label not in missing:
            marker = label.encode('ascii')
            prompt.extend(b'<ORIGINAL ' + marker + b'>\n')
            position = len(prompt)
            prompt.extend(raw)
            prompt.extend((b'' if raw.endswith(b'\n') else b'\n') + b'</ORIGINAL ' + marker + b'>\n')
            _require(len(prompt) <= cap, 'exact prompt exceeds byte cap; no truncation')
        checked.append(dict(ref, prompt_offset=position))
    _require(checked and set(missing) <= {r['batch'] for r in checked}, 'missing or unknown original references')
    return check_prompt(bytes(prompt), cap), binding, checked


def check_prompt(prompt, cap):
    """Validate the exact full UTF-8 stdin, including all framing and metadata."""
    _require(type(cap) is int and 1 <= cap <= PROMPT_CAP and type(prompt) is bytes and
             0 < len(prompt) <= cap and b'\x00' not in prompt, 'prompt exceeds byte cap or contains NUL')
    prompt.decode('utf-8')  # Refuse lossy conversion before starting the CLI.
    _REVIEW.assert_safe(prompt)
    return prompt


def _marker(raw):
    return b'<ORIGINAL ' in raw or b'</ORIGINAL ' in raw


def _validate(value, schema):
    kind = schema['type']
    if kind == 'object':
        _require(type(value) is dict and set(value) == set(schema['required']), 'invalid result object')
        for key, child in schema['properties'].items():
            _validate(value[key], child)
    elif kind == 'array':
        _require(type(value) is list, 'invalid result array')
        for item in value:
            _validate(item, schema['items'])
    elif kind == 'boolean':
        _require(type(value) is bool, 'invalid result boolean')
    else:
        _require(kind == 'string' and isinstance(value, str) and value.strip() and
                 ('enum' not in schema or value in schema['enum']), 'invalid result string')
        value.encode('utf-8')  # Reject unpaired surrogates even if escaped in JSON.


def _events(raw):
    _require(0 < len(raw) <= _EVENT_CAP and raw.endswith(b'\n'), 'incomplete or oversize Codex events')
    lines = raw.split(b'\n')[:-1]  # Digest each exact event excluding its LF separator.
    _require(4 <= len(lines) <= 4096, 'invalid Codex event count')
    events = [_json(line) for line in lines]
    first, second, last = events[0], events[1], events[-1]
    thread = first.get('thread_id')
    _require(first.keys() == {'type', 'thread_id'} and first['type'] == 'thread.started' and
             _hex(thread, r'[A-Za-z0-9_-]{1,128}') and second == {'type': 'turn.started'} and
             last.keys() == {'type', 'usage'} and last['type'] == 'turn.completed', 'unexpected Codex turn lifecycle')
    usage = last['usage']
    basic = {'input_tokens', 'cached_input_tokens', 'output_tokens'}
    extended = basic | {'cache_write_input_tokens', 'reasoning_output_tokens'}
    _require(isinstance(usage, dict) and set(usage) in (basic, extended) and
             all(type(v) is int and v >= 0 for v in usage.values()) and
             usage['input_tokens'] > 0 and usage['output_tokens'] > 0 and
             usage['cached_input_tokens'] <= usage['input_tokens'] and
             usage.get('cache_write_input_tokens', 0) <= usage['input_tokens'] and
             usage.get('reasoning_output_tokens', 0) <= usage['output_tokens'],
             'missing or invalid Codex token usage')
    active, finished, message = {}, set(), None
    for event in events[2:-1]:
        kind, item = event.get('type'), event.get('item')
        _require(message is None and event.keys() == {'type', 'item'} and
                 kind in ('item.started', 'item.updated', 'item.completed') and isinstance(item, dict) and
                 item.keys() == {'id', 'type', 'text'} and item['type'] in ('reasoning', 'agent_message') and
                 _hex(item['id'], r'[A-Za-z0-9_-]{1,128}') and isinstance(item['text'], str),
                 'unexpected Codex event or attempted tool use')
        key, item_type = item['id'], item['type']
        _require(key not in finished and active.get(key, item_type) == item_type, 'invalid Codex item lifecycle')
        if kind == 'item.started':
            _require(key not in active, 'duplicate Codex item start')
            active[key] = item_type
        elif kind == 'item.updated':
            _require(key in active, 'Codex item update without start')
        else:
            active.pop(key, None)  # Codex may emit a completed item without a start.
            finished.add(key)
            if item_type == 'agent_message':
                message = item['text']
    _require(not active and message and len(message.encode('utf-8')) <= _RESPONSE_CAP,
             'missing, incomplete or oversize Codex final message')
    return thread, usage, message, [_DIGEST(line) for line in lines]


def _codex_path(explicit=None):
    # An explicit, operator-trusted native binary can bypass an npm/shell launcher.
    # Do not silently route through a wrapper which may rewrite args or egress.
    located = explicit if explicit is not None else (os.environ.get('TRANSCRIPTION_CODEX_EXECUTABLE') or shutil.which('codex'))
    if located is None:
        raise ValueError('Codex CLI unavailable; no fallback')
    path = Path(located)
    _require(path.is_absolute(), 'Codex executable must be an absolute path')
    path = path.resolve(strict=True)
    _require(explicit is None or path == Path(explicit), 'use the canonical path to the pinned native executable')
    _require(path.is_file() and os.access(path, os.X_OK), 'Codex executable is not an executable regular file')
    with path.open('rb') as cli:
        _require(cli.read(4) in (b'\x7fELF', b'\xcf\xfa\xed\xfe', b'\xfe\xed\xfa\xcf',
                                b'\xca\xfe\xba\xbe', b'\xca\xfe\xba\xbf'),
                 'Codex launchers are not accepted; select the trusted native CLI')
    return path


def _executable_digest(path):
    with path.open('rb') as cli:
        return hashlib.file_digest(cli, 'sha256').hexdigest()


def _schema(include_quotes):
    return _REVIEW.SCHEMA if not include_quotes else {'type': 'object', 'properties': {
        'result': _REVIEW.SCHEMA, 'quotes': {'type': 'array', 'items': {'type': 'string'}},
    }, 'required': ['result', 'quotes'], 'additionalProperties': False}


def _normalize_response(raw, schema):
    _require(type(raw) is bytes and 0 < len(raw) <= _RESPONSE_CAP, 'invalid captured response size')
    value = _json(raw)
    _validate(value, schema)
    return value


def _prompt_evidence(prompt, binding, refs, result, response):
    return dict(binding=binding, originals=refs, prompt_bytes=len(prompt), prompt_sha256=_DIGEST(prompt),
                result=result, normalized_result_sha256=_DIGEST(_wire(result)), response_sha256=_DIGEST(response))


def execute_injected(prompt, binding, refs, *, reviewer, cap):
    """Run a trusted local test callback; deliberately cannot emit Codex evidence."""
    check_prompt(prompt, cap)
    raw = reviewer(prompt)
    result = _normalize_response(raw, _schema(False))
    return dict(version=1, kind='injected_reviewer_execution', **_prompt_evidence(prompt, binding, refs, result, raw))


def _execution_envelope(capture, prompt, binding, refs, schema, include_quotes):
    model_args = [arg for flag, arg in zip(capture.argv, capture.argv[1:]) if flag == '-m']
    _require(type(capture.codex_exit) is int and capture.codex_exit == 0 and
             model_args == [MODEL], 'unexpected captured exit or model')
    _require(prompt == capture.stdin, 'reconstructed prompt does not match captured stdin')
    thread, usage, message, event_hashes = _events(capture.stdout)
    value = _normalize_response(capture.response, schema)
    _require(_wire(value) == _wire(_json(message)), 'Codex final event and response file disagree')
    result = value['result'] if include_quotes else value
    if any(ref['prompt_offset'] is None for ref in refs):
        _require(result['verdict'] == 'BLOCKED' and not result['coverage_complete'] and result['evidence_missing'],
                 'missing original requires an incomplete BLOCKED result')
    evidence = dict(version=1, kind='local_codex_execution', model=MODEL, argv=list(capture.argv),
                    executable_sha256=capture.executable_sha256, schema_sha256=_DIGEST(_wire(schema)),
                    codex_exit=capture.codex_exit, completed_at=capture.completed_at, thread_id=thread, usage=usage,
                    stdout_sha256=_DIGEST(capture.stdout), stderr_sha256=_DIGEST(capture.stderr),
                    event_line_sha256s=event_hashes,
                    **_prompt_evidence(prompt, binding, refs, result, capture.response))
    if include_quotes:
        evidence['quotes'] = value['quotes']
    return evidence


def _archive_capture(execution):
    """Keep exact output bytes; only the stdin digest survives serialization."""
    capture = execution._capture
    data = dict(argv=list(capture.argv), executable_sha256=capture.executable_sha256,
                codex_exit=capture.codex_exit, completed_at=capture.completed_at,
                stdin_sha256=_DIGEST(capture.stdin), evidence_sha256=_DIGEST(execution.canonical_json))
    for key, limit in (('stdout', _EVENT_CAP), ('stderr', _ARCHIVE_STDERR_CAP), ('response', _RESPONSE_CAP)):
        raw = getattr(capture, key)
        _require(type(raw) is bytes and len(raw) <= limit, 'capture exceeds archive stream limit')
        data[key] = base64.b64encode(raw).decode('ascii')
    return data


def _restore_archive_capture(data, request):
    """Verify the captured native envelope against a trusted rebuilt request."""
    streams = (('stdout', _EVENT_CAP), ('stderr', _ARCHIVE_STDERR_CAP), ('response', _RESPONSE_CAP))
    _require(set(data) == {'argv', 'executable_sha256', 'codex_exit', 'completed_at', 'stdin_sha256',
                           'evidence_sha256', *(key for key, _ in streams)}, 'invalid archive capture fields')
    prompt, binding, refs = request
    _require(_DIGEST(prompt) == data['stdin_sha256'], 'archived stdin does not match rebuilt request')
    _require(type(data['completed_at']) is int and data['completed_at'] > 0 and
             _hex(data['executable_sha256'], r'[0-9a-f]{64}'), 'invalid archived execution metadata')
    argv = data['argv']
    _require(type(argv) is list and 1 <= len(argv) <= 128 and
             all(type(arg) is str and 0 < len(arg) <= 4096 and '\x00' not in arg for arg in argv) and
             '-C' in argv and argv.index('-C') + 1 < len(argv), 'invalid archived argv')
    executable, directory = str(argv[0]), str(argv[argv.index('-C') + 1])
    _require(Path(executable).is_absolute() and Path(directory).is_absolute() and
             argv == _native_argv(executable, directory), 'archived argv does not match native transport')
    decoded = {}
    for key, limit in streams:
        text = data[key]
        _require(type(text) is str and len(text) <= 4 * ((limit + 2) // 3), 'invalid archived stream size')
        raw = base64.b64decode(text, validate=True)
        _require(len(raw) <= limit and base64.b64encode(raw).decode('ascii') == text,
                 'invalid archived stream encoding or size')
        decoded[key] = raw
    capture = _Capture(tuple(argv), data['executable_sha256'], data['codex_exit'], data['completed_at'],
                       prompt, **decoded)
    evidence = _wire(_execution_envelope(capture, prompt, binding, refs, _schema(False), False))
    _require(_DIGEST(evidence) == data['evidence_sha256'], 'archived evidence digest does not match rebuilt envelope')
    return ExecutionEvidence(evidence, capture)


def _bind_simulated_plan_capture(execution, record_bytes, request):
    """Compare a fixture capture to a trusted review-plan `_request` and simulated record.

    The caller must reconstruct the request from the independently checked plan,
    including the ordered, already-checked batch records for a cross-batch request.
    This is a local byte check, not a release receipt or provider authentication.
    """
    _require(type(execution) is ExecutionEvidence and type(record_bytes) is bytes,
             'execution capture and canonical simulated record bytes are required')
    prompt, binding, refs = request
    capture = execution._capture
    expected = _execution_envelope(capture, prompt, binding, refs, _schema(False), False)
    _require(execution.canonical_json == _wire(expected), 'execution envelope does not match plan request and capture')
    record = dict(version=1, kind='injected_reviewer_execution',
                  **_prompt_evidence(prompt, binding, refs, expected['result'], capture.response))
    _require(record_bytes == _wire(record), 'simulated record does not match plan request and capture')
    return dict(simulated_only=True, record_sha256=_DIGEST(record_bytes),
                execution_evidence_sha256=_DIGEST(execution.canonical_json))


def bind_execution_record(execution, record_bytes, *, now, include_quotes=False, **task):
    """Link exact record bytes to a local sharded execution, or raise ValueError.

    Supply the in-memory execute() result and independently pinned prepare() inputs
    (including the attempt, instruction and required originals). For a final call,
    batch_records must be the ordered, already-bound record bytes. `now` is the
    caller's verification time. This checks provenance, not a review verdict.
    Neither the returned digests nor the capture authenticate a provider or protect
    against rewriting all inputs; a standalone execution JSON is not sufficient.
    """
    _require(type(execution) is ExecutionEvidence and type(record_bytes) is bytes and
             0 < len(record_bytes) <= _CONTRACT.RECORD_LIMIT and type(now) is int,
             'execution capture, record bytes and verification time are required')
    capture = execution._capture
    completed = capture.completed_at
    _require(type(completed) is int and now - _CONTRACT.MAX_AGE <= completed <= now,
             'execution timestamp is invalid, expired or in the future')
    prompt, binding, refs = prepare(**task)
    expected = _execution_envelope(capture, prompt, binding, refs, _schema(include_quotes), include_quotes)
    _require(execution.canonical_json == _wire(expected), 'execution envelope does not match task and capture')
    expected_record = dict(binding, result=expected['result'], codex_exit=expected['codex_exit'], reviewed_at=completed)
    _require(_wire(_json(record_bytes)) == _wire(expected_record), 'record does not match execution envelope')
    if binding['kind'] == 'cross_batch':
        shared = {k: v for k, v in binding.items() if k != 'batch_receipt_sha256s'}
        shards = _json(task['manifest'])['shards']
        for i, (raw, shard) in enumerate(zip(task['batch_records'], shards, strict=True), 1):
            batch = _json(raw)
            reviewed_at = batch.pop('reviewed_at', None)
            _require(type(reviewed_at) is int and now - _CONTRACT.MAX_AGE <= reviewed_at <= completed,
                     'execution predates a bound batch or a bound batch is stale')
            _require('result' in batch, 'bound batch is missing its result')
            del batch['result']  # The earlier per-batch call checked the actual response.
            expected_batch = dict(shared, kind='batch', batch_index=i, shard_sha256=shard['sha256'], codex_exit=0)
            _require(_wire(batch) == _wire(expected_batch), 'bound batch identity or order does not match')
    return dict(record_sha256=_DIGEST(record_bytes), execution_evidence_sha256=_DIGEST(execution.canonical_json))


def execute(scratch, *, include_quotes=False, **task):
    """Execute one bound task in fresh private scratch. Never retries or falls back."""
    return _execute_prepared(scratch, *prepare(**task), cap=task.get('cap', PROMPT_CAP),
                             include_quotes=include_quotes)


def _native_argv(executable, directory):
    root = Path(directory)
    return [str(executable), '--no-daemon', '-a', 'never', 'exec', '--ignore-user-config', '--ignore-rules',
            '--ephemeral', '--sandbox', 'read-only', '--skip-git-repo-check', '--json',
            *[token for feature in _DISABLED for token in ('--disable', feature)],
            '-c', 'model_provider="openai"', '-c', 'web_search="disabled"', '-c', 'mcp_servers={}',
            '-c', 'project_doc_max_bytes=0', '-C', str(directory), '-m', MODEL,
            '--output-schema', str(root / 'schema.json'), '--output-last-message', str(root / 'result.json'), '-']


def _execute_prepared(scratch, prompt, binding, refs, *, cap, include_quotes=False, executable_pin=None):
    """Native CLI plumbing; callers must already verify binding, refs and framing."""
    check_prompt(prompt, cap)
    schema = _schema(include_quotes)
    schema_bytes = _wire(schema)
    scratch = Path(scratch).resolve(strict=True)
    info = scratch.stat()
    _require(scratch.is_dir() and info.st_uid == os.getuid() and not info.st_mode & 0o022 and
             not any((p / '.git').exists() for p in (scratch, *scratch.parents)), 'unsafe transport scratch directory')
    # Keep local Codex authentication, not inherited proxy/provider/loader overrides.
    # An authorized, trusted installation and auth home are caller prerequisites.
    env = {key: os.environ[key] for key in ('HOME', 'CODEX_HOME', 'PATH') if key in os.environ}
    executable = _codex_path() if executable_pin is None else _codex_path(executable_pin[0])
    executable_sha = _executable_digest(executable)
    _require(executable_pin is None or executable_pin[1] == executable_sha,
             'native executable does not match the trusted SHA-256 pin; no fallback')
    with tempfile.TemporaryDirectory(prefix='codex-batch-', dir=scratch) as directory:
        root = Path(directory)
        schema_path, output = root / 'schema.json', root / 'result.json'
        _CONTRACT.PREFLIGHT.private_write(schema_path, schema_bytes)
        argv = _native_argv(executable, directory)
        try:
            run = _run(argv, cwd=root, env=env, input=prompt, capture_output=True, timeout=_TIMEOUT)
        except (OSError, subprocess.SubprocessError):
            raise ValueError('Codex CLI did not complete; no fallback') from None
        _require(run.returncode == 0, 'Codex CLI failed; no fallback')
        _require(executable_sha == _executable_digest(executable), 'Codex executable changed during execution')
        raw = _CONTRACT.read_limited(output, _RESPONSE_CAP)
        capture = _Capture(tuple(argv), executable_sha, run.returncode, int(time.time()),
                           prompt, run.stdout, run.stderr, raw)
        evidence = _execution_envelope(capture, prompt, binding, refs, schema, include_quotes)
        return ExecutionEvidence(_wire(evidence), capture)
