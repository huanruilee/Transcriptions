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
 // 色值一律從 tokens.css 解析，避免測試與實際 token 漂移；半透明底色依實際疊層逐層合成。
 const rgb=(hex:string)=>[0,2,4].map(i=>parseInt(hex.slice(1+i,3+i),16));
 const over=([r,g,b]:number[],alpha:number,bg:string)=>{const t=rgb(bg);return '#'+[r,g,b].map((v,i)=>Math.round(v*alpha+t[i]*(1-alpha)).toString(16).padStart(2,'0')).join('');};
 const themes=['parchment','zen-dark','sepia'];
 for(const theme of themes){
  const block=css.match(new RegExp(`body\\[data-theme='${theme}'\\] \\{([^}]+)`))![1];
  const color=(name:string)=>block.match(new RegExp(`--${name}: (#[a-fA-F0-9]{6})`))![1];
  const boxMatch=block.match(/--box-bg: rgba\((\d+), (\d+), (\d+), ([0-9.]+)\)/)!;
  const box:number[]=[Number(boxMatch[1]),Number(boxMatch[2]),Number(boxMatch[3])];
  const boxAlpha=Number(boxMatch[4]);
  it(`${theme} accent／placeholder 皆 ≥ 4.5:1`,()=>{
   const accent=color('accent-color'),placeholder=color('placeholder-color');
   const sidebar=color('sidebar-bg'),card=color('card-bg'),input=color('input-bg');
   const combos:[string,string,string][]=[
    [accent,over([154,52,18],.12,sidebar),'選中列 .session-id on rgba(154,52,18,.12)/sidebar-bg'],
    [accent,sidebar,'.session-id on sidebar-bg'],
    [accent,over([139,30,30],.08,card),'.paragraph-ts-badge on rgba(139,30,30,.08)/card-bg'],
    [accent,over([154,52,18],.08,card),'.update-tag on rgba(154,52,18,.08)/card-bg'],
    [accent,card,'accent on card-bg'],
    [placeholder,input,'placeholder on input-bg'],
    [placeholder,sidebar,'placeholder on sidebar-bg'],
    [placeholder,card,'placeholder on card-bg'],
   ];
   for(const [fg,bg,label] of combos) expect(ratio(fg,bg),`${theme} ${label}`).toBeGreaterThanOrEqual(4.5);
  });
  it(`${theme} 段落地標卡（toc-anchor）依實際漸層＋--box-bg 疊層對比 ≥ 4.5:1`,()=>{
   const bg=color('bg-color');
   // .toc-anchor-card 底色：linear-gradient(90deg, rgba(139,30,30,.07), rgba(197,155,39,.05)) 疊在 --bg-color
   const gradientEnds=[over([139,30,30],.07,bg),over([197,155,39],.05,bg)];
   for(const base of gradientEnds){
    const stacked=over(box,boxAlpha,base);
    const tocCombos:[string,string,string][]=[
     [color('primary-color'),base,'.toc-anchor-title on 漸層底色'],
     [color('primary-color'),stacked,'.toc-anchor-page on --box-bg/漸層底色'],
     [color('accent-color'),stacked,'.toc-anchor-ts on --box-bg/漸層底色'],
    ];
    for(const [fg,surf,label] of tocCombos) expect(ratio(fg,surf),`${theme} ${label}`).toBeGreaterThanOrEqual(4.5);
   }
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
