#!/usr/bin/env node
/**
 * Build the Codex review context from the *staged* tree, so every number in the
 * context is computed instead of hand-typed.
 *
 * Why: the 2026-11-29 course review burned ~26 Codex rounds partly because the
 * context was assembled by hand and went stale (it still said "3 句學員" after
 * the speaker fields were removed). A hand-written context cannot be trusted to
 * describe the diff it is attached to.
 *
 * Usage:
 *   node scripts/build_review_context.mjs --course <id|path> --session <n> --out ctx.md
 *   node scripts/build_review_context.mjs --verify ctx.md
 *
 * The emitted markdown ends with a machine-readable manifest. `--verify`
 * recomputes the same facts from the index and fails when any of them moved,
 * which is what makes "context matches the staged revision" checkable rather
 * than asserted.
 */
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'review-context-facts/v1';
export const MANIFEST_START = '<!-- REVIEW_CONTEXT_MANIFEST';
export const MANIFEST_END = 'REVIEW_CONTEXT_MANIFEST -->';

/** Fields that legitimately differ between two runs of the same revision. */
const VOLATILE_KEYS = new Set(['generatedAt']);

export function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Both spellings are supported; malformed flags must never disappear from review. */
export function needsReview(sentence) {
  for (const key of ['reviewNeeded', 'reviewRequired']) {
    if (Object.hasOwn(sentence, key) && typeof sentence[key] !== 'boolean') {
      throw new Error(`${sentence.id}: ${key} must be boolean`);
    }
  }
  return sentence.reviewNeeded === true || sentence.reviewRequired === true;
}

function sourceDivergenceCount(qr) {
  const nested = qr.consolidatedReview;
  if (nested !== undefined && (!nested || typeof nested !== 'object' || Array.isArray(nested))) {
    throw new Error('consolidatedReview must be object');
  }
  const hasNested = nested != null && Object.hasOwn(nested, 'sourceDivergences');
  const hasLegacy = Object.hasOwn(qr, 'sourceDivergences');
  for (const value of [ ...(hasNested ? [nested.sourceDivergences] : []),
                        ...(hasLegacy ? [qr.sourceDivergences] : []) ]) {
    if (!Array.isArray(value)) throw new Error('sourceDivergences must be array');
  }
  if (hasNested && hasLegacy && !isDeepStrictEqual(nested.sourceDivergences, qr.sourceDivergences)) {
    throw new Error('sourceDivergences conflict between consolidatedReview and legacy field');
  }
  return hasNested ? nested.sourceDivergences.length : hasLegacy ? qr.sourceDivergences.length : null;
}

/** Python pending metadata predicates, including explicit-null rejection.
 * Unknown keys are not evidence. Divergence/gap entries require objects and
 * finite nonnegative ordered ranges; Python does not require narrative text.
 */
export function pendingMetadata(session) {
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const field = (obj, key, fallback) => Object.hasOwn(obj, key) ? obj[key] : fallback;
  const qr = field(session, 'qualityReview', {});
  const meta = field(session, '_meta', {});
  if (!object(qr) || !object(meta)) throw new Error('qualityReview/_meta must be objects');
  const speaker = field(meta, 'speakerMarking', {});
  if (!object(speaker)) throw new Error('speaker metadata must be object');
  sourceDivergenceCount(qr); // validates both spellings and conflicts before choosing
  const divergences = qr.consolidatedReview?.sourceDivergences ?? qr.sourceDivergences ?? [];
  const gaps = field(speaker, 'untranscribedGaps', []);
  if (!Array.isArray(gaps)) throw new Error('divergences/gaps must be arrays');
  for (const entry of [...divergences, ...gaps]) {
    if (!object(entry)) throw new Error('divergence/gap must be object');
    if (!Number.isFinite(entry.start) || !Number.isFinite(entry.end) || entry.start < 0 || entry.end < entry.start) {
      throw new Error('divergence/gap: invalid start/end range');
    }
  }
  return { qr, gaps };
}

