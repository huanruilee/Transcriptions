#!/usr/bin/env node
/**
 * Review-disclosure gate for transcript sessions.
 *
 * Machine checks: pending count/state, real public page with IDs and full
 * explanations, substantive reader notice, and honest listening/reading scope.
 * Static HTML/CSS subset checks never replace real-browser verification.
 *
 * Usage:
 *   node scripts/audit_review_disclosure.mjs --file courses/<c>/sessions/session_03.json
 *   node scripts/audit_review_disclosure.mjs --changed-since origin/main
 *   node scripts/audit_review_disclosure.mjs --all            # inventory, warnings only
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { flattenSentences, needsReview, computeFacts, pendingMetadata } from './build_review_context.mjs';

/** App.vue only links `publications/<name>` when the name matches this shape. */
export const REVIEW_PAGE_RE = /^lecture_[0-9]+[AB]?_quality_review\.html$/;
export const READER_NOTICE_MIN_CHARS = 40;
/** Publication states where the pending-review page is mandatory. */
const PENDING_STATES = new Set(['candidate-review-required']);

function isPendingState(state) {
  return PENDING_STATES.has(String(state || ''));
}

/**
 * Evaluate one session. Pure: the caller supplies the resolved paths.
 * Returns { pass, errors, warnings, stats }.
 */
/**
 * Static text candidate extraction, NOT computed browser visibility.
 * Unknown styles fail closed; this gate never replaces browser verification.
 *
 * Comments, script/style/template/noscript bodies and every tag+attribute are
 * dropped. Text is traversed from an HTML5-parsed tree so browser repairs and
 * ancestor visibility cannot be spoofed by literal end tags.
 */
