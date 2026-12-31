import {describe,it,expect,beforeEach,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import {defineComponent} from 'vue';
import {useCrossSearch} from '../../src/composables/useCrossSearch';
import {createPinia,setActivePinia} from 'pinia';
import {useCourseStore} from '../../src/stores/course';
import {isUnlistedCourse,updateCourseRobots,RETIRED_COURSE_IDS} from '../../src/utils/courseVisibility.js';
const hidden=['cs-31a390d2b7f08ec2edb01da1b97e4b314d997111','cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770'];
describe('unlisted course discovery and direct access',()=>{
 beforeEach(()=>{setActivePinia(createPinia());document.head.innerHTML='';});
 it('keeps both direct routes and all other catalog entries',()=>{
  const store=useCourseStore();
  expect(store.listedCatalog.map(c=>c.id)).toEqual(store.catalog.filter(c=>!hidden.includes(c.id)).map(c=>c.id));
  for(const id of hidden){expect(store.listedCatalog.some(c=>c.id===id)).toBe(false);store.currentCourseId=id;expect(store.currentCourse.id).toBe(id);expect(store.currentCoursePath).toContain('courses/');}
 });
 it('sets noindex for either hidden course and removes only its own meta on other routes',()=>{
  const existing=document.createElement('meta');existing.name='robots';existing.content='max-image-preview:large';document.head.append(existing);
  for(const id of hidden){expect(isUnlistedCourse(id)).toBe(true);updateCourseRobots(id);expect(document.querySelector('#course-robots')?.getAttribute('content')).toBe('noindex, follow');}
  updateCourseRobots('si-fa-yin');expect(document.querySelector('#course-robots')).toBeNull();expect(existing.isConnected).toBe(true);
  updateCourseRobots(hidden[0]);updateCourseRobots('');expect(document.querySelector('#course-robots')).toBeNull();
 });
});

it('filters even an old manifest before rendering filters or dispatching search shards',async()=>{
 const postMessage=vi.fn();
 vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>({version:2,courses:[...hidden,...RETIRED_COURSE_IDS,'si-fa-yin'].map(courseId=>({courseId,shards:[{path:courseId}],sessionList:[]}))})})));
 vi.stubGlobal('Worker',class {postMessage=postMessage;terminate(){};});
 let search:any;
 const wrapper=mount(defineComponent({setup(){search=useCrossSearch();return()=>null;}}),{global:{plugins:[createPinia()]}});
 try{
  await flushPromises();expect(search.courses.value.map((c:any)=>c.courseId)).toEqual(['si-fa-yin']);
  search.query.value='菩提心';await flushPromises();await search.runSearch();
  const request=postMessage.mock.calls.find(([m])=>m.targets)?.[0];
  expect(request.targets.map((t:any)=>t.path)).toEqual(['si-fa-yin']);
 }finally{wrapper.unmount();vi.unstubAllGlobals();}
});
