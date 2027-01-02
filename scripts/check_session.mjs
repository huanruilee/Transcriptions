#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { findPossibleNameLeaks } from './study_group_preflight.mjs';

import {validatePartialGapfill} from './partial_gapfill.mjs';
import {validateRawTrackReplacement} from './raw_track_replacement.mjs';

const END_PUNCT_RE = /[。？！…」』）"'：；]$/;
const SIMPLIFIED_ONLY_RE = /[虽却这为体学师义论说对问题发会国经时过还进异间]/g;
const CURLY_QUOTES_RE = /[“”‘’]/g;
const LAST_UPDATED_HM_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?$/;

const STRONG_END_RE = /[。？！…」』）】]\s*$/u;
const PUNCT_STRIP_RE = /[，。、！？；：「」『』（）《》\s]/g;

/**
 * 短句（ASR 碎句）判定——strict gate 與 audit_reading_quality 共用這一個定義。
 *
 * 只看字數會把「可以。」「是的。」「謝謝。」這種完整的一字應答算成碎句，
 * 在師生一問一答的討論課（如 30上）比率必然超標；併回相鄰句又會跨講者，
 * 讓發言歸屬錯誤。真正的碎句特徵是「被切在半句」：字數少 **而且** 沒有句末標點，
 * 例如「那，」「傳，」「就是」。兩個條件同時成立才算。
 */
export function isShortFragment(text) {
  const txt = String(text ?? '').trim();
  if (!txt) return false;
  const bare = txt.replace(PUNCT_STRIP_RE, '');
  if (bare.length === 0 || bare.length > 3) return false;
  return !STRONG_END_RE.test(txt);
}

export function rawTextIntegrity(base, current, mode = 'structural', relPath = '', snapshotContext = {}) {
  const flatten = doc => [...(doc?.sentences ?? []), ...(doc?.paragraphs ?? []).flatMap(p => p.sentences ?? [])];
  const old = flatten(base), now = flatten(current), violations = [];
  const location = relPath || `第${current?.sessionId ?? '?'}講`;
  const fail = (code, id, repair) => violations.push(`${code}：${location} ${id ?? ''}；${repair}`);
  const missing = now.filter(s => typeof s.rawText !== 'string');
  for (const row of missing) fail('RAW_TEXT_MISSING', row.id, '請還原原始 rawText 字串；校字請寫入 text。');
  // A retained gapfill declaration describes an already accepted transition.
  // Revalidate additions only when that declaration or its raw track changes.
  const rawTrack = rows => rows.map(({id, rawText, start, end}) => ({id, rawText, start, end}));
  const retainedGapfill = base?._meta?.gapfill &&
    isDeepStrictEqual(base._meta.gapfill, current?._meta?.gapfill) &&
    isDeepStrictEqual(rawTrack(old), rawTrack(now));
  if (base && mode === 'structural' && current?._meta?.gapfill && !retainedGapfill) {
    violations.push(...validatePartialGapfill(base, current, relPath, snapshotContext));
  } else if (base && old.map(s => s.rawText ?? '').join('') !== now.map(s => s.rawText ?? '').join('')) {
    if (mode === 'structural' && current?._meta?.rawTrackReplacement) {
      violations.push(...validateRawTrackReplacement(base, current, relPath, snapshotContext));
    } else fail('RAW_TEXT_CONCAT_CHANGED', now[0]?.id, '全講原始文字串接與基準不同，請還原 rawText；不得以重編 ID 隱藏增刪。');
  }
  let rawTextDiffCount = 0;
  if (base && mode === 'structural' && violations.length) {
    const oldMap = new Map(old.map(s => [s.id, s.rawText]));
    rawTextDiffCount = now.filter(s => oldMap.has(s.id) && oldMap.get(s.id) !== s.rawText).length;
  }
  if (base && mode === 'finalized-correction') {
    const ids = new Set();
    for (let i = 0; i < Math.max(old.length, now.length); i++) {
      const a = old[i], b = now[i];
      if (!a || !b || !b.id || ids.has(b.id) || a.id !== b.id || a.start !== b.start || a.end !== b.end) {
        fail('BOUNDARY_CHANGED', b?.id ?? a?.id, '本次為定稿單句修正，請還原 ID、句序及時間；結構整理須另附來源映射及審查。');
      }
      if (b) ids.add(b.id);
      if (!a || !b || typeof a.rawText !== 'string' || a.rawText !== b.rawText) {
        rawTextDiffCount++;
        fail('RAW_TEXT_CHANGED', b?.id ?? a?.id, '請從基準還原 rawText，將校訂文字寫入 text。');
      }
    }
  }
  return {rawTextDiffCount, violations};
}

export function computeSessionMetrics(
  session, rootDir = process.cwd(), relPath = '',
  baseRef = process.env.TRANSCRIPT_BASE_SHA || 'origin/main',
  baseline = undefined, editMode = 'structural', snapshotContext = {},
) {
  const paras = Array.isArray(session.paragraphs) ? session.paragraphs : [];
  const paraLens = paras.map(p => (Array.isArray(p.sentences) ? p.sentences.length : 0));
  const totalSentences = paraLens.reduce((a, b) => a + b, 0);

  let noEndPunct = 0;
  let shortFragments = 0;
  let headingsCount = 0;
  let longHeadingsOver35Chars = 0;
  let emptyParas = 0;
  let missingParaIds = 0;
  let missingReviewNeeded = 0;
  let simplifiedChars = 0;
  let curlyQuotes = 0;
  let possibleNameLeaks = 0;
  const speakersSet = new Set();

  const countSimplified = (str) => {
    if (!str) return 0;
    const m = String(str).match(SIMPLIFIED_ONLY_RE);
    return m ? m.length : 0;
  };

  for (const p of paras) {
    const spk = String(p.speaker || '').trim();
    if (spk) speakersSet.add(spk);
    if (!p.id) missingParaIds += 1;
    const sents = Array.isArray(p.sentences) ? p.sentences : [];
    if (sents.length === 0) emptyParas += 1;
    const h = String(p.heading || p.title || p.sectionTitle || '').trim();
    if (h) {
      headingsCount += 1;
      if (h.length > 35) longHeadingsOver35Chars += 1;
      simplifiedChars += countSimplified(h);
    }
    for (const st of sents) {
      if (typeof st.reviewNeeded !== 'boolean') missingReviewNeeded += 1;
      const t = String(st.text || '').trim();
      if (!t) continue;
      simplifiedChars += countSimplified(t);
      const cq = t.match(CURLY_QUOTES_RE);
      if (cq) curlyQuotes += cq.length;
      possibleNameLeaks += findPossibleNameLeaks(t).length;
      if (isShortFragment(t)) {
        shortFragments += 1;
      }
      if (!END_PUNCT_RE.test(t)) noEndPunct += 1;
    }
  }

  const maxPara = paraLens.length ? Math.max(...paraLens) : 0;
  const minPara = paraLens.length ? Math.min(...paraLens) : 0;
  const avgPara = paraLens.length ? Number((totalSentences / paraLens.length).toFixed(1)) : 0;
  const noEndPunctPct = totalSentences ? Number(((100 * noEndPunct) / totalSentences).toFixed(1)) : 0;
  const shortFragmentPct = totalSentences ? Number(((100 * shortFragments) / totalSentences).toFixed(1)) : 0;

  let integrity = {rawTextDiffCount: null, violations: []};
  if (relPath) {
    relPath = path.relative(rootDir, path.resolve(rootDir, relPath)).replace(/\\/g, '/');
    try {
      if (relPath.startsWith('../') || path.isAbsolute(relPath)) throw Error('session outside repository');
      let baseSession = baseline;
      if (baseline === undefined) {
        const run = args => execFileSync('git', args, {cwd: rootDir, maxBuffer: 40 * 1024 * 1024, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});
        const resolved = run(['rev-parse', '--verify', '--end-of-options', `${baseRef}^{commit}`]).trim();
        const paths = run(['ls-tree', '-r', '--name-only', '-z', resolved, '--', relPath]).split('\0');
        baseSession = paths.includes(relPath) ? JSON.parse(run(['show', `${resolved}:${relPath}`])) : null;
      }
      integrity = rawTextIntegrity(baseSession, session, editMode, relPath, {rootDir, baseRef, headRef: 'INDEX', ...snapshotContext});
    } catch {
      integrity.violations.push(`RAW_TEXT_BASE_UNAVAILABLE：${relPath}；無法讀取 ${baseRef}，請 fetch 精確基準後重跑，禁止略過守衛。`);
    }
  }
  const rawTextDiffCount = integrity.rawTextDiffCount;

  const co = session.contentOverview || {};
  const dq = session.discussionQuestions || session.discussionTopics || [];
  for (const item of dq) {
    simplifiedChars += countSimplified(
      typeof item === 'string' ? item : (item?.displayQuestion || item?.question || '')
    );
  }
  simplifiedChars += countSimplified(co.sourceDigest);
  for (const mp of co.mainPoints || []) {
    simplifiedChars += countSimplified(typeof mp === 'string' ? mp : (mp?.text || mp?.summary || ''));
  }

  return {
    paragraphs: paras.length,
    paraSents: { min: minPara, avg: avgPara, max: maxPara },
    totalSentences,
    noEndPunctPct,
    shortFragmentPct,
    maxParaOver35: paraLens.filter(n => n > 35).length,
    headingsCount,
    longHeadingsOver35Chars,
    discussionQuestionsCount: dq.length,
    contentOverview: {
      status: co.status || null,
      mainPointsCount: Array.isArray(co.mainPoints) ? co.mainPoints.length : 0,
      hasSourceDigest: Boolean(co.sourceDigest),
    },
    rawTextDiffCount,
    rawTextViolations: integrity.violations,
    qualityFlags: {
      speakers: [...speakersSet].sort(),
      emptyParas,
      missingParaIds,
      missingReviewNeeded,
      simplifiedChars,
      curlyQuotes,
      possibleNameLeaks,
    },
  };
}

function resolveCourse(catalog, courseArg) {
  const norm = courseArg.replace(/\/+$/, '');
  const withPrefix = norm.startsWith('courses/') ? norm : `courses/${norm}`;
  return (catalog.courses || []).find(
    c => c.id === courseArg || c.path === norm || c.path === withPrefix
  );
}

function resolveSessionFile(courseDir, sessionArg) {
  const clean = sessionArg.replace(/^sessions\//, '').replace(/\.json$/, '');
  const m = clean.match(/^(?:session[_-])?(\d+)$/i);
  const fileName = m ? `session_${m[1].padStart(2, '0')}.json` : `${clean}.json`;
  return path.join(courseDir, 'sessions', fileName);
}

function collectRelatedFiles(rootDir, courseId, courseDir, sessionPath) {
  const related = [];
  const tocPath = path.join(courseDir, 'toc.json');
  if (fs.existsSync(path.join(rootDir, tocPath))) related.push(tocPath);

  const outlinesDir = path.join(courseDir, 'source_outlines');
  if (fs.existsSync(path.join(rootDir, outlinesDir))) related.push(outlinesDir);

  const numMatch = path.basename(sessionPath).match(/session_(\d+)\.json$/);
  if (numMatch && courseId === 'shi-liang-lun-study-group-2025') {
    const num = numMatch[1];
    const bundlePath = path.join('reviews/evidence/study-group-2025', `playlist-${num}`, 'remote_reviewer_bundle.json');
    if (fs.existsSync(path.join(rootDir, bundlePath))) related.push(bundlePath);
  }
  return related;
}

export function inspectSession(courseArg, sessionArg, rootDir = process.cwd()) {
  const catalog = JSON.parse(fs.readFileSync(path.join(rootDir, 'courses/catalog.json'), 'utf8'));
  const course = resolveCourse(catalog, courseArg);
  if (!course || !course.path) {
    throw new Error(`Course not found in catalog.json: ${courseArg}`);
  }
  const sessionRelPath = resolveSessionFile(course.path, sessionArg);
  const absSessionPath = path.join(rootDir, sessionRelPath);
  if (!fs.existsSync(absSessionPath)) {
    throw new Error(`Session file not found: ${sessionRelPath}`);
  }
  const session = JSON.parse(fs.readFileSync(absSessionPath, 'utf8'));
  const metrics = computeSessionMetrics(session, rootDir, sessionRelPath);

  return {
    courseId: course.id,
    sessionFile: sessionRelPath,
    publicationState: course.publicationState ?? null,
    hasGrounding: fs.existsSync(path.join(rootDir, course.path, 'grounding.json')),
    hasCourseGuide: fs.existsSync(path.join(rootDir, course.path, 'COURSE_GUIDE.md')),
    ...metrics,
    relatedFiles: collectRelatedFiles(rootDir, course.id, course.path, sessionRelPath),
  };
}


export function evaluateLastUpdatedBump(currentLastUpdated, baseLastUpdated = null) {
  const violations = [];
  const cur = currentLastUpdated == null ? '' : String(currentLastUpdated).trim();
  if (!cur || !LAST_UPDATED_HM_RE.test(cur)) {
    violations.push(`lastUpdated must be YYYY-MM-DD HH:MM (got: ${cur || 'missing'})`);
  } else if (baseLastUpdated !== null && cur === String(baseLastUpdated).trim()) {
    violations.push(`lastUpdated unchanged from base (${cur})`);
  }
  return { pass: violations.length === 0, violations };
}

export function evaluateStrictSession(summary) {
  const violations = [...(summary.rawTextViolations ?? [])];
  if (summary.rawTextDiffCount > 0) violations.push(`RAW_TEXT_CHANGED：${summary.sessionFile ?? "講次"} rawTextDiffCount=${summary.rawTextDiffCount}；請還原原始軌，校字寫入 text。`);
  if (summary.noEndPunctPct >= 5) violations.push(`noEndPunctPct=${summary.noEndPunctPct} (>= 5%)`);
  if (summary.shortFragmentPct >= 2) violations.push(`shortFragmentPct=${summary.shortFragmentPct} (>= 2%)`);
  if (summary.maxParaOver35 > 0) violations.push(`maxParaOver35=${summary.maxParaOver35}`);
  const qf = summary.qualityFlags || {};
  if ((qf.emptyParas || 0) > 0) violations.push(`emptyParas=${qf.emptyParas}`);
  if ((qf.missingParaIds || 0) > 0) violations.push(`missingParaIds=${qf.missingParaIds}`);
  if ((qf.missingReviewNeeded || 0) > 0) violations.push(`missingReviewNeeded=${qf.missingReviewNeeded}`);
  if ((qf.simplifiedChars || 0) > 0) violations.push(`simplifiedChars=${qf.simplifiedChars}`);
  if ((qf.curlyQuotes || 0) > 0) violations.push(`curlyQuotes=${qf.curlyQuotes}`);
  if ((qf.possibleNameLeaks || 0) > 0) violations.push(`possibleNameLeaks=${qf.possibleNameLeaks}`);
  return { pass: violations.length === 0, violations };
}

// Strict-quality metrics that may be reported as pre-existing legacy debt on a
// baseline-aware PR gate: the same violation already exists in the base snapshot
// and the head value is not worse. Raw-text integrity is never legacy debt.
export function legacyStrictQualityKeys(head, base) {
  const keys = new Set();
  if (!head || !base) return keys;
  const count = doc => {
    const paras = Array.isArray(doc.paragraphs) ? doc.paragraphs : [];
    let total = 0, noEnd = 0, shortFrag = 0;
    for (const p of paras) {
      for (const st of (Array.isArray(p?.sentences) ? p.sentences : [])) {
        const t = String(st?.text || '').trim();
        if (!t) continue;
        total += 1;
        if (!END_PUNCT_RE.test(t)) noEnd += 1;
        if (isShortFragment(t)) shortFrag += 1;
      }
    }
    return { total, noEnd, shortFrag };
  };
  const pct = (n, total) => (total ? Number(((100 * n) / total).toFixed(1)) : 0);
  const h = count(head), b = count(base);
  // Require the base snapshot to already emit the same violation (same rounded
  // threshold as evaluateStrictSession) and the head not to worsen it in either
  // raw count or rate: a base-PASS session must never become legacy-exempt.
  if (h.total && b.total) {
    if (pct(h.noEnd, h.total) >= 5 && pct(b.noEnd, b.total) >= 5
      && h.noEnd <= b.noEnd && h.noEnd * b.total <= b.noEnd * h.total) keys.add('noEndPunctPct');
    if (pct(h.shortFrag, h.total) >= 2 && pct(b.shortFrag, b.total) >= 2
      && h.shortFrag <= b.shortFrag && h.shortFrag * b.total <= b.shortFrag * h.total) keys.add('shortFragmentPct');
  }
  const longParas = doc => {
    const out = [];
    for (const p of (Array.isArray(doc.paragraphs) ? doc.paragraphs : [])) {
      const s = Array.isArray(p?.sentences) ? p.sentences : [];
      if (s.length <= 35) continue;
      const id = typeof p.id === 'string' && p.id ? `id:${p.id}`
        : (typeof s[0]?.id === 'string' && s[0].id ? `sent:${s[0].id}` : null);
      out.push({
        id, length: s.length,
        ids: s.map(x => (typeof x?.id === 'string' && x.id ? x.id : null)),
        signature: s.map(x => x?.text ?? '').join('\u0000'),
      });
    }
    return out;
  };
  const headLong = longParas(head), baseLong = longParas(base);
  if (headLong.length) {
    const used = new Set();
    const unchanged = headLong.every(p => {
      let idx = p.id ? baseLong.findIndex(q => q.id === p.id) : -1;
      if (idx < 0) idx = baseLong.findIndex((q, i) => !used.has(i) && q.signature === p.signature);
      if (idx < 0 || used.has(idx)) return false;
      const q = baseLong[idx];
      const idsComparable = p.ids.every(Boolean) && q.ids.every(Boolean);
      const continuous = idsComparable
        ? p.ids.length <= q.ids.length && p.ids.every((id, i) => q.ids[i] === id)
        : p.signature === q.signature;
      if (!continuous || p.length > q.length) return false;
      used.add(idx);
      return true;
    });
    if (unchanged) keys.add('maxParaOver35');
  }
  // Aggregate quality counters: accepted tradeoff documented in RELEASE_ACCEPTANCE —
  // base must already carry debt and head must not increase the count; swapping one
  // legacy occurrence for another inside the same session is not tracked per sentence.
  const hq = computeSessionMetrics(head).qualityFlags || {};
  const bq = computeSessionMetrics(base).qualityFlags || {};
  for (const k of ['emptyParas', 'missingParaIds', 'missingReviewNeeded', 'simplifiedChars', 'curlyQuotes', 'possibleNameLeaks']) {
    if ((hq[k] || 0) > 0 && (hq[k] || 0) <= (bq[k] || 0)) keys.add(k);
  }
  return keys;
}

export function inspectSessionByFile(filePath, rootDir = process.cwd()) {
  const relPath = path.isAbsolute(filePath) ? path.relative(rootDir, filePath) : filePath;
  const norm = relPath.replace(/\\/g, "/");
  const catalog = JSON.parse(fs.readFileSync(path.join(rootDir, "courses/catalog.json"), "utf8"));
  const course = (catalog.courses || []).find(c => c.path && norm.startsWith(`${c.path}/`));
  const absSessionPath = path.join(rootDir, norm);
  if (!fs.existsSync(absSessionPath)) {
    throw new Error(`Session file not found: ${norm}`);
  }
  const session = JSON.parse(fs.readFileSync(absSessionPath, "utf8"));
  const metrics = computeSessionMetrics(session, rootDir, norm);
  return {
    courseId: course ? course.id : null,
    sessionFile: norm,
    publicationState: course ? (course.publicationState ?? null) : null,
    hasGrounding: course ? fs.existsSync(path.join(rootDir, course.path, "grounding.json")) : false,
    hasCourseGuide: course ? fs.existsSync(path.join(rootDir, course.path, "COURSE_GUIDE.md")) : false,
    ...metrics,
    relatedFiles: course ? collectRelatedFiles(rootDir, course.id, course.path, norm) : [],
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rawArgs = process.argv.slice(2);
  const strict = rawArgs.includes('--strict');
  const fileIdx = rawArgs.indexOf('--file');
  const fileArg = fileIdx >= 0 ? rawArgs[fileIdx + 1] : null;
  const baseRefIdx = rawArgs.indexOf('--base-ref');
  const baseRefArg = baseRefIdx >= 0 ? rawArgs[baseRefIdx + 1] : null;
  const modeIdx = rawArgs.indexOf('--edit-mode');
  const positional = rawArgs.filter(
    (a, i) => !a.startsWith('--') && (fileIdx < 0 || i !== fileIdx + 1) && (baseRefIdx < 0 || i !== baseRefIdx + 1) && (modeIdx < 0 || i !== modeIdx + 1)
  );

  if (!fileArg && positional.length < 2) {
    console.error('Usage: node scripts/check_session.mjs <course_dir_or_id> <session_num_or_file> [--strict] | --file <path> [--strict]');
    process.exit(2);
  }
  const editMode = modeIdx >= 0 ? rawArgs[modeIdx + 1] : 'structural';
  if (!['structural', 'finalized-correction'].includes(editMode)) throw Error('Invalid edit-mode');
  const summary = fileArg ? inspectSessionByFile(fileArg) : inspectSession(positional[0], positional[1]);
  Object.assign(summary, computeSessionMetrics(JSON.parse(fs.readFileSync(summary.sessionFile, 'utf8')), process.cwd(), summary.sessionFile, baseRefArg || process.env.TRANSCRIPT_BASE_SHA || 'origin/main', undefined, editMode));
  const compact = Object.fromEntries(
    Object.entries(summary).map(([k, v]) => [k, v])
  );
  // Keep output <= 20 lines by serializing nested objects/arrays on one line
  const lines = ['{'];
  const entries = Object.entries(compact).filter(([k,v]) => k !== 'rawTextViolations' || v.length);
  entries.forEach(([k, v], idx) => {
    const comma = idx < entries.length - 1 ? ',' : '';
    lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${comma}`);
  });
  lines.push('}');
  console.log(lines.join('\n'));
  if (strict) {
    const res = evaluateStrictSession(summary);
    if (baseRefArg && fileArg) {
      const curSession = JSON.parse(fs.readFileSync(fileArg, 'utf8'));
      let baseLastUpdated = null;
      try {
        const baseRaw = execFileSync('git', ['show', `${baseRefArg}:${summary.sessionFile}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        baseLastUpdated = JSON.parse(baseRaw).lastUpdated ?? null;
      } catch {
        baseLastUpdated = null;
      }
      const luRes = evaluateLastUpdatedBump(curSession.lastUpdated ?? null, baseLastUpdated);
      if (!luRes.pass) {
        res.violations.push(...luRes.violations);
        res.pass = false;
      }
    }
    if (!res.pass) {
      console.error(`STRICT_CHECK_FAILED: ${res.violations.join(', ')}`);
      process.exit(1);
    }
  }
}
