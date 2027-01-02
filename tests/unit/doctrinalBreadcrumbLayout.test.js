import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app=fs.readFileSync('src/App.vue','utf8');
test('long doctrinal paths wrap whole crumbs instead of shrinking CJK into vertical columns',()=>{
 const bar=app.match(/\.sticky-doctrinal-bar\s*\{([^}]+)\}/)?.[1];
 const crumb=app.match(/\.chain-crumb\s*\{([^}]+)\}/)?.[1];
 assert.ok(bar && /flex-wrap:\s*wrap/.test(bar));
 assert.ok(crumb && /flex-shrink:\s*0/.test(crumb));
 assert.match(crumb,/max-width:\s*100%/);
 assert.ok(app.includes('v-for="(node, idx) in visibleTOCChain"'));
 assert.match(app,/const visibleTOCChain = computed/);
});

test('visibleTOCChain skips empty timestamps and marks pre-anchor chain as preview',()=>{
 assert.ok(app.includes("raw === null || raw === undefined || raw === '' ? NaN : Number(raw)"),'空時間戳不得轉成 0');
 assert.ok(app.includes('tocChainIsPreview'),'未命中錨點的祖先鏈要有預覽標記');
 assert.ok(app.includes("data-toc-preview"),'預覽狀態要反映在 DOM');
});