export function readerVisibleText(html) {
  const src = String(html);
  const browserRequired = reason => {
    throw new Error(`BROWSER_VERIFICATION_REQUIRED: ${reason}; static gate cannot establish visibility. Use plain static disclosure and the audited presentation stylesheet, then verify all pending IDs and source details in a real browser (including responsive viewports).`);
  };
  // Exact, manually inspected presentation-only stylesheet used by session03.
  // This is deliberately NOT a CSS parser or a property-name allowlist: even
  // innocuous properties can hide text via values/cascade/layout. Any change,
  // @rule, selector variant or external sheet requires renewed browser review.
  const auditedPresentation = 'body{font:18px/1.8 system-ui;max-width:900px;margin:2rem auto;padding:0 1rem;color:#25312c;background:#faf9f5}article{border-top:1px solid #bbb;padding:1rem 0}h1{font-size:1.4rem}h2{font-size:1.05rem}a{color:#285f4a}';
  if (/<\?xml-stylesheet\b/i.test(src)) browserRequired('external XML stylesheet');
  const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'area', 'base', 'col', 'embed', 'param', 'track', 'wbr']);
  // Opaque text is never public disclosure.
  const OPAQUE = new Set(['script', 'style', 'template', 'noscript', 'title',
    'iframe', 'object', 'canvas', 'video', 'audio']);
  // Attribute values are entity-decoded by the HTML parser before CSS sees them:
  // `style="display&#58;none"` really does hide the element.
  const NAMED = { colon: ':', semi: ';', nbsp: ' ', quot: '"', apos: "'", amp: '&', lt: '<', gt: '>' };
  const decodeEntities = value =>
    String(value).replace(/&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([a-zA-Z][a-zA-Z0-9]*));/g, (all, dec, hex, name) => {
      if (dec) return String.fromCodePoint(Number(dec));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      const hit = NAMED[String(name).toLowerCase()];
      return hit === undefined ? all : hit;
    });

  /** Parse a tag's attributes so `title=" hidden"` is not mistaken for `hidden`. */
  const parseAttrs = attrs => {
    const map = new Map();
    const re = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]*)))?/g;
    let a;
    while ((a = re.exec(attrs))) {
      const name = a[1].toLowerCase();
      if (!map.has(name)) map.set(name, a[2] ?? a[3] ?? a[4] ?? '');
    }
    return map;
  };

  const isHidden = a => {
    if (a.has('hidden')) return true; // boolean attribute: any value hides
    if (decodeEntities(a.get('aria-hidden') ?? '').trim().toLowerCase() === 'true') return true;
    // CSS comments may sit inside the declaration: `display:/**/none` still hides.
    const css = decodeEntities(a.get('style') ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    // Match real declaration names: `--display:none` is a custom property and hides nothing.
    let hidden = false;
    for (const decl of css.split(';')) {
      if (!decl.trim()) continue;
      const at = decl.indexOf(':');
      if (at === -1) browserRequired('unsupported inline style syntax');
      const prop = decl.slice(0, at).trim().toLowerCase();
      // CSS allows whitespace in the priority: `none ! important` is still none.
      const value = decl.slice(at + 1).trim().toLowerCase().replace(/!\s*important\s*$/, '').trim();
      // Only the existing, explicitly tested inline forms are supported. Do not
      // pretend that a partial CSS interpreter can prove arbitrary text visible.
      if ((prop === 'display' && value === 'none') ||
          (prop === 'visibility' && ['hidden', 'collapse'].includes(value))) {
        hidden = true;
      } else if (!((prop === 'color' && value === 'red') ||
                   (prop === '--display' && value === 'none') ||
                   (prop === '--visibility' && value === 'hidden'))) {
        browserRequired(`unsupported inline style: ${prop}`);
      }
    }
    return hidden;
  };

  // Only inert semantics; unknown HTML can alter layout just as unknown CSS can.
  const tags = new Set(('html head body title meta link style noscript a abbr article aside b bdi blockquote br caption cite code col colgroup dd del details dfn div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i ins kbd li main mark nav ol p pre q s samp section small span strong sub summary sup table tbody td th thead time tr u ul var wbr').split(' '));
  const common = new Set(['id', 'class', 'title', 'lang', 'hidden', 'aria-hidden', 'style']);
  const semantic = {html: ['xmlns'], meta: ['charset', 'name', 'content'],
    link: ['rel', 'href'], a: ['href', 'target', 'rel'], details: ['open']};
  const validate = (name, a) => {
    if (!tags.has(name)) browserRequired(`unsupported element <${name}>`);
    for (const [key, value] of a) {
      if (!(common.has(key) || key.startsWith('data-') || key.startsWith('aria-') ||
            semantic[name]?.includes(key)) || /^\s*javascript:/i.test(decodeEntities(value))) {
        browserRequired(`unsupported attribute ${name}.${key}`);
      }
    }
    isHidden(a); // Validate styles even in opaque or hidden subtrees.
  };
  // Scan only to enforce the restricted styles/elements; returned text comes
  // from the HTML5 parsed tree, never a hand-maintained visibility stack.
  let last = 0;
  const tagRe = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let m;
  while ((m = tagRe.exec(src))) {
    last = tagRe.lastIndex;
    if (m[0].startsWith('<!--')) {
      // An unterminated comment runs to EOF and renders nothing.
      if (!m[0].endsWith('-->')) {
        last = src.length;
        break;
      }
      continue;
    }
    const closing = m[1] === '/';
    const name = String(m[2]).toLowerCase();
    const attrs = m[3] || '';
    // Selection, fallback, foreign content and executable rendering are outside
    // this static extractor, even when other text happens to list all the IDs.
    if (!closing) validate(name, parseAttrs(attrs));
    if (!closing && name === 'link') {
      const a = parseAttrs(attrs);
      if (decodeEntities(a.get('rel') ?? '').toLowerCase().split(/\s+/).includes('stylesheet')) {
        browserRequired('linked stylesheet cannot be evaluated statically');
      }
    }
    if (!closing && name === 'style') {
      const end = src.slice(last).match(/<\/style\s*>/i);
      if (!end || src.slice(last, last + end.index).trim() !== auditedPresentation) {
        browserRequired('unsupported stylesheet (including visibility-affecting rules)');
      }
    }
    // Only void elements are self-closing in HTML: `<div hidden/>` stays open, so
    // treating the trailing slash as self-closing would expose its hidden subtree.
    const selfClosing = VOID.has(name);
    if (OPAQUE.has(name)) {
      if (!closing && !selfClosing) {
        const close = new RegExp(`</${name}\\s*>`, 'i');
        const rest = src.slice(last);
        const hit = rest.match(close);
        if (hit) {
          last += hit.index + hit[0].length;
          tagRe.lastIndex = last;
        } else {
          // Unclosed `<script>` swallows the rest of the document in a browser:
          // nothing after it is readable, so nothing after it counts as listed.
          last = src.length;
          break;
        }
      }
      continue;
    }
  }
  // JSDOM is already a locked devDependency. No scripts, network resources or
  // browsing context are enabled: it supplies HTML5 tree construction only.
  const dom = new JSDOM(src);
  const out = [];
  const visit = node => {
    if (node.nodeType === 3) { out.push(node.data); return; }
    if (node.nodeType !== 1) return;
    const name = node.localName;
    const a = new Map([...node.attributes].map(attr => [attr.name, attr.value]));
    if (OPAQUE.has(name) || isHidden(a)) return;
    if (name === 'details' && !a.has('open')) {
      const summary = [...node.children].find(child => child.localName === 'summary');
      if (summary) visit(summary);
      return;
    }
    for (const child of node.childNodes) visit(child);
  };
  try {
    for (const node of dom.window.document.querySelectorAll('*')) {
      validate(node.localName, new Map([...node.attributes].map(a => [a.name, a.value])));
      if ((node.localName === 'style' && node.textContent.trim() !== auditedPresentation) ||
          (node.localName === 'link' && node.rel.toLowerCase().split(/\s+/).includes('stylesheet'))) {
        browserRequired('unsupported parsed stylesheet');
      }
    }
    visit(dom.window.document.documentElement); return out.join(' ');
  }
  finally { dom.window.close(); }
}

