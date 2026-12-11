import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 朝聖正行開示（20261129-朝聖正行開示）課程詮釋資料回歸鎖。
 *
 * 只驗本課程的 course.json ↔ sessions/ ↔ publications/ 三者一致性：
 *  1. recordingPeriod 內的最大日期 === sessions[].date 的最大值（本次 2026-12-04 過期缺陷的回歸鎖）
 *  2. totalSessions === sessions.length
 *  3. 每個 sessions[].jsonUrl 指向的 session 檔真的存在
 *  4. 每個 session 的 qualityReview.reviewPage 非空且對應品質頁存在（P2 型缺口的回歸鎖）
 *
 * 刻意「不」斷言 session_XX.json.title === course.json title：
 * course.json.sessions[].title 才是權威來源，session_XX.json.title 僅為相容欄位；
 * s08 的 title 差異已由 owner 判定為 accepted deviation（見 docs/DATA_SCHEMA.md），
 * 加了那條斷言會讓已接受的偏差變成紅燈。
 */

const ROOT = process.cwd();
const COURSE_ID = '20261129-朝聖正行開示';
const COURSE_DIR = path.join(ROOT, 'courses', COURSE_ID);
const COURSE_JSON = path.join(COURSE_DIR, 'course.json');
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const course = readJson(COURSE_JSON);
const sessions = Array.isArray(course.sessions) ? course.sessions : [];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

test('course.json recordingPeriod 的日期上限等於 sessions[].date 最大值', () => {
  assert.equal(typeof course.recordingPeriod, 'string', 'recordingPeriod 必須存在且為字串');
  const periodDates = course.recordingPeriod.match(/\d{4}-\d{2}-\d{2}/g) || [];
  assert.ok(periodDates.length >= 1, `recordingPeriod 內找不到 YYYY-MM-DD：${course.recordingPeriod}`);
  for (const d of periodDates) assert.match(d, ISO_DATE);

  const sessionDates = sessions.map((s, i) => {
    assert.equal(typeof s.date, 'string', `sessions[${i}]（sessionId=${s.sessionId}）缺 date`);
    assert.match(s.date, ISO_DATE, `sessions[${i}]（sessionId=${s.sessionId}）的 date 不是 YYYY-MM-DD：${s.date}`);
    return s.date;
  });

  const periodMax = periodDates.slice().sort().at(-1);
  const sessionMax = sessionDates.slice().sort().at(-1);
  assert.equal(
    periodMax,
    sessionMax,
    `recordingPeriod 上限 ${periodMax} 與 sessions[].date 最大值 ${sessionMax} 不一致（新增講次後需同步 recordingPeriod）`
  );
});

test('course.json totalSessions 等於 sessions.length', () => {
  assert.equal(typeof course.totalSessions, 'number', 'totalSessions 必須是數字');
  assert.equal(
    course.totalSessions,
    sessions.length,
    `totalSessions=${course.totalSessions} 但 sessions.length=${sessions.length}`
  );
});

test('每個 sessions[].jsonUrl 對應的 session 檔存在', () => {
  assert.ok(sessions.length > 0, 'sessions 不得為空');
  for (const session of sessions) {
    const id = session.sessionId;
    assert.equal(typeof session.jsonUrl, 'string', `session ${id} 缺 jsonUrl`);
    const expectedName = `session_${id}.json`;
    const target = path.resolve(ROOT, session.jsonUrl);
    assert.equal(
      path.basename(target),
      expectedName,
      `session ${id} 的 jsonUrl 應指向 ${expectedName}，實際 ${session.jsonUrl}`
    );
    assert.equal(
      path.dirname(target),
      path.join(COURSE_DIR, 'sessions'),
      `session ${id} 的 jsonUrl 應位於本課程 sessions/ 目錄：${session.jsonUrl}`
    );
    assert.ok(fs.existsSync(target), `session ${id} 的檔案不存在：${session.jsonUrl}`);
  }
});

test('每個 session 的 qualityReview.reviewPage 非空且品質頁存在', () => {
  for (const session of sessions) {
    const id = session.sessionId;
    const sessionFile = path.join(COURSE_DIR, 'sessions', `session_${id}.json`);
    assert.ok(fs.existsSync(sessionFile), `session ${id} 檔案不存在，無法檢查 reviewPage`);
    const data = readJson(sessionFile);
    const reviewPage = data?.qualityReview?.reviewPage;
    assert.equal(
      typeof reviewPage,
      'string',
      `session ${id} 缺 qualityReview.reviewPage（品質頁未登記）`
    );
    assert.ok(reviewPage.trim().length > 0, `session ${id} 的 qualityReview.reviewPage 為空字串`);
    assert.equal(
      path.basename(reviewPage),
      reviewPage,
      `session ${id} 的 reviewPage 應為 publications/ 下的檔名，實際 ${reviewPage}`
    );
    const pagePath = path.join(COURSE_DIR, 'publications', reviewPage);
    assert.ok(fs.existsSync(pagePath), `session ${id} 的品質頁不存在：${pagePath}`);
  }
});
