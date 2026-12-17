#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const REGISTERED = new Set(['courses/20261129-朝聖正行開示']);
const LOCKED = new Set(JSON.parse(fs.readFileSync(new URL('../config/locked-sessions.json',import.meta.url))).locked.map(x=>x.relativePath));
export function parseNameStatus(input){
 const fields=input.split('\0');if(fields.at(-1)==='')fields.pop();const result=[];
 while(fields.length){const status=fields.shift(),oldPath=/^[RC]/.test(status)?fields.shift():undefined,p=fields.shift();if(!p)return [{status:'INVALID',path:''}];result.push({status,path:p,...(oldPath===undefined?{}:{oldPath})});}
 return result;
}
export function classifyChanges(files,{event='pull_request'}={}){
 const sessions=new Set(),courses=new Set(),derived=new Set(),reasons=new Set();
 if(event!=='pull_request')return {tier:'full',reason:'non-pr-event',sessions:[]};
 if(!Array.isArray(files)||!files.length)return {tier:'full',reason:'empty-or-invalid-input',sessions:[]};
 for(const f of files){
 if(!f||!['M','A'].includes(f.status)||f.oldPath!==undefined){reasons.add('unsupported-status');continue;}
 const p=f.path;
 if(typeof p!=='string'||p.includes('\\')||p.split('/').some(x=>!x||x==='.'||x==='..')){reasons.add('non-whitelisted-path');continue;}
 const match=p.match(/^(courses\/[^/]+)\/sessions\/session_(\d+[A-Z]?)\.json$/u);
 const disclosure=p.match(/^(courses\/[^/]+)\/(?:course\.json|PENDING_REVIEW\.md|correction-dates\.html)$/u);
 if(match){if(f.status!=='M')reasons.add('unsupported-status');if(!REGISTERED.has(match[1])||LOCKED.has(p))reasons.add('unregistered-or-locked-course');sessions.add(`${match[1]}/session_${match[2]}`);courses.add(match[1]);}
 else if(disclosure){if(!REGISTERED.has(disclosure[1]))reasons.add('non-whitelisted-path');derived.add(disclosure[1]);}else reasons.add('non-whitelisted-path');
 }
 if(sessions.size>1)reasons.add('multiple-sessions');
 if([...derived].some(c=>!courses.has(c)))reasons.add('non-whitelisted-path');
 return {tier:reasons.size||sessions.size!==1?'full':'light',reason:[...reasons].sort()[0]??(sessions.size===1?'single-session-text':'empty-or-invalid-input'),sessions:[...sessions].sort()};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 let result;try{const args=process.argv.slice(2);if(args.length!==1&&!(args.length===2&&args[0]==='--name-status'))throw Error('usage');const input=fs.readFileSync(args.at(-1),'utf8');result=classifyChanges(args[0]==='--name-status'?parseNameStatus(input):JSON.parse(input),{event:process.env.GITHUB_EVENT_NAME||'unknown'});}catch{result={tier:'full',reason:'unreadable-or-invalid-input',sessions:[]};}
 console.log(JSON.stringify(result));
}
