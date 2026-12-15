import {it,expect} from 'vitest';
import {mount} from '@vue/test-utils';
import {readFileSync} from 'node:fs';
import {TRUST_TIERS,TRUST_METADATA,resolveTrustTier} from '../../src/utils/trustStatus';
import TrustStatusLabel from '../../src/components/TrustStatusLabel.vue';
it('four discrete tiers have ordered labels, distinct shapes and theme tokens',()=>{
 const icons=new Set<string>();
 Object.values(TRUST_TIERS).forEach((tier,index)=>{
  const meta=TRUST_METADATA[tier];expect(meta.order).toBe(index);expect(meta.label).toBe(tier);icons.add(meta.icon);
  const badge=mount(TrustStatusLabel,{props:{tier}});expect(badge.text()).toContain(meta.icon);expect(badge.text()).toContain(tier);
  expect(badge.attributes('style')).toContain('var(--');expect(badge.html()).not.toMatch(/%|<progress|role="progressbar"/);
 });expect(icons.size).toBe(4);
});
it('unknown and absent status fail closed; list uses the identical adapter',()=>{
 expect(resolveTrustTier('unknown')).toBe('初稿');expect(resolveTrustTier()).toBe('初稿');
 expect(resolveTrustTier({transcriptStatus:'unknown',status:'published'})).toBe('初稿');
 const source=readFileSync('src/App.vue','utf8');const list=source.slice(source.indexOf('<ul class="session-list">'),source.indexOf('</ul>',source.indexOf('<ul class="session-list">')));
 expect(list).toContain('resolveTrustTier(s)');expect(list).not.toMatch(/%|<progress|role="progressbar"/);
});
