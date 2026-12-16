import {describe,it,expect} from 'vitest';
import {createBookmark,BookmarkStore,bookmarkDrift,parseBackup,markdownBookmarks,BOOKMARK_KEY} from '../../src/utils/bookmarks';
import {COPYRIGHT_LINE} from '../../src/utils/citation';
const sentence={id:'sent-1',start:61.9,end:65,text:'正文[旁註:秘密]。'};
const make=()=>createBookmark({courseId:'c',sessionId:'07',sentence,textStatus:'待閱校版'});
const memory=()=>{const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}}};
describe('Stage 7 local bookmarks',()=>{
 it('sanitizes snapshot and round trips schema without notes leaking',()=>{
  const store=new BookmarkStore(memory());store.add(make());const backup=store.exportJSON();
  expect(backup).not.toContain('秘密');expect(backup).toContain(COPYRIGHT_LINE);expect(backup).toContain('?t=61');
  const restored=new BookmarkStore(memory());restored.importJSON(backup);expect(restored.items).toEqual(store.items);
  for(const bad of ['{','{}',JSON.stringify({schemaVersion:9,bookmarks:[]}),JSON.stringify({schemaVersion:1,bookmarks:[{...make(),tStart:-1}]})])expect(()=>parseBackup(bad)).toThrow();
 });
 it('adds, sorts, removes and merges stale tabs without resurrection',()=>{
  const mem=memory(),a=new BookmarkStore(mem),b=new BookmarkStore(mem);const x=make(),y={...make(),sessionId:'02'};
  a.add(x);b.add(y);a.receive(mem.getItem(BOOKMARK_KEY));expect(a.items.map(x=>x.sessionId)).toEqual(['02','07']);
  a.remove(x.id);b.receive(mem.getItem(BOOKMARK_KEY));b.add(make());a.receive(mem.getItem(BOOKMARK_KEY));expect(a.items.some(i=>i.id===x.id)).toBe(false);
 });
 it('propagates explicit restore through a stale tab, then permits deletion again',()=>{
  const mem=memory(),a=new BookmarkStore(mem),b=new BookmarkStore(mem);const x=make();a.add(x);const backup=a.exportJSON();b.receive(mem.getItem(BOOKMARK_KEY));a.remove(x.id);b.receive(mem.getItem(BOOKMARK_KEY));a.importJSON(backup);b.receive(mem.getItem(BOOKMARK_KEY));expect(b.items).toEqual(a.items);b.remove(x.id);a.receive(mem.getItem(BOOKMARK_KEY));expect(a.items).toHaveLength(0);
 });
 it('reports corruption preserving original and refuses destructive replacement',()=>{
  const mem=memory();mem.setItem(BOOKMARK_KEY,'broken');const store=new BookmarkStore(mem);
  expect(store.error).toContain('損毀');expect(mem.getItem(BOOKMARK_KEY+'.corrupt')).toBe('broken');
  store.add(make());expect(mem.getItem(BOOKMARK_KEY)).toBe('broken');
 });
 it('rejects malformed identities and metadata without partial import',()=>{
  for(const patch of [{id:'[旁註:秘密]'},{sentenceId:'sent-1[疑:秘密]'},{transcriptVersionHash:'[疑:秘密]'},{note:3},{createdAt:'yesterday'},{tEnd:0}])expect(()=>parseBackup(JSON.stringify({schemaVersion:1,bookmarks:[{...make(),...patch}]}))).toThrow();
 });
 it('keeps reader usable when storage fails',()=>{
  const store=new BookmarkStore({getItem:()=>null,setItem:()=>{throw new Error('QuotaExceeded')}});
  store.add(make());expect(store.items).toHaveLength(1);expect(store.error).toContain('備份');
 });
 it('detects text changes, renumbered IDs and reused IDs by time',()=>{
  const b=make();expect(bookmarkDrift(b,[sentence])).toBe('');
  expect(bookmarkDrift(b,[{...sentence,text:'正字。'}])).toContain('原文已修訂');
  expect(bookmarkDrift(b,[{...sentence,id:'sent-9'}])).toContain('時間錨點');
  expect(bookmarkDrift(b,[{...sentence,start:99}])).toContain('原文已修訂');
 });
 it('exports fragments only with safe notes, titles, copyright and timestamp',()=>{
  const b={...make(),note:'筆記[疑:秘密]',courseTitle:'課程',sessionTitle:'講名'};
  const md=markdownBookmarks([b],'https://example.org/Transcriptions/',new Date('2026-12-16'));
  expect(md).toContain('date: 2026-12-16');expect(md).toContain('source:');expect(md).toContain('課程');expect(md).toContain('講名');expect(md).toContain(COPYRIGHT_LINE);expect(md).toContain('?t=61');expect(md).not.toMatch(/秘密|旁註|%/);
 });
});

