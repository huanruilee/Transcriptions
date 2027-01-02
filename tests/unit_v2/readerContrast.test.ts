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

describe('accent／placeholder token 對比（半透明底色需 alpha 合成後重算）',()=>{
 const themes:{theme:string;bg:string;sidebar:string;card:string;input:string}[]=[
  {theme:'parchment',bg:'#FAF8F5',sidebar:'#F2ECE1',card:'#FFFFFF',input:'#FFFFFF'},
  {theme:'zen-dark',bg:'#191817',sidebar:'#121110',card:'#22201E',input:'#1B1A19'},
  {theme:'sepia',bg:'#F3EBD9',sidebar:'#E7DCB8',card:'#FAF5E8',input:'#FCF9F2'},
 ];
 const rgb=(hex:string)=>[0,2,4].map(i=>parseInt(hex.slice(1+i,3+i),16));
 const over=(fg:string,alpha:number,bg:string)=>{const f=rgb(fg),b=rgb(bg);return '#'+f.map((v,i)=>Math.round(v*alpha+b[i]*(1-alpha)).toString(16).padStart(2,'0')).join('');};
 for(const t of themes){
  it(`${t.theme} accent／placeholder 皆 ≥ 4.5:1`,()=>{
   const block=css.match(new RegExp(`body\\[data-theme='${t.theme}'\\] \\{([^}]+)`))![1];
   const color=(name:string)=>block.match(new RegExp(`--${name}: (#[a-fA-F0-9]{6})`))![1];
   const accent=color('accent-color'),placeholder=color('placeholder-color');
   const combos:[string,string,string][]=[
    [accent,over('#9A3412',.12,t.sidebar),'選中列 .session-id on rgba(154,52,18,.12)/sidebar'],
    [accent,t.sidebar,'.session-id on sidebar-bg'],
    [accent,over('#8B1E1E',.08,t.card),'.paragraph-ts-badge on rgba(139,30,30,.08)/card'],
    [accent,over('#9A3412',.08,t.card),'.update-tag on rgba(154,52,18,.08)/card'],
    [accent,t.card,'accent on card-bg'],
    [placeholder,t.input,'placeholder on input-bg'],
    [placeholder,t.sidebar,'placeholder on sidebar-bg'],
    [placeholder,t.card,'placeholder on card-bg'],
   ];
   for(const [fg,bg,label] of combos) expect(ratio(fg,bg),`${t.theme} ${label}`).toBeGreaterThanOrEqual(4.5);
  });
  it(`${t.theme} 段落地標卡（toc-anchor）token 對比 ≥ 4.5:1`,()=>{
   const block=css.match(new RegExp(`body\\[data-theme='${t.theme}'\\] \\{([^}]+)`))![1];
   const color=(name:string)=>block.match(new RegExp(`--${name}: (#[a-fA-F0-9]{6})`))![1];
   const boxAlpha:Record<string,number>={parchment:.03,'zen-dark':.05,sepia:.04}[t.theme]!;
   const boxOver=(base:string)=>t.theme==='zen-dark'?over('#FFFFFF',boxAlpha,base):over('#000000',boxAlpha,base);
   const tocCombos:[string,string,string][]=[
    [color('primary-color'),boxOver(t.bg),'.toc-anchor-title on --box-bg/bg-color'],
    [color('primary-color'),boxOver(t.card),'.toc-anchor-page on --box-bg/card-bg'],
    [color('accent-color'),boxOver(t.card),'.toc-anchor-ts on --box-bg/card-bg'],
   ];
   for(const [fg,bg,label] of tocCombos) expect(ratio(fg,bg),`${t.theme} ${label}`).toBeGreaterThanOrEqual(4.5);
  });
 }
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
