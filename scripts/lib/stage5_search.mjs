// Engine-independent search projection. Never changes session/rawText inputs.
export const variants = Object.freeze({ '裏':'裡', '麼':'么', '裡':'裡' });
export function normalize(text) {
  return [...text.normalize('NFKC').toLowerCase()].map(c=>variants[c]??c).join('').replace(/[\p{P}\p{Z}\p{S}\s]/gu,'');
}
export function paragraphRecords(course, session) {
  return (session.paragraphs??[]).flatMap((p,i)=>{
    const originalText=(p.sentences??[]).map(s=>s.text??'').join('');
    const text=normalize(originalText);
    if (!text) return [];
    if (!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.start<0||p.end<p.start) throw new Error(`Invalid timeline: ${course}/${session.sessionId}/${p.id}`);
    const segId=p.id??`paragraph-${i}`;
    const id=JSON.stringify([course,String(session.sessionId),segId]);
    // Query identity avoids collisions between paragraphs sharing seek time.
    const params=new URLSearchParams({t:String(Math.floor(p.start)),course,session:String(session.sessionId),segment:segId});
    return [{id,course,sessionId:String(session.sessionId),segId,sentenceIds:(p.sentences??[]).map(s=>s.id),startSec:Math.floor(p.start),endSec:p.end,title:session.title??'',heading:p.heading??'',text,originalText,url:`/Transcriptions/?${params}#session-${encodeURIComponent(String(session.sessionId).replace(/^session_/,''))}`}];
  });
}
export function score(expected,returned) {
  const gt=new Set(expected), got=new Set(returned);
  const truePositive=[...got].filter(id=>gt.has(id)).length;
  return {expected:gt.size,returned:got.size,truePositive,falsePositive:got.size-truePositive,recall:gt.size?truePositive/gt.size:null};
}
export function buildGrams(rows) {
  const index=new Map();
  rows.forEach((r,i)=>{
    const chars=[...r.text];
    const grams=new Set(chars.length===1?chars:chars.slice(0,-1).map((c,j)=>c+chars[j+1]));
    for(const g of grams) { if(!index.has(g)) index.set(g,[]); index.get(g).push(i); }
  });
  return index;
}
export function queryGrams(rows,index,term) {
  const q=normalize(term), chars=[...q];
  if(!q) return [];
  if(chars.length===1) return rows.flatMap((r,i)=>r.text.includes(q)?[i]:[]);
  const lists=[...new Set(chars.slice(0,-1).map((c,j)=>c+chars[j+1]))].map(g=>index.get(g)??[]).sort((a,b)=>a.length-b.length);
  const rest=lists.slice(1).map(l=>new Set(l));
  return lists[0].filter(i=>rest.every(s=>s.has(i))&&rows[i].text.includes(q));
}
