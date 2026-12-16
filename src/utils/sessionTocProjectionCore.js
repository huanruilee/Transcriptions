// Shared reader/build-time projection validation; source digest remains authoritative.
export function sessionTocProjection(review,sessionId) {
 const p=review?.tocProjection;
 if(!p||p.sessionId!==sessionId||!review.sourceDigest||p.sourceDigest!==review.sourceDigest||!Array.isArray(p.nodes)||!p.nodes.length)return null;
 const valid=(nodes)=>nodes.every(n=>n&&typeof n.title==='string'&&n.title.trim()&&n.sessionId===sessionId&&Number.isFinite(n.timestamp)&&n.timestamp>=0&&(!n.children||(Array.isArray(n.children)&&valid(n.children))));
 return valid(p.nodes)?p.nodes:null;
}
export function projectionChain(nodes,time){
 const eligible=nodes.filter(n=>n.timestamp<=time).sort((a,b)=>a.timestamp-b.timestamp);
 const node=eligible.at(-1);
 return node?[node,...projectionChain(node.children||[],time)]:[];
}
