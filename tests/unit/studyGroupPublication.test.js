import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COURSE_DIR = path.join(ROOT, 'courses/2025釋量論第二品大組共學');
const CATALOG_PATH = path.join(ROOT, 'courses/catalog.json');
const COURSE_STORE_PATH = path.join(ROOT, 'src/stores/course.ts');
const APP_PATH = path.join(ROOT, 'src/App.vue');
const SOURCE_OUTLINE_PATH = path.join(COURSE_DIR, 'source_outlines/32-08.json');

test('study-group publication exposes every processed playlist entry', () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const entry = catalog.courses.find((course) => course.id === 'shi-liang-lun-study-group-2025');
  assert.ok(entry, 'study-group course must be registered in the catalog');
  assert.equal(entry.path, 'courses/2025釋量論第二品大組共學');
  assert.equal(entry.totalSessions, 52);

  const course = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'course.json'), 'utf8'));
  assert.equal(course.sessions.length, 52);
  assert.deepEqual(
    course.sessions.map((session) => session.sessionId),
    [...Array.from({ length: 42 }, (_, index) => String(index + 1).padStart(2, '0')), '27B', '43', '44', '45', '46', '47', '48', '49', '50', '51'],
  );

  for (const session of course.sessions) {
    const sessionPath = path.join(COURSE_DIR, 'sessions', `session_${session.sessionId}.json`);
    assert.equal(fs.existsSync(sessionPath), true, `missing published session ${session.sessionId}`);
    const payload = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    assert.equal(payload.sessionId, session.sessionId);
    assert.ok(payload.audioUrl || payload.youtubeVideoId, `missing media source ${session.sessionId}`);
    assert.ok(['candidate', 'review-ready'].includes(payload.transcriptStatus));
    assert.ok(payload.paragraphs.length > 0, `empty transcript ${session.sessionId}`);
    if (session.sessionId !== '27B') {
      const sentences = payload.paragraphs.flatMap((paragraph) => paragraph.sentences);
      assert.ok(sentences.some((sentence) => sentence.reviewNeeded === false), `all sentences incorrectly flagged ${session.sessionId}`);
    }
  }

  assert.equal(course.sessions.find((session) => session.sessionId === '14').displaySessionId, '8上');
  assert.equal(course.sessions.find((session) => session.sessionId === '27').displaySessionId, '14下');
  assert.equal(course.sessions.find((session) => session.sessionId === '42').displaySessionId, '26下');
  assert.equal(course.sessions.find((session) => session.sessionId === '27B').displaySessionId, '27下');
  assert.equal(course.sessions.find((session) => session.sessionId === '43').displaySessionId, '27上');
  assert.equal(course.sessions.find((session) => session.sessionId === '44').displaySessionId, '28上');
  assert.equal(course.sessions.find((session) => session.sessionId === '45').displaySessionId, '28下');
  assert.equal(course.sessions.find((session) => session.sessionId === '46').displaySessionId, '29上');
  assert.equal(course.sessions.find((session) => session.sessionId === '47').displaySessionId, '29下');
  assert.equal(course.sessions.find((session) => session.sessionId === '48').displaySessionId, '30上');
  assert.deepEqual(course.pendingSessions, []);
});

test('study-group publication records unavailable playlist entries instead of hiding them', () => {
  const course = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'course.json'), 'utf8'));
  assert.deepEqual(course.unavailableSessions, []);
});

test('Vue course selector knows the published study-group course', () => {
  const source = fs.readFileSync(COURSE_STORE_PATH, 'utf8');
  assert.match(source, /shi-liang-lun-study-group-2025/);
  assert.match(source, /2025釋量論第二品大組共學/);
});

test('study-group presentation exposes quote and teacher-summary contracts', () => {
  const app = fs.readFileSync(APP_PATH, 'utf8');
  assert.match(app, /displaySessionId/);
  assert.match(app, /treatise-quote/);
  assert.match(app, /teacher-summary-heading/);

  const session14 = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'sessions/session_14.json'), 'utf8'));
  const summaries = session14.paragraphs.map((paragraph) => paragraph.teacherSummary).filter(Boolean);
  assert.ok(summaries.length > 0, 'session 14 should contain teacher summaries');
  assert.ok(summaries.every((summary) => summary.heading === '法師開示摘要'));
});