/** Whole-token match: `seg-0001` must not be satisfied by `seg-00011`. */
export function mentionsId(text, id) {
  const escaped = String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(String(text));
}

export function evaluateDisclosure(session, options = {}) {
  const {
    rootDir = process.cwd(),
    sessionRelPath = null,
    coursePath = null,
    publicationState = null,
  } = options;

  const errors = [];
  const warnings = [];
  let sents, facts;
  try { facts = computeFacts(session); sents = flattenSentences(session); }
  catch (err) {
    return { pass: false, errors: [err.message], warnings, stats: {
      sessionFile: sessionRelPath, sentences: null, reviewNeeded: null,
    } };
  }
  const qr = session.qualityReview || {};
  const flagged = sents.filter(s => {
    try { return needsReview(s); }
    catch (err) {
      errors.push(err.message);
      return s.reviewNeeded === true || s.reviewRequired === true;
    }
  });
  const flaggedIds = flagged.map(s => String(s.id));
  const uncertain = sents.filter(s => s.uncertainty);
  const disclosureIds = [...new Set([...flaggedIds, ...uncertain.map(s => s.id)])];
  const { gaps } = pendingMetadata(session);
  const divergences = qr.consolidatedReview?.sourceDivergences ?? qr.sourceDivergences ?? [];
  const sourcePending = (facts.sourceDivergences || 0) + facts.untranscribedGaps + facts.uncertainty;
  const hasPending = flaggedIds.length > 0 || sourcePending > 0;
  const pending = isPendingState(publicationState ?? session.publicationState);

  // E1 — declared count must match the sentences actually flagged.
  if (typeof qr.reviewNeededCount === 'number' && qr.reviewNeededCount !== flaggedIds.length) {
    errors.push(
      `reviewNeededCount=${qr.reviewNeededCount} 與實際 reviewNeeded 句數 ${flaggedIds.length} 不符`
    );
  }

  // E2/E3 — a pending-review session must point at a real, linkable page.
  const reviewPage = qr.reviewPage ? String(qr.reviewPage).trim() : '';
  let pageText = null;
  if (reviewPage) {
    if (!REVIEW_PAGE_RE.test(reviewPage)) {
      errors.push(`reviewPage 檔名不符 reader 白名單 ${REVIEW_PAGE_RE}：${reviewPage}`);
    }
    if (!coursePath) {
      errors.push('無法解析 coursePath，不能驗證 reviewPage 是否存在');
    } else {
      const abs = path.join(rootDir, coursePath, 'publications', reviewPage);
      if (!fs.existsSync(abs)) {
        errors.push(`reviewPage 檔案不存在：${coursePath}/publications/${reviewPage}`);
      } else {
        pageText = fs.readFileSync(abs, 'utf8');
      }
    }
  } else if (hasPending) {
    errors.push(`${flaggedIds.length} 句待核，但未宣告 qualityReview.reviewPage（讀者無法在頁面上看到待核清單）`);
  }

  // E2b — pending sentences and a non-pending publicationState are incompatible:
  // flipping the catalog state away from candidate-review-required must not be a
  // way to downgrade the disclosure requirements to warnings.
  const state = publicationState ?? session.publicationState ?? null;
  // Contradictory metadata is itself a defect: a candidate catalog entry over a
  // published session (or the reverse) means nobody knows what readers get.
  const catalogState = publicationState ?? null;
  const ownState = session.publicationState ?? null;
  if (catalogState && ownState && catalogState !== ownState) {
    errors.push(
      `catalog publicationState=${catalogState} 與 session publicationState=${ownState} 不一致：先確定這堂課實際狀態`
    );
  }
  if (hasPending && !pending) {
    errors.push(
      `${flaggedIds.length} 句待核、${sourcePending} unresolved source conditions 但 publicationState=${state ?? '(未設定)'}（不是 candidate-review-required）：待閱狀態與揭露不一致`
    );
  }

  // E4 — the page must actually reference every flagged sentence. Substring
  // matching is too weak: an id inside an HTML comment, a <script> block, or a
  // longer id (seg-0001 inside seg-00011) would pass without the reader seeing it.
  if (pageText !== null && hasPending) {
    let visible = '';
    try { visible = readerVisibleText(pageText); }
    catch (err) { errors.push(err.message); }
    warnings.push('Static disclosure gate only; not a replacement for browser visibility verification.');
    // Conservative exact witnesses after whitespace normalization, NOT semantic
    // equivalence or proof of browser visibility. Check each sentence, not a
    // note→ID map: distinct IDs may carry the same explanation.
    const normalized = value => String(value).replace(/\s+/g, ' ').trim();
    for (const s of flagged) {
      const note = [s.reviewNote, s.uncertainty].find(v => typeof v === 'string' && v.trim());
      if (!note || !normalized(visible).includes(normalized(note))) {
        errors.push(`BROWSER_VERIFICATION_REQUIRED: review explanation for ${s.id} is not proven visible; publish its full reviewNote (or uncertainty fallback) as plain text, then verify in a browser.`);
      }
    }
    const missing = disclosureIds.filter(id => !mentionsId(visible, id));
    if (missing.length) {
      errors.push(
        `reviewPage 未列出 ${missing.length} 句待核 id：${missing.slice(0, 10).join('、')}${missing.length > 10 ? '…' : ''}`
      );
    }
  }

  // Exact plain-text witnesses only; overlaps or private JSON prove nothing.
  if (pageText !== null && sourcePending > 0) {
    let visible = '';
    try { visible = readerVisibleText(pageText); } catch (err) { errors.push(err.message); }
    const normalized = value => String(value).replace(/\s+/g, ' ').trim();
    for (const s of uncertain) {
      if (typeof s.uncertainty !== 'string' || !normalized(s.uncertainty) ||
          !normalized(visible).includes(normalized(s.uncertainty))) {
        errors.push(`BROWSER_VERIFICATION_REQUIRED: uncertainty for ${s.id} is not proven visible; publish its full pending explanation and verify in a browser.`);
      }
    }
    for (const [kind, entries] of [['sourceDivergences', divergences], ['untranscribedGaps', gaps]]) {
      for (const entry of entries) {
        const range = `${entry.start}–${entry.end}s`;
        const note = typeof entry.note === 'string' ? normalized(entry.note) : '';
        if (!visible.includes(range) || !note || !normalized(visible).includes(note)) {
          errors.push(`BROWSER_VERIFICATION_REQUIRED: ${kind} ${range} lacks proven visible range and pending explanation; publish both as plain text (including orphan gaps), then verify source details in a browser. Private metadata or overlapping flagged IDs are not disclosure.`);
        }
      }
    }
  }

  // E5 — each flagged sentence needs public text the reader can actually read.
  const noPublicText = flagged.filter(s => !String(s.reviewNote || '').trim() && !String(s.uncertainty || '').trim());
  if (noPublicText.length) {
    errors.push(
      `${noPublicText.length} 句標了 reviewNeeded 卻沒有 reviewNote/uncertainty：${noPublicText
        .slice(0, 10)
        .map(s => s.id)
        .join('、')}${noPublicText.length > 10 ? '…' : ''}`
    );
  }

  // E6 — the reader notice must exist once anything is pending.
  const notice = String(qr.readerNotice || '').trim();
  if (hasPending) {
    if (notice.length < READER_NOTICE_MIN_CHARS) {
      errors.push(
        `readerNotice 缺失或過短（${notice.length} < ${READER_NOTICE_MIN_CHARS} 字），讀者看不到待閱狀態說明`
      );
    }
  }

  // E7 — reading is not listening. Exact optional qualityReview.readingConfirmation:
  // {schema:'human-reading-confirmation/v1', scope:'reading-only',
  //  provenance:{reviewer:<nonblank string>, evidence:<nonblank record reference>}}.
  // No extra keys (unknown scope/evidence semantics fail closed). This records a
  // supplied reading attestation, NOT verified identity, inspected evidence,
  // full-audio coverage, resolved source uncertainty, final approval or release.
  // It never clears flags or waives E1–E6 or any strict final/release gate.
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const exact = (v, keys) => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
  const text = v => typeof v === 'string' && v.trim().length > 0;
  const confirmation = qr.readingConfirmation;
  const validReading = exact(confirmation, ['schema', 'scope', 'provenance']) &&
    confirmation.schema === 'human-reading-confirmation/v1' && confirmation.scope === 'reading-only' &&
    exact(confirmation.provenance, ['reviewer', 'evidence']) &&
    text(confirmation.provenance.reviewer) && text(confirmation.provenance.evidence);
  if ((qr.humanProofread === true || Object.hasOwn(qr, 'readingConfirmation')) && !validReading) {
    errors.push('humanProofread requires valid readingConfirmation reading-only scope and nonempty provenance');
  }
  // No scoped listening schema is defined: remain conservative for humanListened.
  if (qr.humanListened === true && hasPending) {
    errors.push(`humanListened=true 但仍有 ${flaggedIds.length} 句 reviewNeeded/reviewRequired、${sourcePending} unresolved source conditions（狀態自相矛盾）`);
  }

  return {
    pass: errors.length === 0,
    errors,
    warnings,
    stats: {
      sessionFile: sessionRelPath,
      publicationState: publicationState ?? session.publicationState ?? null,
      sentences: sents.length,
      reviewNeeded: flaggedIds.length,
      sourceDivergences: facts.sourceDivergences,
      untranscribedGaps: facts.untranscribedGaps,
      uncertainty: facts.uncertainty,
      reviewPage: reviewPage || null,
      readerNoticeChars: notice.length,
    },
  };
}

