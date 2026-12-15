import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function ruleMatches(rule, text) {
  if (!text.includes(rule.wrong)) return false;
  if ((rule.negativeExamples || []).some(word => text.includes(word))) return false;
  if (rule.confidence === 'context-guarded') return (rule.guardKeywords || []).some(word => text.includes(word));
  return rule.confidence === 'unambiguous';
}

export function buildSessionCandidates({courseId, sessionId, status, document, rules}) {
  const sentences = document.sentences || (document.paragraphs || []).flatMap(p => p.sentences || []);
  const final = ['published','confirmed','final','approved','定稿','已發布','已校勘核定'].includes(status);
  return sentences.flatMap((s, index) => {
    if (final && !s.reviewNeeded && !s.reviewRequired) return [];
    const text = s.text || '';
    const start = s.start ?? s.start_time;
    const end = s.end ?? s.end_time;
    if (!s.id || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) return [];
    return rules.filter(rule => ruleMatches(rule, text)).map(rule => {
      const offsets = [];
      for (let i = text.indexOf(rule.wrong); i >= 0; i = text.indexOf(rule.wrong, i + rule.wrong.length)) offsets.push(i);
      return {courseId, sessionId, sentenceId:s.id, start, end, text, offsets,
        wrong:rule.wrong, correct:rule.correct, confidence:rule.confidence, source:rule.source,
        context:{before:sentences[index-1]?.text || '', after:sentences[index+1]?.text || ''},
        expectedTextHash:createHash('sha256').update(text,'utf8').digest('hex')};
    });
  });
}

export function generateSidecars(root = process.cwd()) {
  const lexicon = JSON.parse(fs.readFileSync(path.join(root,'config/adjudication-lexicon.json'),'utf8'));
  const negatives = JSON.parse(fs.readFileSync(path.join(root,'config/doctrinal-disambiguation-rules.json'),'utf8')).rules.map(rule=>rule.negative_example).filter(Boolean);
  const results = {};
  for (const dir of fs.readdirSync(path.join(root,'courses'), {withFileTypes:true}).filter(d=>d.isDirectory())) {
    const coursePath = path.join(root,'courses',dir.name);
    if (!fs.existsSync(path.join(coursePath,'course.json'))) continue;
    const course = JSON.parse(fs.readFileSync(path.join(coursePath,'course.json'),'utf8'));
    const rules = lexicon.courses[course.courseId];
    if (!rules) continue;
    if (!fs.existsSync(path.join(coursePath,'grounding.json'))) throw new Error(`Missing grounding: ${course.courseId}`);
    for (const rule of rules) {
      if (!rule.wrong || !rule.correct || !rule.source || !['unambiguous','context-guarded'].includes(rule.confidence)) throw new Error('Invalid lexicon rule');
    }
    const rows = [];
    for (const session of course.sessions || []) {
      const filename = path.join(root, session.jsonUrl || `courses/${dir.name}/sessions/session_${session.sessionId}.json`);
      if (!fs.existsSync(filename)) continue;
      const document = JSON.parse(fs.readFileSync(filename,'utf8'));
      rows.push(...buildSessionCandidates({courseId:course.courseId,sessionId:session.sessionId,
        status:session.transcriptStatus || session.status || session.publicationState,document,rules:rules.map(rule=>({...rule,negativeExamples:[...(rule.negativeExamples||[]),...negatives]}))}));
    }
    results[course.courseId] = {version:1, courseId:course.courseId, candidates:rows};
  }
  return results;
}

// Generated artifacts live in build output / scratch only, never in session JSON.
export function adjudicationSidecarPlugin() {
  return {name:'adjudication-sidecars',
    configureServer(server) {
      server.middlewares.use((req,res,next) => {
        const match = req.url?.match(/\/adjudication\/([^/?]+)\.json(?:\?.*)?$/);
        if (!match) return next();
        try {
          const sidecar = generateSidecars()[decodeURIComponent(match[1])];
          res.setHeader('Content-Type','application/json; charset=utf-8');
          res.end(JSON.stringify(sidecar || {version:1,candidates:[]}));
        } catch {res.statusCode=500;res.end('{}');}
      });
    },
    generateBundle() {
      for (const [id,data] of Object.entries(generateSidecars())) this.emitFile({type:'asset',fileName:`adjudication/${id}.json`,source:JSON.stringify(data)});
    }};
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/adjudication_sidecar.mjs <scratch-directory>');
  fs.mkdirSync(output,{recursive:true});
  for (const [id,data] of Object.entries(generateSidecars())) fs.writeFileSync(path.join(output,`${id}.json`),JSON.stringify(data,null,2)+'\n');
}
