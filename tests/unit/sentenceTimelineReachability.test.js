// tests/unit/sentenceTimelineReachability.test.js
//
// Regression gate for the Codex P2 finding on PR #555: sentences that inherited one
// start from a coarse ASR segment were unreachable during synchronised playback
// (`src/composables/useTimeSync.ts::findSentenceIndexByTime` is an upper-bound search,
// so only the last sentence of such a group can ever be highlighted).
//
// The gate itself is scripts/check_sentence_timeline.mjs; this test pins both
// directions: it must stay quiet on the delivered bodies and it must fire on a body
// that still has a shared start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { timelineReport } from '../../scripts/check_sentence_timeline.mjs';

const COURSE = new URL('../../courses/20261129-朝聖正行開示/', import.meta.url);
const SESSION_05 = new URL('sessions/session_05.json', COURSE);

function load(name) {
  return JSON.parse(fs.readFileSync(new URL(`sessions/${name}`, COURSE), 'utf8'));
}

test('every chaosheng-zhengxing session keeps sentence starts unique and monotonic', () => {
  for (const name of ['session_01.json', 'session_02.json', 'session_03.json', 'session_04.json', 'session_05.json']) {
    const report = timelineReport(load(name));
    assert.equal(report.sharedStartGroups, 0, `${name} shared starts: ${report.sharedStartGroupIds.join(', ')}`);
    assert.equal(report.nonMonotonicStarts, 0, name);
    assert.equal(report.nonPositiveDurations, 0, name);
    assert.equal(report.paragraphEnvelopeMismatches, 0, name);
    assert.equal(report.distinctStarts, report.sentences, name);
  }
});

test('session_05 split sentences each own a distinct audio boundary', () => {
  const session = load('session_05.json');
  const report = timelineReport(session);
  assert.equal(report.sentences, 481);
  assert.equal(report.distinctStarts, 481);
  assert.equal(report.childIdSentences, 62);          // seg-XXXX-2 … clauses kept, not renamed
  assert.ok(report.minStartGap > 0, 'starts must be strictly increasing');

  const rows = session.paragraphs.flatMap(p => p.sentences);
  const byId = new Map(rows.map(s => [s.id, s]));
  // The group the review finding quoted: 8 sentences that used to share 1260.01–1288.01.
  const group = rows.filter(s => /^seg-0401(-|$)/.test(s.id));
  assert.equal(group.length, 8);
  const starts = group.map(s => s.start);
  assert.equal(new Set(starts).size, 8, 'group members must not share a start');
  assert.equal(byId.get('seg-0401').start, 1260.01, 'outer envelope of the group is unchanged');
  assert.equal(byId.get('seg-0401-8').end, 1288.01, 'outer envelope of the group is unchanged');
  for (let i = 1; i < group.length; i += 1) {
    assert.ok(group[i].start > group[i - 1].start, `${group[i].id} must start after ${group[i - 1].id}`);
    assert.ok(group[i].start >= group[i - 1].end - 1e-9, `${group[i].id} must not start before ${group[i - 1].id} ends`);
  }
  // Pending review is a separate axis: later content reviews may add honest flags.
  // Keep the timing assertions above strict, and verify current disclosure truth.
  const pendingIds = rows.filter(s => s.reviewNeeded === true).map(s => s.id);
  assert.equal(session._meta.disclosure.pending, pendingIds.length);
  assert.deepEqual(session._meta.disclosure.pendingIds, pendingIds);
  const course = JSON.parse(fs.readFileSync(new URL('course.json', COURSE), 'utf8'));
  const entry = course.sessions.find(s => String(s.sessionId).padStart(2, '0') === '05');
  assert.equal(entry?.disclosure?.pending, pendingIds.length);
});

test('the gate fires when two sentences still share one start', () => {
  const broken = {
    paragraphs: [{
      id: 'p-001',
      start: 10,
      end: 20,
      sentences: [
        { id: 'seg-0001', start: 10, end: 20, text: '甲。' },
        { id: 'seg-0001-2', start: 10, end: 20, text: '乙。' },
      ],
    }],
  };
  const report = timelineReport(broken);
  assert.equal(report.pass, false);
  assert.equal(report.sharedStartGroups, 1);
  assert.equal(report.sharedStartSentences, 2);
  assert.deepEqual(report.sharedStartGroupIds, ['seg-0001']);
});
