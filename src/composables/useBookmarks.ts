import {ref,computed,onMounted,onUnmounted} from 'vue';
import {BookmarkStore,BOOKMARK_KEY,type Bookmark} from '../utils/bookmarks';
let shared:BookmarkStore|undefined;
let subscribers=0;
const receive=(event:StorageEvent)=>{if(event.key===BOOKMARK_KEY||event.key===null){getStore().receive(event.newValue);revision.value++;}};
const revision=ref(0);
function getStore(){if(!shared){let storage:Storage;try{storage=window.localStorage;}catch{storage={getItem:()=>{throw new Error('storage unavailable');},setItem:()=>{throw new Error('storage unavailable');}} as unknown as Storage;}shared=new BookmarkStore(storage);}return shared;}
export function useBookmarks(){
 const store=getStore();
 const items=computed(()=>{void revision.value;return store.items;});
 const error=computed(()=>{void revision.value;return store.error;});
 const refresh=()=>revision.value++;
 onMounted(()=>{if(subscribers++===0)window.addEventListener('storage',receive);});
 onUnmounted(()=>{if(--subscribers===0)window.removeEventListener('storage',receive);});
 return {items,error,add:(b:Bookmark)=>{store.add(b);refresh();},remove:(id:string)=>{store.remove(id);refresh();},exportJSON:()=>store.exportJSON(window.location.href),importJSON:(raw:string)=>{store.importJSON(raw);refresh();}};
}
