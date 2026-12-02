#!/usr/bin/env python3
import hashlib, importlib.util, json, os, subprocess, unittest
from pathlib import Path
B=Path(__file__).resolve().parent
R=B.parents[3]
S=Path(os.environ.get('SESSION05_TEST_INPUT',str(R/'courses/20261129-朝聖正行開示/sessions/session_05.json')))
def load(p):return json.loads(p.read_text())
def module(name):
    spec=importlib.util.spec_from_file_location(name,B/(name+'.py'))
    assert spec and spec.loader
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
M=module('revise_attempt03')
def rows(s):return [x for p in s['paragraphs'] for x in p['sentences']]
class Attempt03(unittest.TestCase):
    def setUp(self):self.s=load(S);self.rows=rows(self.s);self.i={x['id']:x for x in self.rows}
    def test_fixture_source_and_attachment(self):
        f=load(B/'attempt03_fixtures.json')
        for sid in f['exactSource']:
            with self.subTest(sid=sid):self.assertEqual(self.i[sid]['text'],self.i[sid]['rawText'])
        for sid,phrases in f['contains'].items():
            for phrase in phrases:
                with self.subTest(sid=sid,phrase=phrase):self.assertIn(phrase,self.i[sid]['text'])
    def test_whole_corpus_bidirectional_question_force(self):
        # Includes every repaired question boundary, not a closed list of example ids.
        for x in self.rows:
            with self.subTest(sid=x['id']):self.assertEqual(M.question_repair(x['rawText'],x['text']),x['text'])
    def test_method_does_not_overclaim(self):
        method=self.s['qualityReview']['typoCorrections']['method']
        self.assertNotIn('推定並標待核',method);self.assertIn('並非每項均逐一標待核',method)
        self.assertIn('false 不代表',method)
    def test_source_mapping_times_and_no_lexical_moves(self):
        before=load(B/'attempt03_before.json');old=rows(before)
        timing={e['id']:e for e in load(B/'split_timing_ledger.json')['sentences']}
        self.assertEqual(len(self.rows),481)
        for a,b in zip(old,self.rows):
            for k in ['id','rawText','rawAsrSegmentId','rawAsrSegmentIds']:self.assertEqual(a.get(k),b.get(k),(a['id'],k))
            self.assertEqual(M.bare(a['text']),M.bare(b['text']),a['id'])
            if a.get('reviewNeeded'):self.assertTrue(b.get('reviewNeeded'))
            # A timecode may move only through the split-sentence timing pass, and only to
            # the value that pass recorded from word-level audio evidence.
            if a['id'] in timing:
                e=timing[a['id']]
                self.assertEqual({'start':a['start'],'end':a['end']},e['before'],a['id'])
                self.assertEqual({'start':b['start'],'end':b['end']},e['after'],a['id'])
            else:
                self.assertEqual((a['start'],a['end']),(b['start'],b['end']),a['id'])
        for k in ['rawAsrEvidence','cleanedAsrEvidence']:
            e=self.s['_meta'][k];self.assertEqual(e,before['_meta'][k]);self.assertEqual(hashlib.sha256((R/e['path']).read_bytes()).hexdigest(),e['sha256'])
        clean=load(R/self.s['_meta']['cleanedAsrEvidence']['path'])['segments']
        self.assertEqual(''.join(x['rawText'] for x in self.rows),''.join(x['text'] for x in clean))
    def test_full_risk_inventory_and_unadjudicated_flags(self):
        inventory=load(B/'attempt03_scan.json');actual=M.scan(self.rows)
        # timecodes are the split-sentence timing pass's business; the risk inventory pins
        # which sentence was scanned, its hits and its neighbour.
        strip=lambda items:[{k:v for k,v in x.items() if k not in ('start','end')} for x in items]
        self.assertEqual(strip(inventory['sentences']),strip(actual));self.assertEqual(len(actual),481)
        self.assertEqual(sum(x['nextId'] is not None for x in actual),480)
        self.assertEqual(inventory['unresolvedIds'],[x['id'] for x in actual if x['hits']])
        # finalize splits the two marker kinds: scan hits are disclosed in
        # consolidatedReview.punctuationScan (aggregate + list file), while
        # reviewNeeded stays reserved for substantive unresolved readings.
        scan=self.s['qualityReview']['consolidatedReview']['punctuationScan']
        self.assertEqual(sorted(scan['ids']),sorted(x['id'] for x in actual if x['hits']))
        self.assertEqual(scan['flagged'],len(scan['ids']))
        for x in actual:
            if x['hits']:
                row=self.i[x['id']];note=row.get('reviewNote','')
                self.assertNotIn('U03-',note)
                if row['reviewNeeded']:self.assertTrue(note.strip())
                else:self.assertFalse(note)
        # No evidence = no invented declaration; exact source marks = preserve them.
        self.assertEqual(M.question_repair('真的嗎','真的嗎？'),'真的嗎？')
        self.assertEqual(M.question_repair('沒有。','沒有？'),'沒有。')
        self.assertEqual(M.question_repair('真的嗎？','真的嗎。'),'真的嗎？')
        # Check scan genericity using mutated clauses, including boundary cuts.
        row={'id':'a','rawText':'沒有新的材料。','text':'沒有，新的材料。','start':0,'end':1}
        self.assertIn('negation-adjacent',[h['kind'] for h in M.scan([row])[0]['hits']])
        row={'id':'a','rawText':'買一送一。','text':'買，一送一。','start':0,'end':1}
        self.assertIn('lexicon-internal',[h['kind'] for h in M.scan([row])[0]['hits']])
        pair=[dict(row,text='買一。',rawText='買一'),dict(row,id='b',text='送一。',rawText='送一。')]
        self.assertIn('cross-row-term',[h['kind'] for h in M.scan(pair)[0]['hits']])
    def test_writers_fail_closed_and_revision_idempotent(self):
        protected=[R/'courses/20261129-朝聖正行開示/sessions/session_05.json',B/'body_edit_ledger.json',B/'correction_ledger.json']
        original={p:p.read_bytes() for p in protected}
        for script,code in [('build_session',1),('fix_session_05',1),('revise_receipt_findings',0),('revise_attempt03',0),('revise_source_divergence',0)]:
            result=subprocess.run(['python',str(B/(script+'.py'))],capture_output=True,text=True)
            self.assertEqual(result.returncode,code,(script,result.stderr))
            if code:self.assertIn('BLOCKED',result.stderr)
            for p,data in original.items():self.assertEqual(p.read_bytes(),data)
    def test_matrix_exact_source_ranges(self):
        clean=load(R/self.s['_meta']['cleanedAsrEvidence']['path'])['segments'];full=''.join(x['text'] for x in clean)
        matrix=load(B/'attempt03_source_matrix.json')['changes']
        baseline={x['id']:x for x in rows(load(B/'attempt03_before.json'))}
        self.assertEqual({x['id'] for x in matrix},{x['id'] for x in self.rows if baseline[x['id']]['text']!=x['text']})
        for e in matrix:
            a,b=e['rawConcatRange'];self.assertEqual(e['raw'],full[a:b])
            after=self.i[e['id']]['text']
            if e['after']!=after:
                # finalize only closes a source-final comma with a full stop
                self.assertEqual(e['after'][:-1]+'。',after);self.assertEqual(e['after'][-1],'，')
            self.assertEqual(M.bare(e['before']),M.bare(e['after']))
            self.assertTrue(e['sourceSegments'])
    def test_replay_ledgers_summary_and_public_disclosure(self):
        rebuilt,_,_,_,_=M.transform(load(B/'attempt03_before.json'))
        M4=module('revise_source_divergence');F=module('finalize_session05');A=module('apply_split_timing')
        body=M4.transform(rebuilt)
        # the split-sentence timing pass sits between the content revisions and finalize
        A.rebuild(body,B/'timings')
        final,_=F.transform(body)
        self.assertEqual(final,self.s)
        pending=[x for x in self.rows if x.get('reviewNeeded')]
        self.assertEqual(self.s['qualityReview']['consolidatedReview']['reviewNeededCount'],len(pending))
        self.assertEqual(len(load(B/'correction_ledger.json')['reviewNeededSentences']),len(pending))
        digest=module('fix_session_05').compute_source_digest(self.s)
        self.assertEqual(digest,self.s['contentOverview']['sourceDigest']);self.assertEqual(digest,load(B/'summary_generation.json')['currentSourceDigest'])
        def walk(o):
            if isinstance(o,dict):
                if 'sentenceId' in o and 'quote' in o:self.assertEqual(o['quote'],self.i[o['sentenceId']]['text'])
                for v in o.values():walk(v)
            elif isinstance(o,list):
                for v in o:walk(v)
        walk(self.s['contentOverview'])
        page=(R/'courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html').read_text()
        for x in pending:self.assertIn('data-review-id="'+x['id']+'"',page)
        self.assertIn('並非每項均逐一標待核',page)
        self.assertFalse(self.s['qualityReview']['humanListened']);self.assertEqual(self.s['publicationState'],'candidate-review-required')
    def test_seg_0337_negation_divergence_is_disclosed_not_adjudicated(self):
        x=self.i['seg-0337']
        self.assertEqual(x['text'],'好好好，這樣就可以，這樣就可以，還有嗎？')
        self.assertNotIn('不是',x['text'])
        self.assertEqual(x['rawText'],'好好好這樣就可以這樣就可以還有嗎')
        self.assertTrue(x['reviewNeeded'])
        for phrase in ['不是,不是,不是,不是','1040.5–1044.9s','未判定為錯誤','原音','兩種讀法']:
            self.assertIn(phrase,x['reviewNote'])
        # Real source bytes: the negation exists only in the re-transcription window.
        raw=load(R/self.s['_meta']['rawAsrEvidence']['path'])['segments']
        raw_text=''.join(raw[i]['text'] for i in range(336,340))
        self.assertEqual(raw_text,'好好好這樣就可以這樣就可以還有嗎')
        self.assertNotIn('不是',raw_text)
        window=load(R/'reviews/evidence/20261129-朝聖正行開示/session_05_build/windows/w01_1040_1070.json')['response']['segments']
        self.assertEqual(window[0]['text'],'不是,不是,不是,不是。')
        # Session disclosure and ledger of record must agree, both undetermined.
        session_div=[d for d in self.s['qualityReview']['consolidatedReview']['sourceDivergences'] if d['sentenceId']=='seg-0337']
        ledger_div=[d for d in load(B/'correction_ledger.json')['sourceDivergences'] if d['sentenceId']=='seg-0337']
        self.assertEqual(len(session_div),1);self.assertEqual(session_div,ledger_div)
        d=session_div[0]
        self.assertEqual(d['resolution'],'undetermined');self.assertTrue(d['negationDisagreement'])
        self.assertEqual([r['role'] for r in d['readings']],['raw-asr-track','realtime-window'])
        self.assertEqual([r['containsNegation'] for r in d['readings']],[False,True])
        decisions=[y for y in load(B/'correction_ledger.json')['reviewDecisions'] if y.get('sentenceId')=='seg-0337']
        self.assertEqual([y['kind'] for y in decisions],['source-divergence'])
        self.assertEqual(decisions[0]['resolution'],'undetermined')
        self.assertIn('seg-0337',self.s['qualityReview']['readerNotice'])
        page=(R/'courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html').read_text()
        self.assertIn(x['reviewNote'],page)
        self.assertIn('不是,不是,不是,不是。／好,這樣就可以,這樣就可以。',page)
        self.assertIn(d['sourceSha256'],page)
        self.assertEqual(self.s['publicationState'],'candidate-review-required')
        self.assertFalse(self.s['qualityReview']['humanListened'])
if __name__=='__main__':unittest.main()
