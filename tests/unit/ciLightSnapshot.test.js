import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {auditLightSnapshot} from '../../scripts/ci_light_checks.mjs';
import {COURSE} from '../../scripts/build_derived_artifacts.mjs';
import {computeSourceDigest} from '../../scripts/content_overview_pipeline.mjs';
import {renderCorrectionDates,correctionDate} from '../../scripts/course_correction_dates.mjs';
// Keep the fixture on one working-tree snapshot, including staged course edits.
const course=JSON.parse(fs.readFileSync(`courses/${COURSE}/course.json`));
const original={course,sessions:Object.fromEntries(course.sessions.map(({sessionId})=>[
 String(sessionId),JSON.parse(fs.readFileSync(`courses/${COURSE}/sessions/session_${sessionId}.json`)),
])),toc:JSON.parse(fs.readFileSync(`courses/${COURSE}/toc.json`))};
const page=fs.readFileSync(`courses/${COURSE}/correction-dates.html`,'utf8');
function changed(){return structuredClone(original);}
function audit(snapshot,p=page){return auditLightSnapshot({...snapshot,baselines:original.sessions,read:f=>f==='correction-dates.html'?p:fs.readFileSync(`courses/${COURSE}/${f}`,'utf8')});}
function render(snapshot){return renderCorrectionDates(snapshot.course,snapshot.course.sessions.map(e=>{const id=String(e.sessionId);return {id,title:e.title||snapshot.sessions[id].title||`第 ${id} 講`,date:correctionDate(snapshot.sessions[id])};}).sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true})));}
test('light audit checks the full registered 25-session snapshot',()=>assert.equal(audit(changed()).valid,25));
test('body+date with stale correction page fails; regenerated exact page passes',()=>{const s=changed(),t=s.sessions['03'];t.paragraphs.at(-1).sentences.at(-1).text+='。';t.lastUpdated='2026-12-17 12:00';t.contentOverview.sourceDigest=computeSourceDigest(t);/* Synthetic fixture only: keep the nested binding coherent to isolate the date-page invariant. This is not a real review receipt. */t.contentOverview.review.sourceDigest=t.contentOverview.sourceDigest;s.course.sessions.find(e=>e.sessionId==='03').lastUpdated=t.lastUpdated;assert.throws(()=>audit(s),/correction-dates drift/);assert.equal(audit(s,render(s)).valid,25);assert.throws(()=>audit(s,render(s)+'<!--manual-->'),/correction-dates drift/);});
test('body edit without digest synchronization fails summaries audit',()=>{const s=changed();s.sessions['03'].paragraphs.at(-1).sentences.at(-1).text+='。';assert.throws(()=>audit(s),/summaries audit failed/);});
test('invalid evidence fails summaries audit',()=>{const s=changed();s.sessions['03'].contentOverview.mainPoints[0].evidence[0].quote='不存在引文';assert.throws(()=>audit(s),/summaries audit failed/);});
for(const id of Array.from({length:25},(_,i)=>String(i+1).padStart(2,'0')))test(`light timeline catches changed ${id}`,()=>{const s=changed(),ss=s.sessions[id].paragraphs.flatMap(p=>p.sentences);ss[1].start=ss[0].start;assert.throws(()=>audit(s),/timeline reachability/);});
for(const id of Array.from({length:25},(_,i)=>String(i+1).padStart(2,'0')))for(const field of ['humanListened','publicationState'])test(`light honesty ${id} ${field}`,()=>{const s=changed();if(field==='humanListened')s.sessions[id].qualityReview.humanListened=true;else s.sessions[id].publicationState='published';assert.throws(()=>audit(s),/honesty/);});

for(const location of ['session','meta','qualityReview','course','courseQualityReview','courseEntry'])for(const field of ['humanListened','publicationState','transcriptPublicationState'])test(`honesty nested ${location}.${field}`,()=>{const s=changed();const obj=location==='session'?s.sessions['25']:location==='meta'?(s.sessions['25']._meta??={}):location==='qualityReview'?s.sessions['25'].qualityReview:location==='course'?s.course:location==='courseQualityReview'?(s.course.qualityReview??={}):s.course.sessions.at(-1);obj[field]=field==='humanListened'?true:'confirmed';assert.throws(()=>audit(s),/honesty/);});

test('missing course timestamp synchronization is rejected',()=>{const s=changed();s.sessions['03'].lastUpdated='2026-12-17 12:00';assert.throws(()=>audit(s,render(s)),/course lastUpdated mismatch/);});
test('heading changes are rejected',()=>{const s=changed();s.sessions['03'].paragraphs[0].heading='誤改';s.sessions['03'].contentOverview.sourceDigest=computeSourceDigest(s.sessions['03']);assert.throws(()=>audit(s),/heading\/digest mismatch/);});
test('stale nested review digest is rejected',()=>{const s=changed(),t=s.sessions['04'];t.paragraphs.at(-1).sentences.at(-1).text+='修訂';t.contentOverview.sourceDigest=computeSourceDigest(t);assert.throws(()=>audit(s),/heading\/digest mismatch/);});
for(const field of ['start_time','paragraphId'])test(`toc ${field} corruption is rejected`,()=>{const s=changed();s.toc.sections[2].children[0][field]=field==='start_time'?99999:'missing';assert.throws(()=>audit(s),/toc contract/);});
test('missing review page is rejected',()=>{const s=changed();assert.throws(()=>auditLightSnapshot({...s,read:f=>{if(f.startsWith('publications/'))throw Error('deleted');return fs.readFileSync(`courses/${COURSE}/${f}`,'utf8');}}),/reviewPage/);});

test('session 03 body change with stale independent review binding is rejected',()=>{const s=changed(),t=s.sessions['03'];t.paragraphs.at(-1).sentences.at(-1).text+='。';t.contentOverview.sourceDigest=computeSourceDigest(t);assert.throws(()=>audit(s),/heading\/digest mismatch 03: review sourceDigest/);});
