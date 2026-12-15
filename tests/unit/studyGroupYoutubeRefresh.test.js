import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COURSE_DIR = path.join(ROOT, 'courses/2025釋量論第二品大組共學');

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

test('newly public official YouTube videos (43-48) are transcribed and registered in course.json', () => {
  const course = readJson('courses/2025釋量論第二品大組共學/course.json');
  const expected = [
    {
      sessionId: '43',
      displaySessionId: '27上',
      videoId: '8sDCFUj5E_c',
      title: '第27講 空與無我的差異（上）｜2025《釋量論・第二品》大組共學',
    },
    {
      sessionId: '44',
      displaySessionId: '28上',
      videoId: 'NvsCBFbyRO0',
      title: '第28講 滅諦的後三種行相（上）｜2025《釋量論・第二品》大組共學',
    },
    {
      sessionId: '45',
      displaySessionId: '28下',
      videoId: 'PYIbCsZmPHg',
      title: '第28講 滅諦的後三種行相（下）｜2025《釋量論・第二品》大組共學',
    },
    {
      sessionId: '46',
      displaySessionId: '29上',
      videoId: 'wJn8cpcsYBQ',
      title: '第29講 無我慧才是解脫道（上）｜2025《釋量論・第二品》大組共學',
    },
    {
      sessionId: '47',
      displaySessionId: '29下',
      videoId: 'IQxfpRRoDNE',
      title: '第29講 無我慧才是解脫道（下）｜2025《釋量論・第二品》大組共學',
    },
    {
      sessionId: '48',
      displaySessionId: '30上',
      videoId: 'a_d4qmx4YUg',
      title: '第30講 我執是輪迴的根本（上）｜2025《釋量論・第二品》大組共學',
    },
  ];

  for (const item of expected) {
    const entry = course.sessions.find((session) => session.sessionId === item.sessionId);
    assert.ok(entry, `missing course entry ${item.sessionId}`);
    assert.equal(entry.displaySessionId, item.displaySessionId);
    assert.equal(entry.title, item.title);
    assert.equal(entry.mediaType, 'video/youtube');
    assert.equal(entry.youtubeVideoId, item.videoId);
    assert.equal(entry.youtubeUrl, `https://www.youtube.com/watch?v=${item.videoId}`);
    assert.equal(fs.existsSync(path.join(COURSE_DIR, 'sessions', `session_${item.sessionId}.json`)), true);
  }
});

test('current playlist inventory records 51 total sessions after filling 43-50', () => {
  const course = readJson('courses/2025釋量論第二品大組共學/course.json');
  assert.equal(course.unavailableSessions.length, 0);

  const catalog = readJson('courses/catalog.json');
  const entry = catalog.courses.find((item) => item.id === 'shi-liang-lun-study-group-2025');
  assert.equal(entry.totalSessions, 51);
});

test('historical prototype-44 evidence is explicitly remapped to current playlist item 42 by video identity', () => {
  const currentInventory = readJson('reviews/evidence/study-group-2025/playlist_inventory.json');
  const historicalManifest = readJson('reviews/evidence/study-group-2025/prototype-44/run_manifest.json');
  const remap = fs.readFileSync(
    path.join(ROOT, 'reviews/evidence/study-group-2025/playlist_index_remap_2026-09-28.md'),
    'utf8',
  );

  assert.equal(historicalManifest.playlistIndex, 44);
  assert.match(remap, /historical playlist index \*\*44\*\*/i);
  assert.match(remap, /current playlist index \*\*42\*\*/i);
  assert.match(remap, /`lBOiFeGQblw`/);
  assert.match(remap, /video ID is the stable identity/i);

  const historicalVideo = currentInventory.items.find((item) => item.videoId === historicalManifest.videoId);
  if (historicalVideo) {
    // Inventories retrieved up to 2026-09-28 still list lBOiFeGQblw at index 42.
    assert.equal(historicalVideo.playlistIndex, 42);
  } else {
    // From the 2026-11-26 refresh onward lBOiFeGQblw left the playlist
    // ("This video is unavailable"); the same title continues at index 42 via
    // t4N3uKWRkKs, and the remap note documents this follow-up explicitly.
    assert.ok(
      /lBOiFeGQblw` no longer appears/i.test(remap),
      'remap note must document the removal of lBOiFeGQblw from later inventories',
    );
    const replacement = currentInventory.items.find((item) => item.playlistIndex === 42);
    assert.equal(replacement.videoId, 't4N3uKWRkKs');
    assert.equal(
      replacement.rawTitle,
      '第26講 集諦與滅諦的行相（下）｜2025《釋量論・第二品》大組共學',
    );
  }
});

test('reader has an explicit transcript-pending state for video-only sessions', () => {
  const app = fs.readFileSync(path.join(ROOT, 'src/App.vue'), 'utf8');
  assert.match(app, /currentTranscriptStatus\.value === 'not-transcribed'[\s\S]*?🎬 逐字稿待製作/);
  assert.match(app, /currentTranscriptStatus === 'not-transcribed'/);
  assert.match(app, /此影片已上架，逐字稿尚待製作/);
});
