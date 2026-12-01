import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { READER_NOTICE_MIN_CHARS, evaluateDisclosure } from '../../scripts/audit_review_disclosure.mjs';

test('HTML presentation and unknown attributes/elements require browser verification', () => {
  const css = '<style>body{font:18px/1.8 system-ui;max-width:900px;margin:2rem auto;padding:0 1rem;color:#25312c;background:#faf9f5}article{border-top:1px solid #bbb;padding:1rem 0}h1{font-size:1.4rem}h2{font-size:1.05rem}a{color:#285f4a}</style>';
  for (const wrap of ['font color=#faf9f5', 'body text=#faf9f5', 'div bgcolor=#faf9f5',
    'div popover', 'div inert', 'marquee', 'blink', 'unknown', 'div unknown=x',
    'div dir=rtl', 'table width=0', 'div align=right', 'a href="javascript:hide()"']) {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
      `${css}<${wrap}>${PAGE}</${wrap.split(' ')[0]}>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false, wrap);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/, wrap);
  }
  for (const wrap of ['details open', 'a href="#note"']) {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
      `<html lang=zh><head><meta charset=utf-8><meta name=viewport content="width=device-width">${css}</head><body><${wrap}>${PAGE}</${wrap.split(' ')[0]}></body></html>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, true, r.errors.join('\n'));
  }
});
for (const tag of ['noembed', 'noframes', 'frameset', 'frame', 'ruby', 'rp', 'rt']) {
  test(`unsupported fallback container ${tag} fails closed`, () => {
    const {root, coursePath} = makeCourse({
      'lecture_99_quality_review.html': `<html><body><${tag}>${tag === 'ruby' ? '<rp>' : ''}${PAGE}${tag === 'ruby' ? '</rp><rt>音</rt>' : ''}</${tag}></body></html>`,
    });
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
  });
}
test('noscript fallback is not disclosure', () => {
  const {root, coursePath} = makeCourse({
    'lecture_99_quality_review.html': `<html><body><noscript>${PAGE}</noscript></body></html>`,
  });
  const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
  assert.equal(r.pass, false);
});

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
          { id: 'seg-0001', text: '第一句。', start: 0, end: 1, reviewNeeded: true, reviewNote: '待核理由一' },
          { id: 'seg-0002', text: '第二句。', start: 1, end: 2, reviewNeeded: true, reviewNote: '待核理由二' },
          { id: 'seg-0003', text: '第三句。', start: 2, end: 3, reviewNeeded: false },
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

const PAGE = '<html><body><li>seg-0001 待核理由一</li><li>seg-0002 待核理由二</li></body></html>';

test('browser tree repair does not unhide content after a body end tag', () => {
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': `<body hidden></body>${PAGE}`});
  assert.equal(evaluateDisclosure(session(), {rootDir: root, coursePath}).pass, false);
  fs.rmSync(root, {recursive: true, force: true});
});
for (const tag of ['textarea', 'xmp', 'plaintext']) {
  test(`raw text context cannot pop hidden ancestors: ${tag}`, () => {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': `<div hidden><${tag}></div></${tag}>${PAGE}</div>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
    fs.rmSync(root, {recursive: true, force: true});
  });
}

for (const prefix of ['', '<template></template>']) {
  test(`template is not a static disclosure witness: ${prefix}`, () => {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': `<template>${prefix}${PAGE}</template>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
    fs.rmSync(root, {recursive: true, force: true});
  });
}

