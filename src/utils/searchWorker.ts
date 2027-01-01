import {queryShard,resolveMatchSentence,buildResultUrl,formatSearchTime,snippetParts} from './crossSearchCore.js';
import {sanitizeQuoteText} from './quoteSanitizer.js';
import {SearchBudgetCache,planBatch,readBounded,expandedLimit} from './searchBudget.js';
import {resolveTrustTier} from './trustStatus';
const cache=new SearchBudgetCache();
let latest=0, controller:AbortController|null=null;

// 線上 shard fetch 韌性（P0-4 後繼）：GitHub Pages edge 的公開網路會瞬斷
// （net::ERR_NETWORK_CHANGED、5xx、串流中途斷線）。每片最多重試 2 次、指數退避；
// 重試耗盡才把錯誤回給面板（面板維持「搜尋索引載入失敗，請重試。」）。
// 預算／完整性錯誤（索引來源不符、sha256 不符、版本不符、超出流量/解壓預算）重試無益，直接回報。
export const SHARD_RETRY_DELAYS_MS=[300,900];
const NO_RETRY=/索引來源不符|索引版本失效|索引版本不符|索引大小無效|索引流量超出預算|索引解壓大小超出預算/;
function sleep(ms:number,signal:AbortSignal){
 return new Promise<void>((resolve,reject)=>{
  if(signal.aborted){const error=new Error('aborted');error.name='AbortError';return reject(error);}
  const timer=setTimeout(()=>{signal.removeEventListener('abort',onAbort);resolve();},ms);
  const onAbort=()=>{clearTimeout(timer);const error=new Error('aborted');error.name='AbortError';reject(error);};
  signal.addEventListener('abort',onAbort,{once:true});
 });
}
async function loadShard(target:any,baseUrl:string,signal:AbortSignal){
 const url=new URL(`${baseUrl}${target.path}.gz.bin`,self.location.origin);
 if(url.origin!==self.location.origin)throw new Error('索引來源不符');
 const limit=expandedLimit(target);
 let lastError:any;
 for(let attempt=0;attempt<=SHARD_RETRY_DELAYS_MS.length;attempt++){
  if(attempt>0)await sleep(SHARD_RETRY_DELAYS_MS[attempt-1],signal);
  try{
   const response=await fetch(url,{signal,cache:'no-cache'});
   if(!response.ok)throw new Error(`索引載入失敗（${response.status}）`);
   const compressed=await readBounded(response.body,target.gzipBytes);
   const expanded=await readBounded(compressed.stream().pipeThrough(new DecompressionStream('gzip')),limit);
   const text=await expanded.text();
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(b=>b.toString(16).padStart(2,'0')).join('');
   if(hash!==target.sha256)throw new Error('索引版本失效，請重新整理');
   const shard=JSON.parse(text);
   if(shard.version!==2)throw new Error('索引版本不符，請重新整理');
   return shard;
  }catch(error:any){
   if(error?.name==='AbortError'||signal.aborted)throw error;
   if(NO_RETRY.test(String(error?.message||'')))throw error;
   lastError=error;
  }
 }
 throw lastError;
}
self.onmessage=async ({data})=>{
  latest=data.id;controller?.abort();controller=new AbortController();
  if(data.cancel)return;
  const {id,targets,start,term,filters,baseUrl}=data;
  const signal=controller.signal;
  try {
    const batch=planBatch(targets,start),results=[];let total=0;
    for(const target of batch.targets){
      expandedLimit(target);
      let shard=cache.get(target.sha256);
      if(!shard){
        shard=await loadShard(target,baseUrl,signal);
        if(id!==latest)return;
        cache.set(target.sha256,shard,target.gzipBytes);
      }
      for(const hit of queryShard(shard,term,filters)){
        total++;
        if(results.length>=100)continue;
        const sentence=resolveMatchSentence(hit.record,hit.field==='body'?hit.matchIndex:0);
        const session=target.sessionList.find((s:any)=>String(s.sessionId)===hit.record.sessionId);
        const tier=resolveTrustTier(session);
        const text=hit.record.originalText;
        results.push({key:`${shard.courseId}/${hit.record.sessionId}/${hit.record.segId}`,courseTitle:sanitizeQuoteText(shard.courseTitle),sessionTitle:sanitizeQuoteText(hit.record.sessionTitle),timeLabel:formatSearchTime(sentence.startSec),snippet:snippetParts(sanitizeQuoteText(text),term),tier,unfinalized:['初稿','待閱校版'].includes(tier),url:buildResultUrl(baseUrl,shard,hit.record,sentence)});
      }
    }
    if(id===latest)self.postMessage({id,results,total,next:batch.next,complete:batch.complete,cacheBytes:cache.bytes,cacheSize:cache.size});
  }catch(error:any){if(id===latest && error.name!=='AbortError')self.postMessage({id,error:error.message});}
};
