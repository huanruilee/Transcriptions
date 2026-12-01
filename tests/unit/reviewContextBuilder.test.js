import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  SCHEMA,
  compareFacts,
  computeFacts,
  parseManifest,
  renderAutoBody,
  renderContext,
  sha256,
} from '../../scripts/build_review_context.mjs';

const ROOT = process.cwd();
test('explicit body adapters count nested paragraphs and root sentences without losing flags', () => {
  const original = fixtureSession();
  for (const body of [
    { transcript: { paragraphs: original.paragraphs } },
    { sentences: original.paragraphs[0].sentences },
  ]) {
    const s = { ...original, ...body }; delete s.paragraphs;
    sentsFlag(s);
    const facts = computeFacts(s);
    assert.equal(facts.sentences, 2);
    assert.equal(facts.paragraphs, body.sentences ? null : 1);
    assert.deepEqual(facts.reviewNeededIds, ['seg-0001']);
  }
  function sentsFlag(s) {
    const row = (s.sentences || s.transcript.paragraphs[0].sentences)[0];
    row.reviewNeeded = false; row.reviewRequired = true;
  }
});

test('unknown, ambiguous, empty and malformed body schemas cannot produce a zero context', () => {
  for (const body of [ {}, null, [], { transcript: {} }, { paragraphs: [] },
    { sentences: [] }, { paragraphs: [{ sentences: [] }] },
    { paragraphs: null }, { paragraphs: [{}] }, { sentences: [null] },
    { sentences: [{ id: 'x', text: '' }] },
    { sentences: [{ id: 'x', text: 'ok' }, { id: 'x', text: 'duplicate' }] },
    { ...fixtureSession(), sentences: [] },
    { ...fixtureSession(), transcript: { paragraphs: [] } },
  ]) assert.throws(() => computeFacts(body), /schema|paragraph|sentence/i);
});
const SCRIPT = path.join(ROOT, 'scripts/build_review_context.mjs');
const SESSION_03 = 'courses/20261129-朝聖正行開示/sessions/session_03.json';

function fixtureSession(overrides = {}) {
  return {
    sessionId: '99',
    lastUpdated: '2026-12-01 10:00',
    publicationState: 'candidate-review-required',
    paragraphs: [
      {
        id: 'p-001',
        sentences: [
          { id: 'seg-0001', text: '第一句。', start: 0, end: 1, reviewNeeded: true, reviewNote: '待核' },
          { id: 'seg-0002', text: '第二句。', start: 1, end: 2, reviewNeeded: false },
        ],
      },
    ],
    qualityReview: {
      reviewPage: 'lecture_99_quality_review.html',
      readerNotice: '本講為待閱校版，未經人工逐句聽核，讀者須以音檔為準；待核句列於品質頁。',
      typoCorrections: { rules: [{}, {}] },
      audioWindows: [{}, {}],
      sourceDivergences: [{start: 0, end: 1}],
      humanListened: null,
      humanProofread: false,
    },
    ...overrides,
  };
}

test('renderContext → parseManifest → compareFacts round-trips without differences', () => {
  const session = fixtureSession();
  const bytes = Buffer.from(JSON.stringify(session));
  const facts = computeFacts(session, {
    relPath: 'courses/x/sessions/session_99.json',
    sessionBytes: bytes,
    tree: 'abc123',
    changedFiles: ['courses/x/sessions/session_99.json'],
  });
  facts.title = '單元測試';
  facts.bodySha256 = sha256(renderAutoBody(facts));
  const md = renderContext(facts, { body: '說明段。' });
  const parsed = parseManifest(md);
  assert.equal(parsed.schema, SCHEMA);
  assert.deepEqual(compareFacts(parsed, facts), []);
  assert.match(md, /句數：2/);
  assert.match(md, /reviewNeeded 句數：1/);
});

test('a changed sentence makes the context stale, and the diff names the field', () => {
  const session = fixtureSession();
  const bytes = Buffer.from(JSON.stringify(session));
  const facts = computeFacts(session, { relPath: 'courses/x/sessions/session_99.json', sessionBytes: bytes });
  const manifest = parseManifest(renderContext(facts));

  const edited = fixtureSession();
  edited.paragraphs[0].sentences.push({ id: 'seg-0003', text: '第三句。', start: 2, end: 3, reviewNeeded: true });
  const after = computeFacts(edited, {
    relPath: 'courses/x/sessions/session_99.json',
    sessionBytes: Buffer.from(JSON.stringify(edited)),
  });

  const diffs = compareFacts(manifest, after);
  const joined = diffs.join('\n');
  assert.ok(diffs.length > 0, 'expected stale context to be detected');
  assert.match(joined, /sentences：/);
  assert.match(joined, /reviewNeededIds：/);
});

