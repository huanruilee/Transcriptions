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

it.each(['missing','wrong-session','empty'])('cleans unavailable bookmark handoff: %s',async scenario=>{
 vi.resetModules();localStorage.clear();
 const {BookmarkStore,createBookmark}=await import('../../src/utils/bookmarks');
 const b=createBookmark({courseId:'c',sessionId:'02',sentence:{id:'sent-1',text:'正文',start:61,end:64},textStatus:'待閱校版'});
 if(scenario!=='missing')new BookmarkStore(localStorage).add(b);
 window.history.replaceState({},'',`/?course=c&t=61&bookmarkId=${b.id}#session-${scenario==='empty'?'02':'01'}`);
 const {default:Panel}=await import('../../src/components/BookmarkPanel.vue');
 const panel=mount(Panel,{props:{courseId:'c',sessionId:scenario==='empty'?'02':'01',sentences:[],loading:true}});
 expect(window.location.search).toContain('bookmarkId');
 await panel.setProps({loading:false,sentences:scenario==='empty'?[]:[{id:'sent-1',text:'正文'}]});
 expect(window.location.search).not.toContain('bookmarkId');expect(window.location.search).toContain('t=61');
 expect(panel.text()).toContain('找不到對應書籤，改依連結時間開啟。');expect(panel.emitted('seek')).toBeUndefined();
 panel.unmount();localStorage.clear();window.history.replaceState({},'','/');
});
it('reflects existing snapshots and removal while permitting duplicate saves',async()=>{
 vi.resetModules();localStorage.clear();
 const {BookmarkStore,createBookmark}=await import('../../src/utils/bookmarks');
 const props={courseId:'c',sessionId:'01',courseTitle:'課程',sentence:{id:'sent-1',text:'正文',start:1,end:2},textStatus:'待閱校版'};
 new BookmarkStore(localStorage).add(createBookmark(props));
 const {default:Button}=await import('../../src/components/BookmarkButton.vue');const {default:Panel}=await import('../../src/components/BookmarkPanel.vue');
 const button=mount(Button,{props}),panel=mount(Panel,{props:{courseId:'c',sessionId:'01',sentences:[props.sentence]}});
 expect(button.get('button').attributes('aria-pressed')).toBe('true');await button.get('button').trigger('click');await panel.get('button').trigger('click');expect(panel.findAll('li')).toHaveLength(2);
 for(const remove of panel.findAll('button[aria-label^="刪除"]'))await remove.trigger('click');
 expect(button.get('button').attributes('aria-pressed')).toBe('false');
 expect(panel.findAll('button').every(b=>b.attributes('type')==='button')).toBe(true);
 button.unmount();panel.unmount();localStorage.clear();
});

it('waits for the URL target identity before resolving a handoff',async()=>{
 vi.resetModules();localStorage.clear();
 window.history.replaceState({},'','/?course=c&t=61&bookmarkId=missing#session-02');
 const {default:Panel}=await import('../../src/components/BookmarkPanel.vue');
 const panel=mount(Panel,{props:{courseId:'c',sessionId:'01',sentences:[],loading:false}});
 expect(window.location.search).toContain('bookmarkId');
 await panel.setProps({sessionId:'02',loading:true});expect(window.location.search).toContain('bookmarkId');
 await panel.setProps({loading:false});expect(window.location.search).not.toContain('bookmarkId');
 expect(panel.text()).toContain('找不到對應書籤');panel.unmount();window.history.replaceState({},'','/');
});
