#!/usr/bin/env node
/**
 * Review-disclosure gate for transcript sessions.
 *
 * The 2026-11-29 course shipped a session whose 38 `reviewNeeded` sentences were
 * only reachable inside the session JSON: the reader UI showed the flags but had
 * no page listing them, and one Codex round was spent on exactly that. This gate
 * makes the disclosure requirements machine-checkable:
 *
 *   - `qualityReview.reviewNeededCount` matches the sentences actually flagged;
 *   - a pending-review session declares `qualityReview.reviewPage`, the file
 *     exists, and the page references every flagged sentence id;
 *   - every flagged sentence carries public text (`reviewNote` or `uncertainty`);
 *   - `qualityReview.readerNotice` exists and says something (>= 40 chars);
 *   - `humanListened: true` is not claimed while sentences are still flagged.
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
import { flattenSentences } from './build_review_context.mjs';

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
 * Text a reader can actually see.
 *
 * Comments, script/style/template/noscript bodies and every tag+attribute are
 * dropped, and element nesting is tracked on a stack so an element hidden by
 * `hidden`, `aria-hidden=true`, `display:none` or `visibility:hidden` hides its
 * whole subtree — an id that only lives in an attribute or inside a hidden
 * wrapper does not count as "listed for the reader".
 */
/**
 * Text a reader can see. Parsing is delegated to jsdom (a standards-compliant
 * HTML parser already in devDependencies) so implied end tags, table scoping,
 * foreign content and entity handling are the browser's, not an approximation.
 * Visibility is then decided by the rules below, and anything unresolved is
 * treated as hidden (fail closed).
 */