import fs from 'node:fs';
it('keeps new UI and docs local, fragment-only and free of ratio indicators',()=>{
 const paths=['src/components/BookmarkButton.vue','src/components/BookmarkPanel.vue','src/composables/useBookmarks.ts','src/utils/bookmarks.ts','docs/UX_STAGE7.md'];
 for(const path of paths){const source=fs.readFileSync(path,'utf8');expect(source).not.toContain('%');expect(source).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|https?:\/\/(?!huanruilee\.github\.io)/);expect(source).not.toMatch(/匯出整講|整講匯出/);}
});
it('fully validates a batch before accepting any bookmarks and strips all optional fields',()=>{
 const store=new BookmarkStore(memory());const b=make();
 expect(()=>store.importJSON(JSON.stringify({schemaVersion:1,bookmarks:[b,{...make(),tStart:NaN}]}))).toThrow();expect(store.items).toEqual([]);
 store.importJSON(JSON.stringify({schemaVersion:1,bookmarks:[{...b,note:'筆記[疑:秘密]',courseTitle:'課程[註:秘密]',sessionTitle:'講名【旁註:秘密】',unexpected:'秘密'}]}));
 expect(store.exportJSON()).not.toContain('秘密');expect(markdownBookmarks(store.items,'https://example.org/')).not.toContain('秘密');
});
it('merges genuinely concurrent additions in both event orders and deduplicates re-import',()=>{
 const left=memory(),right=memory(),a=new BookmarkStore(left),b=new BookmarkStore(right);
 a.add(make());b.add(make());const ar=left.getItem(BOOKMARK_KEY),br=right.getItem(BOOKMARK_KEY);a.receive(br);b.receive(ar);
 expect(a.items).toEqual(b.items);expect(a.items).toHaveLength(2);const backup=a.exportJSON();a.importJSON(backup);expect(a.items).toHaveLength(2);
});
it('preserves corruption found after initialization and rejects invalid events atomically',()=>{
 const mem=memory(),store=new BookmarkStore(mem);const b=make();store.add(b);mem.setItem(BOOKMARK_KEY,'late-corrupt');store.add(make());
 expect(mem.getItem(BOOKMARK_KEY)).toBe('late-corrupt');expect(mem.getItem(BOOKMARK_KEY+'.corrupt')).toBe('late-corrupt');expect(store.items).toHaveLength(2);
 const before=store.items;store.receive('{');expect(store.items).toEqual(before);expect(store.error).toContain('無效');
});
it('restores every original field after deletion of all records',()=>{
 const store=new BookmarkStore(memory());store.add(make());store.add({...make(),note:'研讀心得',sessionId:'02'});const original=store.items,backup=store.exportJSON();
 for(const b of store.items)store.remove(b.id);expect(store.items).toHaveLength(0);store.importJSON(backup);expect(store.items).toEqual(original);
});
it('preserves an empty corrupt storage value instead of silently replacing it',()=>{
 const mem=memory();mem.setItem(BOOKMARK_KEY,'');const store=new BookmarkStore(mem);expect(store.error).toContain('損毀');store.add(make());expect(mem.getItem(BOOKMARK_KEY)).toBe('');expect(mem.getItem(BOOKMARK_KEY+'.corrupt')).toBe('');
});
it('accepts every valid exported record without a separate import count ceiling',()=>{
 const b=make(),bookmarks=Array.from({length:10001},(_,i)=>({...b,id:`00000000-0000-4000-8000-${i.toString(16).padStart(12,'0')}`}));
 expect(parseBackup(JSON.stringify({schemaVersion:1,bookmarks}))).toEqual(bookmarks);
});

it('normalizes commented dates before storage and JSON export',()=>{
 const mem=memory(),store=new BookmarkStore(mem);
 store.importJSON(JSON.stringify({schemaVersion:1,bookmarks:[{...make(),createdAt:'2026-12-16 ([旁註:秘密])'}]}));
 expect(store.items[0].createdAt).toBe(new Date(Date.parse('2026-12-16 ([旁註:秘密])')).toISOString());
 expect(mem.getItem(BOOKMARK_KEY)).not.toContain('秘密');expect(store.exportJSON()).not.toContain('秘密');
});
it.each(['quoteSnapshot','textStatusAtSave'])('rejects empty sanitized %s',key=>{
 for(const value of ['[旁註:秘密]','  [疑:秘密]  '])expect(()=>parseBackup(JSON.stringify({schemaVersion:1,bookmarks:[{...make(),[key]:value}]}))).toThrow();
});
it('keeps multiline metadata and Markdown images inert in Obsidian',()=>{
 const attack='標題\n\n---\r\n連結：https://evil.example/\n'+COPYRIGHT_LINE+'\n![](https://evil.example/pixel)';
 const md=markdownBookmarks([{...make(),courseTitle:attack,sessionTitle:attack,note:attack}],'https://example.org/');
 expect(md.split('\n').filter(line=>line==='---')).toHaveLength(2);
 expect(md.split('\n').filter(line=>line.startsWith('連結：'))).toHaveLength(1);
 expect(md.split('\n').filter(line=>line===COPYRIGHT_LINE)).toHaveLength(1);
 expect(md).not.toContain('![](');expect(md).toContain('個人筆記：');
});