test('session 14 source outline is preserved as a separate, traceable index', () => {
  assert.equal(fs.existsSync(SOURCE_OUTLINE_PATH), true, 'source outline artifact must exist');
  const outline = JSON.parse(fs.readFileSync(SOURCE_OUTLINE_PATH, 'utf8'));
  assert.equal(outline.sourceId, '32-08');
  assert.deepEqual(outline.sessionIds, ['14', '15']);
  assert.equal(outline.courseOutline.length, 7);
  assert.equal(outline.discussionOutline.length, 13);
  assert.equal(outline.provenance.type, 'curated-source-outline');
  assert.match(fs.readFileSync(APP_PATH, 'utf8'), /sourceOutline/);
  assert.match(fs.readFileSync(APP_PATH, 'utf8'), /source-outline-questions/);
});

test('session 34 remains explicitly unbound after independent source audit', () => {
  const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'sessions/session_34.json'), 'utf8'));
  const audit = JSON.parse(fs.readFileSync(path.join(ROOT, 'reviews/evidence/study-group-source-20260912/session34_source_binding_audit.json'), 'utf8'));
  const review = JSON.parse(fs.readFileSync(path.join(ROOT, 'reviews/evidence/study-group-source-20260912/session34_source_binding_review.json'), 'utf8'));
  assert.equal(session.sourceOutlineId, null);
  assert.equal(audit.result, 'UNBOUND');
  assert.equal(audit.selectedSourceId, null);
  assert.equal(review.decision, 'PASS');
  assert.equal(review.acceptedResult, 'UNBOUND');
  assert.equal(review.acceptedSourceId, null);
});

test('session 16 and 17 share the next source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-09.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-09');
  assert.deepEqual(outline.sessionIds, ['16', '17']);
  assert.equal(outline.courseOutline.length, 6);
  assert.equal(outline.discussionOutline.length, 13);
  for (const sessionId of ['16', '17']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-09');
  }
});

test('session 18 and 19 share the 32-10 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-10.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-10');
  assert.deepEqual(outline.sessionIds, ['18', '19']);
  assert.equal(outline.courseOutline.length, 9);
  assert.equal(outline.discussionOutline.length, 10);
  for (const sessionId of ['18', '19']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-10');
  }
});

test('session 20 and 21 share the 32-11 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-11.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-11');
  assert.deepEqual(outline.sessionIds, ['20', '21']);
  assert.equal(outline.courseOutline.length, 10);
  assert.equal(outline.discussionOutline.length, 13);
  for (const sessionId of ['20', '21']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-11');
  }
});

test('session 22 and 23 share the 32-12 source outline index (and 44/45 share 32-28)', () => {
  const outline12 = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-12.json'), 'utf8'));
  assert.equal(outline12.sourceId, '32-12');
  assert.deepEqual(outline12.sessionIds, ['22', '23']);
  assert.equal(outline12.courseOutline.length, 7);
  assert.equal(outline12.discussionOutline.length, 6);
  for (const sessionId of ['22', '23']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-12');
  }
  const outline28 = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-28.json'), 'utf8'));
  assert.equal(outline28.sourceId, '32-28');
  assert.deepEqual(outline28.sessionIds, ['44', '45']);
  assert.equal(outline28.discussionOutline.length, 9);
  for (const sessionId of ['44', '45']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-28');
  }
});

test('session 24 and 25 share the 32-13 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-13.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-13');
  assert.deepEqual(outline.sessionIds, ['24', '25']);
  assert.equal(outline.courseOutline.length, 9);
  assert.equal(outline.discussionOutline.length, 14);
  for (const sessionId of ['24', '25']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-13');
  }
});

test('session 26 and 27 share the 32-14 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-14.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-14');
  assert.deepEqual(outline.sessionIds, ['26', '27']);
  assert.equal(outline.courseOutline.length, 5);
  assert.equal(outline.discussionOutline.length, 8);
  for (const sessionId of ['26', '27']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-14');
  }
});

test('session 28 and 29 share the 32-15 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-15.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-15');
  assert.deepEqual(outline.sessionIds, ['28', '29']);
  assert.equal(outline.courseOutline.length, 10);
  assert.equal(outline.discussionOutline.length, 12);
  for (const sessionId of ['28', '29']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-15');
  }
});

test('session 30 and 31 share the 32-16 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-16.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-16');
  assert.deepEqual(outline.sessionIds, ['30', '31']);
  assert.equal(outline.courseOutline.length, 7);
  assert.equal(outline.discussionOutline.length, 12);
  for (const sessionId of ['30', '31']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-16');
  }
});