export function readerVisibleText(html) {
  /** Decode CSS character escapes: `\6e one` → `none`, `\:` → `:`. */
  const decodeCss = value =>
    String(value).replace(/\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?/g, (all, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/\\([^0-9a-fA-F\n])/g, '$1');

  // An escaped character stays inside the identifier token, so `block\20` is
  // the identifier "block " — never the `block` keyword.
  const isNameChar = ch => /[A-Za-z0-9_-]/.test(ch) || ch.codePointAt(0) > 0x7f;
  const decodeCssKeyword = value => {
    let safe = true;
    const text = String(value)
      .replace(/\\([0-9a-fA-F]{1,6})[ \t\n\r\f]?/g, (all, hex) => {
        const ch = String.fromCodePoint(parseInt(hex, 16));
        if (!isNameChar(ch)) safe = false;
        return ch;
      })
      .replace(/\\([^0-9a-fA-F\n])/g, (all, ch) => {
        if (!isNameChar(ch)) safe = false;
        return ch;
      });
    return { text, safe };
  };

  // CSS whitespace is space, tab, newline, CR and form feed only.
  const CSS_WS = '[ \\t\\n\\r\\f]';
  const cssTrim = s => String(s).replace(new RegExp(`^${CSS_WS}+|${CSS_WS}+$`, 'g'), '');
  const cssCollapse = s => String(s).split(new RegExp(`${CSS_WS}+`)).filter(Boolean).join(' ');

  const VISIBILITY_VALUES = new Set(['visible', 'hidden', 'collapse']);
  const DISPLAY_SINGLE = new Set(['none', 'block', 'inline', 'inline-block',
    'flex', 'inline-flex', 'grid', 'inline-grid', 'flow', 'flow-root',
    'contents', 'list-item', 'table', 'inline-table', 'ruby', 'ruby-text',
    'math', 'table-row', 'table-cell', 'table-row-group',
    'table-header-group', 'table-footer-group', 'table-column',
    'table-column-group', 'table-caption']);
  const DISPLAY_PAIRS = new Set();
  for (const outside of ['block', 'inline', 'run-in']) {
    for (const inside of ['flow', 'flow-root', 'table', 'flex', 'grid', 'ruby']) {
      DISPLAY_PAIRS.add(`${outside} ${inside}`);
    }
  }
  // `list-item` may only combine with an outside value and flow / flow-root.
  for (const outside of ['block', 'inline', 'run-in']) {
    DISPLAY_PAIRS.add(`${outside} list-item`);
    for (const inside of ['flow', 'flow-root']) {
      DISPLAY_PAIRS.add(`${outside} list-item ${inside}`);
    }
  }
  for (const inside of ['flow', 'flow-root']) {
    DISPLAY_PAIRS.add(`list-item ${inside}`);
  }
  // Only real display syntax counts: `none block` is invalid, so it cannot
  // override an earlier valid `display:none`.
  // CSS collapses runs of whitespace, so `block  flex` is `block flex`.
  const CSS_WIDE = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
  const isValidDisplay = value => {
    const norm = cssCollapse(value);
    return DISPLAY_SINGLE.has(norm) || DISPLAY_PAIRS.has(norm) || CSS_WIDE.has(norm);
  };

  /** Index just past a CSS escape starting at `i` (`\\`, hex digits, one char). */
  const cssEscapeEnd = (s, i) => {
    let j = i + 1;
    if (j >= s.length) return j;
    if (/[0-9a-fA-F]/.test(s[j])) {
      let digits = 0;
      while (j < s.length && digits < 6 && /[0-9a-fA-F]/.test(s[j])) { j++; digits++; }
      if (j < s.length && /[ \t\n\r\f]/.test(s[j])) j++;
      return j;
    }
    return j + 1;
  };

  /** Read a CSS string starting at `start`; returns the index after the quote. */
  const readCssString = (s, start) => {
    const quote = s[start];
    let i = start + 1;
    while (i < s.length) {
      if (s[i] === '\\') { i += 2; continue; }
      // An unescaped newline ends a bad string; the declaration after it still
      // applies, so the scan must resume there.
      if (s[i] === '\n' || s[i] === '\r' || s[i] === '\f') return i;
      if (s[i] === quote) return i + 1;
      i++;
    }
    return s.length;
  };

  // Comments and `;` inside strings are content: `--x:"/*"` opens nothing.
  const stripCssComments = css => {
    let out = '';
    let i = 0;
    while (i < css.length) {
      const ch = css[i];
      if (ch === '"' || ch === "'") {
        const end = readCssString(css, i);
        out += css.slice(i, end);
        i = end;
        continue;
      }
      if (ch === '\\') {
        const end = cssEscapeEnd(css, i);
        out += css.slice(i, end);
        i = end;
        continue;
      }
      if (ch === '/' && css[i + 1] === '*') {
        const close = css.indexOf('*/', i + 2);
        out += ' ';
        i = close === -1 ? css.length : close + 2;
        continue;
      }
      out += ch;
      i++;
    }
    return out;
  };

  const splitCssDeclarations = css => {
    const parts = [];
    let cur = '';
    let depth = 0;
    let i = 0;
    while (i < css.length) {
      const ch = css[i];
      if (ch === '"' || ch === "'") {
        const end = readCssString(css, i);
        cur += css.slice(i, end);
        i = end;
        continue;
      }
      if (ch === '\\') {
        const end = cssEscapeEnd(css, i);
        cur += css.slice(i, end);
        i = end;
        continue;
      }
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ';' && depth === 0) {
        parts.push(cur);
        cur = '';
        i++;
        continue;
      }
      cur += ch;
      i++;
    }
    parts.push(cur);
    return parts;
  };

  const splitCssDeclaration = decl => {
    let i = 0;
    while (i < decl.length) {
      const ch = decl[i];
      if (ch === '"' || ch === "'") { i = readCssString(decl, i); continue; }
      if (ch === '\\') { i = cssEscapeEnd(decl, i); continue; }
      if (ch === ':') return [decl.slice(0, i), decl.slice(i + 1)];
      i++;
    }
    return null;
  };

  // HTML "special" elements: a generic end tag cannot close an element past one.
  const UNRESOLVED = '\u0000unresolved';

  const splitTopLevelComma = s => {
    const parts = [];
    let depth = 0, start = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (ch === ',' && depth === 0) { parts.push(s.slice(start, i)); start = i + 1; }
    }
    parts.push(s.slice(start));
    return parts;
  };

  // Resolve `var(--name[, fallback])` against the custom properties of the same
  // declaration block. Unresolved references are reported, not guessed.
  const substituteVars = (input, custom, depth) => {
    if (depth > 10) return { text: input, unresolved: true };
    let out = '', i = 0, unresolved = false;
    while (i < input.length) {
      const idx = input.indexOf('var(', i);
      if (idx === -1) { out += input.slice(i); break; }
      out += input.slice(i, idx);
      let k = idx + 4, balance = 1;
      while (k < input.length && balance > 0) {
        if (input[k] === '(') balance += 1;
        else if (input[k] === ')') balance -= 1;
        k += 1;
      }
      if (balance !== 0) { out += input.slice(idx); unresolved = true; break; }
      const parts = splitTopLevelComma(input.slice(idx + 4, k - 1));
      const name = (parts[0] ?? '').trim();
      const fallback = parts.length > 1 ? parts.slice(1).join(',') : null;
      let replacement = custom.has(name) ? custom.get(name).value : fallback;
      if (replacement === null) { unresolved = true; replacement = ''; }
      else {
        const nested = substituteVars(replacement, custom, depth + 1);
        unresolved = unresolved || nested.unresolved;
        replacement = nested.text;
      }
      out += replacement;
      i = k;
    }
    return { text: out, unresolved };
  };

  const isHidden = a => {
    if (a.has('hidden')) return true; // boolean attribute: any value hides
    // A popover is hidden until script opens it; there is no declarative
    // attribute that shows it, so it fails closed.
    if (a.has('popover')) return true;
    // jsdom already decoded the attribute, so no second entity pass here:
    // `aria-hidden="&amp;#116;rue"` is the literal text `&#116;rue`, not true.
    if ((a.get('aria-hidden') ?? '').trim().toLowerCase() === 'true') return true;
    // CSS comments may sit inside the declaration: `display:/**/none` still hides.
    // An unterminated CSS comment runs to the end of the declaration.
    // A comment separates tokens, so it becomes a space: `blo/**/ck` is two
    // identifiers (invalid), while `/**/none` is still the keyword none.
    const css = splitCssDeclarations(stripCssComments(a.get('style') ?? ''));
    // Match real declaration names: `--display:none` is a custom property and hides nothing.
    const rawDecls = [];
    for (const decl of css) {
      const pair = splitCssDeclaration(decl);
      if (!pair) continue;
      // CSS escapes are real: `display:\6e one` is `display:none`, but an
      // escaped non-name character keeps the property invalid (`display\20`).
      const propDecoded = decodeCssKeyword(pair[0]);
      // Custom-property names are case-sensitive; every other property name is not.
      const propText = cssTrim(propDecoded.text);
      const prop = propText.startsWith('--') ? propText : propText.toLowerCase();
      const decoded = decodeCssKeyword(pair[1]);
      if (!propDecoded.safe) continue;
      // Value case is preserved: custom-property names inside `var()` are
      // case-sensitive. Keyword comparisons lowercase a copy.
      const raw = cssTrim(decoded.text);
      // CSS allows whitespace in the priority: `none ! important` is still none.
      const PRIORITY = new RegExp(`!${CSS_WS}*important${CSS_WS}*$`, 'i');
      const important = PRIORITY.test(raw);
      const value = cssTrim(raw.replace(PRIORITY, ''));
      rawDecls.push({ prop, value, important, safe: decoded.safe });
    }
    // Custom properties resolve `var()` in the same declaration block:
    // `--d:none;display:var(--d)` renders nothing.
    const custom = new Map();
    for (const d of rawDecls) {
      if (!d.prop.startsWith('--')) continue;
      // Custom properties follow the same cascade: `!important` wins, then the
      // later declaration.
      const prev = custom.get(d.prop);
      if (!prev || d.important >= prev.important) custom.set(d.prop, { value: d.value, important: d.important });
    }
    const decls = [];
    for (const d of rawDecls) {
      const { prop, important, safe } = d;
      let value = d.value;
      if (value.includes('var(')) {
        const expanded = substituteVars(value, custom, 0);
        value = cssTrim(expanded.text);
        // Unresolved custom properties are invalid at computed-value time; the
        // gate cannot prove such text visible, so it fails closed.
        if (expanded.unresolved) value = UNRESOLVED;
      }
      // An invalid declaration is dropped by the browser, so it must not
      // override a valid earlier one: `display:none;display:bogus` stays hidden.
      const lower = value.toLowerCase();
      if (prop === 'display' && (!safe || (value !== UNRESOLVED && !isValidDisplay(lower)))) continue;
      if (prop === 'visibility' && (!safe || (value !== UNRESOLVED &&
          !(VISIBILITY_VALUES.has(lower) || CSS_WIDE.has(lower))))) continue;
      decls.push({ prop, value, important });
    }
    // Cascade inside one declaration block: a later declaration wins, and an
    // `!important` one beats any normal declaration.
    const finalValue = prop => {
      let best = null;
      for (const d of decls) {
        if (d.prop !== prop) continue;
        if (!best || d.important >= best.important) best = d;
      }
      return best ? best.value : null;
    };
    const displayRaw = finalValue('display');
    const display = displayRaw === UNRESOLVED ? UNRESOLVED : (displayRaw ?? '').toLowerCase();
    // `initial` is `inline`, and `unset` / `revert` fall back to the UA default
    // for a div — all of them render. `inherit` depends on the parent, which
    // this reader cannot resolve, so it is treated as hidden (fail closed).
    if (display === UNRESOLVED) return true;
    if (display === 'none' || display === 'table-column' ||
        display === 'table-column-group' || display === 'inherit') return true;
    const visibilityRaw = finalValue('visibility');
    const visibility = visibilityRaw === UNRESOLVED ? UNRESOLVED : (visibilityRaw ?? '').toLowerCase();
    if (visibility === UNRESOLVED) return true;
    // `visibility` is inherited, so `unset` / `inherit` / `revert` are
    // unresolved here and count as hidden.
    if (visibility === 'hidden' || visibility === 'collapse') return true;
    return CSS_WIDE.has(visibility) && visibility !== 'initial';
  };

  // Elements whose text is never page prose.
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'TITLE',
    'IFRAME', 'OBJECT', 'CANVAS', 'VIDEO', 'AUDIO', 'SELECT', 'DATALIST', 'OPTION',
    'OPTGROUP', 'SVG', 'MATH', 'HEAD', 'META', 'LINK', 'BASE', 'NOFRAMES',
    'FRAMESET', 'FRAME']);

  const adapter = el => ({
    has: name => el.hasAttribute(name),
    get: name => el.getAttribute(name),
  });

  const out = [];
  const pushText = value => {
    if (value) out.push(value);
  };

  const visit = el => {
    const name = (el.localName || el.tagName).toUpperCase();
    if (SKIP_TAGS.has(name)) return;
    if (isHidden(adapter(el))) return;
    // A dialog without `open` and a closed details render nothing (details keeps
    // its first summary visible).
    if (name === 'DIALOG' && !el.hasAttribute('open')) return;
    if (name === 'DETAILS' && !el.hasAttribute('open')) {
      const summary = Array.from(el.children).find(c => (c.localName || c.tagName).toUpperCase() === 'SUMMARY');
      if (summary) visit(summary);
      return;
    }
    for (const child of el.childNodes) {
      if (child.nodeType === 3) pushText(child.nodeValue);
      else if (child.nodeType === 1) visit(child);
    }
  };

  const dom = new JSDOM(`<!doctype html><html><body>${String(html)}</body></html>`);
  // Start at <html>: `<html hidden>` hides the whole page.
  const root = dom.window.document.documentElement;
  visit(root);
  dom.window.close();
  return out.join(' ');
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
  const qr = session.qualityReview || {};
  const sents = flattenSentences(session);
  const flagged = sents.filter(s => s.reviewNeeded === true);
  const flaggedIds = flagged.map(s => String(s.id));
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
  } else if (flaggedIds.length > 0) {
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
  if (flaggedIds.length > 0 && !pending) {
    errors.push(
      `${flaggedIds.length} 句待核但 publicationState=${state ?? '(未設定)'}（不是 candidate-review-required）：待閱狀態與揭露不一致`
    );
  }

  // E4 — the page must actually reference every flagged sentence. Substring
  // matching is too weak: an id inside an HTML comment, a <script> block, or a
  // longer id (seg-0001 inside seg-00011) would pass without the reader seeing it.
  if (pageText !== null && flaggedIds.length > 0) {
    const visible = readerVisibleText(pageText);
    const missing = flaggedIds.filter(id => !mentionsId(visible, id));
    if (missing.length) {
      errors.push(
        `reviewPage 未列出 ${missing.length} 句待核 id：${missing.slice(0, 10).join('、')}${missing.length > 10 ? '…' : ''}`
      );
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
  if (flaggedIds.length > 0) {
    if (notice.length < READER_NOTICE_MIN_CHARS) {
      errors.push(
        `readerNotice 缺失或過短（${notice.length} < ${READER_NOTICE_MIN_CHARS} 字），讀者看不到待閱狀態說明`
      );
    }
  }

  // E7 — cannot claim human listening while sentences are still flagged.
  if (qr.humanListened === true && flaggedIds.length > 0) {
    errors.push(`humanListened=true 但仍有 ${flaggedIds.length} 句 reviewNeeded（狀態自相矛盾）`);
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
