"""Synthetic schema contract only; no audio, ASR or real-review evidence."""
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('checkpoint_contract', ROOT / 'scripts/transcription_checkpoint.py')
assert spec is not None and spec.loader is not None
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)


def synthetic_cases():
    row = {'id': 'synthetic-flag', 'text': 'Synthetic fixture.', 'start': 0, 'end': 1,
           'reviewRequired': True}
    paragraphs = [{'sentences': [row]}]
    base = {'paragraphs': paragraphs}
    divergence = [{'start': 0, 'end': 1, 'detail': {'a': True, 'b': ['synthetic']}}]
    reordered = [{'detail': {'b': ['synthetic'], 'a': True}, 'end': 1, 'start': 0}]
    cases = []

    def add(name, session, accepted=True, count=0):
        cases.append({'name': name, 'session': copy.deepcopy(session),
                      'expected': {'accepted': accepted, **({'ids': ['synthetic-flag'],
                                   'divergences': count} if accepted else {})}})

    add('root-only', base)
    add('nested-body-only', {'transcript': {'paragraphs': paragraphs}})
    add('flat-body-only', {'sentences': [row]})
    for name, transcript in [('null', None), ('object', {}), ('array', []),
                             ('missing-paragraphs', {'sentences': [row]}),
                             ('bad-paragraphs', {'paragraphs': None})]:
        add('malformed-transcript-' + name, {'transcript': transcript}, False)
        add('root-plus-malformed-transcript-' + name, dict(base, transcript=transcript), False)
    add('root-dual-paragraphs-transcript', dict(base, transcript={'paragraphs': paragraphs}), False)
    add('root-dual-paragraphs-sentences', dict(base, sentences=[row]), False)
    add('mixed-empty-paragraph', {'paragraphs': paragraphs + [{'sentences': []}]}, False)
    for name, qr, accepted, count in [
        ('legacy-only', {'sourceDivergences': divergence}, True, 1),
        ('nested-only', {'consolidatedReview': {'sourceDivergences': divergence}}, True, 1),
        ('both-equal-deep-reordered', {'sourceDivergences': reordered,
             'consolidatedReview': {'sourceDivergences': divergence}}, True, 1),
        ('both-conflict', {'sourceDivergences': [],
             'consolidatedReview': {'sourceDivergences': divergence}}, False, 0),
        ('both-bool-number-conflict', {'sourceDivergences': [{'start': 0, 'end': 1, 'value': True}],
             'consolidatedReview': {'sourceDivergences': [{'start': 0, 'end': 1, 'value': 1}]}}, False, 0),
        ('explicit-empty-legacy', {'sourceDivergences': []}, True, 0),
    ]:
        add(name, dict(base, qualityReview=qr), accepted, count)
    for bad in [None, {}, 'synthetic-invalid', False]:
        label = json.dumps(bad)
        add('malformed-legacy-' + label, dict(base, qualityReview={'sourceDivergences': bad}), False)
        add('malformed-nested-array-' + label, dict(base, qualityReview={
            'consolidatedReview': {'sourceDivergences': bad}}), False)
        add('both-malformed-' + label, dict(base, qualityReview={'sourceDivergences': bad,
            'consolidatedReview': {'sourceDivergences': bad}}), False)
    for bad in [None, [], 'synthetic-invalid', False]:
        add('malformed-nested-object-' + json.dumps(bad), dict(base, qualityReview={
            'sourceDivergences': divergence, 'consolidatedReview': bad}), False)
    # Exercise every sentence/body predicate, not just the originally reported range.
    for field in ('start', 'end'):
        for label, value in [('null', None), ('bool-true', True), ('bool-false', False),
                             ('string', '0'), ('nan-string', 'NaN'),
                             ('infinity-string', 'Infinity'), ('array', []), ('object', {})]:
            bad = dict(row, **{field: value})
            add(f'range-{field}-{label}', {'sentences': [bad]}, False)
        bad = dict(row)
        del bad[field]
        add(f'range-{field}-missing', {'sentences': [bad]}, False)
    for label, start, end, accepted in [('negative', -1, 1, False),
            ('negative-end', 0, -1, False), ('reversed', 2, 1, False),
            ('zero-duration', 0, 0, True), ('positive-zero-duration', 2, 2, True),
            ('fractional', 0.25, 1.5, True)]:
        for adapter in ('root', 'nested', 'flat'):
            rows = [dict(row, start=start, end=end)]
            body = {'paragraphs': [{'sentences': rows}]}
            if adapter == 'nested':
                body = {'transcript': body}
            elif adapter == 'flat':
                body = {'sentences': rows}
            add(f'range-{label}-{adapter}', body, accepted)
    for field in ('id', 'text'):
        for value in [None, '', ' \t\n', False, 1, [], {}]:
            add(f'sentence-{field}-{json.dumps(value)}',
                {'sentences': [dict(row, **{field: value})]}, False)
        bad = dict(row)
        del bad[field]
        add(f'sentence-{field}-missing', {'sentences': [bad]}, False)
    for field in ('reviewNeeded', 'reviewRequired'):
        for value in [None, 'false', 0, 1, [], {}]:
            add(f'flag-{field}-{json.dumps(value)}',
                {'sentences': [dict(row, **{field: value})]}, False)
    add('duplicate-sentence-id', {'sentences': [row, row]}, False)
    for value in [None, [], 'invalid', False, 1]:
        add('invalid-session-' + json.dumps(value), value, False)
        add('invalid-paragraphs-' + json.dumps(value), {'paragraphs': value}, False)
        add('invalid-paragraph-' + json.dumps(value), {'paragraphs': [value]}, False)
        add('invalid-sentence-' + json.dumps(value), {'sentences': [value]}, False)
        add('invalid-sentences-' + json.dumps(value), {'sentences': value}, False)
    add('missing-body', {}, False)
    add('empty-paragraphs', {'paragraphs': []}, False)
    add('empty-sentences', {'sentences': []}, False)
    add('missing-paragraph-sentences', {'paragraphs': [{}]}, False)
    # Complete pending metadata contract: unknown fields are retained/ignored, not inferred.
    for key in ('qualityReview', '_meta'):
        for bad in (None, [], '', False, 0, 'invalid'):
            add(f'metadata-{key}-{json.dumps(bad)}', dict(base, **{key: bad}), False)
    for bad in (None, [], '', False, 0, 'invalid'):
        add('speaker-' + json.dumps(bad), dict(base, _meta={'speakerMarking': bad}), False)
        add('consolidated-' + json.dumps(bad), dict(base, qualityReview={'consolidatedReview': bad}), False)
        add('gaps-container-' + json.dumps(bad), dict(base, _meta={'speakerMarking': {'untranscribedGaps': bad}}), isinstance(bad, list))
    for kind in ('legacy', 'nested', 'gaps'):
        def metadata(entries):
            if kind == 'gaps':
                return {'_meta': {'speakerMarking': {'untranscribedGaps': entries}}}
            qr = {'sourceDivergences': entries}
            return {'qualityReview': {'consolidatedReview': qr} if kind == 'nested' else qr}
        for bad in (None, [], '', False, 0, {}, {'start': 0}, {'end': 1}):
            add(f'{kind}-entry-{json.dumps(bad)}', dict(base, **metadata([bad])), False)
        for field in ('start', 'end'):
            for bad in (None, True, False, '0', [], {}):
                add(f'{kind}-{field}-{json.dumps(bad)}', dict(base, **metadata([dict(start=0, end=1, **{}) | {field: bad}])), False)
        for start, end, accepted in ((-1, 1, False), (2, 1, False), (0, 0, True), (0.25, 1.5, True)):
            add(f'{kind}-range-{start}-{end}', dict(base, **metadata([{'start': start, 'end': end}])), accepted, 0 if kind == 'gaps' else 1)
    add('unknown-metadata', dict(base, qualityReview={'unknown': [None], 'humanProofread': 'unknown'},
        _meta={'unknown': False, 'speakerMarking': {'unknown': {}}}))
    add('empty-metadata', dict(base, qualityReview={'consolidatedReview': {}}, _meta={'speakerMarking': {'untranscribedGaps': []}}))
    return cases


