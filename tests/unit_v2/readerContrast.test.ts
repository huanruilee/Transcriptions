import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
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
