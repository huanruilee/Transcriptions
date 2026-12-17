import {it,expect} from 'vitest';
import {patchSearchOptions} from '../../src/utils/nativeSearchOptions';
it('appends prefix slices, preserves option identity and binds selection without interpreting HTML',()=>{
 const el=document.createElement('select');const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='全部';el.appendChild(placeholder);
 const rows=[{sessionId:'01',title:'<img src=x onerror=alert(1)>'},{sessionId:'02',title:'第二講'}];
 patchSearchOptions(el,rows.slice(0,1),'','session');const first=el.children[1];
 patchSearchOptions(el,rows,'02','session');
 expect(el.children[1]).toBe(first);expect(el.value).toBe('02');expect(el.children).toHaveLength(3);
 expect(el.querySelector('img')).toBeNull();expect(first.textContent).toBe(rows[0].title);
 patchSearchOptions(el,[],'','session');expect(el.children).toHaveLength(1);expect(el.value).toBe('');
});
it('replaces unrelated inventories and keeps all node values and their order',()=>{
 const el=document.createElement('select');const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='全部';el.appendChild(placeholder);
 patchSearchOptions(el,[{id:'old',title:'舊'}],'old','node');
 const rows=Array.from({length:557},(_,i)=>({id:String(i)+':n',title:'節點'+i}));
 for(let n=1;n<rows.length;n+=16)patchSearchOptions(el,rows.slice(0,n),'','node');
 patchSearchOptions(el,rows,'556:n','node');
 expect([...el.children].slice(1).map(o=>(o as HTMLOptionElement).value)).toEqual(rows.map(r=>r.id));
 expect(el.value).toBe('556:n');expect(el.textContent).not.toContain('舊');
});