test('session 32 and 33 share the 32-17 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-17.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-17');
  assert.deepEqual(outline.sessionIds, ['32', '33']);
  assert.equal(outline.courseOutline.length, 8);
  assert.equal(outline.discussionOutline.length, 7);
  for (const sessionId of ['32', '33']) {
    const session = JSON.parse(fs.readFileSync(COURSE_DIR + `/sessions/session_${sessionId}.json`, 'utf8'));
    assert.equal(session.sourceOutlineId, '32-17');
  }
});

test('session 35 and 36 share the 32-23 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-23.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-23');
  assert.deepEqual(outline.sessionIds, ['35', '36']);
  assert.equal(outline.courseOutline.length, 13);
  assert.equal(outline.discussionOutline.length, 7);
  for (const sessionId of ['35', '36']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-23');
  }
});

test('session 39 and 40 share the 32-25 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-25.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-25');
  assert.deepEqual(outline.sessionIds, ['39', '40']);
  assert.equal(outline.courseOutline.length, 5);
  assert.equal(outline.discussionOutline.length, 5);
  for (const sessionId of ['39', '40']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-25');
  }
});

test('session 37 and 38 share the 32-24 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-24.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-24');
  assert.deepEqual(outline.sessionIds, ['37', '38']);
  assert.equal(outline.courseOutline.length, 13);
  assert.equal(outline.discussionOutline.length, 11);
  for (const sessionId of ['37', '38']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-24');
  }
});

test('session 41 and 42 share the 32-26 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-26.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-26');
  assert.deepEqual(outline.sessionIds, ['41', '42']);
  assert.equal(outline.courseOutline.length, 8);
  assert.equal(outline.discussionOutline.length, 8);
  for (const sessionId of ['41', '42']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-26');
  }
});

test('session 03 and 04 share the 32-02 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-02.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-02');
  assert.deepEqual(outline.sessionIds, ['03', '04']);
  assert.equal(outline.courseOutline.length, 6);
  assert.equal(outline.discussionOutline.length, 14);
  for (const sessionId of ['03', '04']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-02');
  }
});

test('session 09 and 10 share the 32-05 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-05.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-05');
  assert.deepEqual(outline.sessionIds, ['09', '10']);
  assert.equal(outline.courseOutline.length, 10);
  assert.equal(outline.discussionOutline.length, 10);
  for (const sessionId of ['09', '10']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-05');
  }
});

test('session 01 and 02 share the 32-01 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-01.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-01');
  assert.deepEqual(outline.sessionIds, ['01', '02']);
  assert.equal(outline.courseOutline.length, 5);
  assert.equal(outline.discussionOutline.length, 10);
  for (const sessionId of ['01', '02']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-01');
  }
});

test('session 05 and 06 share the 32-03 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-03.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-03');
  assert.deepEqual(outline.sessionIds, ['05', '06']);
  assert.equal(outline.courseOutline.length, 7);
  assert.equal(outline.discussionOutline.length, 11);
  for (const sessionId of ['05', '06']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-03');
  }
});

test('session 07 and 08 share the 32-04 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-04.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-04');
  assert.deepEqual(outline.sessionIds, ['07', '08']);
  assert.equal(outline.courseOutline.length, 6);
  assert.equal(outline.discussionOutline.length, 12);
  for (const sessionId of ['07', '08']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-04');
  }
});

test('session 11 and 12 share the 32-06 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-06.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-06');
  assert.deepEqual(outline.sessionIds, ['11', '12']);
  assert.equal(outline.courseOutline.length, 8);
  assert.equal(outline.discussionOutline.length, 14);
  for (const sessionId of ['11', '12']) {
    const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, `sessions/session_${sessionId}.json`), 'utf8'));
    assert.equal(session.sourceOutlineId, '32-06');
  }
});

test('session 13 uses the 32-07 source outline index', () => {
  const outline = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'source_outlines/32-07.json'), 'utf8'));
  assert.equal(outline.sourceId, '32-07');
  assert.deepEqual(outline.sessionIds, ['13']);
  assert.equal(outline.courseOutline.length, 4);
  assert.equal(outline.discussionOutline.length, 7);
  const session = JSON.parse(fs.readFileSync(path.join(COURSE_DIR, 'sessions/session_13.json'), 'utf8'));
  assert.equal(session.sourceOutlineId, '32-07');
});