test('a missing manifest is reported instead of silently passing', () => {
  const facts = computeFacts(fixtureSession(), { relPath: 'x.json' });
  assert.equal(parseManifest('# no manifest here'), null);
  assert.deepEqual(compareFacts(null, facts), ['manifest 缺失或無法解析']);
});

test('CLI verifies the generated context and rejects a tampered number', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-')), 'ctx.md');
  execFileSync('node', [SCRIPT, '--course', '20261129-朝聖正行開示', '--session', '03', '--out', out], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const ok = execFileSync('node', [SCRIPT, '--verify', out], { cwd: ROOT, encoding: 'utf8' });
  assert.match(ok, /CONTEXT_VERIFIED/);

  const text = fs.readFileSync(out, 'utf8');
  const manifest = parseManifest(text);
  assert.equal(manifest.sentences, 321);
  fs.writeFileSync(out, text.replace(/"sentences": 321/, '"sentences": 999'));
  let failed = false;
  try {
    execFileSync('node', [SCRIPT, '--verify', out], { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    failed = true;
    assert.equal(err.status, 1);
    assert.match(String(err.stderr), /CONTEXT_STALE/);
    assert.match(String(err.stderr), /sentences：/);
  }
  assert.ok(failed, 'tampered manifest must fail verification');
});

test('the real session 03 context is generated from the index, not hand-written', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-')), 'ctx03.md');
  execFileSync('node', [SCRIPT, '--course', '20261129-朝聖正行開示', '--session', '03', '--out', out], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const manifest = parseManifest(fs.readFileSync(out, 'utf8'));
  assert.equal(manifest.sessionPath, SESSION_03);
  assert.equal(manifest.paragraphs, 75);
  assert.equal(manifest.sentences, 321);
  assert.equal(manifest.reviewNeeded, 38);
  assert.equal(manifest.reviewNeededIds.length, 38);
  assert.equal(manifest.reviewPage, 'lecture_03_quality_review.html');
  assert.equal(manifest.sentenceCorrections, 87);
});

test('the repo review gate refuses a context whose facts no longer match the index', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-'));
  const fresh = path.join(dir, 'fresh.md');
  execFileSync('node', [SCRIPT, '--course', '20261129-朝聖正行開示', '--session', '03', '--out', fresh], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  const stale = path.join(dir, 'stale.md');
  fs.writeFileSync(stale, fs.readFileSync(fresh, 'utf8').replace(/"sentences": 321/, '"sentences": 320'));

  const py = (file) =>
    execFileSync(
      'python3',
      [
        '-c',
        [
          'import importlib.util, pathlib, sys',
          'spec = importlib.util.spec_from_file_location("rev", sys.argv[1])',
          'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
          'm.assert_context_facts(pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]))',
          'print("ACCEPTED")',
        ].join('\n'),
        path.join(ROOT, 'scripts/transcription-codex-review.py'),
        ROOT,
        file,
      ],
      { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' }
    );

  // Quoting the marker in prose (backticks, not line start) must not trigger
  // verification: only a context that actually carries a manifest block does.
  const prose = path.join(dir, 'prose.md');
  fs.writeFileSync(prose, '說明：本 context 由 `<!-- REVIEW_CONTEXT_MANIFEST ... -->` 產生。\n');
  assert.match(py(prose), /ACCEPTED/);
  assert.match(py(fresh), /ACCEPTED/);
  let refused = false;
  try {
    py(stale);
  } catch (err) {
    refused = true;
    assert.notEqual(err.status, 0);
    assert.match(String(err.stderr), /context facts do not match the staged revision/);
  }
  assert.ok(refused, 'stale context must be refused by the repo review gate');
});

/** A throwaway git repo with one course, so index-vs-worktree rules are testable. */
function makeTempRepo({ ledgerRules = 5 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ctxrepo-'));
  const write = (rel, body) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  };
  write(
    'courses/catalog.json',
    JSON.stringify({ courses: [{ id: 'temp-course', path: 'courses/temp-course', publicationState: 'candidate-review-required' }] })
  );
  write(
    'courses/temp-course/sessions/session_01.json',
    JSON.stringify({
      paragraphs: [{ sentences: [{ id: 'seg-0001', text: '一句。', start: 0, end: 1, reviewNeeded: true, reviewNote: '待聽核' }] }],
      publicationState: 'published',
      qualityReview: { reviewPage: 'lecture_01_quality_review.html', readerNotice: '這是一段夠長的讀者提示文字，用來說明本講仍待人工聽核。' },
    })
  );
  write(
    'reviews/evidence/temp-course/session_01_build/correction_ledger.json',
    JSON.stringify({ counts: { sentenceCorrections: 3, lexicalCorrections: 2, scriptOrPunctuationOnly: 1, rules: ledgerRules } })
  );
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  git('init', '-q');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A');
  git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
  return { root, write, git };
}

test('CLI generates and verifies alternative body schemas and refuses unknown bodies', () => {
  const {root, write, git} = makeTempRepo();
  const rel = 'courses/temp-course/sessions/session_01.json';
  const out = path.join(root, 'adapter.md');
  for (const body of [
    { transcript: { paragraphs: fixtureSession().paragraphs } },
    { sentences: fixtureSession().paragraphs[0].sentences },
  ]) {
    write(rel, JSON.stringify(body)); git('add', rel);
    execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'HEAD', '--out', out], {cwd: root});
    assert.equal(parseManifest(fs.readFileSync(out, 'utf8')).reviewNeeded, 1);
    assert.match(execFileSync('node', [SCRIPT, '--verify', out], {cwd: root, encoding: 'utf8'}), /CONTEXT_VERIFIED/);
  }
  write(rel, '{}'); git('add', rel);
  assert.throws(() => execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'HEAD'],
    {cwd: root, stdio: 'pipe'}), err => err.status === 2 && /schema/.test(String(err.stderr)));
});

