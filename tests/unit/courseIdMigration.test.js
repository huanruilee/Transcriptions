import test from 'node:test';
import assert from 'node:assert/strict';
import {isCourseIdOnlyMigration} from '../../scripts/lib/course_id_migration.mjs';
const oldId='retired-course',newId='cs-'+'a'.repeat(40),dir='courses/test';
const before={courseId:oldId,lastUpdated:'2026-12-01 12:00',paragraphs:[{sentences:[{text:'正文。',rawText:'原文'}]}],contentOverview:{sourceTranscriptId:oldId+'/session_01'}};
const after={...before,courseId:newId,contentOverview:{sourceTranscriptId:newId+'/session_01'}};
const course={courseId:oldId,title:'課程'};
const args=[course,{...course,courseId:newId},{courses:[{id:oldId,path:dir}]},{courses:[{id:newId,path:dir}]},dir];
test('registered ID-only migration preserves transcript correction date',()=>assert.equal(isCourseIdOnlyMigration(before,after,...args),true));
test('ID rotation cannot exempt text, rawText, arbitrary metadata, date or missing mappings',()=>{
 for(const mutate of [s=>s.paragraphs[0].sentences[0].text+='改',s=>s.paragraphs[0].sentences[0].rawText+='改',s=>s.arbitrary=true,s=>s.lastUpdated='2026-12-02 12:00',s=>s.contentOverview.sourceTranscriptId='unregistered/session_01']){
  const changed=structuredClone(after);mutate(changed);assert.equal(isCourseIdOnlyMigration(before,changed,...args),false);
 }
 assert.equal(isCourseIdOnlyMigration(before,after,...args.slice(0,3),{courses:[{id:oldId,path:dir},{id:newId,path:dir}]},dir),false);
 assert.equal(isCourseIdOnlyMigration(before,after,...args.slice(0,3),{courses:[]},dir),false);
});
