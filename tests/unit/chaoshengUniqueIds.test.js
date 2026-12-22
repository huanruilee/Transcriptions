import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=process.env.UNIQUE_ID_TEST_ROOT || process.cwd();
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const retired=['chao-sheng-qian-xing-2026','20261129-chaosheng-zhengxing'];
const dirs=['朝聖前行課程','20261129-朝聖正行開示'];
test('chaosheng course IDs are distinct long opaque IDs, consistently registered without old aliases',()=>{
 const catalog=read('courses/catalog.json').courses;
 const ids=dirs.map(dir=>{
  const course=read(`courses/${dir}/course.json`);
  assert.match(course.courseId,/^cs-[A-Za-z0-9]{32,}$/);
  assert.equal(catalog.find(c=>c.path===`courses/${dir}`).id,course.courseId);
  assert.equal(read(`courses/${dir}/toc.json`).courseId,course.courseId);
  assert.equal(read(`courses/${dir}/grounding.json`).courseId,course.courseId);
  for(const file of fs.readdirSync(path.join(root,`courses/${dir}/sessions`))){
   if(!/^session_.*\.json$/.test(file))continue;
   const session=read(`courses/${dir}/sessions/${file}`);
   const serialized=JSON.stringify(session).replace(/(?:remote-)?audio\/20261129-chaosheng-zhengxing\//g,"audio/resource/");
   for(const old of retired)assert.ok(!serialized.includes(old),file);
  }
  return course.courseId;
 });
 assert.equal(new Set(ids).size,2);
 for(const id of retired)assert.ok(!catalog.some(c=>c.id===id));
 const store=fs.readFileSync(path.join(root,'src/stores/course.ts'),'utf8');
 for(const id of retired)assert.ok(!store.includes(`id: '${id}'`));
});
