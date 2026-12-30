#!/usr/bin/env node
// 產生 AI 校正建議 sidecar：每批 30 句、只送 reviewNeeded 句、只呼叫 auto-fast（gx10 router）。
// 用法：node scripts/generate_suggestions.mjs --course <courseId> --session 26 [--model auto-fast] [--batch 30] [--dry]
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) => a.startsWith('--') ? [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true] : null).filter(Boolean));
const COURSE = args.course;
const SESSION = String(args.session || '');
const MODEL = String(args.model || 'auto-fast');
const BATCH_SIZE = Number(args.batch || 30);
if (!Number.isFinite(BATCH_SIZE) || BATCH_SIZE < 20 || BATCH_SIZE > 50) {
  console.error('--batch 必須介於 20–50');
  process.exit(2);
}
const ROUTER = process.env.ROUTER_URL || 'http://127.0.0.1:18770/v1/chat/completions';
const DRY = Boolean(args.dry);
const TYPES = ['typo', 'terminology', 'punctuation', 'filler', 'homophone'];
const CONFIDENCES = ['unambiguous', 'context-guarded'];

if (!COURSE || !SESSION) {
  console.error('需要 --course <courseId> --session <id>');
  process.exit(2);
}

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
async function resolveCoursePath(courseId) {
  const catalog = JSON.parse(await readFile(path.join(repoRoot, 'courses', 'catalog.json'), 'utf8'));
  const entry = (catalog.courses || []).find((c) => c.id === courseId);
  if (!entry?.path) throw new Error(`找不到課程 ${courseId}`);
  return path.join(repoRoot, entry.path);
}
const courseDir = await resolveCoursePath(COURSE);
const sessionPath = path.join(courseDir, 'sessions', `session_${SESSION}.json`);
const session = JSON.parse(await readFile(sessionPath, 'utf8'));
const sentences = [];
for (const p of session.paragraphs || []) for (const s of p.sentences || []) sentences.push(s);
const targets = sentences.filter((s) => s.reviewNeeded && typeof s.text === 'string' && s.text.trim());
console.log(JSON.stringify({sentences: sentences.length, reviewNeeded: targets.length, batchSize: BATCH_SIZE, batches: Math.ceil(targets.length / BATCH_SIZE), model: MODEL}));

if (DRY) process.exit(0);

const SYSTEM_PROMPT = `你是繁體中文佛學講記的校對助手。針對給定的逐字稿句子，找出明確的辨識錯誤並提出最小修改。
只回傳 JSON，不要其他文字：{"suggestions":[{"sentenceId":"...","wrong":"...","correct":"...","type":"typo|terminology|punctuation|filler|homophone","reason":"...","confidence":"unambiguous|context-guarded"}]}
規則：
1. wrong 必須逐字出現在該句原文，且只改必要的字；沒有把握就不要提。
2. 佛學術語以講記用語為準（例如「般若波羅蜜多」「阿耨多羅三藐三菩提」「中觀」「現前地」），不要把正確術語改成別字。
3. type 定義：typo 錯字；terminology 術語用字；punctuation 標點；filler 明顯冗詞重複（如連續重複的語助詞）；homophone 同音誤辨。
4. confidence：unambiguous＝任何人看都同意；context-guarded＝需看上下文或術語庫才確定。
5. 不要改動人名、數字、引文版本；不確定就略過。
6. 一句可多筆，但不要重複同一處。`;

