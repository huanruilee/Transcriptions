import {it,expect,vi,afterEach} from 'vitest';

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

// P0-4 後繼：Worker shard fetch 韌性（公開網路瞬斷）。每片最多重試 2 次、指數退避 300/900ms，
// 重試耗盡才把錯誤回給面板。成功路徑由 tests/browser/uxStage5a.spec.ts 的 route abort 案例涵蓋。
it('Worker 重試 shard fetch 兩次（300ms→900ms 指數退避）後才回 error',async()=>{
 vi.useFakeTimers();
 const postMessage=vi.fn();
 const fetch=vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
 const workerSelf:any={location:{origin:'http://localhost'},postMessage};
 vi.stubGlobal('self',workerSelf);vi.stubGlobal('fetch',fetch);
 await import('../../src/utils/searchWorker');
 const run=workerSelf.onmessage({data:{id:1,targets:[{path:'search-index/retry.json',gzipBytes:10,bytes:100,sha256:'a'.repeat(64)}],start:0,term:'甲',filters:{},baseUrl:'/'}});
 await vi.advanceTimersByTimeAsync(0);
 expect(fetch).toHaveBeenCalledTimes(1);
 await vi.advanceTimersByTimeAsync(299);
 expect(fetch).toHaveBeenCalledTimes(1); // 第一次退避 300ms 未到
 await vi.advanceTimersByTimeAsync(1);
 expect(fetch).toHaveBeenCalledTimes(2);
 await vi.advanceTimersByTimeAsync(899);
 expect(fetch).toHaveBeenCalledTimes(2); // 第二次退避 900ms 未到
 await vi.advanceTimersByTimeAsync(1);
 expect(fetch).toHaveBeenCalledTimes(3);
 await run;
 expect(postMessage).toHaveBeenCalledWith({id:1,error:'Failed to fetch'});
});

it('Worker 收到新請求（abort）時停止重試，不回舊世代的錯誤',async()=>{
 vi.useFakeTimers();
 const postMessage=vi.fn();
 const fetch=vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
 const workerSelf:any={location:{origin:'http://localhost'},postMessage};
 vi.stubGlobal('self',workerSelf);vi.stubGlobal('fetch',fetch);
 vi.resetModules();
 await import('../../src/utils/searchWorker');
 const target={path:'search-index/abort.json',gzipBytes:10,bytes:100,sha256:'b'.repeat(64)};
 const first=workerSelf.onmessage({data:{id:1,targets:[target],start:0,term:'甲',filters:{},baseUrl:'/'}});
 await vi.advanceTimersByTimeAsync(0);
 await workerSelf.onmessage({data:{id:2,cancel:true}});
 await first;
 await vi.advanceTimersByTimeAsync(2000);
 expect(fetch).toHaveBeenCalledTimes(1);
 expect(postMessage).not.toHaveBeenCalled();
});
