import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync,mkdirSync,rmSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const cli = fileURLToPath(new URL('../../scripts/transcript-publish-preflight.mjs',import.meta.url));
const input = 'courses/測試課程/sessions/session_06.json';
const page = 'courses/測試課程/publications/lecture_06_quality_review.html';
const meta = 'courses/測試課程/course.json';
const doc = text => ({publicationState:'candidate-review-required',paragraphs:[{id:'p-01',sentences:[{id:'seg-01',text,rawText:'嗯，原始辨識。'}]}]});
const fixture = t => {
  const cwd=mkdtempSync(join(tmpdir(),'transcript-publish-preflight-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
  git('init','-q'); git('config','user.email','test@invalid.example'); git('config','user.name','Test'); git('config','commit.gpgsign','false');
  const put=(name,body)=>{mkdirSync(join(cwd,name.split('/').slice(0,-1).join('/')),{recursive:true});writeFileSync(join(cwd,name),typeof body==='string'?body:JSON.stringify(body));};
  const commit=()=>{git('add','.');git('commit','-qm','fixture');return git('rev-parse','HEAD');};
  const run=(base,head,...flags)=>{const r=spawnSync(process.execPath,[cli,'--base',base,'--head',head,...flags],{cwd,encoding:'utf8'}); return {status:r.status,body:r.status<2?JSON.parse(r.stdout):null,error:r.stderr};};
  put('README.md','base');return {put,commit,run,git,cwd};
};

test('350 chars pass; a new 351-character paragraph fails; rawText is not scanned', t=>{
  const {put,commit,run}=fixture(t); const base=commit();
  put(input,doc('字'.repeat(349)+'。')); const first=commit();
  assert.equal(run(base,first).status,0);
  put(input,doc('字'.repeat(350)+'。')); const second=commit();
  const r=run(first,second);assert.equal(r.status,1);assert.equal(r.body.sessions[0].blocking[0].code,'PARAGRAPH_TOO_LONG');
});

test('obvious internal fillers block, but questions and lexical uses are preserved',t=>{
  const {put,commit,run}=fixture(t);const base=commit();
  put(input,doc('嗯？這是不是阿羅漢？啊？那為什麼呀？'));const good=commit();assert.equal(run(base,good).status,0);
  put(input,doc('我們這裡，嗯，要先觀察。'));const bad=commit();const r=run(good,bad);assert.equal(r.status,1);assert.equal(r.body.sessions[0].blocking[0].code,'CLEAR_INLINE_FILLER');
});

test('publication-only, deletion, and session metadata changes select the lecture; old debt is still reported',t=>{
  const {put,commit,run,git}=fixture(t);put(input,doc('先說，嗯，這件事。'));put(page,'first');put(meta,{sessions:[{sessionId:'06',title:'第六講'}]});const base=commit();
  put(page,'next');const pageOnly=commit(); let r=run(base,pageOnly);assert.equal(r.status,0);assert.equal(r.body.sessions[0].path,input);assert.equal(r.body.sessions[0].legacy.length,1);
  git('rm',page);const deleted=commit();assert.equal(run(pageOnly,deleted).body.sessions[0].path,input);
  put(meta,{sessions:[{sessionId:'06',title:'第六講',publicationState:'candidate-review-required'}]});const metaOnly=commit();assert.equal(run(deleted,metaOnly).body.sessions[0].path,input);
});

test('existing findings can be reduced but not worsened',t=>{
  const {put,commit,run,git}=fixture(t);put(input,doc('字'.repeat(400)+'。'));const base=commit();
  put(input,doc('字'.repeat(399)+'。'));git('add',input);assert.equal(run(base,'INDEX').status,0);
  put(input,doc('字'.repeat(401)+'。'));git('add',input);assert.equal(run(base,'INDEX').status,1);
});

test('course reader notice selects every canonical lecture in the affected course, not other courses',t=>{
  const {put,commit,run}=fixture(t);
  const extra=input.replace('_06','_07');
  put(input,doc('第一講。'));put(extra,doc('另一講。'));
  put(input.replace('測試課程','其他課程'),doc('不在範圍內。'));
  put(meta,{qualityReview:{readerNotice:'舊提示'}});const base=commit();
  put(meta,{qualityReview:{readerNotice:'更新提示'}});const head=commit();
  const result=run(base,head);assert.equal(result.status,0);
  assert.deepEqual(result.body.sessions.map(s=>s.path),[input,extra]);
  assert.ok(result.body.sessions.every(s=>s.reasons.includes('course-publication-metadata')));
});

test('paragraph boundary edits may shrink legacy debt without inheriting unrelated lines',t=>{
  const {put,commit,run}=fixture(t);
  const a={id:'a',text:'字'.repeat(360)},b={id:'b',text:'字'.repeat(20)},c={id:'c',text:'旁句。'};
  const p=(id,...sentences)=>({id,sentences});
  put(input,{paragraphs:[p('p1',a,b),p('p2',c)]});const base=commit();
  put(input,{paragraphs:[p('p1',a),p('p2',b,c)]});const shrunk=commit();
  assert.equal(run(base,shrunk).body.sessions[0].legacy[0].amount,360);
  put(input,{paragraphs:[p('p1',a,c),p('p2',b)]});const moved=commit();
  assert.equal(run(base,moved).body.sessions[0].blocking[0].code,'PARAGRAPH_TOO_LONG');
});

test('legacy paragraph without sentence IDs survives a metadata edit but not changed paragraph text',t=>{
  const {put,commit,run}=fixture(t);
  const original={title:'舊標題',paragraphs:[{id:'p-legacy',sentences:[{text:'字'.repeat(360)}]}]};
  put(input,original);const base=commit();
  put(input,{...original,title:'新標題'});const metadata=commit();
  const unchanged=run(base,metadata);
  assert.equal(unchanged.status,0);assert.equal(unchanged.body.sessions[0].legacy[0].amount,360);
  original.paragraphs[0].sentences[0].text='甲'+'字'.repeat(359);
  put(input,original);const changed=commit();
  assert.equal(run(base,changed).body.sessions[0].blocking[0].code,'PARAGRAPH_TOO_LONG');
});

test('legacy filler follows stable sentence ID across typo fixes but new filler tokens block',t=>{
  const {put,commit,run}=fixture(t);
  put(input,doc('我們，嗯，要先觀查。'));const base=commit();
  put(input,doc('我們，嗯，要先觀察。'));const corrected=commit();
  const r=run(base,corrected);assert.equal(r.status,0);assert.equal(r.body.sessions[0].legacy[0].code,'CLEAR_INLINE_FILLER');
  put(input,doc('我們，嗯，要先，嗯，觀察。'));const extra=commit();
  assert.equal(run(corrected,extra).body.sessions[0].blocking[0].code,'CLEAR_INLINE_FILLER');
  put(input,doc('我們，呃，要先觀察。'));const different=commit();
  assert.equal(run(corrected,different).body.sessions[0].blocking[0].code,'CLEAR_INLINE_FILLER');
});

test('the gate checks reader-projected approved text and flags a newly invalid rebuild',t=>{
  const {put,commit,run}=fixture(t);
  const rebuildPath=page.replace('_quality_review.html','_verbatim_rebuild.json');
  const source={...doc('我們先觀察。'),sessionId:'06',youtubeVideoId:'test-video'};
  const raw=source.paragraphs[0].sentences[0];
  const digest=value=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const rebuild=text=>{
    const payload={sourceDigest:digest(source),sections:[{id:'s',sentences:[{...raw,raw,text,pending:[]}]}],ledger:[],overview:{}};
    return {...payload,schema:'shiliang-source-rebuild/v1',status:'reading-approved',sessionId:'06',youtubeVideoId:'test-video',humanListened:false,readingApproval:{type:'reading-only',humanListened:false,approvedBy:'Henry',sessionId:'06',approvedAt:'2026-12-04',sourceDigest:payload.sourceDigest,contentDigest:digest(payload)}};
  };
  put(input,source);
  put(meta,{sessions:[{sessionId:'06',sourceRebuildInReader:true,sourceRebuildPage:'lecture_06_verbatim_rebuild.html'}]});
  put(rebuildPath,rebuild(raw.text));const base=commit();
  put(rebuildPath,rebuild('我們，呃，先觀察。'));const bad=commit();
  assert.equal(run(base,bad).body.sessions[0].blocking[0].code,'CLEAR_INLINE_FILLER');
  put(rebuildPath,{...rebuild(raw.text),readingApproval:null});const invalid=commit();
  assert.equal(run(base,invalid).body.sessions[0].blocking[0].code,'INVALID_APPROVED_REBUILD');
});

test('repeated fixed paragraph width warns and does not pretend to judge meaning; bad base fails closed',t=>{
  const {put,commit,run}=fixture(t);const base=commit();const d=doc('一句。');d.paragraphs=Array.from({length:6},(_,p)=>({id:`p-${p}`,sentences:Array.from({length:8},(_,i)=>({id:`s-${p}-${i}`,text:'這是一段尚待人工判讀的測試文字。'}))}));put(input,d);const head=commit();const result=run(base,head);assert.equal(result.status,0);assert.equal(result.body.sessions[0].warnings[0].code,'FIXED_WIDTH_REVIEW_REQUIRED');
  assert.equal(run('0000000000000000000000000000000000000000',head).status,2);
});

test('release preflight catches PR #562 stale lastUpdated from the staged snapshot', t => {
  const {put, commit, run, git} = fixture(t);
  const lecture = (text, lastUpdated) => {
    const session = doc(text);
    session.lastUpdated = lastUpdated;
    session.paragraphs[0].sentences[0].reviewNeeded = false;
    return session;
  };
  const oldDate = '2026-11-28 11:30';
  put(input, lecture('原正文。', oldDate));
  const base = commit();
  put(input, lecture('校訂正文。', oldDate));
  git('add', input);
  put(input, lecture('校訂正文。', '2026-12-06 18:00'));
  const blocked = run(base, 'INDEX', '--strict-sessions');
  assert.equal(blocked.status, 1);
  assert.match(blocked.body.sessions[0].blocking[0].message, /lastUpdated unchanged from base/);
  git('add', input);
  const passed = run(base, 'INDEX', '--strict-sessions');
  assert.equal(passed.status, 0);
  const head = commit();
  assert.deepEqual(run(base, head, '--strict-sessions').body.sessions, passed.body.sessions);
});

test('release preflight preserves the existing strict gate for noncanonical session paths', t => {
  const {put, commit, run} = fixture(t);
  const base = commit();
  const anchored = input.replace('.json', '_anchored.json');
  put(anchored, {...doc('校訂正文。'), lastUpdated:'2026-12-06 18:00'});
  const head = commit();
  const result = run(base, head, '--strict-sessions');
  assert.equal(result.status, 1);
  assert.equal(result.body.sessions[0].path, anchored);
  assert.deepEqual(result.body.sessions[0].blocking, [
    {code:'STRICT_SESSION_QUALITY',message:'missingReviewNeeded=1'},
  ]);
});

test('rawText metrics can use a pinned base without an origin/main ref', async t => {
  const {put, commit, git, cwd} = fixture(t);
  put(input, doc('原正文。'));
  const base = commit();
  put(input, doc('修訂正文。'));
  const current = doc('修訂正文。');
  assert.equal(git('branch', '-r'), '');
  const {computeSessionMetrics} = await import('../../scripts/check_session.mjs');
  assert.equal(computeSessionMetrics(current, cwd, input, base).rawTextDiffCount, 0);
  current.paragraphs[0].sentences[0].rawText = '不應覆寫的證據';
  assert.equal(computeSessionMetrics(current, cwd, input, base).rawTextDiffCount, 1);
});

for (const [name, mutate] of [
  ['rawText', rows => rows[0].rawText = '覆寫'],
  ['delete', rows => rows.pop()],
  ['rename', rows => rows[0].id = 'renamed'],
]) test(`foundation finalized preflight blocks ${name} from exact INDEX`, t => {
  const {put,commit,run,git}=fixture(t);
  const original={...doc('正文。'),lastUpdated:'2026-12-12 12:00'};
  original.paragraphs[0].sentences[0].reviewNeeded=false;
  const second={...original.paragraphs[0].sentences[0],id:'seg-02',rawText:'另一句'};
  original.paragraphs[0].sentences.push(second);
  put(input,original);const base=commit();
  const after=structuredClone(original);after.lastUpdated='2026-12-13 12:00';
  mutate(after.paragraphs[0].sentences);put(input,after);git('add',input);
  // The working tree must not hide a corrupt staged snapshot.
  put(input,original);
  const result=run(base,'INDEX','--strict-sessions','--edit-mode','finalized-correction');
  assert.equal(result.status,1);
  assert.ok(result.body.sessions[0].blocking.some(i=>/RAW_TEXT|BOUNDARY_CHANGED/.test(i.message??'')));
});
import {generate,DEFAULT_COURSE} from '../../scripts/disclosure_sync.mjs';
import {readFileSync} from 'node:fs';
test('generated disclosures keep original edit date; body and arbitrary metadata still require bump',t=>{
 const {put,commit,run,cwd}=fixture(t),file=`${DEFAULT_COURSE}/sessions/session_01.json`;
 const original={...doc('原正文。'),lastUpdated:'2026-12-06 18:00'};original.paragraphs[0].sentences[0].reviewNeeded=false;
 put(file,JSON.stringify(original,null,2)+'\n');put(`${DEFAULT_COURSE}/course.json`,JSON.stringify({sessions:[{sessionId:'01'}]},null,2)+'\n');put(`${DEFAULT_COURSE}/PENDING_REVIEW.md`,'# fixture\n');const base=commit();
 const expected=generate(f=>readFileSync(join(cwd,f),'utf8'),DEFAULT_COURSE);for(const [f,text] of expected)put(f,text);const head=commit();
 assert.equal(run(base,head,'--strict-sessions').status,0);
 for(const mutate of [d=>{d.paragraphs[0].sentences[0].text+='新正文。';},d=>{d._meta.arbitrary=true;}]){const d=JSON.parse(expected.get(file));mutate(d);put(file,JSON.stringify(d,null,2)+'\n');const changed=commit();assert.ok(run(base,changed,'--strict-sessions').body.sessions[0].blocking.some(b=>b.code==='LAST_UPDATED'));}
});

const strictSession = (paragraphs, lastUpdated) => ({
  sessionId: '06',
  lastUpdated,
  paragraphs: paragraphs.map(p => ({
    id: p.id,
    sentences: p.sentences.map((text, i) => ({ id: `${p.id}-s${String(i + 1).padStart(2, '0')}`, text, rawText: text, reviewNeeded: false })),
  })),
});
const longLegacy = Array.from({ length: 40 }, (_, i) => (i % 10 === 0 ? '這句沒有句末標點' : '這是一句有標點的話。'));

test('strict session gate keeps unchanged baseline quality debt as legacy and blocks every regression', t => {
  const { put, commit, run } = fixture(t);
  put(input, strictSession([{ id: 'p-1', sentences: longLegacy }], '2026-12-06 18:00'));
  const base = commit();

  put(input, strictSession([{ id: 'p-1', sentences: longLegacy }], '2026-12-07 18:00'));
  const unchanged = commit();
  const ok = run(base, unchanged, '--strict-sessions');
  assert.equal(ok.status, 0);
  const legacyMessages = ok.body.sessions[0].legacy.filter(x => x.code === 'STRICT_SESSION_QUALITY').map(x => x.message);
  assert.ok(legacyMessages.some(m => m.startsWith('noEndPunctPct=')));
  assert.ok(legacyMessages.some(m => m.startsWith('maxParaOver35=')));

  // A new sentence without end punctuation worsens noEndPunctPct and must block.
  put(input, strictSession([{ id: 'p-1', sentences: [...longLegacy, '又多一句沒有標點'] }], '2026-12-07 18:00'));
  const worsePunct = commit();
  const r1 = run(base, worsePunct, '--strict-sessions');
  assert.equal(r1.status, 1);
  assert.ok(r1.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.startsWith('noEndPunctPct=')));

  // A second over-35 paragraph is new debt, not the legacy paragraph, and must block.
  put(input, strictSession([{ id: 'p-1', sentences: longLegacy }, { id: 'p-2', sentences: longLegacy }], '2026-12-07 18:00'));
  const newLong = commit();
  const r2 = run(base, newLong, '--strict-sessions');
  assert.equal(r2.status, 1);
  assert.ok(r2.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.startsWith('maxParaOver35=')));

  // Growing the legacy paragraph is a regression and must block.
  put(input, strictSession([{ id: 'p-1', sentences: [...longLegacy, '再加一句有標點的話。'] }], '2026-12-07 18:00'));
  const grown = commit();
  const r3 = run(base, grown, '--strict-sessions');
  assert.equal(r3.status, 1);
  assert.ok(r3.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.startsWith('maxParaOver35=')));
});