// ---------------------------------------------------------------- CLI plumbing

function git(rootDir, args) {
  // core.quotePath=false: otherwise non-ASCII paths come back as \346\270... and
  // every regex over changed files silently misses them.
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function coursePathFor(rootDir, relPath) {
  const norm = relPath.replace(/\\/g, '/');
  try {
    const catalog = JSON.parse(fs.readFileSync(path.join(rootDir, 'courses/catalog.json'), 'utf8'));
    const hit = (catalog.courses || []).find(c => c.path && norm.startsWith(`${c.path}/`));
    if (hit?.path) return { coursePath: hit.path, publicationState: hit.publicationState ?? null };
  } catch {
    /* fall back to the path shape below */
  }
  const m = norm.match(/^(courses\/[^/]+)\//);
  return { coursePath: m ? m[1] : null, publicationState: null };
}

const SESSION_RE = /^courses\/[^/]+\/sessions\/session_[^/]+\.json$/;

function changedFiles(rootDir, ref) {
  // Union of the committed range and the worktree/index state: a PR is the first,
  // a local pre-commit run is the second, and neither alone is complete.
  const attempts = [
    ['diff', '--name-only', `${ref}...HEAD`],
    ['diff', '--name-only', ref, 'HEAD'],
    ['diff', '--name-only', ref],
  ];
  const files = new Set();
  let ok = false;
  for (const args of attempts) {
    try {
      const out = git(rootDir, args).trim();
      ok = true; // only after the command actually succeeded
      for (const f of out.split('\n').filter(Boolean)) files.add(f);
    } catch {
      /* try the next form */
    }
  }
  if (!ok) throw new Error(`無法用 ${ref} 取得變更清單（base ref 無效或 git 不可用）`);
  return [...files].sort();
}

function sessionsInCourse(rootDir, coursePath) {
  const dir = path.join(rootDir, coursePath, 'sessions');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(f => /^session_.+\.json$/.test(f))
    .map(f => `${coursePath}/sessions/${f}`)
    .sort();
}

function sessionReferencesPage(rootDir, rel, page) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(rootDir, rel), 'utf8'));
    return String(s.qualityReview?.reviewPage || '') === page;
  } catch {
    return true; // unreadable session: keep it in scope rather than skip it
  }
}

