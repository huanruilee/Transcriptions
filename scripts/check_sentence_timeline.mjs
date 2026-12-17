#!/usr/bin/env node
/**
 * Sentence timeline reachability gate.
 *
 * The reader highlights a sentence by binary search over sentence starts
 * (`src/composables/useTimeSync.ts::findSentenceIndexByTime`, upper-bound search).
 * Two sentences that share a start are therefore indistinguishable on the audio
 * timeline: playback can only ever land on the last one, and the seek buttons of the
 * earlier ones all jump to the same position.  That happened in lecture 05 of
 * `20261129-朝聖正行開示`, where a coarse whisper.cpp segment carrying several
 * sentences was copied onto every sentence it covered (38 groups / 100 sentences).
 *
 * A group is defined by TIME, not by sentence id: any two sentences with the same
 * start belong to one group, whatever their ids look like.  Child-clause ids
 * (`seg-XXXX-2` …) are reported separately (`childIdSentences`) so a rename cannot
 * hide a group, but an id shape is not itself a violation — only a shared start is.
 *
 * Usage:
 *   node scripts/check_sentence_timeline.mjs <course-dir|session.json> [...]
 *   node scripts/check_sentence_timeline.mjs courses/20261129-朝聖正行開示 --json
 *
 * Exit code 1 when any session violates the timeline invariants.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const START_EPS = 0.005;   // 2-decimal timecodes: anything closer than this is "the same start"
const ENVELOPE_EPS = 0.011;

const CHILD_ID_RE = /^seg-\d{4,}-\d+$/;

function flatten(session) {
  const rows = [];
  for (const p of session.paragraphs || []) {
    for (const s of p.sentences || []) rows.push({ ...s, paragraphId: p.id });
  }
  return rows;
}

export function timelineReport(session) {
  const rows = flatten(session);
  const starts = rows.map(s => Math.round(Number(s.start) * 100) / 100);

  const sharedGroups = [];
  let run = [];
  for (const [i, row] of rows.entries()) {
    if (run.length && Math.abs(starts[i] - starts[run[run.length - 1]]) <= START_EPS) {
      run.push(i);
      continue;
    }
    if (run.length > 1) sharedGroups.push(run);
    run = [i];
  }
  if (run.length > 1) sharedGroups.push(run);

  const nonMonotonicStarts = [];
  const disclosedNonMonotonicStarts = [];
  const disclosed = /重疊|倒退/u.test(session.qualityReview?.readerNotice ?? "");
  for (let i = 1; i < rows.length; i += 1) {
    if (rows[i].start < rows[i - 1].start) {
      nonMonotonicStarts.push(rows[i].id);
      if (disclosed && rows[i].reviewNeeded === true && rows[i-1].reviewNeeded === true) disclosedNonMonotonicStarts.push(rows[i].id);
    }
  }
  const nonPositiveDurations = rows.filter(s => !(Number(s.end) > Number(s.start))).map(s => s.id);

  let minStartGap = null;
  for (let i = 1; i < rows.length; i += 1) {
    const gap = rows[i].start - rows[i - 1].start;
    if (minStartGap === null || gap < minStartGap) minStartGap = Number(gap.toFixed(3));
  }

  const childIdSentences = rows.filter(s => CHILD_ID_RE.test(String(s.id || ''))).map(s => s.id);

  const envelopeMismatches = [];
  for (const p of session.paragraphs || []) {
    const sents = p.sentences || [];
    if (!sents.length) {
      envelopeMismatches.push({ paragraphId: p.id, reason: 'empty paragraph' });
      continue;
    }
    const first = Math.min(...sents.map(s => Number(s.start)));
    const last = Math.max(...sents.map(s => Number(s.end)));
    if (Math.abs(Number(p.start) - first) > ENVELOPE_EPS) {
      envelopeMismatches.push({ paragraphId: p.id, reason: `start ${p.start} != first sentence ${first}` });
    }
    if (Math.abs(Number(p.end) - last) > ENVELOPE_EPS) {
      envelopeMismatches.push({ paragraphId: p.id, reason: `end ${p.end} != last sentence end ${last}` });
    }
  }

  return {
    sentences: rows.length,
    distinctStarts: new Set(starts).size,
    sharedStartGroups: sharedGroups.length,
    sharedStartSentences: sharedGroups.reduce((a, g) => a + g.length, 0),
    sharedStartGroupIds: sharedGroups.map(g => rows[g[0]].id),
    nonMonotonicStarts: nonMonotonicStarts.length,
    disclosedNonMonotonicStarts,
    warnings: disclosedNonMonotonicStarts.map(id => `disclosed-timeline-reversal: ${id}; both neighbors reviewNeeded, pending listening.`),
    nonPositiveDurations: nonPositiveDurations.length,
    minStartGap,
    childIdSentences: childIdSentences.length,
    childIdSample: childIdSentences.slice(0, 5),
    paragraphEnvelopeMismatches: envelopeMismatches.length,
    envelopeDetails: envelopeMismatches.slice(0, 5),
    pass: sharedGroups.length === 0
      && nonMonotonicStarts.length === disclosedNonMonotonicStarts.length
      && nonPositiveDurations.length === 0
      && envelopeMismatches.length === 0,
  };
}

function sessionFiles(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  const dir = path.join(target, 'sessions');
  if (!fs.existsSync(dir)) throw new Error(`no sessions/ under ${target}`);
  return fs.readdirSync(dir)
    .filter(f => /^session_.*\.json$/.test(f))
    .sort()
    .map(f => path.join(dir, f));
}

function main(argv) {
  const json = argv.includes('--json');
  const targets = argv.filter(a => !a.startsWith('--'));
  if (!targets.length) {
    console.error('Usage: node scripts/check_sentence_timeline.mjs <course-dir|session.json> [...] [--json]');
    return 2;
  }
  const results = [];
  for (const target of targets) {
    for (const file of sessionFiles(target)) {
      const session = JSON.parse(fs.readFileSync(file, 'utf8'));
      results.push({ file, ...timelineReport(session) });
    }
  }
  if (json) {
    console.log(JSON.stringify({ results }, null, 1));
  } else {
    for (const r of results) {
      console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.file}`);
      console.log(`  sentences=${r.sentences} distinctStarts=${r.distinctStarts} `
        + `sharedStartGroups=${r.sharedStartGroups} sharedStartSentences=${r.sharedStartSentences} `
        + `minStartGap=${r.minStartGap}`);
      console.log(`  nonMonotonicStarts=${r.nonMonotonicStarts} nonPositiveDurations=${r.nonPositiveDurations} `
        + `paragraphEnvelopeMismatches=${r.paragraphEnvelopeMismatches} childIdSentences=${r.childIdSentences}`);
      if (r.sharedStartGroups) console.log(`  shared groups: ${r.sharedStartGroupIds.join(', ')}`);
      for (const warning of r.warnings) console.log(`  WARNING ${warning}`);
      for (const d of r.envelopeDetails) console.log(`  envelope: ${d.paragraphId} ${d.reason}`);
    }
  }
  return results.every(r => r.pass) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)));
}