test('strict session gate has no legacy exemption for a new session without a base snapshot', t => {
  const { put, commit, run } = fixture(t);
  const base = commit();
  put(input, strictSession([{ id: 'p-1', sentences: longLegacy }], '2026-12-07 18:00'));
  const head = commit();
  const r = run(base, head, '--strict-sessions');
  assert.equal(r.status, 1);
  const messages = r.body.sessions[0].blocking.filter(b => b.code === 'STRICT_SESSION_QUALITY').map(b => b.message);
  assert.ok(messages.some(m => m.startsWith('maxParaOver35=')));
  assert.ok(messages.some(m => m.startsWith('noEndPunctPct=')));
  assert.equal(r.body.sessions[0].legacy.filter(x => x.code === 'STRICT_SESSION_QUALITY').length, 0);
});

test('strict gate never exempts a base-PASS session that crosses the threshold by shrinking the denominator', t => {
  const { put, commit, run } = fixture(t);
  // base: 1 no-end-punct sentence out of 100 = 1.0% (PASS)
  const baseSentences = [...Array.from({ length: 99 }, () => '這是一句有標點的話。'), '這句沒有句末標點'];
  put(input, strictSession([{ id: 'p-1', sentences: baseSentences }], '2026-12-06 18:00'));
  const base = commit();
  // head: same single unpunct sentence, but 80 sentences total = 1.2% still PASS; use 19 total = 5.3% (FAIL)
  const shrunk = [...Array.from({ length: 18 }, () => '這是一句有標點的話。'), '這句沒有句末標點'];
  put(input, strictSession([{ id: 'p-1', sentences: shrunk }], '2026-12-07 18:00'));
  const head = commit();
  const r = run(base, head, '--strict-sessions');
  assert.equal(r.status, 1);
  assert.ok(r.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.startsWith('noEndPunctPct=')));
  assert.equal(r.body.sessions[0].legacy.filter(x => x.code === 'STRICT_SESSION_QUALITY').length, 0);
});

