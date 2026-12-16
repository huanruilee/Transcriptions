export const SEARCH_BUDGET = Object.freeze({maxExpandedBytes:32*1024*1024,requestShards:2,requestBytes:4*1024*1024,cacheShards:4,cacheBytes:8*1024*1024});
export function planBatch(shards,start=0) {
  const targets=[];let bytes=0,index=start;
  while(index<shards.length && targets.length<SEARCH_BUDGET.requestShards) {
    const shard=shards[index];
    if(!Number.isSafeInteger(shard.gzipBytes)||shard.gzipBytes<0||shard.gzipBytes>SEARCH_BUDGET.requestBytes) throw new Error('索引分片超出流量預算');
    if(bytes+shard.gzipBytes>SEARCH_BUDGET.requestBytes)break;
    targets.push(shard);bytes+=shard.gzipBytes;index++;
  }
  return {targets,next:index,bytes,complete:index===shards.length};
}
export class SearchBudgetCache {
  entries=new Map();bytes=0;
  get size(){return this.entries.size;}
  get(key){const entry=this.entries.get(key);if(!entry)return undefined;this.entries.delete(key);this.entries.set(key,entry);return entry.value;}
  set(key,value,bytes){
    if(!Number.isSafeInteger(bytes)||bytes<0||bytes>SEARCH_BUDGET.cacheBytes)throw new Error('快取超出預算');
    if(this.entries.has(key)){this.bytes-=this.entries.get(key).bytes;this.entries.delete(key);}
    this.entries.set(key,{value,bytes});this.bytes+=bytes;
    while(this.size>SEARCH_BUDGET.cacheShards||this.bytes>SEARCH_BUDGET.cacheBytes){const first=this.entries.keys().next().value;this.bytes-=this.entries.get(first).bytes;this.entries.delete(first);}
  }
}
// Bound stream allocation before parsing, including decompression expansion.
export async function readBounded(stream,limit) {
  if(!stream || !Number.isSafeInteger(limit) || limit<0)throw new Error('索引大小無效');
  const reader=stream.getReader(),chunks=[];let received=0;
  while(true){const {done,value}=await reader.read();if(done)break;received+=value.length;if(received>limit){await reader.cancel();throw new Error('索引流量超出預算');}chunks.push(value);}
  return new Blob(chunks);
}

export function expandedLimit(target) {
  if (!Number.isSafeInteger(target.bytes) || target.bytes <= 0 || target.bytes > SEARCH_BUDGET.maxExpandedBytes) throw new Error('索引解壓大小超出預算');
  return Math.min(target.bytes, SEARCH_BUDGET.maxExpandedBytes);
}
