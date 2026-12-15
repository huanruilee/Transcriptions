import copy
import hashlib
import json
import sys
import tempfile
import subprocess
import unittest
import uuid
from unittest.mock import patch
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import adjudication_events
from adjudication_events import process_events

class EventsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.file = self.root / 'courses/demo/sessions/session_01.json'
        self.file.parent.mkdir(parents=True)
        self.original = {'paragraphs':[{'sentences':[{'id':'sent-1','start':1,'end':2,'text':'錯字錯字','rawText':'原始'}]}], 'contentOverview':{'sourceDigest':'old'}}
        self.file.write_text(json.dumps(self.original, ensure_ascii=False, indent=2))
        (self.root/'courses/catalog.json').write_text(json.dumps({'courses':[{'id':'demo','path':'courses/demo'}]}))
        self.ev = dict(eventId=str(uuid.uuid4()),courseId='demo',sessionId='01',sentenceId='sent-1',start=1,wrong='錯字',correct='正字',expectedTextHash=hashlib.sha256('錯字錯字'.encode()).hexdigest(),decision='change',basis='text',decidedBy='Lee',decidedAt='2026-12-15T00:00:00Z')
    def run_events(self, events=None, apply=True):
        return process_events(self.root, [self.ev] if events is None else events, apply=apply)
    def snapshot(self):
        return {str(p.relative_to(self.root)):p.read_bytes() for p in self.root.rglob('*') if p.is_file() and not p.name.endswith('.lock')}
    def test_change_only_text_and_duplicate(self):
        result=self.run_events()
        self.assertTrue(result['success'])
        expected=copy.deepcopy(self.original); expected['paragraphs'][0]['sentences'][0]['text']='正字正字'
        self.assertEqual(json.loads(self.file.read_text()),expected)
        self.assertTrue(result['recomputeRequired'])
        before=self.snapshot()
        self.assertEqual(self.run_events()['results'][0]['status'],'skipped-duplicate')
        self.assertEqual(before,self.snapshot())
    def test_dry_run(self):
        before=self.snapshot(); self.assertTrue(self.run_events(apply=False)['success']); self.assertEqual(before,self.snapshot())
    def test_keep_pending(self):
        for decision in ['keep','pending-listen']:
            self.ev.update(eventId=str(uuid.uuid4()),decision=decision)
            self.assertTrue(self.run_events()['success'])
        self.assertEqual(json.loads(self.file.read_text()),self.original)
    def test_rejections_atomic(self):
        cases=[{'expectedTextHash':'0'*64},{'wrong':'不存在'},{'wrong':'錯字','correct':'錯字'},{'sessionId':'../01'},{'courseId':'missing'},{'sessionId':'02'},{'sentenceId':'missing'},{'note':'private'},{'basis':'other'},{'start':True},{'decidedAt':'bad'},{'decidedBy':' '},{'eventId':'bad'}]
        for patch in cases:
            with self.subTest(patch=patch):
                bad={**self.ev,**patch,'eventId':patch.get('eventId',str(uuid.uuid4()))}
                before=self.snapshot(); result=self.run_events([self.ev,bad])
                self.assertFalse(result['success']); self.assertEqual(before,self.snapshot())
    def test_conflict(self):
        self.run_events(); before=self.snapshot()
        self.assertFalse(self.run_events([{**self.ev,'correct':'另外'}])['success']); self.assertEqual(before,self.snapshot())
    def test_same_sentence_multiple_change(self):
        self.assertFalse(self.run_events([self.ev,{**self.ev,'eventId':str(uuid.uuid4())}])['success'])
    def test_symlink_escape(self):
        outside=self.root/'outside.json'; outside.write_text(self.file.read_text()); self.file.unlink();self.file.symlink_to(outside)
        self.assertFalse(self.run_events()['success'])
    def test_duplicate_in_batch(self):
        result=self.run_events([self.ev,self.ev]);self.assertTrue(result['success']);self.assertEqual(result['results'][1]['status'],'skipped-duplicate')

    def test_each_invalid_event_alone(self):
        for change in [{'expectedTextHash':'0'*64},{'wrong':'absent'},{'correct':'錯字'},{'decision':'bad'},{'basis':'bad'},{'decidedAt':'2026-12-15'},{'eventId':1},{'start':float('nan')},{'sessionId':'../x'},{'sessionId':'02'},{'courseId':'unknown'},{'sentenceId':'missing'},{'extra':'annotation'}]:
            with self.subTest(change=change):
                before=self.snapshot()
                self.assertFalse(self.run_events([{**self.ev,**change}])['success'])
                self.assertEqual(before,self.snapshot())
    def test_change_and_keep_share_original_hash(self):
        for decision in ['keep', 'pending-listen']:
            hashes = []
            for reverse in [False, True]:
                self.file.write_text(json.dumps(self.original, ensure_ascii=False))
                ledger = self.root / adjudication_events.LEDGER
                ledger.unlink(missing_ok=True)
                other = {**self.ev, 'eventId':str(uuid.uuid4()), 'decision':decision}
                events = [self.ev, other]
                self.assertTrue(self.run_events(events[::-1] if reverse else events)['success'])
                rows = [json.loads(line) for line in ledger.read_text().splitlines()]
                hashes.append({r['event']['decision']:(r['beforeTextHash'], r['afterTextHash']) for r in rows})
                record = next(r for r in rows if r['event']['decision'] == decision)
                self.assertEqual(record['beforeTextHash'], record['afterTextHash'])
            self.assertEqual(hashes[0], hashes[1])

    def test_ledger_without_final_newline(self):
        self.ev['decision'] = 'keep'
        self.assertTrue(self.run_events()['success'])
        ledger = self.root / adjudication_events.LEDGER
        original = ledger.read_bytes().rstrip(b'\n')
        ledger.write_bytes(original)
        self.ev = {**self.ev, 'eventId':str(uuid.uuid4())}
        self.assertTrue(self.run_events()['success'])
        self.assertEqual(ledger.read_bytes().splitlines()[0], original)
        self.assertEqual(len([json.loads(line) for line in ledger.read_text().splitlines()]), 2)

    def test_write_failure_reason_applies_to_whole_batch(self):
        events = [self.ev, {**self.ev, 'eventId':str(uuid.uuid4()), 'decision':'keep'}]
        before = self.snapshot()
        with patch.object(adjudication_events, 'replace_file', side_effect=OSError('injected failure')):
            result = self.run_events(events)
        self.assertFalse(result['success'])
        self.assertEqual([r['reason'] for r in result['results']], ['injected failure'] * 2)
        self.assertEqual(before, self.snapshot())

    def test_later_bad_event_different_sentence_rolls_back_entire_batch(self):
        doc=copy.deepcopy(self.original)
        doc['paragraphs'][0]['sentences'].append({**doc['paragraphs'][0]['sentences'][0],'id':'sent-2'})
        self.file.write_text(json.dumps(doc,ensure_ascii=False))
        before=self.snapshot()
        self.assertFalse(self.run_events([self.ev,{**self.ev,'eventId':str(uuid.uuid4()),'sentenceId':'sent-2','expectedTextHash':'0'*64}])['success'])
        self.assertEqual(before,self.snapshot())
    def test_ambiguous_course_and_catalog_escape(self):
        catalog=self.root/'courses/catalog.json'
        for rows in [[{'id':'demo','path':'courses/demo'}]*2,[{'id':'demo','path':'../escape'}],[{'id':'demo'}]]:
            catalog.write_text(json.dumps({'courses':rows}))
            before=self.snapshot();self.assertFalse(self.run_events()['success']);self.assertEqual(before,self.snapshot())
    def test_write_failure_rolls_back_sessions_and_ledger(self):
        before=self.snapshot();original=adjudication_events.replace_file
        def failing(path,data):
            if path.name=='applied-events.jsonl':raise OSError('injected ledger failure')
            return original(path,data)
        with patch.object(adjudication_events,'replace_file',side_effect=failing):
            self.assertFalse(self.run_events()['success'])
        self.assertEqual(before,self.snapshot())
    def test_locked_session_rejected(self):
        config=self.root/'config';config.mkdir()
        (config/'locked-sessions.json').write_text(json.dumps({'locked':[{'relativePath':'courses/demo/sessions/session_01.json'}]}))
        before=self.snapshot();self.assertFalse(self.run_events()['success']);self.assertEqual(before,self.snapshot())

    def test_cli_wrapper_dry_run_and_apply(self):
        input_file=self.root/'events.json';input_file.write_text(json.dumps({'events':[self.ev]}))
        before=self.snapshot()
        script=Path(__file__).resolve().parents[2]/'scripts/adjudication_events.py'
        result=subprocess.run([sys.executable,str(script),str(input_file),'--root',str(self.root)],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr);self.assertTrue(json.loads(result.stdout)['dryRun']);self.assertEqual(before,self.snapshot())
        result=subprocess.run([sys.executable,str(script),str(input_file),'--root',str(self.root),'--apply'],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr);self.assertFalse(json.loads(result.stdout)['dryRun'])

if __name__=='__main__': unittest.main()
