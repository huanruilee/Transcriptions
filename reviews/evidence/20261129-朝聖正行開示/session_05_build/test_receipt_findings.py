#!/usr/bin/env python3
"""Real candidate regression checks. No ASR or protected source writes."""
import hashlib
import importlib.util
import json
from pathlib import Path
import unittest

B=Path(__file__).resolve().parent
R=B.parents[3]
S=R/'courses/20261129-朝聖正行開示/sessions/session_05.json'
def load(p):return json.loads(p.read_text())
def mod(name):
    spec=importlib.util.spec_from_file_location(name,B/(name+'.py'))
    assert spec and spec.loader
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

class ReceiptRegression(unittest.TestCase):
    def setUp(self):
        self.s=load(S);self.rows=[x for p in self.s['paragraphs'] for x in p['sentences']];self.i={x['id']:x for x in self.rows}
    def test_source_and_481_scan(self):
        self.assertEqual(len(self.rows),481)
        clean=load(R/self.s['_meta']['cleanedAsrEvidence']['path'])['segments']
        self.assertEqual(''.join(x['rawText'] for x in self.rows),''.join(x['text'] for x in clean))
        for key in ['rawAsrEvidence','cleanedAsrEvidence']:
            evidence=self.s['_meta'][key]
            self.assertEqual(hashlib.sha256((R/evidence['path']).read_bytes()).hexdigest(),evidence['sha256'])
        scan=load(B/'receipt_scan.json')
        self.assertEqual([x['id'] for x in scan['sentences']],[x['id'] for x in self.rows])
        helper=mod('revise_receipt_findings')
        for x in self.rows:
            text,n=helper.restore_questions(x['rawText'],x['text'])
            self.assertEqual(n,0,x['id'])
    def test_six_findings(self):
        for sid in ['seg-0400-3','seg-0400-4','seg-0401','seg-0907']:
            self.assertEqual(self.i[sid]['text'],self.i[sid]['rawText'])
        self.assertIn('畢竟生的時候是一個人生，',self.i['seg-1147-2']['text'])
        for sid in ['seg-0459','seg-0462','seg-0463','seg-0465','seg-0633-3','seg-0649','seg-1147-2']:
            self.assertTrue(self.i[sid]['reviewNeeded']);self.assertIn('原音',self.i[sid]['reviewNote'])
        for bad in ['貪的，對境','瞋的，對境','買，一送一','有，時候','新的、挑戰']:
            self.assertNotIn(bad,'\n'.join(x['text'] for x in self.rows))
        for sid in ['seg-0404-2','seg-0776']:
            self.assertIn('非僅標點',self.i[sid]['reviewNote'])
        for x in self.rows:self.assertNotIn('R106',x.get('reviewNote',''))
        rules=load(B/'rules.json');r106=next(x for x in rules['rules'] if x['id']=='R106')
        self.assertEqual(r106['to'],'苦諦、集諦')
        self.assertTrue(rules['idMigrations'])
        for m in rules['idMigrations']:
            self.assertIn('R106',m['before']);self.assertIn(m['newId'],m['after'])
    def test_pending_digest_quotes_and_candidate(self):
        pending=[x for x in self.rows if x.get('reviewNeeded')]
        # The 38 original pending rows must survive; attempt03 adds explicit,
        # unadjudicated scan risks rather than deleting genuine uncertainty.
        baseline=load(B/'attempt03_before.json')
        baseline_pending={x['id'] for p in baseline['paragraphs'] for x in p['sentences'] if x.get('reviewNeeded')}
        self.assertEqual(len(baseline_pending),38)
        # finalize keeps the substantive flags (baseline plus the seg-0337
        # negation disclosure) and moves the mechanical punctuation scan to
        # consolidatedReview.punctuationScan; no substantive flag may disappear.
        scan_pending=set(load(B/'attempt03_scan.json')['unresolvedIds'])
        self.assertEqual({x['id'] for x in pending},baseline_pending | {'seg-0337'})
        self.assertTrue(baseline_pending <= {x['id'] for x in pending})
        scan=self.s['qualityReview']['consolidatedReview']['punctuationScan']
        self.assertEqual(sorted(scan['ids']),sorted(scan_pending))
        self.assertEqual(len(pending),self.s['qualityReview']['consolidatedReview']['reviewNeededCount'])
        self.assertEqual(len(pending),len(load(B/'correction_ledger.json')['reviewNeededSentences']))
        self.assertIn(str(len(pending))+' 句',self.s['qualityReview']['readerNotice'])
        page=(R/'courses/20261129-朝聖正行開示/publications/lecture_05_quality_review.html').read_text()
        for x in pending:self.assertIn('data-review-id="'+x['id']+'"',page)
        self.assertIn('?course=cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770#session-05',page)
        self.assertEqual(self.s['contentOverview']['sourceDigest'],mod('fix_session_05').compute_source_digest(self.s))
        def walk(o):
            if isinstance(o,dict):
                if 'sentenceId' in o and 'quote' in o:self.assertEqual(o['quote'],self.i[o['sentenceId']]['text'])
                for v in o.values():walk(v)
            elif isinstance(o,list):
                for v in o:walk(v)
        walk(self.s['contentOverview'])
        self.assertEqual(self.s['publicationState'],'candidate-review-required')
        self.assertFalse(self.s['qualityReview']['humanListened']);self.assertFalse(self.s['qualityReview']['humanProofread'])

if __name__=='__main__':unittest.main()