/** Explicit shared body adapters; absence/ambiguity is never a zero-item review. */
export function sessionBody(session) {
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!object(session)) throw new Error('session body schema requires object');
  const candidates = [];
  if (Object.hasOwn(session, 'paragraphs')) candidates.push({ paragraphs: session.paragraphs });
  if (Object.hasOwn(session, 'transcript')) {
    if (!object(session.transcript) || !Object.hasOwn(session.transcript, 'paragraphs')) {
      throw new Error('unsupported transcript body schema: requires paragraphs');
    }
    candidates.push({ paragraphs: session.transcript.paragraphs });
  }
  if (Object.hasOwn(session, 'sentences')) candidates.push({ paragraphs: [{ sentences: session.sentences }], flat: true });
  if (candidates.length !== 1) throw new Error('unsupported/ambiguous session body schema');
  const { paragraphs, flat } = candidates[0];
  if (!Array.isArray(paragraphs) || !paragraphs.length) throw new Error('empty/invalid paragraphs array');
  const sentences = [];
  for (const p of paragraphs) {
    if (!object(p) || !Array.isArray(p.sentences) || !p.sentences.length) {
      throw new Error('paragraph requires nonempty sentences array');
    }
    sentences.push(...p.sentences);
  }
  const ids = new Set();
  for (const s of sentences) {
    if (!object(s) || typeof s.id !== 'string' || !s.id.trim() || typeof s.text !== 'string' || !s.text.trim()) {
      throw new Error('sentence requires nonempty string id and text');
    }
    if (!Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end < s.start) {
      throw new Error(`sentence ${s.id}: invalid start/end range`);
    }
    if (ids.has(s.id)) throw new Error(`duplicate sentence id: ${s.id}`);
    ids.add(s.id);
  }
  return { sentences, paragraphCount: flat ? null : paragraphs.length };
}

export function flattenSentences(session) {
  return sessionBody(session).sentences;
}

/**
 * Every reviewable fact about one session, derived from the session JSON and
 * (optionally) its correction ledger. Pure: no I/O, so the unit test can drive
 * it with a synthetic session.
 */
export function computeFacts(session, options = {}) {
  const {
    relPath = null,
    sessionBytes = null,
    tree = null,
    source = 'index',
    changedFiles = [],
    ledger = null,
    ledgerPath = null,
    ledgerBytes = null,
    ledgerSource = null,
    publicationState = undefined,
    title = null,
    base = 'origin/main',
  } = options;
  const { sentences: sents, paragraphCount } = sessionBody(session);
  const { qr, gaps } = pendingMetadata(session);
  const counts = ledger?.counts || {};
  const reviewNeededIds = sents
    .filter(needsReview)
    .map(s => String(s.id))
    .sort();

  return {
    schema: SCHEMA,
    tree,
    source,
    // Bound into the manifest so `--verify` recomputes changedFiles against the
    // same base the context was generated with, not against a default that may
    // not even exist in the repo being reviewed.
    base,
    title,
    sessionPath: relPath,
    sessionSha256: sessionBytes ? sha256(sessionBytes) : null,
    lastUpdated: session.lastUpdated ?? null,
    // Effective state comes from the course entry in catalog.json (same rule as
    // scripts/check_session.mjs); the session's own field is kept for contrast.
    publicationState: publicationState ?? session.publicationState ?? null,
    sessionPublicationState: session.publicationState ?? null,
    paragraphs: paragraphCount,
    sentences: sents.length,
    chars: sents.reduce((n, s) => n + String(s.text || '').length, 0),
    reviewNeeded: reviewNeededIds.length,
    reviewNeededIds,
    reviewNotes: sents.filter(s => s.reviewNote).length,
    uncertainty: sents.filter(s => s.uncertainty).length,
    // Ledger counts use these names; older sessions only carry qualityReview arrays.
    rules: counts.rules ?? (Array.isArray(qr.typoCorrections) ? qr.typoCorrections.length : null),
    audioWindows: counts.audioWindows ?? (Array.isArray(qr.audioWindows) ? qr.audioWindows.length : null),
    untranscribedGaps: gaps.length,
    sourceDivergences: sourceDivergenceCount(qr),
    ledgerPath,
    ledgerSha256: ledgerBytes ? sha256(ledgerBytes) : null,
    ledgerSource,
    sentenceCorrections: counts.sentenceCorrections ?? null,
    lexicalCorrections: counts.lexicalCorrections ?? null,
    scriptPunctuationOnly: counts.scriptOrPunctuationOnly ?? null,
    removedSegments: ledger ? (ledger.removedSegments || []).length : null,
    reviewPage: qr.reviewPage ?? null,
    readerNoticeChars: String(qr.readerNotice || '').length,
    humanListened: qr.humanListened ?? null,
    humanProofread: qr.humanProofread ?? null,
    changedFiles,
    changedFilesDigest: sha256(changedFiles.join('\n')),
    generatedAt: new Date().toISOString(),
  };
}