let calls = 0;
const rawSuggestions = [];
for (let i = 0; i < targets.length; i += BATCH_SIZE) {
  const batch = targets.slice(i, i + BATCH_SIZE);
  const payload = batch.map((s) => {
    const idx = sentences.findIndex((x) => x.id === s.id);
    return {sentenceId: s.id, prev: sentences[idx - 1]?.text || '', text: s.text, next: sentences[idx + 1]?.text || ''};
  });
  const body = {
    model: MODEL,
    temperature: 0,
    response_format: {type: 'json_object'},
    messages: [
      {role: 'system', content: SYSTEM_PROMPT},
      {role: 'user', content: JSON.stringify({sentences: payload})},
    ],
  };
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt += 1) {
    calls += 1;
    const response = await fetch(ROUTER, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    if (response.status === 429) {
      console.error('429 from router; aborting without retry loop');
      process.exit(3);
    }
    if (!response.ok) {
      console.error(`router ${response.status}: ${(await response.text()).slice(0, 300)}`);
      continue;
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || '';
    if (data?.usage) console.log(JSON.stringify({batch: i / BATCH_SIZE + 1, usage_total_tokens: data.usage.total_tokens}));
    const jsonText = content.match(/\{[\s\S]*\}/)?.[0];
    if (!jsonText) continue;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      parsed = null;
    }
  }
  if (!parsed) {
    console.error(`batch ${i / BATCH_SIZE + 1} failed to parse`);
    continue;
  }
  for (const s of parsed.suggestions || []) rawSuggestions.push({...s, batchId: `batch-${i / BATCH_SIZE + 1}`});
  console.log(JSON.stringify({batch: i / BATCH_SIZE + 1, batches: Math.ceil(targets.length / BATCH_SIZE), got: (parsed.suggestions || []).length, calls}));
}

// 後處理：anchor 在原文、去重、型別合法、confidence 合法
const byId = new Map(sentences.map((s) => [s.id, s]));
const seen = new Set();
const out = [];
let dropped = 0;
for (const row of rawSuggestions) {
  const sentence = byId.get(row.sentenceId);
  const wrong = typeof row.wrong === 'string' ? row.wrong : '';
  const correct = typeof row.correct === 'string' ? row.correct : '';
  if (!sentence || !wrong || !correct || wrong === correct || !sentence.text.includes(wrong)) { dropped += 1; continue; }
  if (!TYPES.includes(row.type) || !CONFIDENCES.includes(row.confidence)) { dropped += 1; continue; }
  const key = `${row.sentenceId}\u0000${wrong}\u0000${correct}`;
  if (seen.has(key)) { dropped += 1; continue; }
  seen.add(key);
  const offsets = [];
  let from = 0;
  while (true) {
    const at = sentence.text.indexOf(wrong, from);
    if (at < 0) break;
    offsets.push(at);
    from = at + wrong.length;
  }
  out.push({
    id: `sg-${createHash('sha1').update(`${row.sentenceId}|${wrong}|${correct}`).digest('hex').slice(0, 12)}`,
    sentenceId: row.sentenceId,
    start: sentence.start ?? sentence.start_time ?? 0,
    end: sentence.end ?? sentence.end_time ?? 0,
    originalText: sentence.text,
    expectedTextHash: createHash('sha256').update(sentence.text).digest('hex'),
    wrong,
    correct,
    offsets,
    type: row.type,
    reason: typeof row.reason === 'string' && row.reason.trim() ? row.reason.trim() : '（模型未提供理由）',
    confidence: row.confidence,
    source: `auto-fast:${MODEL}`,
    batchId: row.batchId,
  });
}

const sidecar = {
  schema: 'reader-suggestion-sidecar/v1',
  version: 1,
  courseId: COURSE,
  sessionId: SESSION,
  generatedAt: new Date().toISOString(),
  generator: {model: MODEL, batchSize: BATCH_SIZE, calls},
  suggestions: out,
};
const outPath = path.join(repoRoot, 'public', 'suggestions', COURSE, `session_${SESSION}.json`);
await mkdir(path.dirname(outPath), {recursive: true});
await writeFile(outPath, `${JSON.stringify(sidecar, null, 2)}\n`);
console.log(JSON.stringify({written: outPath, kept: out.length, dropped, calls, batches: Math.ceil(targets.length / BATCH_SIZE)}));
