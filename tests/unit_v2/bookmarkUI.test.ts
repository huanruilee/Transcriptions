import {it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';

it('shows storage errors without affecting sentence text and responds to native storage events',async()=>{
 vi.resetModules();localStorage.clear();
 const {default:Button}=await import('../../src/components/BookmarkButton.vue');
 const {default:Panel}=await import('../../src/components/BookmarkPanel.vue');
 const {BOOKMARK_KEY,BookmarkStore,createBookmark}=await import('../../src/utils/bookmarks');
 const sentence={id:'sent-1',start:1,end:2,text:'原文[旁註:秘密]'};
 const panel=mount(Panel,{props:{courseId:'c',sessionId:'01',sentences:[sentence]}});
 const button=mount(Button,{props:{sentence,courseId:'c',sessionId:'01',courseTitle:'課程',textStatus:'待閱校版'}});
 await button.get('button').trigger('click');await panel.get('button').trigger('click');expect(panel.findAll('li')).toHaveLength(1);expect(panel.text()).not.toContain('秘密');
 const other=new BookmarkStore(localStorage);other.add(createBookmark({courseId:'c',sessionId:'01',sentence:{...sentence,id:'sent-2'},textStatus:'待閱校版'}));
 window.dispatchEvent(new StorageEvent('storage',{key:BOOKMARK_KEY,newValue:localStorage.getItem(BOOKMARK_KEY)}));await flushPromises();expect(panel.findAll('li')).toHaveLength(2);
 const spy=vi.spyOn(localStorage,'setItem').mockImplementation(()=>{throw new Error('QuotaExceeded');});
 await button.get('button').trigger('click');expect(button.text()).toContain('請立即匯出備份');expect(panel.text()).toContain('請立即匯出備份');
 spy.mockRestore();button.unmount();panel.unmount();localStorage.clear();
});
it('opens a cross-session bookmark after loading, warns on missing sentence and seeks the original time',async()=>{
 vi.resetModules();localStorage.clear();
 const {BOOKMARK_KEY,BookmarkStore,createBookmark}=await import('../../src/utils/bookmarks');
 const store=new BookmarkStore(localStorage),b=createBookmark({courseId:'c',sessionId:'02',sentence:{id:'sent-old',text:'原文',start:61,end:64},textStatus:'待閱校版'});store.add(b);
 window.history.replaceState({},'',`/?course=c&t=61&bookmarkId=${b.id}#session-02`);
 const {default:Panel}=await import('../../src/components/BookmarkPanel.vue');
 const panel=mount(Panel,{props:{courseId:'c',sessionId:'02',sentences:[],loading:true}});
 expect(panel.emitted('seek')).toBeUndefined();
 await panel.setProps({loading:false,sentences:[{id:'sent-new',text:'修訂文',start:61,end:64}]});
 expect(panel.emitted('seek')).toEqual([[61]]);expect(panel.text()).toContain('時間錨點');expect(panel.findAll('li')).toHaveLength(1);
 expect(window.location.search).not.toContain('bookmarkId');expect(localStorage.getItem(BOOKMARK_KEY)).not.toBeNull();
 panel.unmount();localStorage.clear();window.history.replaceState({},'','/');
});
it('restores valid backup content regardless of file padding size',async()=>{
 vi.resetModules();localStorage.clear();
 const {createBookmark}=await import('../../src/utils/bookmarks');
 const b=createBookmark({courseId:'c',sessionId:'01',sentence:{id:'sent-1',text:'正文',start:1,end:2},textStatus:'待閱校版'});
 const {default:Panel}=await import('../../src/components/BookmarkPanel.vue');
 const panel=mount(Panel,{props:{courseId:'c',sessionId:'01',sentences:[]}});await panel.get('button').trigger('click');
 const input=panel.get('input[type=file]');const file=new File([' '.repeat(5_000_001)+JSON.stringify({schemaVersion:1,bookmarks:[b]})],'backup.json');
 Object.defineProperty(input.element,'files',{value:[file]});await input.trigger('change');await flushPromises();
 expect(panel.findAll('li')).toHaveLength(1);expect(panel.text()).toContain('書籤已還原');panel.unmount();localStorage.clear();
});