function bullet(label, value) {
  if (value === null || value === undefined) return `- ${label}：未取得`;
  if (Array.isArray(value)) {
    return value.length ? `- ${label}：${value.join('、')}` : `- ${label}：無`;
  }
  return `- ${label}：${value}`;
}

/**
 * Render the machine-derived sections (1–5). These are a pure function of
 * `facts`, so their hash can be recomputed and compared — otherwise someone
 * could edit "句數：321" in the prose while leaving the manifest untouched and
 * `--verify` would still pass.
 */
export function renderAutoBody(facts) {
  const lines = [];
  lines.push(`# Codex 終審 context${facts.title ? ` — ${facts.title}` : ''}`);
  lines.push('');
  lines.push('> 本檔由 `scripts/build_review_context.mjs` 從 index（staged tree）產生。');
  lines.push('> 數字與清單為機器計算值，末段 manifest 由 `--verify` 重算比對；不符即代表 context 與待審版本不一致。');
  lines.push('');
  lines.push('## 1. 待審版本');
  lines.push(bullet('session 檔案', facts.sessionPath));
  lines.push(bullet('session sha256', facts.sessionSha256));
  lines.push(bullet('index tree', facts.tree));
  lines.push(bullet('lastUpdated', facts.lastUpdated));
  lines.push(bullet('publicationState（catalog 有效值）', facts.publicationState));
  lines.push(bullet('session 自身 publicationState', facts.sessionPublicationState));
  lines.push('');
  lines.push('## 2. 本次 staged 變更檔案');
  if (facts.changedFiles.length === 0) {
    lines.push('- 無（index 與 base 相同）');
  } else {
    for (const f of facts.changedFiles) lines.push(`- \`${f}\``);
  }
  lines.push('');
  lines.push('## 3. 正文計數（機器計算）');
  lines.push(bullet('段落數', facts.paragraphs));
  lines.push(bullet('句數', facts.sentences));
  lines.push(bullet('正文字數', facts.chars));
  lines.push(bullet('reviewNeeded 句數', facts.reviewNeeded));
  lines.push(bullet('有 reviewNote 的句數', facts.reviewNotes));
  lines.push(bullet('有 uncertainty 的句數', facts.uncertainty));
  lines.push('');
  lines.push('## 4. 品質與證據欄位');
  lines.push(bullet('ledger 檔案', facts.ledgerPath));
  lines.push(bullet('ledger sha256', facts.ledgerSha256));
  lines.push(bullet('ledger 來源', facts.ledgerSource));
  lines.push(bullet('訂正規則數', facts.rules));
  lines.push(bullet('audioWindows 數', facts.audioWindows));
  lines.push(bullet('sourceDivergences 數', facts.sourceDivergences));
  lines.push(bullet('sentenceCorrections', facts.sentenceCorrections));
  lines.push(bullet('lexicalCorrections', facts.lexicalCorrections));
  lines.push(bullet('scriptOrPunctuationOnly', facts.scriptPunctuationOnly));
  lines.push(bullet('removedSegments', facts.removedSegments));
  lines.push(bullet('reviewPage', facts.reviewPage));
  lines.push(bullet('readerNotice 字數', facts.readerNoticeChars));
  lines.push(bullet('humanListened', facts.humanListened));
  lines.push(bullet('humanProofread', facts.humanProofread));
  lines.push('');
  lines.push('## 5. reviewNeeded 句 id（機器清單）');
  lines.push(facts.reviewNeededIds.length ? facts.reviewNeededIds.join('、') : '無');
  lines.push('');
  return lines.join('\n');
}

