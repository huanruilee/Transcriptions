/** A reviewed lecture may supply local anchors without rewriting the course tree. */
export interface SessionAnchor {title:string;sessionId:string;timestamp:number;page?:number;children?:SessionAnchor[];[key:string]:unknown}
import {sessionTocProjection as project,projectionChain as chain} from '../utils/sessionTocProjectionCore.js';
export function sessionTocProjection(review:any,sessionId:string):SessionAnchor[]|null {return project(review,sessionId);}
export function projectionChain(nodes:SessionAnchor[],time:number):SessionAnchor[] {return chain(nodes,time);}
