import {queryShard,resolveMatchSentence,buildResultUrl,formatSearchTime,snippetParts} from './crossSearchCore.js';
import {sanitizeQuoteText} from './quoteSanitizer.js';
import {SearchBudgetCache,planBatch,readBounded,expandedLimit} from './searchBudget.js';
import {resolveTrustTier} from './trustStatus';
const cache=new SearchBudgetCache();
let latest=0, controller:AbortController|null=null;
self.onmessage=async ({data})=>{
  latest=data.id;controller?.abort();controller=new AbortController();
  if(data.cancel)return;
  const {id,targets,start,term,filters,baseUrl}=data;
  try {
    const batch=planBatch(targets,start),results=[];let total=0;
    for(const target of batch.targets){
      const limit=expandedLimit(target);
      let shard=cache.get(target.sha256);
      if(!shard){
        const url=new URL(`${baseUrl}${target.path}.gz.bin`,self.location.origin);
        if(url.origin!==self.location.origin)throw new Error('索引來源不符');
        const response=await fetch(url,{signal:controller.signal,cache:'no-cache'});
        if(!response.ok)throw new Error(`索引載入失敗（${response.status}）`);
        const compressed=await readBounded(response.body,target.gzipBytes);
        const expanded=await readBounded(compressed.stream().pipeThrough(new DecompressionStream('gzip')),limit);
        const text=await expanded.text();
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(b=>b.toString(16).padStart(2,'0')).join('');
        if(hash!==target.sha256)throw new Error('索引版本失效，請重新整理');
        shard=JSON.parse(text);
        if(shard.version!==2)throw new Error('索引版本不符，請重新整理');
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