for (const attr of ['name="g"', 'NAME=g', 'name=""']) {
  test(`named details require browser semantics: ${attr}`, () => {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
      `<details ${attr} open><summary>Other</summary>Other</details><details ${attr} open><summary>Review</summary>seg-0001 待核理由一 seg-0002 待核理由二</details>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
    fs.rmSync(root, {recursive: true, force: true});
  });
}


for (const [label, notes] of [
  ['absent', ''], ['unrelated', '<p>其他句子的校字說明</p>'],
  ['hidden', '<div hidden>待核理由一 待核理由二</div>'],
  ['collapsed', '<details><summary>說明</summary>待核理由一 待核理由二</details>'],
  ['attribute', '<p title="待核理由一 待核理由二">待核</p>'],
]) {
  test(`flagged explanations must be public, not just IDs: ${label}`, () => {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
      `<p>seg-0001 待核 seg-0002 待核</p>${notes}`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false);
    for (const id of ['seg-0001', 'seg-0002']) {
      assert.match(r.errors.join('\n'), new RegExp(`review explanation for ${id}`));
    }
  });
}

test('identical missing notes report every flagged ID without deduplicating explanations', () => {
  const s = session();
  s.paragraphs[0].sentences[1].reviewNote = s.paragraphs[0].sentences[0].reviewNote;
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': '<p>seg-0001 待核 seg-0002 待核</p>'});
  const r = evaluateDisclosure(s, {rootDir: root, coursePath});
  assert.equal(r.pass, false);
  for (const id of ['seg-0001', 'seg-0002']) assert.match(r.errors.join('\n'), new RegExp(`review explanation for ${id}`));
});

test('one missing explanation cannot be replaced by another sentence note or uncertainty', () => {
  const s = session();
  s.paragraphs[0].sentences[1].uncertainty = '附加疑點';
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
    '<p>seg-0001 待核理由一</p><p>seg-0002 附加疑點</p>'});
  const r = evaluateDisclosure(s, {rootDir: root, coursePath});
  assert.equal(r.pass, false);
  assert.match(r.errors.join('\n'), /review explanation for seg-0002/);
  assert.doesNotMatch(r.errors.join('\n'), /review explanation for seg-0001/);
  s.paragraphs[0].sentences[1].reviewNote = '待核理由一';
  const shared = evaluateDisclosure(s, {rootDir: root, coursePath});
  assert.equal(shared.pass, true, shared.errors.join('\n'));
});

test('public notes tolerate whitespace and markup; uncertainty remains a fallback', () => {
  const s = session();
  s.paragraphs[0].sentences[0].reviewNote = '待核 理由一';
  s.paragraphs[0].sentences[1].reviewNote = '  ';
  s.paragraphs[0].sentences[1].uncertainty = '字面仍待確認';
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
    '<p>seg-0001 待核 <strong>理由一</strong></p><p>seg-0002 字面仍待確認</p>'});
  const r = evaluateDisclosure(s, {rootDir: root, coursePath});
  assert.equal(r.pass, true, r.errors.join('\n'));
});

for (const risks of [['divergence'], ['gap'], ['uncertainty'], ['divergence', 'gap', 'uncertainty']]) {
  test(`zero-flag source conditions enforce every disclosure obligation: ${risks}`, () => {
    const s = session();
    s.paragraphs[0].sentences.forEach(row => { row.reviewNeeded = false; delete row.uncertainty; });
    s.qualityReview = {reviewNeededCount: 0};
    if (risks.includes('divergence')) s.qualityReview.sourceDivergences = [{start: 12, end: 14, note: 'source conflict pending'}];
    if (risks.includes('gap')) s._meta = {speakerMarking: {untranscribedGaps: [{start: 80, end: 90, note: 'orphan audio gap'}]}};
    if (risks.includes('uncertainty')) s.paragraphs[0].sentences[2].uncertainty = 'unresolved wording';
    const r = () => evaluateDisclosure(s);
    s.publicationState = 'published'; s.qualityReview.humanListened = true;
    for (const pattern of [/publicationState/, /humanListened/, /reviewPage/, /readerNotice/]) assert.match(r().errors.join('\n'), pattern);
    s.publicationState = 'candidate-review-required'; s.qualityReview.humanListened = null;
    s.qualityReview.readerNotice = NOTICE;
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': '<p>seg-0003</p>'});
    s.qualityReview.reviewPage = 'lecture_99_quality_review.html';
    assert.match(evaluateDisclosure(s, {rootDir: root, coursePath}).errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
    s.qualityReview.humanProofread = true;
    s.qualityReview.readingConfirmation = structuredClone(READING);
    fs.writeFileSync(path.join(root, coursePath, 'publications/lecture_99_quality_review.html'),
      '<p>seg-0003 unresolved wording</p><p>12–14s source conflict pending</p><p>80–90s orphan audio gap</p>');
    const disclosed = evaluateDisclosure(s, {rootDir: root, coursePath});
    assert.equal(disclosed.pass, true, disclosed.errors.join('\n'));
  });
}

for (const wrapper of ['select', 'option', 'optgroup', 'datalist', 'dialog', 'video', 'audio', 'svg', 'canvas', 'math', 'iframe', 'object', 'script']) {
  test(`unsupported ${wrapper} visibility fails closed even alongside visible IDs`, () => {
    const body = wrapper === 'select' ? '<option selected>Choose</option><option>seg-0001 seg-0002</option>' : 'seg-0001 seg-0002';
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': `${PAGE}<${wrapper}>${body}</${wrapper}>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
  });
}

