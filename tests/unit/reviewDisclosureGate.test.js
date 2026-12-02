import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { READER_NOTICE_MIN_CHARS, evaluateDisclosure } from '../../scripts/audit_review_disclosure.mjs';

const ROOT = process.cwd();
const SCRIPT = path.join(ROOT, 'scripts/audit_review_disclosure.mjs');
const NOTICE =
  '本講為待閱校版：未經人工逐句聽核，正文只到可辨識程度，待核句逐句列於品質覆核頁，讀者須以音檔為準。';

function makeCourse(files = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.mkdirSync(path.join(root, coursePath, 'sessions'), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, coursePath, 'publications', name), content);
  }
  return { root, coursePath };
}

function session(overrides = {}) {
  return {
    sessionId: '99',
    publicationState: 'candidate-review-required',
    paragraphs: [
      {
        id: 'p-001',
        sentences: [
          { id: 'seg-0001', text: '第一句。', reviewNeeded: true, reviewNote: '待核理由一' },
          { id: 'seg-0002', text: '第二句。', reviewNeeded: true, uncertainty: '待核理由二' },
          { id: 'seg-0003', text: '第三句。', reviewNeeded: false },
        ],
      },
    ],
    qualityReview: {
      reviewNeededCount: 2,
      reviewPage: 'lecture_99_quality_review.html',
      readerNotice: NOTICE,
      humanListened: null,
    },
    ...overrides,
  };
}

const PAGE = '<html><body><li>seg-0001 待核</li><li>seg-0002 待核</li></body></html>';

test('a fully disclosed pending session passes', () => {
  const { root, coursePath } = makeCourse({ 'lecture_99_quality_review.html': PAGE });
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.deepEqual(res.errors, []);
  assert.equal(res.pass, true);
  assert.equal(res.stats.reviewNeeded, 2);
});

test('pending session without a reviewPage fails', () => {
  const { root, coursePath } = makeCourse();
  const s = session();
  delete s.qualityReview.reviewPage;
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未宣告 qualityReview\.reviewPage/);
});

test('a declared reviewPage that is missing on disk fails', () => {
  const { root, coursePath } = makeCourse();
  const res = evaluateDisclosure(session(), { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /reviewPage 檔案不存在/);
});

test('a page that omits a flagged sentence id fails', () => {
  const { root, coursePath } = makeCourse({
    'lecture_99_quality_review.html': '<html><body>seg-0001</body></html>',
  });
  const res = evaluateDisclosure(session(), { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 1 句待核 id：seg-0002/);
});

test('a page name the reader cannot link fails the whitelist', () => {
  const { root, coursePath } = makeCourse({ 'review.html': PAGE });
  const s = session();
  s.qualityReview.reviewPage = 'review.html';
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /reader 白名單/);
});

test('a flagged sentence with no public text fails', () => {
  const { root, coursePath } = makeCourse({ 'lecture_99_quality_review.html': PAGE });
  const s = session();
  delete s.paragraphs[0].sentences[0].reviewNote;
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /沒有 reviewNote\/uncertainty：seg-0001/);
});

test('a declared count that disagrees with the sentences fails', () => {
  const { root, coursePath } = makeCourse({ 'lecture_99_quality_review.html': PAGE });
  const s = session();
  s.qualityReview.reviewNeededCount = 1;
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /reviewNeededCount=1 與實際 reviewNeeded 句數 2 不符/);
});

test('claiming human listening while sentences are flagged fails', () => {
  const { root, coursePath } = makeCourse({ 'lecture_99_quality_review.html': PAGE });
  const s = session();
  s.qualityReview.humanListened = true;
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /humanListened=true/);
});

test('a short reader notice fails, whatever the publicationState says', () => {
  const { root, coursePath } = makeCourse({ 'lecture_99_quality_review.html': PAGE });
  const s = session();
  s.qualityReview.readerNotice = '待閱。';
  const pending = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'candidate-review-required' });
  assert.equal(pending.pass, false);
  assert.match(pending.errors.join('\n'), new RegExp(`< ${READER_NOTICE_MIN_CHARS}`));

  // Dropping the catalog state must not downgrade the same defect to a warning.
  const other = evaluateDisclosure({ ...s, publicationState: null }, { rootDir: root, coursePath, publicationState: null });
  assert.equal(other.pass, false);
  assert.match(other.errors.join('\n'), /待閱狀態與揭露不一致/);
});

