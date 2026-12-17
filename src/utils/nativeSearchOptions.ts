// These selects receive immutable prefix slices. Keep their option DOM outside
// Vue's VNode list so appending and retiring large inventories stay inexpensive.
const previous=new WeakMap<HTMLSelectElement,any[]>();
export function patchSearchOptions(el:HTMLSelectElement,rows:any[],selected:string,kind:'session'|'node'){
 const old=previous.get(el) || [];
 if(rows!==old){
  let start=old.length;
  if(old.length>rows.length || old.some((row,i)=>row!==rows[i])){
   el.replaceChildren(el.firstElementChild!);start=0;
  }
  const fragment=el.ownerDocument.createDocumentFragment();
  for(let i=start;i<rows.length;i++){
   const row=rows[i],option=el.ownerDocument.createElement('option');
   option.value=String(kind==='session'?row.sessionId:row.id);
   option.textContent=String(row.title || (kind==='session'?row.sessionId:row.id));
   fragment.appendChild(option);
  }
  if(fragment.childNodes.length)el.appendChild(fragment);
  previous.set(el,rows);
 }
 if(el.value!==selected)el.value=selected;
}