test('unselected options alone cannot satisfy pending IDs', () => {
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': '<select><option selected>Choose</option><option>seg-0001 seg-0002</option></select>'});
  const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
  assert.equal(r.pass, false);
  assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
});

const READING = {schema: 'human-reading-confirmation/v1', scope: 'reading-only',
  provenance: {reviewer: 'synthetic-reader', evidence: 'synthetic-review-record'}};

test('scoped reading confirmation may leave audio unresolved but cannot promote or hide pending', () => {
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': PAGE});
  const s = session();
  s.qualityReview.humanProofread = true;
  s.qualityReview.readingConfirmation = structuredClone(READING);
  const evaluate = () => evaluateDisclosure(s, {rootDir: root, coursePath});
  assert.equal(evaluate().pass, true, evaluate().errors.join('\n'));
  s.qualityReview.humanListened = true;
  assert.match(evaluate().errors.join('\n'), /humanListened/);
  s.qualityReview.humanListened = null;
  s.publicationState = 'published';
  assert.match(evaluate().errors.join('\n'), /publicationState/);
  s.publicationState = 'candidate-review-required';
  s.qualityReview.readerNotice = '';
  assert.match(evaluate().errors.join('\n'), /readerNotice/);
  s.qualityReview.readerNotice = NOTICE;
  delete s.qualityReview.reviewPage;
  assert.match(evaluate().errors.join('\n'), /reviewPage/);
});

test('reading confirmation rejects missing/malformed scope and provenance', () => {
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': PAGE});
  const bad = [undefined, null, [], {}, false, 'reading-only',
    {...READING, schema: 'unknown'}, {...READING, scope: 'audio'},
    {...READING, scope: null}, {...READING, provenance: null},
    {...READING, provenance: []}, {...READING, provenance: {}},
    {...READING, provenance: {reviewer: ' ', evidence: 'record'}},
    {...READING, provenance: {reviewer: 'reader', evidence: []}},
    {...READING, provenance: {reviewer: 'reader', evidence: ''}},
    {...READING, extra: 'unknown'}];
  for (const confirmation of bad) {
    const s = session(); s.qualityReview.humanProofread = true;
    s.qualityReview.readingConfirmation = confirmation;
    const r = evaluateDisclosure(s, {rootDir: root, coursePath});
    assert.equal(r.pass, false, JSON.stringify(confirmation));
    assert.match(r.errors.join('\n'), /humanProofread.*readingConfirmation/);
  }
});

test('all explicit body adapters enforce disclosure and malformed bodies fail closed', () => {
  for (const adapter of [s => s, s => {
    s.transcript = { paragraphs: s.paragraphs }; delete s.paragraphs; return s;
  }, s => { s.sentences = s.paragraphs[0].sentences; delete s.paragraphs; return s; }]) {
    const s = adapter(session()); delete s.qualityReview.reviewPage;
    const r = evaluateDisclosure(s);
    assert.equal(r.pass, false);
    assert.equal(r.stats.reviewNeeded, 2);
    assert.match(r.errors.join('\n'), /reviewPage/);
  }
  for (const body of [{}, { transcript: {} }, { sentences: [] },
    { ...session(), sentences: [] }, { paragraphs: [{ sentences: [null] }] }]) {
    const r = evaluateDisclosure(body);
    assert.equal(r.pass, false);
    assert.match(r.errors.join('\n'), /schema|sentence|paragraph/i);
  }
});