test('a session with pending sentences cannot claim a non-pending publicationState', () => {
  const { root, coursePath } = makeCourse({ 'lecture_99_quality_review.html': PAGE });
  const res = evaluateDisclosure(session(), { rootDir: root, coursePath, publicationState: 'published' });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /publicationState=published.*待閱狀態與揭露不一致/);
});

test('a session with nothing pending needs no page at all', () => {
  const { root, coursePath } = makeCourse();
  const s = session({
    publicationState: 'published',
    paragraphs: [
      { id: 'p-001', sentences: [{ id: 'seg-0001', text: '第一句。', reviewNeeded: false }] },
    ],
    qualityReview: { humanListened: true },
  });
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'published' });
  assert.deepEqual(res.errors, []);
  assert.equal(res.pass, true);
});

test('CLI passes on the real session 03 and fails a session that hides its pending list', () => {
  const ok = execFileSync('node', [SCRIPT, '--file', 'courses/20261129-朝聖正行開示/sessions/session_03.json'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(ok, /^PASS /m);
  assert.match(ok, /failing=0/);

  // A temp root keeps the negative case independent of the repo's own courses.
  const { root, coursePath } = makeCourse();
  fs.writeFileSync(
    path.join(root, coursePath, 'sessions', 'session_99.json'),
    JSON.stringify(session(), null, 1)
  );
  let failed = false;
  try {
    execFileSync('node', [path.join(ROOT, 'scripts/audit_review_disclosure.mjs'), '--file', `${coursePath}/sessions/session_99.json`], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch (err) {
    failed = true;
    assert.equal(err.status, 1);
    assert.match(String(err.stdout), /reviewPage 檔案不存在/);
  }
  assert.ok(failed, 'a pending session without its page must fail the CLI');
});

test('--changed-since with no modified sessions passes instead of failing the CI step', () => {
  // A required PR gate must not go red just because the PR touched no session.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'disc-'));
  fs.writeFileSync(path.join(root, 'README.md'), '# temp\n');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');

  const out = execFileSync('node', [path.join(ROOT, 'scripts/audit_review_disclosure.mjs'), '--changed-since', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  assert.match(out, /checked=0 failing=0/);
});

test('an id that only appears in a comment or as part of a longer id does not count', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    // seg-0001 only in a comment; seg-0002 only as the prefix of seg-00021.
    '<html><body><!-- seg-0001 待核 --><li>seg-00021 待核</li><script>var x="seg-0002";</script></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  const joined = res.errors.join('\n');
  assert.match(joined, /未列出 2 句待核 id/);
});

test('deleting a review page pulls the sessions that reference it into scope', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(path.join(root, coursePath, 'sessions', 'session_99.json'), JSON.stringify(session()));
  fs.writeFileSync(path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'), PAGE);
  fs.writeFileSync(path.join(root, 'README.md'), '# t\n');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  fs.rmSync(path.join(root, coursePath, 'publications'), { recursive: true, force: true });

  let status = 0;
  let out = '';
  try {
    out = execFileSync('node', [SCRIPT, '--changed-since', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    status = err.status;
    out = String(err.stdout);
  }
  assert.equal(status, 1, 'the deleted page must fail the gate');
  assert.match(out, /checked=1/, 'the session referencing the deleted page must be audited');
  assert.match(out, /FAIL/);
});

test('ids hidden in attributes or hidden elements do not count as listed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    // seg-0001 only as an attribute value; seg-0002 only inside a hidden element.
    '<html><body><div id="seg-0001"></div><div hidden>seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an unusable base ref fails instead of silently auditing nothing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  fs.writeFileSync(path.join(root, 'README.md'), '# t\n');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  let status = 0;
  let err = '';
  try {
    execFileSync('node', [SCRIPT, '--changed-since', 'no-such-ref'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    status = e.status;
    err = String(e.stderr);
  }
  assert.equal(status, 2, 'an invalid base ref must not pass as an empty scope');
  assert.match(err, /無法用 no-such-ref 取得變更清單/);
});

test('a worktree-only catalog publicationState change pulls the course into scope', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(path.join(root, coursePath, 'sessions', 'session_99.json'), JSON.stringify(session()));
  fs.writeFileSync(path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'), PAGE);
  const catalog = state => JSON.stringify({ courses: [{ id: '測試課程', path: coursePath, publicationState: state }] });
  fs.writeFileSync(path.join(root, 'courses/catalog.json'), catalog('published'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  // Unstaged catalog edit only: the course becomes pending, so its sessions must be audited.
  fs.writeFileSync(path.join(root, 'courses/catalog.json'), catalog('candidate-review-required'));

  const out = execFileSync('node', [SCRIPT, '--changed-since', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  assert.match(out, /checked=1/, 'the course whose state changed must be audited');
});

test('unquoted inline styles hide their subtree too', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div style=display:none>seg-0001 待核</div><div style=color:red>seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 1 句待核 id：seg-0001/);
});

test('a trailing slash does not close a non-void element in HTML', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    // In HTML `<div hidden/>` stays open, so both ids are hidden from readers.
    '<html><body><div hidden/>seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('stray close tags do not unhide a hidden subtree', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    // `</br>` and `</span>` are unmatched: a browser keeps the div hidden.
    '<html><body><div hidden></br>seg-0001 待核</span> seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('contradictory catalog and session publication states are an error', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><p>seg-0001 待核</p></body></html>'
  );
  const s = session();
  s.publicationState = 'published';
  const res = evaluateDisclosure(s, {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /publicationState.*不一致/);
});

test('an unclosed script/style swallows the rest of the page', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    // No closing </script>: a browser renders none of this as text.
    '<html><body><script>seg-0001 待核 seg-0002 待核'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an unterminated comment hides everything after it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><p>其他說明</p><!-- seg-0001 待核 seg-0002 待核'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a collapsed <details> does not count as listing its content', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><details><summary>覆核</summary>seg-0001 待核 seg-0002 待核</details></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a session deleted together with its page is not audited', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(path.join(root, coursePath, 'sessions', 'session_99.json'), JSON.stringify(session()));
  fs.writeFileSync(path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'), PAGE);
  fs.writeFileSync(path.join(root, 'README.md'), '# t\n');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  git('rm', '-q', `${coursePath}/sessions/session_99.json`, `${coursePath}/publications/lecture_99_quality_review.html`);

  const out = execFileSync('node', [SCRIPT, '--changed-since', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  assert.match(out, /checked=0 failing=0/);
});

test('hidden details and hidden summaries stay hidden', () => {
  for (const [label, html] of [
    ['details-hidden', '<details hidden><summary>seg-0001 待核 seg-0002 待核</summary></details>'],
    ['summary-hidden', '<details><summary hidden>seg-0001 待核 seg-0002 待核</summary></details>'],
    ['summary-style', '<details><summary style=display:none>seg-0001 待核 seg-0002 待核</summary></details>'],
    ['summary-aria', '<details><summary aria-hidden=true>seg-0001 待核 seg-0002 待核</summary></details>'],
  ]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${html}</body></html>`
    );
    const res = evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
    assert.equal(res.pass, false, `${label}: invisible ids must not pass`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, label);
  }
});

test('document metadata and entity-encoded styles do not count as disclosure', () => {
  for (const [label, body] of [
    ['title-only', '<head><title>seg-0001 待核 seg-0002 待核</title></head><body>其他</body>'],
    ['entity-dec', '<div style="display&#58;none">seg-0001 待核 seg-0002 待核</div>'],
    ['entity-hex', '<div style="visibility&#x3A;hidden">seg-0001 待核 seg-0002 待核</div>'],
  ]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html>${body}</html>`
    );
    const res = evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
    assert.equal(res.pass, false, `${label}: invisible ids must not pass`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, label);
  }
});

test('CSS comments and nested summaries do not leak hidden ids', () => {
  for (const [label, body] of [
    ['css-comment', '<div style="display:/**/none">seg-0001 待核 seg-0002 待核</div>'],
    ['nested-summary', '<details><div><summary>seg-0001 待核 seg-0002 待核</summary></div></details>'],
  ]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    const res = evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
    assert.equal(res.pass, false, `${label}: invisible ids must not pass`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, label);
  }
});

test('fallback content of replaced elements is not disclosure', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><iframe>seg-0001 待核 seg-0002 待核</iframe></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('attributes are parsed, not substring-matched', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    // Both ids are genuinely visible: the hiding words sit inside other attributes.
    '<html><body><div title=" hidden">seg-0001 待核</div><div data-style="display:none">seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('only a real open attribute expands details', () => {
  for (const [label, body] of [
    ['open-in-title', '<details title=" open ">seg-0001 待核 seg-0002 待核</details>'],
    ['data-open', '<details data-open="yes">seg-0001 待核 seg-0002 待核</details>'],
  ]) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    const res = evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
    assert.equal(res.pass, false, `${label}: collapsed details must not list ids`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, label);
  }
});

test('entity-encoded aria-hidden hides, custom properties do not', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const encoded = mk('<div aria-hidden="&#116;rue">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(encoded.pass, false, 'decoded aria-hidden=true must hide');
  assert.match(encoded.errors.join('\n'), /未列出 2 句待核 id/);

  const custom = mk('<div style="--display:none">seg-0001 待核</div><div style="--visibility:hidden">seg-0002 待核</div>');
  assert.equal(custom.pass, true, custom.errors.join('\n'));
});

test('CSS priority allows whitespace between ! and important', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div style="display:none ! important">seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a closed dialog hides its subtree, an open one does not', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const closed = mk('<dialog>seg-0001 待核 seg-0002 待核</dialog>');
  assert.equal(closed.pass, false, 'closed dialog is not reader-visible');
  assert.match(closed.errors.join('\n'), /未列出 2 句待核 id/);

  const open = mk('<dialog open>seg-0001 待核 seg-0002 待核</dialog>');
  assert.equal(open.pass, true, open.errors.join('\n'));
});

test('SVG descriptive metadata is not a disclosure', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><svg><desc>seg-0001 待核 seg-0002 待核</desc><metadata>seg-0003 待核</metadata></svg></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('nested opaque elements and bare SVG text do not disclose ids', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const nested = mk('<template><template></template>seg-0001 待核 seg-0002 待核</template>');
  assert.equal(nested.pass, false, 'text after an inner close stays inside the outer template');
  assert.match(nested.errors.join('\n'), /未列出 2 句待核 id/);

  const svg = mk('<svg>seg-0001 待核 seg-0002 待核</svg>');
  assert.equal(svg.pass, false, 'bare SVG text nodes are not rendered');
  assert.match(svg.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a trailing slash does not self-close a non-void opaque element', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><template><template/></template>seg-0001 待核 seg-0002 待核</template></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a close tag inside a comment does not end an opaque element', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const commented = mk('<template><!-- </template> -->seg-0001 待核 seg-0002 待核</template>');
  assert.equal(commented.pass, false, 'the commented close tag must not end the template');
  assert.match(commented.errors.join('\n'), /未列出 2 句待核 id/);

  const quoted = mk('<template title="a>b">隱藏內容</template><p>seg-0001 待核 seg-0002 待核</p>');
  assert.equal(quoted.pass, true, quoted.errors.join('\n'));
});

test('raw text inside an opaque element does not leak its ids', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><template><script>"</template>"</script>seg-0001 待核 seg-0002 待核</template></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a close tag inside textarea does not pop the hidden container', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div hidden><textarea></div>seg-0001 待核 seg-0002 待核</textarea></div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a script string that looks like an opening tag does not swallow the page', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><script>const x = "<script>";</script><p>seg-0001 待核 seg-0002 待核</p></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('plaintext turns the rest of the document into visible text', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><plaintext></plaintext><p>seg-0001 待核 seg-0002 待核</p></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  // <plaintext> has no end tag: the markup that follows is literal text, so the
  // ids really are on screen and the gate must accept the page.
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('unfinished tags and semicolonless numeric references follow browser parsing', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const unfinished = mk('<div title="seg-0001 待核 seg-0002 待核"');
  assert.equal(unfinished.pass, false, 'an unfinished tag renders nothing');
  assert.match(unfinished.errors.join('\n'), /未列出 2 句待核 id/);

  const noSemicolon = mk('<div style="display&#58none">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(noSemicolon.pass, false, 'display&#58none still hides in a browser');
  assert.match(noSemicolon.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an unterminated quoted attribute hides its text instead of leaking it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div title="seg-0001 待核 seg-0002 待核</body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('bare text inside a select is not page prose', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><select>seg-0001 待核 seg-0002 待核</select></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('closing body does not close an open hidden descendant', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div hidden></body>seg-0001 待核 seg-0002 待核</div></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('script double-escape keeps ids inside the script', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><script><!--<script></script>seg-0001 待核 seg-0002 待核</script></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('script escape ends at --> and CSS escapes hide', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const escapedThenClosed = mk('<script><!-- -->const x="<script>";</script><p>seg-0001 待核 seg-0002 待核</p>');
  assert.equal(escapedThenClosed.pass, true, escapedThenClosed.errors.join('\n'));

  const cssEscape = mk('<div style="display:\\6e one">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(cssEscape.pass, false, 'display:\\6e one is display:none');
  assert.match(cssEscape.errors.join('\n'), /未列出 2 句待核 id/);
});

test('style ends at its first close tag, without script escape states', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><style><!--<style></style><div hidden></style>seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('named HTML entities in inline style are decoded', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const entity of ['&Tab;', '&NewLine;']) {
    const res = mk(`<div style="display:${entity}none">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, false, `${entity} still hides`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, entity);
  }
});

test('an unterminated CSS comment still hides', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div style="display:none/*">seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('inline style follows cascade order and !important', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const overridden = mk('<div style="display:none;display:block">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(overridden.pass, true, overridden.errors.join('\n'));

  const importantWins = mk('<div style="display:none !important;display:block">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(importantWins.pass, false, '!important wins over a later normal declaration');
  assert.match(importantWins.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an invalid later declaration does not override a valid one', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const style of ['display:none;display:bogus', 'visibility:hidden;visibility:bogus']) {
    const res = mk(`<div style="${style}">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, false, `${style} stays hidden`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, style);
  }
});

test('an invalid display combination cannot override display:none', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div style="display:none;display:none block">seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('valid two-keyword display overrides display:none', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const value of ['block flow', 'block flex', 'block grid']) {
    const res = mk(`<div style="display:none;display:${value}">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, true, `${value}: ${res.errors.join('\n')}`);
  }
});

test('list-item cannot combine with flex, grid, table or ruby', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const value of ['list-item flex', 'list-item grid', 'list-item table', 'list-item ruby']) {
    const res = mk(`<div style="display:none;display:${value}">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, false, `${value} is invalid and must stay hidden`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, value);
  }

  for (const value of ['block list-item', 'list-item flow', 'list-item flow-root']) {
    const res = mk(`<div style="display:none;display:${value}">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, true, `${value}: ${res.errors.join('\n')}`);
  }
});

test('non-rendering display values do not count as disclosure', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const value of ['table-column', 'table-column-group']) {
    const res = mk(`<div style="display:${value}">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, false, `${value} renders no text`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, value);
  }

  const cell = mk('<div style="display:table-cell">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(cell.pass, true, cell.errors.join('\n'));
});

test('three-keyword list-item display is a valid override', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div style="display:none;display:block list-item flow-root">seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('display whitespace runs are collapsed before validation', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const sep of ['  ', '\t', '\n']) {
    const res = mk(`<div style="display:none;display:block${sep}flex">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, true, `sep=${JSON.stringify(sep)}: ${res.errors.join('\n')}`);
  }

  const stillHidden = mk('<div style="display:none;display:none  block">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(stillHidden.pass, false);
});

test('non-CSS whitespace entities do not make a declaration valid', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const entity of ['&nbsp;', '&ensp;', '&emsp;', '&thinsp;']) {
    const res = mk(`<div style="display:none;display:${entity}block">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, false, `${entity} is not CSS whitespace`);
    assert.match(res.errors.join('\n'), /未列出 2 句待核 id/, entity);
  }
});

test('a CSS comment splits identifier tokens', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const split = mk('<div style="display:none;display:blo/**/ck">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(split.pass, false, 'blo/**/ck is not the block keyword');
  assert.match(split.errors.join('\n'), /未列出 2 句待核 id/);

  const stillKeyword = mk('<div style="display:/**/none">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(stillKeyword.pass, false, '/**/none still hides');
});

test('escaped whitespace keeps the identifier from being a keyword', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const escaped = mk('<div style="display:none;display:block\\20">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(escaped.pass, false, 'block\\20 is not the block keyword');
  assert.match(escaped.errors.join('\n'), /未列出 2 句待核 id/);

  const stillNone = mk('<div style="display:\\6e one">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(stillNone.pass, false, '\\6e one is still none');
});

test('CSS-wide keywords are resolved, with inherit failing closed', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  for (const value of ['initial', 'unset']) {
    const res = mk(`<div style="display:none;display:${value}">seg-0001 待核 seg-0002 待核</div>`);
    assert.equal(res.pass, true, `display:${value} renders: ${res.errors.join('\n')}`);
  }

  const inherited = mk('<div style="display:none;display:inherit">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(inherited.pass, false, 'unresolved parent display fails closed');
  assert.match(inherited.errors.join('\n'), /未列出 2 句待核 id/);

  const visInitial = mk('<div style="visibility:hidden;visibility:initial">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(visInitial.pass, true, visInitial.errors.join('\n'));

  const visInherit = mk('<div style="visibility:hidden;visibility:inherit">seg-0001 待核 seg-0002 待核</div>');
  assert.equal(visInherit.pass, false, 'inherited visibility fails closed');
});

test('CSS comments inside strings do not swallow declarations', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    `<html><body><div style='--x:"/*";display:none;--y:"*/"'>seg-0001 待核 seg-0002 待核</div></body></html>`
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an escaped quote outside a string does not open one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    `<html><body><div style='--x:\\";display:none'>seg-0001 待核 seg-0002 待核</div></body></html>`
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an unescaped newline ends a bad CSS string', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    `<html><body><div style='--x:"bad\n;display:none'>seg-0001 待核 seg-0002 待核</div></body></html>`
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a form end tag does not close an open hidden div', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><form><div hidden></form>seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a generic end tag cannot close past a special element', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><span><div hidden></span>seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('an escaped space keeps a property name invalid', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div style="display:none;display\\20:block">seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a literal less-than is text, not an unfinished tag', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><p>1 < 2</p><p>seg-0001 待核 seg-0002 待核</p></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('unterminated raw-text close tags and unknown element names', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };

  const rawTail = mk('<script></script title="seg-0001 待核 seg-0002 待核');
  assert.equal(rawTail.pass, false, 'an unfinished close tag never ends the script');
  assert.match(rawTail.errors.join('\n'), /未列出 2 句待核 id/);

  const unknown = mk('<div@ hidden>seg-0001 待核 seg-0002 待核</div@>');
  assert.equal(unknown.pass, false, 'unknown elements still honour hidden');
});

test('an omitted end tag closes the previous paragraph', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><p hidden>private<p>seg-0001 待核 seg-0002 待核</body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('implied closing respects list scope boundaries', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><ul><li hidden><ul><li>seg-0001 待核 seg-0002 待核</li></ul></li></ul></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a heading start tag only closes a current heading', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><h1><div hidden><h2>seg-0001 待核 seg-0002 待核</h2></div></h1></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('li implied closing stops at a special element such as dl', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><ul><li><dl hidden><li>seg-0001 待核 seg-0002 待核</li></dl></li></ul></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('var() custom properties resolve, and unresolved ones fail closed', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };
  const hiddenIds = '<div style="--d:none;display:var(--d)">seg-0001 待核 seg-0002 待核</div>';
  assert.equal(mk(hiddenIds).pass, false);
  assert.equal(mk('<div style="display:var(--missing)">seg-0001 待核 seg-0002 待核</div>').pass, false);
  assert.equal(mk('<div style="--d:block;display:var(--d)">seg-0001 待核 seg-0002 待核</div>').pass, true);
});

test('custom properties keep case and honour !important', () => {
  const mk = body => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
    const coursePath = 'courses/測試課程';
    fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
    fs.writeFileSync(
      path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
      `<html><body>${body}</body></html>`
    );
    return evaluateDisclosure(session(), {
      rootDir: root,
      sessionRelPath: `${coursePath}/sessions/session_99.json`,
      coursePath,
      publicationState: 'candidate-review-required',
    });
  };
  const ids = 'seg-0001 待核 seg-0002 待核';
  assert.equal(mk(`<div style="--d:none !important;--d:block;display:var(--d)">${ids}</div>`).pass, false);
  assert.equal(mk(`<div style="--D:none;--d:block;display:var(--D)">${ids}</div>`).pass, false);
  assert.equal(mk(`<div style="--d:block;display:var(--d)">${ids}</div>`).pass, true);
});

test('a non-breaking space does not delimit tag names', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div hidden></div\u00a0>seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a closed popover does not disclose its text', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div popover>seg-0001 待核 seg-0002 待核</div></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('a special end tag closes through non-table descendants', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><div><section hidden>private</div><p>seg-0001 待核 seg-0002 待核</p></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, true, res.errors.join('\n'));
});

test('an end tag is ignored across its own scope boundary', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><ul><li><ul hidden></li>seg-0001 待核 seg-0002 待核</ul></li></ul></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});

test('frameset fallback content is not a disclosure', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'discl-'));
  const coursePath = 'courses/測試課程';
  fs.mkdirSync(path.join(root, coursePath, 'publications'), { recursive: true });
  fs.writeFileSync(
    path.join(root, coursePath, 'publications', 'lecture_99_quality_review.html'),
    '<html><body><noframes>seg-0001 待核 seg-0002 待核</noframes></body></html>'
  );
  const res = evaluateDisclosure(session(), {
    rootDir: root,
    sessionRelPath: `${coursePath}/sessions/session_99.json`,
    coursePath,
    publicationState: 'candidate-review-required',
  });
  assert.equal(res.pass, false);
  assert.match(res.errors.join('\n'), /未列出 2 句待核 id/);
});