def python_result(session):
    try:
        report = cp.pending(session)
        return {'accepted': True, 'ids': sorted(r['id'] for r in report['pending']),
                'divergences': report['sourceDivergenceCount']}
    except cp.Blocked:
        return {'accepted': False}


class SourceFirstContractTests(unittest.TestCase):
    def test_python_schema_regressions(self):
        for case in synthetic_cases():
            with self.subTest(case=case['name']):
                self.assertEqual(python_result(case['session']), case['expected'])

    def test_nonfinite_ranges_rejected_in_memory(self):
        for field in ('start', 'end'):
            for value in (float('nan'), float('inf'), -float('inf')):
                session = copy.deepcopy(synthetic_cases()[0]['session'])
                session['paragraphs'][0]['sentences'][0][field] = value
                with self.subTest(field=field, value=value):
                    self.assertEqual(python_result(session), {'accepted': False})
        script = r'''
import assert from 'node:assert/strict';
import {sessionBody, computeFacts} from './scripts/build_review_context.mjs';
import {evaluateDisclosure} from './scripts/audit_review_disclosure.mjs';
for (const field of ['start', 'end']) {
  for (const value of [NaN, Infinity, -Infinity]) {
    const row = {id: 'synthetic', text: 'Synthetic.', start: 0, end: 1, [field]: value};
    const session = {sentences: [row]};
    assert.throws(() => sessionBody(session), /start\/end/);
    assert.throws(() => computeFacts(session), /start\/end/);
    assert.equal(evaluateDisclosure(session).pass, false);
  }
}
'''
        subprocess.run(['node', '--input-type=module', '-e', script], cwd=ROOT,
                       text=True, capture_output=True, check=True)

    def test_nonfinite_metadata_ranges(self):
        for kind in ('legacy', 'nested', 'gaps'):
            for field in ('start', 'end'):
                for value in (float('nan'), float('inf'), -float('inf')):
                    entry = {'start': 0, 'end': 1, field: value}
                    session = copy.deepcopy(synthetic_cases()[0]['session'])
                    if kind == 'gaps':
                        session['_meta'] = {'speakerMarking': {'untranscribedGaps': [entry]}}
                    else:
                        qr = {'sourceDivergences': [entry]}
                        session['qualityReview'] = {'consolidatedReview': qr} if kind == 'nested' else qr
                    self.assertEqual(python_result(session), {'accepted': False})
        script = r'''
import assert from 'node:assert/strict';
import {computeFacts} from './scripts/build_review_context.mjs';
for (const kind of ['legacy', 'nested', 'gaps']) for (const field of ['start', 'end']) {
  for (const value of [NaN, Infinity, -Infinity]) {
    const entry = {start:0, end:1, [field]:value};
    const session = {sentences:[{id:'synthetic',text:'Synthetic',start:0,end:1}]};
    if (kind === 'gaps') session._meta = {speakerMarking:{untranscribedGaps:[entry]}};
    else session.qualityReview = kind === 'nested' ? {consolidatedReview:{sourceDivergences:[entry]}} : {sourceDivergences:[entry]};
    assert.throws(() => computeFacts(session), /start\/end/);
  }
}
'''
        subprocess.run(['node', '--input-type=module', '-e', script], cwd=ROOT,
                       text=True, capture_output=True, check=True)

    def test_shared_synthetic_python_javascript_contract(self):
        cases = synthetic_cases()
        script = r'''
import fs from 'node:fs';
import {computeFacts, flattenSentences} from './scripts/build_review_context.mjs';
const cases = JSON.parse(fs.readFileSync(0, 'utf8'));
console.log(JSON.stringify(cases.map(({session}) => {
  try {
    flattenSentences(session);
    const facts = computeFacts(session);
    // JS reports absent divergence metadata as null; Python pending uses zero.
    return {accepted: true, ids: facts.reviewNeededIds, divergences: facts.sourceDivergences ?? 0};
  } catch { return {accepted: false}; }
})));
'''
        result = subprocess.run(['node', '--input-type=module', '-e', script], cwd=ROOT,
                                input=json.dumps(cases), text=True, capture_output=True, check=True)
        javascript = json.loads(result.stdout)
        self.assertEqual(len(javascript), len(cases))
        for case, actual in zip(cases, javascript):
            with self.subTest(case=case['name']):
                self.assertEqual(actual, case['expected'])
                self.assertEqual(python_result(case['session']), actual)


if __name__ == '__main__':
    unittest.main()
