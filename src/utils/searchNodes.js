import {sessionTocProjection} from './sessionTocProjectionCore.js';
import {sanitizeQuoteText} from './quoteSanitizer.js';
// Existing timed nodes only. Source paths disambiguate repeated or missing IDs.
export function searchNodes(toc,sessionId) {
  const found=[];
  function walk(nodes,path='') {
    for(const [i,node] of (nodes || []).entries()) {
      const sourcePath=`${path}/${i}`;
      const start=node.timestamp ?? node.start_time;
      if(node.sessionId===sessionId && Number.isFinite(start) && typeof node.title==='string') {
        found.push({id:`${sessionId}:${sourcePath}:${node.id || ''}`,sourceId:node.id || null,sourcePath,title:sanitizeQuoteText(node.title),start,end:Number.isFinite(node.end_time)?node.end_time:null,depth:sourcePath.split('/').length});
      }
      walk(node.children,sourcePath);
    }
  }
  walk(toc.nodes || toc.sections || []);
  // Infer sibling boundaries for timestamp-only trees; parents include descendants.
  for(const node of found)if(node.end===null)node.end=found.filter(n=>n.depth<=node.depth && n.start>node.start).reduce((end,n)=>Math.min(end,n.start),Infinity);
  return found;
}
export function nodesAtTime(nodes,time) {return nodes.filter(n=>time>=n.start && time<n.end);}

export function sessionSearchNodes(toc,document,sessionId) {
  const projection=sessionTocProjection(document.qualityReview,sessionId);
  return searchNodes(projection?{nodes:projection}:toc,sessionId);
}
