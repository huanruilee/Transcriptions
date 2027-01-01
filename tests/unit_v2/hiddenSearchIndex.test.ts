import {it,expect} from 'vitest';
import {gunzipSync} from 'node:zlib';
import {generateSearchIndex} from '../../scripts/search_index.mjs';
import {queryShard} from '../../src/utils/crossSearchCore.js';
import {isUnlistedCourse} from '../../src/utils/courseVisibility.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
it('公開預設決定性與 hidden 索引分離，壓縮分片可搜尋',async()=>{
 const root=process.cwd();const pub=await generateSearchIndex(root);const repeat=await generateSearchIndex(root);
 expect(pub.manifest).toEqual(repeat.manifest);
 expect(pub.manifest.courses.every((c:any)=>!isUnlistedCourse(c.courseId))).toBe(true);
 expect(pub.manifest.courses.flatMap((c:any)=>c.shards).every((s:any)=>s.path.startsWith('search-index/')&&!s.path.includes('hidden/'))).toBe(true);
 const hidden=await generateSearchIndex(root,{scope:'hidden',pathPrefix:'search-index/hidden/'});
 expect(hidden.manifest.scope).toBe('hidden');expect(hidden.manifest.courses).toHaveLength(2);
 expect(hidden.manifest.courses.every((c:any)=>isUnlistedCourse(c.courseId))).toBe(true);
 expect(hidden.manifest.courses.flatMap((c:any)=>c.shards).every((s:any)=>s.path.startsWith('search-index/hidden/'))).toBe(true);
 const hits=[...hidden.compressedShards.values()].flatMap((b:any)=>queryShard(JSON.parse(gunzipSync(b).toString()),'歡喜欲見'));
 expect(hits.length).toBeGreaterThan(0);
 const publicHits=[...pub.shards.values()].flatMap((s:any)=>queryShard(s,'歡喜欲見'));
 expect(publicHits).toHaveLength(0);
},60000);

it('無隱藏課程時仍產生空 hidden manifest',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'hidden-empty-'));
 try{fs.mkdirSync(path.join(root,'courses'));const index=await generateSearchIndex(root,{scope:'hidden',pathPrefix:'search-index/hidden/'});
 expect(index.manifest).toEqual({version:2,scope:'hidden',courses:[]});expect(index.compressedShards.size).toBe(0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

it('plugin 即使零隱藏課程也 emit manifest，dev 同時提供兩個命名空間及 404',async()=>{
 const {vi}=await import('vitest');const {searchIndexPlugin}=await import('../../scripts/search_index.mjs');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'hidden-plugin-'));fs.mkdirSync(path.join(root,'courses'));
 const cwd=vi.spyOn(process,'cwd').mockReturnValue(root);
 try{
  const plugin=searchIndexPlugin();const assets:any[]=[];await plugin.generateBundle.call({emitFile:(a:any)=>assets.push(a)});
  expect(assets.map(a=>a.fileName)).toEqual(['search-index/manifest.json','search-index/hidden/manifest.json']);
  expect(JSON.parse(assets[1].source)).toEqual({version:2,scope:'hidden',courses:[]});
  let middleware:any;plugin.configureServer({middlewares:{use:(handler:any)=>{middleware=handler;}}});
  for(const prefix of ['','hidden/']){
   const res={statusCode:200,setHeader:vi.fn(),end:vi.fn()};const next=vi.fn();
   await middleware({url:`/search-index/${prefix}manifest.json`},res,next);
   expect(JSON.parse(res.end.mock.calls[0][0]).scope).toBe(prefix?'hidden':'public');expect(next).not.toHaveBeenCalled();
   await middleware({url:`/search-index/${prefix}missing.json.gz.bin`},res,next);expect(res.statusCode).toBe(404);expect(res.end).toHaveBeenLastCalledWith('{}');
  }
 }finally{cwd.mockRestore();fs.rmSync(root,{recursive:true,force:true});}
});
