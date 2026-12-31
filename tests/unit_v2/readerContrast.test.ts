import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
import { calculateContrastRatio } from '../../src/styles/themeTokens';
const css=fs.readFileSync('src/styles/tokens.css','utf8');
function luminance(hex:string){const rgb=hex.match(/[a-f0-9]{2}/gi)!.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;}
function ratio(a:string,b:string){const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (values[0]+.05)/(values[1]+.05);}
describe('secondary reader text contrast',()=>{
 for(const theme of ['parchment','zen-dark','sepia'])it(`${theme} has at least 4.5:1 on reader surfaces`,()=>{
  const block=css.match(new RegExp(`body\\[data-theme='${theme}'\\] \\{([^}]+)`))![1];
  const color=(name:string)=>block.match(new RegExp(`--${name}: (#[a-fA-F0-9]{6})`))![1];
  for(const surface of ['bg-color','sidebar-bg','card-bg','surface-bg','input-bg'])expect(ratio(color('text-muted'),color(surface)),surface).toBeGreaterThanOrEqual(4.5);
 });
});

describe('純閱讀模式（P0-3）三主題對比（重用 themeTokens.calculateContrastRatio）',()=>{
 const combos:[string,string,string][]=[
  ['text-main','bg-color','正文 text-main on bg-color'],
  ['text-main','sidebar-bg','純閱讀工具列 text-main on sidebar-bg'],
  ['text-muted','sidebar-bg','純閱讀字級比例 text-muted on sidebar-bg（工具列底色）'],
  ['text-main','card-bg','工具列按鈕 text-main on card-bg'],
 ];
 for(const theme of ['parchment','zen-dark','sepia']){
  it(`${theme} 純閱讀模式所有文字／背景組合 ≥ 4.5:1`,()=>{
  const block=css.match(new RegExp(`body\\[data-theme='${theme}'\\] \\{([^}]+)`))![1];
   const color=(name:string)=>block.match(new RegExp(`--${name}: (#[a-fA-F0-9]{6})`))![1];
   for(const [fg,bg,label] of combos){
    const measured=calculateContrastRatio(color(fg),color(bg));
    expect(measured,`${theme} ${label}`).toBeGreaterThanOrEqual(4.5);
   }
  });
 }
});
