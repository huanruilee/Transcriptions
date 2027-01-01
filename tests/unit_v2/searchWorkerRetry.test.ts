import {it,expect,vi,afterEach} from 'vitest';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

function shardBody(text:string){
 const sha=createHash('sha256').update(text).digest('hex');
 const gz=gzipSync(Buffer.from(text));
 return {sha,gz,response:{ok:true,status:200,body:new Response(gz).body}};
}
function setup(fetchImpl:any){
 const postMessage=vi.fn();
 const workerSelf:any={location:{origin:'http://localhost'},postMessage};
 vi.stubGlobal('self',workerSelf);vi.stubGlobal('fetch',vi.fn(fetchImpl));
 return {workerSelf,postMessage};
}

// P0-4 後繼：Worker shard fetch 韌性（公開網路瞬斷）。每片最多重試 2 次、指數退避 300/900ms，
// 重試耗盡才把錯誤回給面板。
it('Worker 重試 shard fetch 兩次（300ms→900ms 指數退避）後才回 error',async()=>{
 vi.useFakeTimers();
 const {workerSelf,postMessage}=setup(()=>Promise.reject(new TypeError('Failed to fetch')));
 vi.resetModules();
 await import('../../src/utils/searchWorker');
 const run=workerSelf.onmessage({data:{id:1,targets:[{path:'search-index/retry.json',gzipBytes:10,bytes:100,sha256:'a'.repeat(64)}],start:0,term:'甲',filters:{},baseUrl:'/'}});
 await vi.advanceTimersByTimeAsync(0);
 expect(postMessage).not.toHaveBeenCalled();
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(299);
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1); // 第一次退避 300ms 未到
 await vi.advanceTimersByTimeAsync(1);
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
 await vi.advanceTimersByTimeAsync(899);
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2); // 第二次退避 900ms 未到
 await vi.advanceTimersByTimeAsync(1);
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3);
 await run;
 expect(postMessage).toHaveBeenCalledWith({id:1,error:'Failed to fetch'});
});

it('Worker 網路瞬斷一次後重試成功（重試路徑真的會走到 decompress＋sha256 校驗）',async()=>{
 const text=JSON.stringify({version:2,courseId:'c1',courseTitle:'c1',records:[]});
 const {sha,gz,response}=shardBody(text);
 let calls=0;
 const {workerSelf,postMessage}=setup(()=>{calls+=1;return calls===1?Promise.reject(new TypeError('Failed to fetch')):Promise.resolve(response);});
 vi.resetModules();
 await import('../../src/utils/searchWorker');
 await workerSelf.onmessage({data:{id:1,targets:[{path:'search-index/ok.json',gzipBytes:gz.length,bytes:text.length,sha256:sha,sessionList:[]}],start:0,term:'甲',filters:{},baseUrl:'/'}});
 expect(calls).toBe(2);
 const msg=postMessage.mock.calls[0][0];
 expect(msg.error).toBeUndefined();
 expect(msg).toMatchObject({id:1,total:0,results:[],complete:true});
 expect(msg.cacheSize).toBe(1);
});

it('Worker 對完整性錯誤（sha256 不符）不重試，直接回「索引版本失效，請重新整理」',async()=>{
 const text=JSON.stringify({version:2,courseId:'c1',courseTitle:'c1',records:[]});
 const {gz,response}=shardBody(text);
 const {workerSelf,postMessage}=setup(()=>Promise.resolve(response));
 vi.resetModules();
 await import('../../src/utils/searchWorker');
 await workerSelf.onmessage({data:{id:1,targets:[{path:'search-index/stale.json',gzipBytes:gz.length,bytes:text.length,sha256:'0'.repeat(64),sessionList:[]}],start:0,term:'甲',filters:{},baseUrl:'/'}});
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1); // 重試無益：只打一次
 expect(postMessage).toHaveBeenCalledWith({id:1,error:'索引版本失效，請重新整理'});
});

it('Worker 收到新請求（abort）時停止重試，不回舊世代的錯誤',async()=>{
 vi.useFakeTimers();
 const {workerSelf,postMessage}=setup(()=>Promise.reject(new TypeError('Failed to fetch')));
 vi.resetModules();
 await import('../../src/utils/searchWorker');
 const target={path:'search-index/abort.json',gzipBytes:10,bytes:100,sha256:'b'.repeat(64)};
 const first=workerSelf.onmessage({data:{id:1,targets:[target],start:0,term:'甲',filters:{},baseUrl:'/'}});
 await vi.advanceTimersByTimeAsync(0);
 await workerSelf.onmessage({data:{id:2,cancel:true}});
 await first;
 await vi.advanceTimersByTimeAsync(2000);
 expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
 expect(postMessage).not.toHaveBeenCalled();
});
