// Stage 5a: build-time course-sharded 2-gram search index.
// Index shards are derived artifacts: emitted into the build output (or a
// scratch directory via CLI), never committed and never written back into
// course/session JSON. Scope mirrors the reader: every courses/*/course.json
// listed course, its sessions plus pendingSessions. Unlisted courses remain
// directly readable but are omitted from all discovery shards and metadata.
import fs from 'node:fs';
import {isUnlistedCourse} from '../src/utils/courseVisibility.js';
import {projectApprovedRebuild} from '../src/utils/approvedRebuildReader.js';
import {applyTimingOverlay} from '../src/utils/audioCalibrationOverlay.js';
import {sanitizeQuoteText} from '../src/utils/quoteSanitizer.js';
import {createHash} from 'node:crypto';
import {sessionSearchNodes,nodesAtTime} from '../src/utils/searchNodes.js';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildShard, paragraphRecord } from '../src/utils/crossSearchCore.js';

export function projectSearchSession(session, document) {
  const result = {sessionId: session.sessionId, title: sanitizeQuoteText(session.title || document.title || '')};
  for (const key of ['trustTier','qualityTier','transcriptStatus','reviewStatus','status','transcriptPublicationState','publicationState']) {
    if (typeof session[key] === 'string') result[key] = sanitizeQuoteText(session[key]);
  }
  return result;
}

export async function generateSearchIndex(root = process.cwd(), { scope = 'public', pathPrefix = 'search-index/' } = {}) {
  // scope: 'public' 只收公開講次（unlisted 永不進公開索引）；'hidden' 只收 unlisted（P1 隱藏講獨立索引）；
  // 'all' 全部。預設與既有契約相同＝public。manifest 會帶 scope，讀者可據此決定是否再過濾。
  if (!['public', 'hidden', 'all'].includes(scope)) throw new Error(`Unknown search index scope: ${scope}`);
  const coursesDir = path.join(root, 'courses');
  const shards = new Map(), compressedShards = new Map();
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
    const unlisted = isUnlistedCourse(courseId);
    if ((scope === 'public' && unlisted) || (scope === 'hidden' && !unlisted)) continue;
    const tocPath = path.join(coursesDir,dir,'toc.json');
    const toc = fs.existsSync(tocPath) ? JSON.parse(fs.readFileSync(tocPath,'utf8')) : {};
    const records = [], sessionList = [], nodeList = [];
    let sessions = 0;
    for (const session of [...(course.sessions || []), ...(course.pendingSessions || [])]) {
      const jsonUrl = session.jsonUrl || `courses/${dir}/sessions/session_${session.sessionId}.json`;
      const filename = path.join(root, jsonUrl);
      if (!fs.existsSync(filename)) continue;
      const sourceText=fs.readFileSync(filename,'utf8');
      let document=JSON.parse(sourceText);
      if(session.sourceRebuildInReader && session.sourceRebuildPage){
        // Fail closed at build time rather than publish an index of a different body.
        const publicationText=fs.readFileSync(path.join(coursesDir,dir,'publications',session.sourceRebuildPage.replace(/\.html$/,'.json')),'utf8');
        document=await projectApprovedRebuild(sourceText,JSON.parse(publicationText));
        if(session.audioCalibrationOverlay)document=await applyTimingOverlay(document,sourceText,publicationText,fs.readFileSync(path.join(coursesDir,dir,session.audioCalibrationOverlay),'utf8'),session.audioCalibrationOverlayDigest);
      }
      sessions += 1;
      const nodes = sessionSearchNodes(toc,document,String(session.sessionId));
      nodeList.push(...nodes.map(({end,...node})=>({...node,end:Number.isFinite(end)?end:null})));
      sessionList.push(projectSearchSession(session,document));
      for (const paragraph of document.paragraphs || []) {
        const record = paragraphRecord({
          sessionId: session.sessionId,
          sessionTitle: session.title || document.title || '',
          paragraph: {...paragraph,nodeIds:nodesAtTime(nodes,paragraph.start).map(n=>n.id),outline:nodesAtTime(nodes,paragraph.start).map(n=>n.title).join("｜")},
        });
        if (record) records.push(record);
      }
    }
    if (!records.length) continue;
    const parts = [];
    function emitPart(rows) {
      const shard = buildShard({courseId,courseTitle:sanitizeQuoteText(course.title || dir),records:rows});
      const body = JSON.stringify(shard), compressed = gzipSync(body), gzipBytes = compressed.length;
      if (gzipBytes > 2*1024*1024 && rows.length > 1) {
        const mid = Math.floor(rows.length/2);emitPart(rows.slice(0,mid));emitPart(rows.slice(mid));return;
      }
      if (gzipBytes > 2*1024*1024) throw new Error('Single paragraph exceeds shard budget');
      const id = parts.length ? `${courseId}--${parts.length}` : courseId;
      shards.set(id,shard);compressedShards.set(id,compressed);
      parts.push({path:`${pathPrefix}${id}.json`,gzipBytes,sha256:createHash('sha256').update(body).digest('hex'),bytes:Buffer.byteLength(body),paragraphs:rows.length,sessionIds:[...new Set(rows.map(r=>r.sessionId))],nodeIds:[...new Set(rows.flatMap(r=>r.nodeIds))]});
    }
    emitPart(records);
    manifestCourses.push({courseId,courseTitle:sanitizeQuoteText(course.title || dir),path:parts[0].path,sessions,paragraphs:records.length,bytes:parts.reduce((n,p)=>n+p.bytes,0),gzipBytes:parts.reduce((n,p)=>n+p.gzipBytes,0),shards:parts,sessionList,nodeList});
  }
  manifestCourses.sort((a, b) => a.courseId.localeCompare(b.courseId));
  return { manifest: { version: 2, scope, courses: manifestCourses }, shards, compressedShards };
}

