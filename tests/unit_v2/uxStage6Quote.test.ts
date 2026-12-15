import {describe,it,expect} from 'vitest';
import {sanitizeQuoteText,formatSafeQuote,buildSearchContext,buildBookmarkExcerpt,COPYRIGHT_LINE} from '../../src/utils/citation';
import {formatTranscriptText} from '../../src/composables/useExportTranscript';
import {formatMarkdownNotes} from '../../src/composables/useExportNotes';
const dirty='甲[疑:樂受][存疑：一][待定:二][旁註:三][註:四]乙<span data-note="[疑:五]">原字</span>丙 data-note="[註:六]"';
const absent=(s:string)=>expect(s).not.toMatch(/疑|存疑|待定|旁註|data-note|<span/);
describe('Stage 6 safe quote shared boundary',()=>{
 it('keeps clean body byte for byte and never substitutes original words',()=>{
  const clean='  樂壽\n原字  保留。';expect(sanitizeQuoteText(clean)).toBe(clean);
  expect(sanitizeQuoteText(dirty)).toContain('甲乙原字丙');absent(sanitizeQuoteText(dirty));
 });
 it('removes alternate brackets, nested notes, unclosed notes and note HTML without leaking children',()=>{
  for(const value of ['甲［疑：秘］乙','甲【旁註:秘】乙','甲[疑:秘[註:內]密]乙','甲[疑:秘','甲<span class="transition-note" data-note="秘">原字</span>乙'])absent(sanitizeQuoteText(value));
 });
 it('formats citations with correct timestamp URL, honest status and copyright',()=>{
  for(const tier of ['初稿','待閱校版','定稿','已發布'] as const){
   const q=formatSafeQuote({course:'課程',session:'07',time:61.9,text:dirty,url:'/?course=c&t=5#session-07',trustTier:tier});
   absent(q);expect(q).toContain(COPYRIGHT_LINE);expect(q).toContain('?t=61&course=c#session-07');
   expect(q.includes('文字未定稿')).toBe(['初稿','待閱校版'].includes(tier));
  }
  expect(formatSafeQuote({course:'課程',session:'07',time:2,text:'正文'})).toContain('?t=2');
 });
 it('bookmark and raw-offset search contexts remove entire notes before slicing',()=>{
  absent(buildBookmarkExcerpt(dirty));
  for(let i=0;i<dirty.length;i++)absent(buildSearchContext(dirty,i,i+1,2));
  expect(buildSearchContext('前文命中後文',2,4,1)).toBe('文命中後');
 });
 it('both existing exports sanitize body, headings, notes and metadata with copyright and timestamp links',()=>{
  const meta={courseTitle:'課程',sessionId:'07',sessionTitle:dirty,url:'/?course=c#session-07'};
  const txt=formatTranscriptText(meta,[{heading:dirty,sentences:[{start:61,text:dirty}]}],{mainPoints:[dirty],discussionTopics:[],referenceViews:[]});
  const md=formatMarkdownNotes(meta,{a:{original:dirty,corrected:dirty,note:dirty,timestamp:61}},{a:dirty});
  for(const output of [txt,md]){absent(output);expect(output).toContain(COPYRIGHT_LINE);expect(output).toContain('?t=');}
 });
});

import {mount} from '@vue/test-utils';
import TransitionNote from '../../src/components/TransitionNote.vue';
it('inline legacy notes are review-only pseudo content and never native selectable text',()=>{
 for(const tier of ['初稿','已發布','定稿','unknown']){
  const w=mount(TransitionNote,{props:{text:'原字[疑:秘]後文',candidates:[],tier,hidden:false}});
  expect(w.text()).toBe('原字後文');expect(w.find('[data-note]').exists()).toBe(false);
 }
 const review=mount(TransitionNote,{props:{text:'原字[疑:秘]後文',candidates:[],tier:'待閱校版',hidden:false}});
 expect(review.text()).toBe('原字後文');expect(review.find('[data-note]').attributes('data-note')).toBe('[疑:秘]');
});

it('HTML data-note remnants are sanitized before review display splitting',()=>{
 const w=mount(TransitionNote,{props:{text:'甲<span data-note="[疑:秘]">原字</span>乙',candidates:[],tier:'待閱校版',hidden:false}});
 expect(w.text()).toBe('甲原字乙');
});
it('preserves established review flags and editorial disclosures as structured body',()=>{
 const body='正文【存疑】【編者註：原音仍待覆核。】';
 expect(sanitizeQuoteText(body)).toBe(body);
});

it('removes notes after HTML projection and maps raw UTF-16 search offsets',()=>{
 for(const note of ['[<span>疑:秘</span>]','[ 疑:秘]','[疑 :秘]','[疑:秘]','［ 待定 ：秘］','【旁註 :秘】']){
  const raw=`前😀甲${note}<span data-note="a>b">命中</span>乙後`;
  expect(sanitizeQuoteText(raw)).toBe('前😀甲命中乙後');
  const start=raw.indexOf('命中');
  expect(buildSearchContext(raw,start,start+2,0)).toBe('命中');
  expect(buildSearchContext(raw,start,start+2,1)).toBe('甲命中乙');
  const inside=raw.indexOf('秘');
  expect(buildSearchContext(raw,inside,inside+1,1)).toBe('甲命');
 }
});
it('preserves literal angle brackets and removes tags with quoted greater-than attributes',()=>{
 const body='  a < b > c；x < y；z > w\n😀【存疑】【待定】【編者註：來源揭露】';
 expect(sanitizeQuoteText(body)).toBe(body);
 expect(sanitizeQuoteText(`甲<span data-note="a>b">乙</span>丙`)).toBe('甲乙丙');
 expect(sanitizeQuoteText("甲<span title='a>b'>乙</span>丙")).toBe('甲乙丙');
});
