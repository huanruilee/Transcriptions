import {describe,it,expect} from 'vitest';
import {transitionSync,upsertQueue,previewImport,retainVersions,parseCorrections,syncLabel} from '../../src/utils/proofreadSync';
const sentence={id:'s1',text:'正文',rawText:'原話',start_time:0,end_time:2};
const correction={course:'c',session:'01',segId:'s1',originalText:'正文',correctedText:'修正',action:'edit' as const,time:'2026-12-21T00:00:00.000Z'};
describe('proofread local delivery contract',()=>{
 it('models drafts, durable local writes, offline queue and retry without claiming cloud sync',()=>{
  expect(transitionSync('local','change')).toBe('unsaved');
  expect(transitionSync('unsaved','stored')).toBe('local');
  expect(transitionSync('local','offline')).toBe('queued');
  expect(transitionSync('queued','retry')).toBe('syncing');
  expect(transitionSync('syncing','error')).toBe('failed');
  expect(transitionSync('failed','retry')).toBe('syncing');
  expect(transitionSync('syncing','stored')).toBe('local');
  expect(syncLabel('local')).toContain('本機已存（尚未回寫 GitHub）');
  for(const state of ['unsaved','local','queued','syncing','failed'] as const)
   for(const event of ['change','stored','offline','retry','error'] as const)
    expect(transitionSync(state,event)).not.toBe('synced');
 });
 it('upserts only the same scoped queue item without losing another session',()=>{
  const other={...correction,session:'02'};
  const queue=upsertQueue([correction,other],{...correction,correctedText:'新版'});
  expect(queue).toHaveLength(2);expect(queue[0].correctedText).toBe('新版');expect(queue[1]).toEqual(other);
 });
 it('validates formats, scope, duplicate IDs and immutable repository originals',()=>{
  const parse=(value:unknown)=>parseCorrections(value,'c','01',[sentence]);
  expect(parse({version:1,corrections:[correction]})).toEqual([correction]);
  for(const value of [{version:2,corrections:[correction]},{version:1,corrections:[correction,correction]},
   {version:1,corrections:[{...correction,course:'other'}]}, {version:1,corrections:[{...correction,correctedText:' '}]},
   {version:1,corrections:[{...correction,originalText:'舊正文'}]}, {version:1,corrections:[{...correction,time:'bad'}]},
   {version:1,corrections:[{...correction,segId:'unknown'}]}])expect(()=>parse(value)).toThrow();
 });
 it('previews overwrite counts and retains both versions without mutating input',()=>{
  const old={...correction,correctedText:'本機舊版'};
  expect(previewImport([correction],{s1:old})).toEqual({total:1,overwrites:1,conflicts:1});
  expect(previewImport([correction],{})).toEqual({total:1,overwrites:0,conflicts:0});
  expect(retainVersions(old,correction)).toEqual({current:correction,alternate:old});
  expect(old.correctedText).toBe('本機舊版');expect(sentence.rawText).toBe('原話');
 });
});
