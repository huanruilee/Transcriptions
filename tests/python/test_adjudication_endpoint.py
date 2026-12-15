import http.client
import json
import os
from pathlib import Path
import sys
import threading
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'scripts'))
import sync_server
from adjudication_events import authorized, MAX_BYTES
import test_adjudication_events as fixtures

class EndpointTest(unittest.TestCase):
    snapshot = fixtures.EventsTest.snapshot
    def setUp(self):
        fixtures.EventsTest.setUp(self)
        self.old=os.environ.get('ADJUDICATION_REPO_ROOT')
        os.environ['ADJUDICATION_REPO_ROOT']=str(self.root)
        self.server=sync_server.socketserver.TCPServer(('127.0.0.1',0),sync_server.LocalSyncHandler)
        self.server.adjudication_root=self.root
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
        self.addCleanup(self.cleanup_server)
    def cleanup_server(self):
        self.server.shutdown();self.server.server_close();self.thread.join()
        if self.old is None:os.environ.pop('ADJUDICATION_REPO_ROOT',None)
        else:os.environ['ADJUDICATION_REPO_ROOT']=self.old
    def request(self,body=None,headers=None,method='POST'):
        conn=http.client.HTTPConnection('127.0.0.1',self.server.server_address[1])
        headers={'Origin':'https://huanruilee.github.io','X-Adjudication-Events':'1','Content-Type':'application/json',**(headers or {})}
        conn.request(method,'/api/adjudication-events',json.dumps([self.ev] if body is None else body),headers)
        res=conn.getresponse(); data=res.read(); status=res.status; cors=res.getheader('Access-Control-Allow-Origin');conn.close()
        return status,data,cors
    def test_endpoint(self):
        status,data,cors=self.request();self.assertEqual(status,200);self.assertEqual(cors,'https://huanruilee.github.io');self.assertTrue(json.loads(data)['success'])
    def test_endpoint_invalid(self):
        before=self.snapshot();self.ev['expectedTextHash']='0'*64
        self.assertEqual(self.request()[0],422);self.assertEqual(before,self.snapshot())
    def test_boundary(self):
        before=self.snapshot()
        for headers in [{'Origin':'https://evil.example'},{'Origin':''},{'X-Adjudication-Events':''}]:
            status,data,_=self.request(headers=headers)
            self.assertEqual(status,403);self.assertEqual(json.loads(data)['results'],[])
        self.assertFalse(authorized('192.168.1.2','https://huanruilee.github.io'))
        self.assertFalse(authorized('127.0.0.1','http://localhost.evil:5173'))
        self.assertEqual(before,self.snapshot())
    def test_limits(self):
        before=self.snapshot()
        self.assertEqual(self.request(body=[self.ev]*201)[0],422)
        status,data,_=self.request(body='x'*MAX_BYTES)
        self.assertEqual(status,413);self.assertEqual(json.loads(data)['results'],[])
        self.assertEqual(before,self.snapshot())
    def test_preflight(self):
        self.assertEqual(self.request(method='OPTIONS')[0],204)
        status,_,cors=self.request(headers={'Origin':'https://evil.example'},method='OPTIONS')
        self.assertEqual(status,403);self.assertIsNone(cors)

if __name__=='__main__':unittest.main()
