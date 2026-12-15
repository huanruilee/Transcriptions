import { mkdir,writeFile,readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { buildGrams,queryGrams,normalize,score } from './stage5_search.mjs';

export async function evaluateFallback(rows,terms,out) {
  const begin=performance.now(), returned=terms.map(()=>[]), shards=[];
  await mkdir(`${out}/2gram`,{recursive:true});
  for(const course of [...new Set(rows.map(r=>r.course))].sort()) {
    const subset=rows.filter(r=>r.course===course),grams=buildGrams(subset);
    const body=JSON.stringify({records:subset,postings:Object.fromEntries(grams)});
    const path=`${out}/2gram/${encodeURIComponent(course)}.json`;
    await writeFile(path,body);
    // Verify the persisted shard, not only the in-memory builder.
    const saved=JSON.parse(await readFile(path,'utf8'));
    const persisted=new Map(Object.entries(saved.postings));
    for(const [i,term] of terms.entries()) returned[i].push(...queryGrams(saved.records,persisted,term).map(j=>saved.records[j].id));
    shards.push({course,paragraphs:subset.length,bytes:Buffer.byteLength(body),gzipBytes:gzipSync(body).length});
  }
  const details=terms.map((term,i)=>({term,...score(rows.filter(r=>r.text.includes(normalize(term))).map(r=>r.id),returned[i])}));
  const expected=details.reduce((n,d)=>n+d.expected,0);
  return {required:true,shards,details,buildMs:performance.now()-begin,recall:details.reduce((n,d)=>n+d.truePositive,0)/expected,falsePositive:details.reduce((n,d)=>n+d.falsePositive,0),totalBytes:shards.reduce((n,s)=>n+s.bytes,0),gzipBytes:shards.reduce((n,s)=>n+s.gzipBytes,0)};
}