test('stylesheet hiding and unsupported CSS require browser verification, never static success', () => {
  for (const css of [
    '<style>.pending{display:none}</style>',
    '<style>@import "hidden.css";</style>',
    '<link rel="stylesheet" href="hidden.css">',
    '<style>.pending{opacity:0}</style>',
    '<style>.pending{clip-path:inset(100%)}</style>',
    '<style>@media screen{.pending{display:none}}</style>',
  ]) {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
      `${css}<div class="pending">seg-0001 seg-0002</div>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false, css);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
  }
});

test('actual session03 stylesheet is supported but incomplete source disclosure fails closed', () => {
  const coursePath = 'courses/20261129-朝聖正行開示';
  const s = JSON.parse(fs.readFileSync(path.join(ROOT, coursePath, 'sessions/session_03.json'), 'utf8'));
  const r = evaluateDisclosure(s, {rootDir: ROOT, coursePath});
  assert.equal(r.pass, false);
  assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED: sourceDivergences/);
  assert.doesNotMatch(r.errors.join('\n'), /unsupported stylesheet/);
  assert.equal(r.stats.reviewNeeded, 38);
  assert.match(r.warnings.join('\n'), /static.*browser/i);
});

test('unsupported inline visibility/layout styles also fail closed', () => {
  for (const style of ['opacity:0', 'font-size:0', 'color:transparent',
    'transform:scale(0)', 'display:var(--mode)', 'd\\69splay:none']) {
    const {root, coursePath} = makeCourse({'lecture_99_quality_review.html':
      `<div style="${style}">seg-0001 seg-0002</div>`});
    const r = evaluateDisclosure(session(), {rootDir: root, coursePath});
    assert.equal(r.pass, false, style);
    assert.match(r.errors.join('\n'), /BROWSER_VERIFICATION_REQUIRED/);
  }
});

test('CLI alternative body schemas cannot bypass missing disclosure', () => {
  const {root, coursePath} = makeCourse();
  const rel = `${coursePath}/sessions/session_99.json`;
  for (const body of [
    {transcript: {paragraphs: session().paragraphs}},
    {sentences: session().paragraphs[0].sentences}, {},
  ]) {
    fs.writeFileSync(path.join(root, rel), JSON.stringify(body));
    assert.throws(() => execFileSync('node', [SCRIPT, '--file', rel, '--json'], {cwd: root, stdio: 'pipe'}), err => {
      assert.equal(err.status, 1);
      const result = JSON.parse(String(err.stdout)).results[0];
      assert.equal(result.pass, false);
      assert.equal(result.stats.reviewNeeded, Object.keys(body).length ? 2 : null);
      return true;
    });
  }
});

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
      { id: 'p-001', sentences: [{ id: 'seg-0001', text: '第一句。', start: 0, end: 1, reviewNeeded: false }] },
    ],
    qualityReview: { humanListened: true },
  });
  const res = evaluateDisclosure(s, { rootDir: root, coursePath, publicationState: 'published' });
  assert.deepEqual(res.errors, []);
  assert.equal(res.pass, true);
});

test('CLI checks real session03 without waiving missing source disclosure and rejects hidden lists', () => {
  assert.throws(() => execFileSync('node', [SCRIPT, '--file', 'courses/20261129-朝聖正行開示/sessions/session_03.json'], {cwd: ROOT, stdio: 'pipe'}), err => {
    assert.equal(err.status, 1);
    assert.match(String(err.stdout), /BROWSER_VERIFICATION_REQUIRED: sourceDivergences/);
    assert.match(String(err.stdout), /checked=1 failing=1/);
    return true;
  });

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
    '<html><body><div title=" hidden">seg-0001 待核理由一</div><div data-style="display:none">seg-0002 待核理由二</div></body></html>'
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

  const custom = mk('<div style="--display:none">seg-0001 待核理由一</div><div style="--visibility:hidden">seg-0002 待核理由二</div>');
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

 test('reviewRequired cannot bypass publication, human flags, or disclosure', () => {
  const s = session({publicationState: 'published'});
  for (const row of s.paragraphs[0].sentences) {
    row.reviewRequired = row.reviewNeeded; row.reviewNeeded = false;
  }
  s.qualityReview = { humanListened: true, humanProofread: true };
  const r = evaluateDisclosure(s);
  assert.equal(r.stats.reviewNeeded, 2);
  assert.equal(r.pass, false);
  for (const pattern of [/publicationState/, /humanListened/, /humanProofread/, /reviewPage/, /readerNotice/]) {
    assert.match(r.errors.join('\n'), pattern);
  }
});
 test('nonboolean review flags fail closed even if the other flag is true', () => {
  const {root, coursePath} = makeCourse({'lecture_99_quality_review.html': PAGE});
  for (const key of ['reviewNeeded', 'reviewRequired']) {
    for (const value of ['false', 1, null]) {
      const s = session(); s.paragraphs[0].sentences[0][key] = value;
      const r = evaluateDisclosure(s, {rootDir: root, coursePath});
      assert.equal(r.pass, false);
      assert.match(r.errors.join('\n'), /boolean/);
    }
  }
});