/**
 * Render the context markdown. `notes` carries the prose the generator cannot
 * derive (what was changed and why, open questions); everything numeric comes
 * from `facts`, and only the auto body is hashed.
 */
export function renderContext(facts, notes = {}) {
  const merged = notes.title && !facts.title ? { ...facts, title: notes.title } : facts;
  const body = renderAutoBody(merged);
  const parts = [body];
  if (notes.body) {
    parts.push('## 6. 本輪說明');
    parts.push(String(notes.body).trim());
    parts.push('');
  }
  parts.push(MANIFEST_START);
  parts.push(JSON.stringify({ ...merged, bodySha256: sha256(body) }, null, 1));
  parts.push(MANIFEST_END);
  parts.push('');
  return parts.join('\n');
}

export function parseManifest(text) {
  const start = text.indexOf(MANIFEST_START);
  const end = text.indexOf(MANIFEST_END);
  if (start < 0 || end < start) return null;
  const raw = text.slice(start + MANIFEST_START.length, end).trim();
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Compare a parsed manifest against freshly computed facts.
 * Returns a list of human-readable differences; empty means the context still
 * describes the staged revision.
 */
export function compareFacts(manifest, facts) {
  const diffs = [];
  if (!manifest) return ['manifest 缺失或無法解析'];
  if (manifest.schema !== SCHEMA) {
    diffs.push(`schema 不符：manifest=${manifest.schema} 期望=${SCHEMA}`);
  }
  const keys = new Set([...Object.keys(manifest), ...Object.keys(facts)]);
  for (const key of [...keys].sort()) {
    if (VOLATILE_KEYS.has(key)) continue;
    const a = manifest[key];
    const b = facts[key];
    if (JSON.stringify(a) === JSON.stringify(b)) continue;
    const fmt = v => {
      if (Array.isArray(v)) return `[${v.length} 項] ${v.slice(0, 6).join('、')}${v.length > 6 ? '…' : ''}`;
      return JSON.stringify(v);
    };
    diffs.push(`${key}：manifest=${fmt(a)} 現在=${fmt(b)}`);
  }
  return diffs;
}

// ---------------------------------------------------------------- CLI plumbing

function git(rootDir, args, opts = {}) {
  // core.quotePath=false so non-ASCII course paths stay readable in the context.
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd: rootDir,
    encoding: opts.encoding ?? 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function readIndexFile(rootDir, relPath) {
  // Index only: a worktree copy is not part of the staged revision, so falling
  // back to it would let the context describe facts that are not under review.
  try {
    const buf = execFileSync('git', ['show', `:${relPath}`], {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
    return { bytes: buf, source: 'index' };
  } catch {
    throw new Error(`檔案不在 index（請先 git add）：${relPath}`);
  }
}

function stagedTree(rootDir) {
  try {
    return git(rootDir, ['write-tree']).trim();
  } catch {
    return null;
  }
}

function changedFiles(rootDir, base) {
  // Never swallow a git failure: an unusable --base would otherwise produce a
  // context that claims "no staged changes" and still verifies.
  let out;
  try {
    out = git(rootDir, ['diff', '--cached', '--name-only', base]).trim();
  } catch (err) {
    throw new Error(`無法用 ${base} 取得 staged 變更清單（base 無效或 git 不可用）：${String(err.message || err).split('\n')[0]}`);
  }
  return out ? out.split('\n').filter(Boolean) : [];
}

function resolveCourse(rootDir, courseArg) {
  const norm = String(courseArg).replace(/\/+$/, '');
  const withPrefix = norm.startsWith('courses/') ? norm : `courses/${norm}`;
  // Index-only, like every other input: an unstaged catalog edit must not be able
  // to redirect generation to a different path than the staged revision declares.
  let catalog = null;
  try {
    catalog = JSON.parse(readIndexFile(rootDir, 'courses/catalog.json').bytes.toString('utf8'));
  } catch (err) {
    throw new Error(`讀不到 index 中的 courses/catalog.json（請先 git add）：${String(err.message || err).split('\n')[0]}`);
  }
  const hit = (catalog.courses || []).find(c => c.id === courseArg || c.path === norm || c.path === withPrefix);
  if (hit?.path) return hit.path;
  // No catalog entry: accept a literal path only if the index tracks it.
  const tracked = stagedPaths(rootDir);
  if (tracked.has(`${withPrefix}/`) || [...tracked].some(p => p.startsWith(`${withPrefix}/`))) return withPrefix;
  throw new Error(`catalog.json（index）找不到課程，且 index 沒有 ${withPrefix}/ 的任何檔案：${courseArg}`);
}

/** Every path tracked in the index, as a Set (for "does this course exist" checks). */
function stagedPaths(rootDir) {
  const out = new Set();
  for (const line of git(rootDir, ['ls-files', '-z']).split('\0')) {
    if (line) out.add(line);
  }
  return out;
}

function sessionRelPath(coursePath, sessionArg) {
  const clean = String(sessionArg).replace(/^sessions\//, '').replace(/\.json$/, '');
  const m = clean.match(/^(?:session[_-])?(\d+)$/i);
  const name = m ? `session_${m[1].padStart(2, '0')}.json` : `${clean}.json`;
  return `${coursePath}/sessions/${name}`;
}

function loadLedger(rootDir, coursePath, relPath) {
  const courseName = path.basename(coursePath);
  const sessionName = path.basename(relPath, '.json').replace(/^session_/, '');
  const rel = `reviews/evidence/${courseName}/session_${sessionName}_build/correction_ledger.json`;
  // Read the ledger from the index as well: a worktree-only edit would otherwise
  // let the context describe numbers that are not part of the staged revision.
  try {
    const { bytes, source } = readIndexFile(rootDir, rel);
    return { ledger: JSON.parse(bytes.toString('utf8')), ledgerPath: rel, ledgerBytes: bytes, ledgerSource: source };
  } catch {
    return { ledger: null, ledgerPath: rel, ledgerBytes: null, ledgerSource: null };
  }
}

/** Effective publication state, resolved exactly like scripts/check_session.mjs. */
function effectivePublicationState(rootDir, coursePath) {
  // Catalog comes from the index too: a worktree edit to publicationState is not
  // part of the revision under review. Missing from the index is a hard error.
  const catalog = JSON.parse(readIndexFile(rootDir, 'courses/catalog.json').bytes.toString('utf8'));
  const hit = (catalog.courses || []).find(c => c.path === coursePath || c.id === path.basename(coursePath));
  return hit ? (hit.publicationState ?? null) : null;
}

function factsFromIndex(rootDir, relPath, base, extra = {}) {
  const { bytes, source } = readIndexFile(rootDir, relPath);
  const session = JSON.parse(bytes.toString('utf8'));
  const coursePath = path.dirname(path.dirname(relPath));
  const { ledger, ledgerPath, ledgerBytes, ledgerSource } = loadLedger(rootDir, coursePath, relPath);
  const facts = computeFacts(session, {
    relPath,
    sessionBytes: bytes,
    tree: stagedTree(rootDir),
    source,
    changedFiles: changedFiles(rootDir, base),
    ledger,
    ledgerPath,
    ledgerBytes,
    ledgerSource,
    publicationState: effectivePublicationState(rootDir, coursePath),
    title: extra.title ?? null,
    base,
  });
  // Hash the auto body so a hand-edited number in the readable sections is caught
  // even when the manifest block itself is untouched.
  facts.bodySha256 = sha256(renderAutoBody(facts));
  return facts;
}

function argValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : null;
}

export function main(argv = process.argv.slice(2), rootDir = process.cwd()) {
  const verifyPath = argValue(argv, '--verify');

  if (verifyPath) {
    const text = fs.readFileSync(verifyPath, 'utf8');
    const manifest = parseManifest(text);
    // Prefer the base recorded in the context: a context generated against a
    // branch point must verify against that same base.
    const base = argValue(argv, '--base') || manifest?.base || 'origin/main';
    if (!manifest) {
      console.error('CONTEXT_MANIFEST_MISSING：此 context 沒有 manifest，無法證明它描述的是待審版本');
      return 1;
    }
    const relPath = manifest.sessionPath;
    if (!relPath) {
      console.error('CONTEXT_MANIFEST_INVALID：manifest 缺 sessionPath');
      return 1;
    }
    const facts = factsFromIndex(rootDir, relPath, base, { title: manifest.title ?? null });
    const diffs = compareFacts(manifest, facts);
    // The manifest binds facts, not the file: also compare the readable body that
    // is actually on disk, so a hand-edited number in the prose is caught.
    const bodyFromFile = text
      .slice(0, text.indexOf(MANIFEST_START))
      .split('\n## 6. 本輪說明\n')[0]
      .replace(/\n+$/, '');
    if (bodyFromFile !== renderAutoBody(facts).replace(/\n+$/, '')) {
      diffs.push('正文與 index 重算結果不符（可讀段落的數字或清單被改過）');
    }
    if (diffs.length) {
      console.error(`CONTEXT_STALE（${diffs.length} 項與 index 不符）：`);
      for (const d of diffs) console.error(`  - ${d}`);
      return 1;
    }
    console.log(`CONTEXT_VERIFIED：manifest 與 index 一致（tree ${facts.tree || 'n/a'}，${facts.sentences} 句）`);
    return 0;
  }

  const courseArg = argValue(argv, '--course');
  const sessionArg = argValue(argv, '--session');
  const out = argValue(argv, '--out');
  const notesFile = argValue(argv, '--notes');
  const title = argValue(argv, '--title');
  if (!courseArg || !sessionArg) {
    console.error('Usage: node scripts/build_review_context.mjs --course <id|path> --session <n> [--out file] [--notes notes.md] [--title T] [--base origin/main]');
    console.error('       node scripts/build_review_context.mjs --verify <context.md> [--base origin/main]');
    return 2;
  }
  const coursePath = resolveCourse(rootDir, courseArg);
  const base = argValue(argv, '--base') || 'origin/main';
  const relPath = sessionRelPath(coursePath, sessionArg);
  const facts = factsFromIndex(rootDir, relPath, base, { title });
  const notes = { body: notesFile ? fs.readFileSync(notesFile, 'utf8') : '' };
  const md = renderContext(facts, notes);
  if (out) {
    fs.writeFileSync(out, md);
    console.log(`context 已寫入 ${out}（${Buffer.byteLength(md)} bytes，tree ${facts.tree || 'n/a'}，${facts.sentences} 句，${facts.reviewNeeded} 待核）`);
  } else {
    process.stdout.write(md);
  }
  return 0;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    process.exit(main());
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(2);
  }
}
