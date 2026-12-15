// Stage 5a: build-time course-sharded 2-gram search index.
// Index shards are derived artifacts: emitted into the build output (or a
// scratch directory via CLI), never committed and never written back into
// course/session JSON. Scope mirrors the reader: every courses/*/course.json
// course, its sessions plus pendingSessions (the same set App.vue lists).
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildShard, paragraphRecord } from '../src/utils/crossSearchCore.js';

export function generateSearchIndex(root = process.cwd()) {
  const coursesDir = path.join(root, 'courses');
  const shards = new Map();
  const manifestCourses = [];
  const dirs = fs.readdirSync(coursesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const dir of dirs) {
    const coursePath = path.join(coursesDir, dir, 'course.json');
    if (!fs.existsSync(coursePath)) continue;
    const course = JSON.parse(fs.readFileSync(coursePath, 'utf8'));
    const courseId = course.courseId;
    if (!courseId) continue;
    const records = [];
    let sessions = 0;
    for (const session of [...(course.sessions || []), ...(course.pendingSessions || [])]) {
      const jsonUrl = session.jsonUrl || `courses/${dir}/sessions/session_${session.sessionId}.json`;
      const filename = path.join(root, jsonUrl);
      if (!fs.existsSync(filename)) continue;
      const document = JSON.parse(fs.readFileSync(filename, 'utf8'));
      sessions += 1;
      for (const paragraph of document.paragraphs || []) {
        const record = paragraphRecord({
          sessionId: session.sessionId,
          sessionTitle: session.title || document.title || '',
          paragraph,
        });
        if (record) records.push(record);
      }
    }
    if (!records.length) continue;
    const shard = buildShard({ courseId, courseTitle: course.title || dir, records });
    const body = JSON.stringify(shard);
    shards.set(courseId, shard);
    manifestCourses.push({
      courseId,
      courseTitle: shard.courseTitle,
      path: `search-index/${courseId}.json`,
      sessions,
      paragraphs: records.length,
      bytes: Buffer.byteLength(body),
      gzipBytes: gzipSync(body).length,
    });
  }
  manifestCourses.sort((a, b) => a.courseId.localeCompare(b.courseId));
  return { manifest: { version: 1, courses: manifestCourses }, shards };
}

let cached = null;
function loadIndex() {
  if (!cached) cached = generateSearchIndex(process.cwd());
  return cached;
}

export function searchIndexPlugin() {
  return {
    name: 'cross-search-index',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = req.url?.match(/\/search-index\/([^/?]+)\.json(?:\?.*)?$/);
        if (!match) return next();
        try {
          const { manifest, shards } = loadIndex();
          const name = decodeURIComponent(match[1]);
          const data = name === 'manifest' ? manifest : shards.get(name);
          if (!data) { res.statusCode = 404; res.end('{}'); return; }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify(data));
        } catch (error) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(error?.message || error) }));
        }
      });
    },
    generateBundle() {
      const { manifest, shards } = loadIndex();
      this.emitFile({ type: 'asset', fileName: 'search-index/manifest.json', source: JSON.stringify(manifest) });
      for (const [courseId, shard] of shards) {
        this.emitFile({ type: 'asset', fileName: `search-index/${courseId}.json`, source: JSON.stringify(shard) });
      }
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/search_index.mjs <scratch-directory>');
  const { manifest, shards } = generateSearchIndex(process.cwd());
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const [courseId, shard] of shards) {
    fs.writeFileSync(path.join(output, `${courseId}.json`), JSON.stringify(shard));
  }
  for (const c of manifest.courses) {
    console.log(`${c.courseId}\t${c.courseTitle}\tsessions=${c.sessions}\tparagraphs=${c.paragraphs}\tbytes=${c.bytes}\tgzip=${c.gzipBytes}`);
  }
  const total = manifest.courses.reduce((n, c) => n + c.gzipBytes, 0);
  console.log(`total gzip bytes=${total} (${(total / 1048576).toFixed(2)} MiB)`);
}
