// Stage 4a／4b reader adjudication contract fixtures.
//
// Why a fixture: the 2026-12-16 session_07（龍洞）repair applied the lexicon's
// unambiguous rules（樂壽→樂受、苦壽→苦受）and 苦地→苦諦 to the transcript body, so the
// shipped sidecar now carries zero session_07 candidates（production convergence，see
// tests/unit/adjudicationSidecar.test.js）. The Stage 4a／4b specs test the reader
// adjudication contract（過渡旁註、批次裁決面板、試聽、事件匯出／送交），which needs a body
// that still contains the wrong terms.
//
// How the fixture works（route interception only；no repo content mutated at runtime）:
//   • session_07 body = tracked pre-repair snapshot .git-baseline-session07.json
//     （byte-identical to main@b045902 courses/.../sessions/session_07.json）.
//   • session_07 candidates = built by the real generator（scripts/adjudication_sidecar.mjs）
//     with the shipped lexicon，so exact-text matching against the served body holds.
//   • rows for other sessions stay the production sidecar，keeping cross-session
//     contracts（第 10 講 audition）on real data.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {type Page} from '@playwright/test';
import {READER_COURSE_SLUG} from './readerCourseFixture';

const repoRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
export const ADJUDICATION_COURSE_ID='cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770';
const SIDECAR_URL=`**/adjudication/${ADJUDICATION_COURSE_ID}.json`;

async function sidecarModule(){
 // Absolute file URL so the import does not depend on this helper's directory depth.
 return await import(pathToFileURL(path.join(repoRoot,'scripts/adjudication_sidecar.mjs')).href);
}

function courseDir(){
 for(const entry of fs.readdirSync(path.join(repoRoot,'courses'),{withFileTypes:true}).filter((d:any)=>d.isDirectory())){
  const file=path.join(repoRoot,'courses',entry.name,'course.json');
  if(!fs.existsSync(file))continue;
  if(JSON.parse(fs.readFileSync(file,'utf8')).courseId===ADJUDICATION_COURSE_ID)return entry.name;
 }
 throw new Error(`fixture: course directory for ${ADJUDICATION_COURSE_ID} not found`);
}

// Mirrors scripts/adjudication_sidecar.mjs generateSidecars() rule assembly.
function lexiconRules(){
 const lexicon=JSON.parse(fs.readFileSync(path.join(repoRoot,'config/adjudication-lexicon.json'),'utf8'));
 const negatives=JSON.parse(fs.readFileSync(path.join(repoRoot,'config/doctrinal-disambiguation-rules.json'),'utf8')).rules.map((rule:any)=>rule.negative_example).filter(Boolean);
 return (lexicon.courses[ADJUDICATION_COURSE_ID]||[]).map((rule:any)=>({...rule,negativeExamples:[...(rule.negativeExamples||[]),...negatives]}));
}

function sessionStatus(dir:string,sessionId:string){
 const course=JSON.parse(fs.readFileSync(path.join(repoRoot,'courses',dir,'course.json'),'utf8'));
 const session=(course.sessions||[]).find((item:any)=>String(item.sessionId)===sessionId);
 return (session&&(session.transcriptStatus||session.status||session.publicationState))||'candidate';
}

export function baselineSession07Body(overrides:Record<string,unknown>={}){
 const document=JSON.parse(fs.readFileSync(path.join(repoRoot,'.git-baseline-session07.json'),'utf8'));
 return {...document,...overrides};
}

export async function fixtureSidecar(){
 const {buildSessionCandidates,generateSidecars}=await sidecarModule();
 const dir=courseDir();
 const production=generateSidecars(repoRoot)[ADJUDICATION_COURSE_ID];
 if(!production)throw new Error(`fixture: production sidecar missing for ${ADJUDICATION_COURSE_ID}`);
 // Production convergence guard: the repair body must have consumed the unambiguous rules.
 if(production.candidates.some((c:any)=>c.sessionId==='07'))throw new Error('fixture: production session_07 still yields candidates');
 const baseline=buildSessionCandidates({courseId:ADJUDICATION_COURSE_ID,sessionId:'07',status:sessionStatus(dir,'07'),document:baselineSession07Body(),rules:lexiconRules()});
 if(!baseline.some((r:any)=>r.confidence==='unambiguous'))throw new Error('fixture: baseline session_07 lost its unambiguous candidates');
 return {version:1,courseId:ADJUDICATION_COURSE_ID,candidates:[...baseline,...production.candidates.filter((c:any)=>c.sessionId!=='07')]};
}

export async function installAdjudicationFixture(page:Page,options:{blankAudio?:boolean;blankAudioForAllSessions?:boolean;youtubeVideoId?:string}={}){
 const sidecar=await fixtureSidecar();
 // 路由收窄到本課程（#836 教訓）：`**/sessions/session_07.json` 這類全域 glob 會攔到別門課的同號講次。
 const coursePath=(url:URL)=>{try{return decodeURIComponent(url.pathname);}catch{return url.pathname;}};
 const sessionRoute=(id?:string)=>(url:URL)=>{
  const pathname=coursePath(url);
  if(!pathname.includes(READER_COURSE_SLUG)||!pathname.endsWith('.json'))return false;
  return id?pathname.endsWith(`/sessions/session_${id}.json`):/\/sessions\/session_\d+\.json$/.test(pathname);
 };
 await page.route(SIDECAR_URL,route=>route.fulfill({json:sidecar}));
 const overrides:{audioUrl?:string;youtubeVideoId?:string}={};
 if(options.blankAudio)overrides.audioUrl='';
 if(options.youtubeVideoId)overrides.youtubeVideoId=options.youtubeVideoId;
 if(options.blankAudioForAllSessions){
  await page.route(sessionRoute(),async route=>{
   const id=path.basename(new URL(route.request().url()).pathname,'.json').replace(/^session_/,'');
   if(id==='07'){await route.fulfill({json:baselineSession07Body({audioUrl:''})});return;}
   const response=await route.fetch();const data=await response.json();data.audioUrl='';await route.fulfill({response,json:data});
  });
  return;
 }
 await page.route(sessionRoute('07'),route=>route.fulfill({json:baselineSession07Body(overrides)}));
}