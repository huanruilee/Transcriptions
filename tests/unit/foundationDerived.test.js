import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {build,BASELINE,COURSE,renderArtifacts} from '../../scripts/build_derived_artifacts.mjs';
test('pinned baseline: all bytes, SHA-256, cmp and two builds match',()=>{
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'foundation-derived-'));
 try{
  const a=build({outDir:path.join(scratch,'a'),sourceRef:BASELINE,baselineRef:BASELINE});
  const b=build({outDir:path.join(scratch,'b'),sourceRef:BASELINE,baselineRef:BASELINE});
  assert.deepEqual(a,b);assert.equal(a.outputs.length,3);
  for(const o of a.outputs){
   assert.equal(o.baseline.equal,true);assert.equal(o.bytes,o.baseline.bytes);assert.equal(o.sha256,o.baseline.sha256);
   const golden=path.join(scratch,path.basename(o.path));fs.writeFileSync(golden,execFileSync('git',['show',`${BASELINE}:${o.path}`]));
   execFileSync('cmp',[golden,path.join(scratch,'a',o.path)]);
   execFileSync('cmp',[path.join(scratch,'a',o.path),path.join(scratch,'b',o.path)]);
  }
 }finally{fs.rmSync(scratch,{recursive:true,force:true});}
});
test('renderer escapes input and is pure',()=>{
 const course=JSON.parse(fs.readFileSync('tests/fixtures/efficiency/course.json'));
 const sessions=JSON.parse(fs.readFileSync('tests/fixtures/efficiency/sessions.json'));
 const row=sessions['01'].paragraphs.flatMap(p=>p.sentences).find(s=>s.reviewNeeded);
 row.text='<script>"&';const before=JSON.stringify({course,sessions});
 const result=renderArtifacts(course,sessions);
 assert.ok(result['publications/lecture_01_quality_review.html'].includes('&lt;script&gt;&quot;&amp;'));
 assert.equal(JSON.stringify({course,sessions}),before);
});
test('source tree output is refused',()=>assert.throws(()=>build({outDir:process.cwd()}),/OUT_DIR_UNSAFE/));
test('filesystem alias into source checkout is refused before any write',()=>{
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'foundation-alias-'));
 try{
  fs.symlinkSync(process.cwd(),path.join(scratch,'checkout'),'dir');
  assert.throws(()=>build({outDir:path.join(scratch,'checkout','shadow')}),/OUT_DIR_UNSAFE/);
 }finally{fs.rmSync(scratch,{recursive:true,force:true});}
});
test('manifest cannot target the checkout through an ancestor out-dir',()=>{
 const root=fs.realpathSync(process.cwd()),out=path.dirname(root),manifest=path.join(root,'foundation-manifest-test.json');
 const generated=path.join(out,'courses',COURSE);
 assert.equal(fs.existsSync(generated),false,'test scratch collision');
 try{assert.throws(()=>build({outDir:out,manifestPath:manifest}),/OUT_DIR_UNSAFE/);}
 finally{fs.rmSync(manifest,{force:true});fs.rmSync(generated,{recursive:true,force:true});}
});

test('frozen synthetic artifacts match every byte',()=>{
 const course=JSON.parse(fs.readFileSync('tests/fixtures/efficiency/course.json'));
 const sessions=JSON.parse(fs.readFileSync('tests/fixtures/efficiency/sessions.json'));
 assert.deepEqual(renderArtifacts(course,sessions),JSON.parse(fs.readFileSync('tests/fixtures/efficiency/artifacts.json')));
});