test('strict gate treats base shortFragment debt as legacy but blocks a worse rate', t => {
  const { put, commit, run } = fixture(t);
  const frag = ['那，', '傳，']; // both short fragments without strong end punctuation
  const padded = Array.from({ length: 80 }, () => '這是一句完整的話。');
  put(input, strictSession([{ id: 'p-1', sentences: [...frag, ...padded] }], '2026-12-06 18:00'));
  const base = commit();
  put(input, strictSession([{ id: 'p-1', sentences: [...frag, ...padded] }], '2026-12-07 18:00'));
  const same = commit();
  const ok = run(base, same, '--strict-sessions');
  assert.equal(ok.status, 0);
  assert.ok(ok.body.sessions[0].legacy.some(x => x.code === 'STRICT_SESSION_QUALITY' && x.message.startsWith('shortFragmentPct=')));

  put(input, strictSession([{ id: 'p-1', sentences: [...frag, '再，', ...padded] }], '2026-12-07 18:00'));
  const worse = commit();
  const r = run(base, worse, '--strict-sessions');
  assert.equal(r.status, 1);
  assert.ok(r.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.startsWith('shortFragmentPct=')));
});

test('strict gate treats unchanged qualityFlags counters as legacy but blocks increases', t => {
  const { put, commit, run } = fixture(t);
  const baseDoc = strictSession([{ id: 'p-1', sentences: ['“這是測試。”這是一句完整的話。'] }], '2026-12-06 18:00');
  put(input, baseDoc);
  const base = commit();
  const same = structuredClone(baseDoc);
  same.lastUpdated = '2026-12-07 18:00';
  put(input, same);
  const head = commit();
  const ok = run(base, head, '--strict-sessions');
  assert.equal(ok.status, 0);
  assert.ok(ok.body.sessions[0].legacy.some(x => x.code === 'STRICT_SESSION_QUALITY' && x.message.startsWith('curlyQuotes=')));

  const worse = structuredClone(same);
  worse.paragraphs[0].sentences.push({ id: 'p-1-s02', text: '“又一個。”完整句。', rawText: '“又一個。”完整句。', reviewNeeded: false });
  put(input, worse);
  const bad = commit();
  const r = run(base, bad, '--strict-sessions');
  assert.equal(r.status, 1);
  assert.ok(r.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.startsWith('curlyQuotes=')));
});

test('strict gate never exempts rawText integrity violations even when baseline carries legacy debt', t => {
  const { put, commit, run } = fixture(t);
  put(input, strictSession([{ id: 'p-1', sentences: longLegacy }], '2026-12-06 18:00'));
  const base = commit();
  const tampered = strictSession([{ id: 'p-1', sentences: longLegacy }], '2026-12-07 18:00');
  tampered.paragraphs[0].sentences[1].rawText = '被改寫的原始軌。';
  put(input, tampered);
  const head = commit();
  const r = run(base, head, '--strict-sessions');
  assert.equal(r.status, 1);
  assert.ok(r.body.sessions[0].blocking.some(b => b.code === 'STRICT_SESSION_QUALITY' && b.message.includes('RAW_TEXT')));
  assert.equal(r.body.sessions[0].legacy.filter(x => x.code === 'STRICT_SESSION_QUALITY' && x.message.includes('RAW_TEXT')).length, 0);
});