test('the ledger is read from the index, not from a modified worktree copy', () => {
  const { root, write, git } = makeTempRepo({ ledgerRules: 5 });
  // Worktree edit only: the staged ledger still says 5 rules.
  write('reviews/evidence/temp-course/session_01_build/correction_ledger.json', JSON.stringify({ counts: { rules: 99 } }));
  git('add', 'courses/catalog.json');
  const out = path.join(root, 'ctx.md');
  execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'HEAD', '--out', out], { cwd: root, encoding: 'utf8' });
  const manifest = parseManifest(fs.readFileSync(out, 'utf8'));
  assert.equal(manifest.rules, 5, 'unstaged ledger edit must not leak into the context');
  assert.equal(manifest.ledgerSource, 'index');
  // Effective state comes from catalog.json, not the session's own field.
  assert.equal(manifest.publicationState, 'candidate-review-required');
  assert.equal(manifest.sessionPublicationState, 'published');
});

test('editing the readable numbers while leaving the manifest intact fails verification', () => {
  const { root } = makeTempRepo();
  const out = path.join(root, 'ctx.md');
  execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'HEAD', '--out', out], { cwd: root, encoding: 'utf8' });
  assert.match(execFileSync('node', [SCRIPT, '--verify', out, '--base', 'HEAD'], { cwd: root, encoding: 'utf8' }), /CONTEXT_VERIFIED/);

  const tampered = fs.readFileSync(out, 'utf8').replace('- 句數：1', '- 句數：99');
  fs.writeFileSync(out, tampered);
  let failed = false;
  try {
    execFileSync('node', [SCRIPT, '--verify', out, '--base', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    failed = true;
    assert.equal(err.status, 1);
    assert.match(String(err.stderr), /正文與 index 重算結果不符/);
  }
  assert.ok(failed, 'a hand-edited body must not verify');
});

test('an unusable --base fails instead of claiming there are no staged changes', () => {
  const { root } = makeTempRepo();
  const out = path.join(root, 'ctx.md');
  let status = 0;
  let err = '';
  try {
    execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'no-such-base', '--out', out], {
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    });
  } catch (e) {
    status = e.status;
    err = String(e.stderr);
  }
  assert.equal(status, 2);
  assert.match(err, /無法用 no-such-base 取得 staged 變更清單/);
  assert.equal(fs.existsSync(out), false, 'no context may be written when the base is unusable');
});

