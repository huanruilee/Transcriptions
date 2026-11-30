import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = new URL('../../courses/20261129-朝聖正行開示/', import.meta.url);
const session = JSON.parse(readFileSync(new URL('sessions/session_01.json', base), 'utf8'));
const course = JSON.parse(readFileSync(new URL('course.json', base), 'utf8'));
const marking = session._meta.speakerMarking;
const gaps = marking.untranscribedGaps;
function time(value) {
  const tenths = Math.round(value * 10);
  const seconds = ((tenths % 600) / 10).toFixed(1).replace(/\.0$/, '');
  return `${Math.floor(tenths / 600)}:${seconds.padStart(seconds.includes('.') ? 4 : 2, '0')}`;
}

for (const [name, data] of [['session', session], ['course', course]]) {
  test(`chaosheng candidate ${name} notice exposes every missing interval without repository navigation`, () => {
    assert.equal(gaps.length, marking.untranscribedGapCount);
    assert.ok(gaps.length > 0);
    const notice = data.qualityReview.readerNotice;
    for (const gap of gaps) {
      const interval = `${time(gap.start)}–${time(gap.end)}`;
      assert.ok(notice.includes(interval), `reader-visible interval missing: ${interval}`);
    }
    assert.doesNotMatch(notice, /位置見原閱讀提示/);
    assert.match(notice, /未經人工逐句聽核/);
    assert.match(notice, /候選|待閱校/);
  });
}