const cached = new Map();
async function loadIndex(hidden = false) {
  const scope = hidden ? 'hidden' : 'public';
  if (!cached.has(scope)) cached.set(scope, generateSearchIndex(process.cwd(), hidden
    ? {scope, pathPrefix:'search-index/hidden/'} : {scope}));
  return cached.get(scope);
}

export function searchIndexPlugin() {
  return {
    name: 'cross-search-index',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const match = req.url?.match(/\/search-index\/(hidden\/)?([^/?]+)\.json(\.gz\.bin)?(?:\?.*)?$/);
        if (!match) return next();
        try {
          const { manifest, shards, compressedShards } = await loadIndex(Boolean(match[1]));
          const name = decodeURIComponent(match[2]);
          const data = name === 'manifest' && !match[3] ? manifest : shards.get(name);
          if (!data) { res.statusCode = 404; res.end('{}'); return; }
          res.setHeader('Content-Type', match[3] ? 'application/gzip' : 'application/json; charset=utf-8');
          res.end(match[3] ? compressedShards.get(name) : JSON.stringify(data));
        } catch (error) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(error?.message || error) }));
        }
      });
    },
    async generateBundle() {
      for (const hidden of [false, true]) {
        const {manifest, compressedShards} = await loadIndex(hidden);
        const prefix = hidden ? 'search-index/hidden/' : 'search-index/';
        this.emitFile({type:'asset',fileName:`${prefix}manifest.json`,source:JSON.stringify(manifest)});
        for (const [id, source] of compressedShards) {
          this.emitFile({type:'asset',fileName:`${prefix}${id}.json.gz.bin`,source});
        }
      }
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/search_index.mjs <scratch-directory> [--scope=public|hidden|all]');
  const scopeArg = process.argv.find(a => a.startsWith('--scope='))?.slice('--scope='.length) || 'public';
  const { manifest, shards, compressedShards } = await generateSearchIndex(process.cwd(), { scope: scopeArg });
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  for (const [courseId, shard] of shards) {
    fs.writeFileSync(path.join(output, `${courseId}.json.gz.bin`),compressedShards.get(courseId));
    if (process.argv.includes('--debug-json')) fs.writeFileSync(path.join(output, `${courseId}.json`), JSON.stringify(shard));
  }
  for (const c of manifest.courses) {
    console.log(`${c.courseId}\t${c.courseTitle}\tsessions=${c.sessions}\tparagraphs=${c.paragraphs}\tbytes=${c.bytes}\tgzip=${c.gzipBytes}`);
  }
  const total = manifest.courses.reduce((n, c) => n + c.gzipBytes, 0);
  console.log(`total gzip bytes=${total} (${(total / 1048576).toFixed(2)} MiB)`);
}