test('an unstaged catalog redirect cannot change which course the context reads', () => {
  const { root, write } = makeTempRepo();
  // Worktree-only: the staged catalog still maps temp-course to courses/temp-course.
  write(
    'courses/catalog.json',
    JSON.stringify({ courses: [{ id: 'temp-course', path: 'courses/elsewhere', publicationState: 'published' }] })
  );
  write('courses/elsewhere/sessions/session_01.json', JSON.stringify({ paragraphs: [{ sentences: [] }] }));
  const out = path.join(root, 'ctx.md');
  execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'HEAD', '--out', out], {
    cwd: root,
    encoding: 'utf8',
  });
  const manifest = parseManifest(fs.readFileSync(out, 'utf8'));
  assert.equal(manifest.sentences, 1, 'the staged catalog path (courses/temp-course) must win');
  assert.equal(manifest.publicationState, 'candidate-review-required');
});

test('the generation base is bound into the manifest and reused by --verify', () => {
  const { root } = makeTempRepo();
  const out = path.join(root, 'ctx.md');
  execFileSync('node', [SCRIPT, '--course', 'temp-course', '--session', '01', '--base', 'HEAD', '--out', out], {
    cwd: root,
    encoding: 'utf8',
  });
  const manifest = parseManifest(fs.readFileSync(out, 'utf8'));
  assert.equal(manifest.base, 'HEAD', 'the base must be recorded, not implied');

  // No --base on verify: it must use the manifest base, not origin/main (absent here).
  assert.match(execFileSync('node', [SCRIPT, '--verify', out], { cwd: root, encoding: 'utf8' }), /CONTEXT_VERIFIED/);

  // And the review gate must forward that base when it calls --verify. It resolves
  // the verifier from the repo under review, so give the temp repo that script.
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(root, 'scripts', 'build_review_context.mjs'));
  const accepted = execFileSync(
    'python3',
    [
      '-c',
      'import importlib.util, pathlib, sys\n'
        + 'spec = importlib.util.spec_from_file_location("rev", sys.argv[1])\n'
        + 'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)\n'
        + 'm.assert_context_facts(pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]))\n'
        + 'print("ACCEPTED")',
      path.join(ROOT, 'scripts/transcription-codex-review.py'),
      root,
      out,
    ],
    { cwd: root, encoding: 'utf8' }
  );
  assert.match(accepted, /ACCEPTED/);
});

 test('reviewRequired uses OR semantics and boolean validation', () => {
  const s = fixtureSession();
  s.paragraphs[0].sentences[0].reviewNeeded = false;
  s.paragraphs[0].sentences[0].reviewRequired = true;
  assert.deepEqual(computeFacts(s).reviewNeededIds, ['seg-0001']);
  for (const key of ['reviewNeeded', 'reviewRequired']) {
    for (const value of ['true', 1, null]) {
      const bad = fixtureSession(); bad.paragraphs[0].sentences[0][key] = value;
      assert.throws(() => computeFacts(bad), /boolean/);
    }
  }
});
 test('nested divergences, explicit legacy, conflicts, and real session', () => {
  const s = fixtureSession(); delete s.qualityReview.sourceDivergences;
  s.qualityReview.consolidatedReview = { sourceDivergences: [{start: 0, end: 1, note: 'a'}, {start: 1, end: 2, note: 'b'}] };
  assert.equal(computeFacts(s).sourceDivergences, 2);
  s.qualityReview.sourceDivergences = [{start: 0, end: 1, note: 'a'}, {start: 1, end: 2, note: 'b'}];
  assert.equal(computeFacts(s).sourceDivergences, 2);
  s.qualityReview.sourceDivergences = [{note: 'different'}, {note: 'b'}];
  assert.throws(() => computeFacts(s), /sourceDivergences/);
  s.qualityReview.sourceDivergences = null;
  assert.throws(() => computeFacts(s), /sourceDivergences/);
  const real = JSON.parse(fs.readFileSync(path.join(ROOT, SESSION_03), 'utf8'));
  assert.equal(computeFacts(real).sourceDivergences, 6);
});
