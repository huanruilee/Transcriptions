import {describe,it,expect} from 'vitest';
import {firstTocAnchorTime,isTocChainPreview} from '../../src/utils/tocAnchors';

describe('firstTocAnchorTime',()=>{
 it('略過 null／undefined／空字串／負數／非數字，不把它們當成 0',()=>{
  const tree=[{timestamp:null,children:[{timestamp:'',children:[{start_time:undefined},{timestamp:-5},{timestamp:'abc'}]}]},{timestamp:'12.5'},{start_time:0}];
  expect(firstTocAnchorTime(tree as any,'s1')).toBe(0);
  expect(firstTocAnchorTime([{timestamp:null},{timestamp:''},{timestamp:'30'}] as any,'s1')).toBe(30);
  expect(firstTocAnchorTime([{timestamp:null},{timestamp:''}] as any,'s1')).toBeNull();
 });
 it('只採本講或無 sessionId 的錨點',()=>{
  const tree=[{timestamp:5,sessionId:'other'},{timestamp:20,sessionId:'s1'},{timestamp:40}];
  expect(firstTocAnchorTime(tree as any,'s1')).toBe(20);
 });
});

describe('isTocChainPreview',()=>{
 it('未命中錨點但有預顯祖先鏈 → 預覽；命中後即非預覽；都沒有則非預覽',()=>{
  expect(isTocChainPreview(0,2)).toBe(true);
  expect(isTocChainPreview(2,2)).toBe(false);
  expect(isTocChainPreview(0,0)).toBe(false);
 });
});