/** Courses whose catalog publicationState differs between `ref` and the index. */
function catalogChangedCourses(rootDir, ref) {
  // Compare the base against the WORKTREE, not the index: the audit reads session
  // files from the worktree (coursePathFor too), so scope and evaluation must use
  // the same revision or a worktree-only catalog edit escapes the gate.
  const read = rev => {
    try {
      if (rev === 'worktree') {
        const abs = path.join(rootDir, 'courses/catalog.json');
        return fs.existsSync(abs) ? JSON.parse(fs.readFileSync(abs, 'utf8')) : { courses: [] };
      }
      return JSON.parse(git(rootDir, ['show', `${ref}:courses/catalog.json`]));
    } catch {
      return { courses: [] };
    }
  };
  const stateOf = cat => new Map((cat.courses || []).map(c => [c.path || c.id, c.publicationState ?? null]));
  const before = stateOf(read(ref));
  const after = stateOf(read('worktree'));
  const changed = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(key) !== after.get(key)) changed.push(key);
  }
  return changed.filter(Boolean);
}

/**
 * Sessions in scope for a change set: the session files themselves, plus the
 * sessions a PR can break indirectly — deleting or editing a review page, or
 * changing a course's publicationState in catalog.json.
 */
function changedSessionFiles(rootDir, ref) {
  const files = changedFiles(rootDir, ref);
  // A deleted session is out of scope: the PR is removing it (and presumably its
  // page). Only sessions that still exist can owe readers a disclosure.
  const targets = new Set(files.filter(f => SESSION_RE.test(f) && fs.existsSync(path.join(rootDir, f))));

  for (const f of files) {
    const m = f.match(/^(courses\/[^/]+)\/publications\/([^/]+\.html)$/);
    if (!m) continue;
    for (const rel of sessionsInCourse(rootDir, m[1])) {
      if (sessionReferencesPage(rootDir, rel, m[2])) targets.add(rel);
    }
  }

  if (files.includes('courses/catalog.json')) {
    for (const coursePath of catalogChangedCourses(rootDir, ref)) {
      for (const rel of sessionsInCourse(rootDir, coursePath)) targets.add(rel);
    }
  }
  return [...targets].sort();
}

