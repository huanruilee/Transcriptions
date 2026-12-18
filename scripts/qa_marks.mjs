// Deterministic derived assets only. Never writes course/session sources.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {deriveQaMarks} from '../src/utils/qaMarks.js';
import {projectApprovedRebuild} from '../src/utils/approvedRebuildReader.js';
import {applyTimingOverlay} from '../src/utils/audioCalibrationOverlay.js';
import {sessionTocProjection} from '../src/utils/sessionTocProjectionCore.js';
import {sanitizeQuoteText} from '../src/utils/quoteSanitizer.js';
const read=p=>fs.readFileSync(p,'utf8');
export async function generateQaMarks(root=process.cwd()) {
 const assets=new Map(),inventory=[],samples=[];
 for(const dir of fs.readdirSync(path.join(root,'courses')).sort()) {
  const folder=path.join(root,'courses',dir),cp=path.join(folder,'course.json');if(!fs.existsSync(cp))continue;
  const course=JSON.parse(read(cp));if(!course.courseId)continue;
  const tp=path.join(folder,'toc.json'),toc=fs.existsSync(tp)?JSON.parse(read(tp)):{};
  const counts={QA:0,MAIN:0,unknown:0},sessionCounts=[];
  for(const meta of [...(course.sessions||[]),...(course.pendingSessions||[])]) {
   const sp=path.join(root,meta.jsonUrl||`courses/${dir}/sessions/session_${meta.sessionId}.json`);if(!fs.existsSync(sp))continue;
   const source=read(sp);let doc=JSON.parse(source);
   if(meta.sourceRebuildInReader&&meta.sourceRebuildPage){
    const publication=read(path.join(folder,'publications',meta.sourceRebuildPage.replace(/\.html$/,'.json')));
    doc=await projectApprovedRebuild(source,JSON.parse(publication));
    if(meta.audioCalibrationOverlay)doc=await applyTimingOverlay(doc,source,publication,read(path.join(folder,meta.audioCalibrationOverlay)),meta.audioCalibrationOverlayDigest);
   }
   const projection=sessionTocProjection(doc.qualityReview,String(meta.sessionId));
   const data=deriveQaMarks(projection?{nodes:projection}:toc,doc.paragraphs||[],String(meta.sessionId));
   data.courseId=course.courseId;data.sourceLayer=projection?'session-toc-projection':'course-toc';data.tocSha256=createHash('sha256').update(projection?JSON.stringify(projection):(fs.existsSync(tp)?read(tp):'{}')).digest('hex');data.sourceSha256=createHash('sha256').update(source).digest('hex');
   const totals={QA:0,MAIN:0,unknown:0};for(const m of data.marks){counts[m.kind]++;totals[m.kind]++;}
   sessionCounts.push({sessionId:String(meta.sessionId),...totals});
   assets.set(`${course.courseId}/${meta.sessionId}.json`,data);
   // One example per class and every transition/boundary, safe structured text only.
   const selected=new Set();for(const kind of ['QA','MAIN','unknown']){const i=data.marks.findIndex(m=>m.kind===kind);if(i>=0)selected.add(i);}
   data.marks.forEach((m,i)=>{if(m.reason==='crosses-source-boundary'||(i&&m.kind!==data.marks[i-1].kind)){selected.add(i);if(i)selected.add(i-1);}});
   for(const i of [...selected].sort((a,b)=>a-b))samples.push({courseId:course.courseId,sessionId:String(meta.sessionId),...data.marks[i],text:sanitizeQuoteText((doc.paragraphs[i].sentences||[]).map(s=>s.text||'').join(''))});
  }
  inventory.push({courseId:course.courseId,grounding:fs.existsSync(path.join(folder,'grounding.json')),counts,sessions:sessionCounts});
 }
 return {assets,inventory,samples};
}
export function qaMarksPlugin(){return {name:'qa-marks',configureServer(server){server.middlewares.use(async(req,res,next)=>{
 const match=req.url?.match(/\/qa-marks\/([a-z0-9-]+)\/([0-9]+[AB]?)\.json(?:\?.*)?$/);if(!match)return next();
 try {const {assets}=await generateQaMarks(server.config.root);const data=assets.get(`${match[1]}/${match[2]}.json`);res.setHeader('Content-Type','application/json');res.statusCode=data?200:404;res.end(JSON.stringify(data||{}));}catch{res.statusCode=500;res.end('{}');}
 });},async generateBundle(){const {assets}=await generateQaMarks();for(const [key,data]of assets)this.emitFile({type:'asset',fileName:`qa-marks/${key}`,source:JSON.stringify(data)});}};}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const out=process.argv[2];if(!out)throw Error('Usage: node scripts/qa_marks.mjs <scratch-output> [--check]');
 const {assets,inventory,samples}=await generateQaMarks();
 if(process.argv.includes('--check')){
  const second=await generateQaMarks();if(JSON.stringify([...assets])!==JSON.stringify([...second.assets]))throw Error('Non-deterministic marks');
  for(const [key,data]of assets)if(read(path.join(out,key))!==JSON.stringify(data))throw Error(`Stale artifact ${key}`);
 }else{for(const [key,data]of assets){const target=path.join(out,key);fs.mkdirSync(path.dirname(target),{recursive:true});const body=JSON.stringify(data);if(!fs.existsSync(target)||read(target)!==body){const temporary=`${target}.${process.pid}.tmp`;fs.writeFileSync(temporary,body);fs.renameSync(temporary,target);}}
 fs.writeFileSync(path.join(out,'inventory.json'),JSON.stringify(inventory,null,2));fs.writeFileSync(path.join(out,'samples.json'),JSON.stringify(samples,null,2));}
 console.log(JSON.stringify({sessions:assets.size,courses:inventory.length,samples:samples.length,inventory},null,2));
}
