import {isDeepStrictEqual} from 'node:util';

// An identity migration must not claim a new transcript correction date.
// Accept only registered one-to-one course ID changes and identifier fields.
export function isCourseIdOnlyMigration(before,after,oldCourse,newCourse,oldCatalog,newCatalog,coursePath) {
 const oldId=oldCourse?.courseId,newId=newCourse?.courseId;
 if(!oldId||oldId===newId||!/^cs-[a-z0-9]{32,}$/.test(newId))return false;
 const prior=oldCatalog?.courses??[],next=newCatalog?.courses??[];
 if(prior.filter(c=>c.id===oldId&&c.path===coursePath).length!==1 ||
    next.some(c=>c.id===oldId) || next.filter(c=>c.id===newId).length!==1 ||
    !next.some(c=>c.id===newId&&c.path===coursePath))return false;
 if(!isDeepStrictEqual({...oldCourse,courseId:newId},newCourse))return false;
 let changed=false;
 const migrate=(value,key)=>{
  if(Array.isArray(value))return value.map(v=>migrate(v));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,migrate(v,k)]));
  if(key==='courseId'&&value===oldId){changed=true;return newId;}
  if(key==='sourceTranscriptId'&&typeof value==='string'&&value.startsWith(oldId+'/')){changed=true;return newId+value.slice(oldId.length);}
  return value;
 };
 const expected=migrate(before);
 return changed&&isDeepStrictEqual(expected,after);
}
