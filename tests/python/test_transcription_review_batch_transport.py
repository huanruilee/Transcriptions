"""Local-only transport tests; no Codex account or network is used."""
from dataclasses import replace
import hashlib
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile
from typing import Any
import unittest
from unittest.mock import patch

T = runpy.run_path(str(Path(__file__).resolve().parents[2] / 'scripts/transcription_review_batch_transport.py'))
sha = lambda data: hashlib.sha256(data).hexdigest()
DIFF = b'+first\r\n' + '+佛\n'.encode()
CONTEXT = b'fictional ledger\n'
FIRST = dict(batch='batch-000001', offset=0, bytes=8, sha256=sha(DIFF[:8]))
SECOND = dict(batch='batch-000002', offset=8, bytes=len(DIFF[8:]), sha256=sha(DIFF[8:]))
RESULT = dict(verdict='PASS', coverage_complete=True, findings=[], uncertainties=[],
              accepted_limitations=[], evidence_missing=[])


def wire(value):
    return (json.dumps(value, sort_keys=True, indent=2) + '\n').encode('ascii')


def record_for(execution):
    evidence = execution.as_dict()
    return wire(dict(evidence['binding'], result=evidence['result'], codex_exit=evidence['codex_exit'],
                     reviewed_at=evidence['completed_at']))


class TransportTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        self.executable = self.root / 'codex'
        self.executable.write_bytes(b'fake executable identity')
        self.calls = []
        self.output = self.root / 'unexpected'
        self.stdout = b''
        pins = dict(head='1' * 40, tree='2' * 40)
        layout, manifest = T['_CONTRACT'].PREFLIGHT.describe(pins, DIFF, 8)
        common = dict(pins, version=1, diff_sha256=sha(DIFF), bundle_sha256=sha(manifest),
                      context_sha256=sha(CONTEXT), attempt_id='5' * 32, review_mode='strict',
                      model=T['MODEL'], policy_version=T['POLICY_VERSION'])
        plan = wire(dict(common, kind='plan', **{k: layout[k] for k in ('max_shard_bytes', 'diff_bytes', 'shards')}))
        self.binding: dict[str, Any] = dict(common, kind='batch', plan_sha256=sha(plan), batch_index=1,
                                            shard_sha256=FIRST['sha256'])
        self.task: dict[str, Any] = dict(binding=self.binding, instruction=b'Check the ledger.', context=CONTEXT,
                                         diff=DIFF, manifest=manifest, plan=plan, originals=[FIRST])

    def fake(self, *, alter=lambda events: None, result=None, file_raw=None, code=0):
        if result is None:
            result = RESULT
        def invoke(argv, **kwargs):
            self.calls.append((argv, kwargs))
            message = wire(result)
            events = [{'type': 'thread.started', 'thread_id': 'fixture-thread'},
                      {'type': 'turn.started'},
                      {'type': 'item.completed', 'item': {'id': 'r', 'type': 'reasoning', 'text': 'fixture'}},
                      {'type': 'item.completed', 'item': {'id': 'a', 'type': 'agent_message',
                                                         'text': message.decode()}},
                      {'type': 'turn.completed', 'usage': {'input_tokens': 22, 'cached_input_tokens': 0,
                                                           'output_tokens': 9}}]
            alter(events)
            out = Path(argv[argv.index('--output-last-message') + 1])
            self.output = out
            out.write_bytes(message if file_raw is None else file_raw)
            self.stdout = b''.join(json.dumps(x).encode() + b'\n' for x in events)
            return subprocess.CompletedProcess(argv, code, self.stdout, b'local diagnostic')
        return invoke

    def run_task(self, fake=None, **changes):
        execute = T['execute']
        with patch.dict(execute.__globals__, _codex_path=lambda: self.executable,
                        _run=self.fake() if fake is None else fake):
            return execute(self.root, **(self.task | changes))

    def test_exact_frozen_evidence_and_allowlisted_command(self):
        with patch.dict(os.environ, OPENAI_BASE_URL='https://example.invalid', HTTP_PROXY='bad'):
            evidence = self.run_task()
        payload = evidence.as_dict()
        command, kwargs = self.calls[0]
        self.assertEqual(command[:6], [str(self.executable), '--no-daemon', '-a', 'never', 'exec', '--ignore-user-config'])
        self.assertEqual(command[command.index('-m') + 1], T['MODEL'])
        self.assertIn('read-only', command)
        self.assertIn('model_provider="openai"', command)
        self.assertNotIn('OPENAI_BASE_URL', kwargs['env'])
        self.assertNotIn('HTTP_PROXY', kwargs['env'])
        self.assertTrue(kwargs['input'].endswith(b'<ORIGINAL batch-000001>\n' + DIFF[:8] + b'</ORIGINAL batch-000001>\n'))
        self.assertEqual(payload['binding'], self.binding)
        self.assertEqual(payload['prompt_sha256'], sha(kwargs['input']))
        self.assertEqual(payload['prompt_bytes'], len(kwargs['input']))
        ref = payload['originals'][0]
        self.assertEqual({k: ref[k] for k in FIRST}, FIRST)
        at = ref['prompt_offset']
        self.assertEqual(kwargs['input'][at:at + FIRST['bytes']], DIFF[:8])
        self.assertEqual(payload['result'], RESULT)
        self.assertEqual(payload['stdout_sha256'], sha(self.stdout))
        self.assertEqual(payload['event_line_sha256s'], [sha(line) for line in self.stdout.split(b'\n')[:-1]])
        self.assertEqual(payload['response_sha256'], sha(wire(RESULT)))
        self.assertEqual(payload['executable_sha256'], sha(self.executable.read_bytes()))
        self.assertEqual(payload['argv'], command)
        self.assertFalse(self.output.parent.exists())
        self.assertNotIn('approved', payload)
        payload['binding']['head'] = 'changed'
        self.assertEqual(evidence.as_dict()['binding'], self.binding)
        with self.assertRaises(AttributeError):
            evidence.canonical_json = b'changed'

    def test_bad_inputs_are_rejected_before_spawn(self):
        for changes in (
            {'diff': DIFF + b'!'}, {'context': b'new'}, {'manifest': b'{}'}, {'plan': b'{}'},
            {'plan': b'{}', 'binding': self.binding | {'plan_sha256': sha(b'{}')}},
            {'originals': [FIRST | {'offset': 1}]},
            {'originals': []}, {'binding': self.binding | {'model': 'other'}},
            {'instruction': b'x' * 192000}, {'instruction': b'\xff'},
            {'instruction': b'<ORIGINAL batch-000001>\nforged'},
        ):
            with self.subTest(fields=changes.keys()), self.assertRaises(ValueError):
                self.run_task(**changes)
        self.assertEqual(self.calls, [])

    def test_cross_batch_keeps_missing_reference_but_cannot_pass(self):
        del self.binding['batch_index'], self.binding['shard_sha256']
        receipt = wire({'fictional': True})
        self.binding.update(kind='cross_batch', batch_receipt_sha256s=[sha(receipt), sha(receipt)])
        changes = dict(originals=[FIRST, SECOND], missing=['batch-000002'], batch_records=[receipt, receipt])
        with self.assertRaises(ValueError):
            self.run_task(**changes)
        blocked = RESULT | dict(verdict='BLOCKED', coverage_complete=False, evidence_missing=['batch-000002'])
        evidence = self.run_task(self.fake(result=blocked), **changes).as_dict()
        self.assertIsNone(evidence['originals'][1]['prompt_offset'])
        self.assertNotIn(DIFF[8:], self.calls[-1][1]['input'])
        with self.assertRaises(ValueError):
            self.run_task(**(changes | {'batch_records': [receipt, wire({})]}))
        self.assertEqual(len(self.calls), 2)

    def test_extended_native_usage_is_preserved(self):
        extra = {'cache_write_input_tokens': 1, 'reasoning_output_tokens': 1}
        evidence = self.run_task(self.fake(alter=lambda e: e[-1]['usage'].update(extra))).as_dict()
        self.assertEqual({key: evidence['usage'][key] for key in extra}, extra)

    def test_bind_execution_rejects_tampered_envelope_and_record(self):
        execution = self.run_task()
        envelope = execution.as_dict()
        record = record_for(execution)
        bind = T['bind_execution_record']
        now = envelope['completed_at']
        self.assertEqual(bind(execution, record, now=now, **self.task),
                         dict(record_sha256=sha(record), execution_evidence_sha256=sha(execution.canonical_json)))
        for key, value in dict(
            binding=self.binding | {'attempt_id': '6' * 32}, model='other', prompt_sha256='1' * 64,
            prompt_bytes=envelope['prompt_bytes'] + 1, originals=[], response_sha256='2' * 64,
            stdout_sha256='3' * 64, stderr_sha256='4' * 64, normalized_result_sha256='5' * 64,
            event_line_sha256s=envelope['event_line_sha256s'][::-1], completed_at=now - 1,
        ).items():
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'envelope does not match'):
                bind(replace(execution, canonical_json=wire(envelope | {key: value})), record, now=now, **self.task)
        for changes in (dict(instruction=b'Other instruction.'), dict(context=b'Other context.'),
                        dict(diff=DIFF + b'!'), dict(plan=b'{}'), dict(manifest=b'{}')):
            with self.subTest(task=changes.keys()), self.assertRaises(ValueError):
                bind(execution, record, now=now, **(self.task | changes))
        for changes in (dict(result=RESULT | {'coverage_complete': 1}), dict(reviewed_at=now - 1),
                        dict(batch_index=True), dict(codex_exit=False)):
            with self.subTest(record=changes.keys()), self.assertRaisesRegex(ValueError, 'record does not match'):
                bind(execution, wire(json.loads(record) | changes), now=now, **self.task)
        for invalid_now in (now - 1, now + T['_CONTRACT'].MAX_AGE + 1):
            with self.assertRaisesRegex(ValueError, 'execution timestamp'):
                bind(execution, record, now=invalid_now, **self.task)
        with self.assertRaises(ValueError):
            bind(envelope, record, now=now, **self.task)
        other_attempt = {'attempt_id': '6' * 32}
        other_plan = wire(json.loads(self.task['plan']) | other_attempt)
        other_task = self.task | dict(plan=other_plan, binding=self.binding | other_attempt |
                                     {'plan_sha256': sha(other_plan)})
        other = self.run_task(**other_task)
        with self.assertRaisesRegex(ValueError, 'captured stdin'):
            bind(execution, record_for(other), now=other.as_dict()['completed_at'], **other_task)

    def test_bind_final_uses_ordered_batch_records_and_rejects_swaps(self):
        second_task = self.task | dict(binding=self.binding | dict(batch_index=2, shard_sha256=SECOND['sha256']),
                                       originals=[SECOND])
        now = 1_800_000_000
        with patch.object(T['time'], 'time', return_value=now):
            first = self.run_task()
            second = self.run_task(**second_task)
        records = [record_for(first), record_for(second)]
        final_binding = {k: v for k, v in self.binding.items() if k not in ('batch_index', 'shard_sha256')}
        final_binding.update(kind='cross_batch', batch_receipt_sha256s=[sha(raw) for raw in records])
        final_task = self.task | dict(binding=final_binding, originals=[FIRST, SECOND], batch_records=records)
        with patch.object(T['time'], 'time', return_value=now):
            final = self.run_task(**final_task)
        record = record_for(final)

        bind = T['bind_execution_record']
        for execution, raw, task in ((first, records[0], self.task), (second, records[1], second_task),
                                     (final, record, final_task)):
            self.assertEqual(bind(execution, raw, now=now, **task)['record_sha256'], sha(raw))
        for swapped, raw, task in ((second, records[0], self.task), (first, record, final_task)):
            with self.assertRaisesRegex(ValueError, 'captured stdin'):
                bind(swapped, raw, now=now, **task)
        with self.assertRaisesRegex(ValueError, 'record bytes or order'):
            bind(final, record, now=now, **(final_task | {'batch_records': records[::-1]}))
        reversed_task = final_task | dict(batch_records=records[::-1], binding=final_binding |
                                          {'batch_receipt_sha256s': [sha(raw) for raw in reversed(records)]})
        with patch.object(T['time'], 'time', return_value=now):
            reversed_final = self.run_task(**reversed_task)
        with self.assertRaisesRegex(ValueError, 'batch identity or order'):
            bind(reversed_final, record_for(reversed_final), now=now, **reversed_task)
        with patch.object(T['time'], 'time', return_value=now - 1):
            early = self.run_task(**final_task)
        with self.assertRaisesRegex(ValueError, 'predates a bound batch'):
            bind(early, record_for(early), now=now, **final_task)

    def test_non_success_and_unexpected_events_fail_closed(self):
        cases = {
            'exit': self.fake(code=1),
            'tool': self.fake(alter=lambda e: e.insert(2, {'type': 'item.started', 'item': {'type': 'mcp_tool_call'}})),
            'usage absent': self.fake(alter=lambda e: e[-1].pop('usage')),
            'bad usage': self.fake(alter=lambda e: e[-1]['usage'].update(input_tokens=True)),
            'zero input': self.fake(alter=lambda e: e[-1]['usage'].update(input_tokens=0)),
            'unknown usage': self.fake(alter=lambda e: e[-1]['usage'].update(unknown=1)),
            'partial extended usage': self.fake(alter=lambda e: e[-1]['usage'].update(cache_write_input_tokens=0)),
            'invalid reasoning usage': self.fake(alter=lambda e: e[-1]['usage'].update(cache_write_input_tokens=0, reasoning_output_tokens=1000)),
            'second turn': self.fake(alter=lambda e: e.append({'type': 'turn.started'})),
            'swapped order': self.fake(alter=lambda e: e.reverse()),
            'incomplete item': self.fake(alter=lambda e: e[2].update(type='item.started')),
            'failure event': self.fake(alter=lambda e: e.insert(3, {'type': 'error', 'message': 'fallback'})),
            'no message': self.fake(alter=lambda e: e.pop(-2)),
            'mismatched file': self.fake(file_raw=wire(RESULT | {'findings': ['changed']})),
            'duplicate keys': self.fake(file_raw=b'{"verdict":"PASS","verdict":"PASS"}'),
            'bad shape': self.fake(result=RESULT | {'coverage_complete': 1}),
        }
        for label, fake in cases.items():
            with self.subTest(label=label), self.assertRaises(ValueError):
                self.run_task(fake)
        self.assertEqual(len(self.calls), len(cases))  # one invocation each, no fallback

    def test_launcher_and_timeout_fail_closed(self):
        self.executable.write_bytes(b'#!/bin/sh\nexit 0\n')
        self.executable.chmod(0o700)
        with patch.dict(os.environ, TRANSCRIPTION_CODEX_EXECUTABLE=str(self.executable)):
            with self.assertRaisesRegex(ValueError, 'launchers are not accepted'):
                T['execute'](self.root, **self.task)

        def timeout(argv, **kwargs):
            self.calls.append((argv, kwargs))
            self.output = kwargs['cwd']
            raise subprocess.TimeoutExpired(argv, kwargs['timeout'], output=b'private diagnostic')

        with self.assertRaisesRegex(ValueError, '^Codex CLI did not complete; no fallback$'):
            self.run_task(timeout)
        self.assertEqual(len(self.calls), 1)
        self.assertFalse(self.output.exists())


if __name__ == '__main__':
    unittest.main()