function allSessionFiles(rootDir) {
  const out = [];
  for (const dir of fs.readdirSync(path.join(rootDir, 'courses'), { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const sessionsDir = path.join(rootDir, 'courses', dir.name, 'sessions');
    if (!fs.existsSync(sessionsDir)) continue;
    for (const f of fs.readdirSync(sessionsDir)) {
      if (/^session_.+\.json$/.test(f)) out.push(`courses/${dir.name}/sessions/${f}`);
    }
  }
  return out.sort();
}

function argValues(argv, flag) {
  const out = [];
  argv.forEach((a, i) => {
    if (a === flag && argv[i + 1]) out.push(argv[i + 1]);
  });
  return out;
}

function argValue(argv, flag) {
  const v = argValues(argv, flag);
  return v.length ? v[v.length - 1] : null;
}

export function main(argv = process.argv.slice(2), rootDir = process.cwd()) {
  const asJson = argv.includes('--json');
  const all = argv.includes('--all');
  const changedSince = argValue(argv, '--changed-since');
  const files = argValues(argv, '--file');

  let targets = files;
  let inventory = false;
  let emptyScope = false;
  if (!targets.length && changedSince) {
    targets = changedSessionFiles(rootDir, changedSince);
    // A PR that touches no session is a legitimate, passing scope: the gate has
    // nothing to hold, and must not fail the required CI step with usage exit 2.
    if (!targets.length) emptyScope = true;
  }
  if (!targets.length && all) {
    targets = allSessionFiles(rootDir);
    inventory = true;
  }
  if (!targets.length && !emptyScope) {
    console.error('Usage: node scripts/audit_review_disclosure.mjs --file <session.json> [--file …] | --changed-since <ref> | --all [--json]');
    return 2;
  }
  if (emptyScope) {
    if (asJson) console.log(JSON.stringify({ checked: 0, failing: 0, results: [] }, null, 1));
    else console.log(`checked=0 failing=0（--changed-since ${changedSince} 沒有修改到的 session）`);
    return 0;
  }

  const results = [];
  for (const rel of targets) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs)) {
      results.push({ rel, pass: false, errors: [`檔案不存在：${rel}`], warnings: [], stats: {} });
      continue;
    }
    const session = JSON.parse(fs.readFileSync(abs, 'utf8'));
    const { coursePath, publicationState } = coursePathFor(rootDir, rel);
    const res = evaluateDisclosure(session, { rootDir, sessionRelPath: rel, coursePath, publicationState });
    results.push({ rel, ...res });
  }

  const failing = results.filter(r => !r.pass);
  if (asJson) {
    console.log(JSON.stringify({ checked: results.length, failing: failing.length, results }, null, 1));
  } else {
    for (const r of results) {
      const tag = r.pass ? 'PASS' : 'FAIL';
      const s = r.stats || {};
      console.log(
        `${tag} ${r.rel} — ${s.sentences ?? '?'} 句、待核 ${s.reviewNeeded ?? '?'}、page=${s.reviewPage ?? '無'}`
      );
      for (const e of r.errors || []) console.log(`  ERROR ${e}`);
      for (const w of r.warnings || []) console.log(`  WARN  ${w}`);
    }
    console.log(`\nchecked=${results.length} failing=${failing.length}${inventory ? ' (inventory mode: exit 0)' : ''}`);
  }

  if (inventory) return 0;
  return failing.length ? 1 : 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    process.exit(main());
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(2);
  }
}
