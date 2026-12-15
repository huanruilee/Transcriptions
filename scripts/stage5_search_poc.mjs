import { readFile,writeFile,mkdir,readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createServer } from 'node:http';
import * as pagefind from 'pagefind';
import { chromium } from '@playwright/test';
import { normalize,paragraphRecords,score,variants } from './lib/stage5_search.mjs';

import { evaluateFallback } from './lib/stage5_fallback.mjs';

const out=resolve(process.argv[2]??'scratch/stage5-search');
if(!out.includes('/scratch/')) throw new Error('Output must be inside a scratch directory (never deployment assets)');
await mkdir(out,{recursive:true});
const terms='緣起性空 菩提心 空正見 道次第 出離心 菩薩行 六度 般若 唯識 中觀 應成派 自續派 量論 現量 比量 自利 利他 迴向 皈依 業果 輪迴 涅槃 煩惱 無明 我執 法執 二諦 勝義諦 世俗諦 依他起 遍計所執 圓成實'.split(' ');
const catalog=JSON.parse(await readFile('courses/catalog.json','utf8'));
const rows=[], inputs=[],courseCounts={};
for(const dir of (await readdir('courses',{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name).sort()) {
  const course=catalog.courses.find(c=>c.path===`courses/${dir}`)?.id??dir;
  let files;
  try { files=await readdir(`courses/${dir}/sessions`); } catch(e) { if(e.code==='ENOENT') continue; throw e; }
  for(const file of files.filter(f=>f.endsWith('.json')).sort()) {
    const path=`courses/${dir}/sessions/${file}`, bytes=await readFile(path);
    const session=JSON.parse(bytes);
    if(!session.sessionId||!Array.isArray(session.paragraphs)) throw new Error(`Unsupported session ${path}`);
    inputs.push({path,sha256:createHash('sha256').update(bytes).digest('hex')});
    const records=paragraphRecords(course,session);
    rows.push(...records); courseCounts[course]=(courseCounts[course]??0)+records.length;
  }
}
if(new Set(rows.map(r=>r.id)).size!==rows.length) throw new Error('Duplicate paragraph identity');
await writeFile(`${out}/paragraphs.jsonl`, rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
const manifest={sourceSha:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),inputDigest:createHash('sha256').update(JSON.stringify(inputs)).digest('hex'),inputs,variants,courseCounts,sessions:inputs.length,paragraphs:rows.length};
await writeFile(`${out}/manifest.json`,JSON.stringify(manifest,null,2));
console.log(`Projected ${inputs.length} sessions / ${rows.length} paragraphs`);
let buildMs,indexBytes,indexFiles;
try {
  const start=performance.now();
  const {index,errors}=await pagefind.createIndex();
  if(errors?.length||!index) throw new Error(JSON.stringify(errors));
  for(let n=0;n<rows.length;n++) {
    const r=rows[n];
    const result=await index.addCustomRecord({url:r.url,content:r.text,language:'zh',meta:{id:r.id,course:r.course,session:r.sessionId,startSec:String(r.startSec),title:r.title}});
    if(result.errors?.length) throw new Error(JSON.stringify(result.errors));
  }
  const result=await index.writeFiles({outputPath:`${out}/pagefind`});
  if(result.errors?.length) throw new Error(JSON.stringify(result.errors));
  buildMs=performance.now()-start;
  const bundle=await index.getFiles();
  if(bundle.errors?.length) throw new Error(JSON.stringify(bundle.errors));
  indexBytes=bundle.files.reduce((n,f)=>n+f.content.length,0); indexFiles=bundle.files.length;
} finally { await pagefind.close(); }
console.log(`Pagefind built: ${indexBytes} bytes in ${buildMs.toFixed(0)}ms`);
// Exercise the actual browser/WASM search API, loading every result (no top-k cap).
const server=createServer(async(req,res)=>{
  try {
    if(req.url==='/') { res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="zh"><title>Stage 5 search measurement</title></html>');return; }
    const path=resolve(out,'.'+decodeURIComponent(new URL(req.url,'http://local').pathname));
    if(!path.startsWith(out+'/')) {res.writeHead(403).end();return;}
    const body=await readFile(path);
    res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.wasm')?'application/wasm':'application/octet-stream');
    res.end(body);
  } catch {res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser,returned;
try {
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  returned=await page.evaluate(async(queries)=>{
    const pf=await import('/pagefind/pagefind.js');
    const results=[];
    for(const q of queries) {
      const begin=performance.now(); const response=await pf.search(q);
      const ids=[];
      for(let i=0;i<response.results.length;i+=100) {
        const data=await Promise.all(response.results.slice(i,i+100).map(r=>r.data()));
        ids.push(...data.map(d=>d.meta.id));
      }
      results.push({ids,ms:performance.now()-begin});
    }
    return results;
  },terms.map(normalize));
} finally {await browser?.close(); await new Promise(r=>server.close(r));}
const byId=new Map(rows.map(r=>[r.id,r]));
const details=terms.map((term,i)=>{
  const gt=rows.filter(r=>r.text.includes(normalize(term))).map(r=>r.id), gtSet=new Set(gt);
  const got=returned[i].ids, gotSet=new Set(got);
  for(const id of got) if(!byId.has(id)) throw new Error(`Unknown search result identity ${id}`);
  return {term,...score(gt,got),queryMs:returned[i].ms,
    falsePositiveExamples:got.filter(id=>!gtSet.has(id)).slice(0,2).map(id=>({id,text:byId.get(id).originalText.slice(0,200)})),
    falseNegativeExamples:gt.filter(id=>!gotSet.has(id)).slice(0,2).map(id=>({id,text:byId.get(id).originalText.slice(0,200)}))};
});
if(details.filter(d=>d.expected>0).length<30) throw new Error('Fewer than 30 present terms');
const expected=details.reduce((s,d)=>s+d.expected,0),tp=details.reduce((s,d)=>s+d.truePositive,0);
const recall=tp/expected;
const macroRecall=details.filter(d=>d.expected).reduce((s,d)=>s+d.recall,0)/details.filter(d=>d.expected).length;
// A frequent term must not hide severe misses in a rarer specialist term.
const fallback=(recall<0.95||macroRecall<0.95)
  ? await evaluateFallback(rows,terms,out)
  : {required:false,shards:[]};
const metrics={sourceSha:manifest.sourceSha,inputDigest:manifest.inputDigest,sessions:inputs.length,paragraphs:rows.length,termsPresent:details.filter(d=>d.expected).length,termHits:details.filter(d=>d.expected&&d.truePositive>0).length,termHitRate:details.filter(d=>d.expected&&d.truePositive>0).length/details.filter(d=>d.expected).length,expected,truePositive:tp,recall,macroRecall,indexBytes,indexFiles,buildMs,details,fallback};
await writeFile(`${out}/metrics.json`,JSON.stringify(metrics,null,2));
console.log(JSON.stringify({...metrics,details:undefined},null,2));
