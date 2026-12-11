/**
 * tests/unit/lectureMetrics.test.js
 *
 * 每講耗時量測（scripts/lecture_metrics.py）的算術契約：
 * 1. 只給 start/end 的階段要換算成 seconds，總耗時是各階段合計。
 * 2. 60 分鐘／60K context 門檻要自動判定並寫出原因，不靠人手填。
 * 3. 同一講重複 append 時 revision 遞增，show 取最新一版。
 *
 * 量測只是記錄，不改流程；這支測試守住「記錄本身不會算錯」。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const TOOL = path.join(ROOT, 'scripts/lecture_metrics.py');

function run(args, input) {
  const output = execFileSync('python3', [TOOL, ...args], {
    input,
    encoding: 'utf8',
  });
  return output.trim();
}

function tempMetrics() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-metrics-'));
  return path.join(dir, 'metrics.jsonl');
}

test('只給 start/end 的階段會換算秒數，總耗時為各階段合計', () => {
  const metrics = tempMetrics();
  run(
    ['--metrics', metrics, 'append'],
    JSON.stringify({
      lecture: 900,
      course: 'fixture-course',
      stages: {
        intake: { start: '2026-12-11T08:00:00+08:00', end: '2026-12-11T08:02:00+08:00' },
        asr: { start: '2026-12-11T08:02:00+08:00', end: '2026-12-11T08:12:00+08:00' },
        merge: null,
      },
      context_peak_tokens: 12000,
    }),
  );
  const record = JSON.parse(run(['--metrics', metrics, 'show', '--lecture', '900']));
  assert.equal(record.stages.intake.seconds, 120);
  assert.equal(record.stages.asr.seconds, 600);
  assert.equal(record.total_seconds, 720);
  assert.equal(record.wall_clock_seconds, 720);
  assert.equal(record.over_threshold, false);
  assert.deepEqual(record.threshold_reasons, []);
  // 必要階段鍵必須存在，未發生者為 null。
  for (const key of ['quality_gate', 'pr_ci', 'merge', 'deploy', 'acceptance']) {
    assert.ok(key in record.stages, `缺少階段鍵 ${key}`);
    assert.equal(record.stages[key], null);
  }
});

test('超過 60 分鐘或 context 超過 60K 時標記 over_threshold 並寫出原因', () => {
  const metrics = tempMetrics();
  run(
    ['--metrics', metrics, 'append'],
    JSON.stringify({
      lecture: 901,
      stages: {
        intake: { seconds: 100 },
        quality_gate: { seconds: 4000 },
      },
      context_peak_tokens: 61000,
    }),
  );
  const record = JSON.parse(run(['--metrics', metrics, 'show', '--lecture', '901']));
  assert.equal(record.total_seconds, 4100);
  assert.equal(record.over_threshold, true);
  assert.equal(record.threshold_reasons.length, 2);
  assert.match(record.threshold_reasons.join(' '), /3600/);
  assert.match(record.threshold_reasons.join(' '), /60000/);
});

test('同一講重複 append 會遞增 revision，show 取最新版本', () => {
  const metrics = tempMetrics();
  run(['--metrics', metrics, 'append'], JSON.stringify({ lecture: 902, stages: { intake: { seconds: 60 } } }));
  run(
    ['--metrics', metrics, 'append'],
    JSON.stringify({ lecture: 902, status: 'published', stages: { intake: { seconds: 60 } } }),
  );
  const record = JSON.parse(run(['--metrics', metrics, 'show', '--lecture', '902']));
  assert.equal(record.revision, 2);
  assert.equal(record.status, 'published');
  assert.equal(fs.readFileSync(metrics, 'utf8').trim().split('\n').length, 2);
});

test('以舊記錄為底補記新階段時，總計與門檻會重算而不是沿用舊值', () => {
  const metrics = tempMetrics();
  run(['--metrics', metrics, 'append'], JSON.stringify({ lecture: 903, stages: { intake: { seconds: 600 } } }));
  const snapshot = JSON.parse(run(['--metrics', metrics, 'show', '--lecture', '903']));
  assert.equal(snapshot.total_seconds, 600);
  // 實務上 worker 會把 show 出來的記錄（已含 total_seconds／over_threshold）補上新階段再 append。
  snapshot.stages.quality_gate = { seconds: 4000 };
  run(['--metrics', metrics, 'append'], JSON.stringify(snapshot));
  const record = JSON.parse(run(['--metrics', metrics, 'show', '--lecture', '903']));
  assert.equal(record.total_seconds, 4600);
  assert.equal(record.over_threshold, true);
  assert.match(record.threshold_reasons.join(' '), /3600/);
});

function makeProfile({ apiCalls = 1, logFiles = {} } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-metrics-home-'));
  fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
  execFileSync('python3', [
    '-c',
    [
      'import sqlite3, sys',
      'db = sqlite3.connect(sys.argv[1])',
      'db.execute("create table sessions (id text, started_at real, ended_at real, api_call_count int,'
        + ' input_tokens int, output_tokens int, cache_read_tokens int, model text, cwd text)")',
      'db.execute("insert into sessions values (?,?,?,?,?,?,?,?,?)", (sys.argv[2], 0, None, int(sys.argv[3]), 100, 10, 0, "m", "/x"))',
      'db.commit()',
    ].join('\n'),
    path.join(home, 'state.db'),
    `local-${'a'.repeat(40)}`,
    String(apiCalls),
  ]);
  for (const [name, text] of Object.entries(logFiles)) {
    fs.writeFileSync(path.join(home, 'logs', name), text);
  }
  return home;
}

const apiLine = (promptTokens) =>
  `2026-12-11 09:54:08,123 INFO [local-${'a'.repeat(40)}] agent.conversation_loop: `
  + `API call #1: model=m provider=p in=${promptTokens} out=5 total=${promptTokens + 5} latency=1.0s\n`;

test('collect 會掃描所有 agent.log 輪替檔，取真正的 context 峰值', () => {
  const home = makeProfile({
    logFiles: { 'agent.log': '', 'agent.log.1': apiLine(1000), 'agent.log.2': apiLine(70000) },
  });
  const stats = JSON.parse(
    execFileSync('python3', [TOOL, 'collect', '--session', `local-${'a'.repeat(40)}`], {
      encoding: 'utf8',
      env: { ...process.env, HERMES_HOME: home },
    }),
  );
  assert.equal(stats.context_peak_tokens, 70000);
  assert.equal(stats.log_coverage, 'complete');
  assert.ok(stats.log_files.some((file) => file.endsWith('agent.log.2')));
});

test('沒有可比對的 log 時 context 峰值回 null，不假裝量到 0', () => {
  const home = makeProfile();
  const stats = JSON.parse(
    execFileSync('python3', [TOOL, 'collect', '--session', `local-${'a'.repeat(40)}`], {
      encoding: 'utf8',
      env: { ...process.env, HERMES_HOME: home },
    }),
  );
  assert.equal(stats.context_peak_tokens, null);
  assert.equal(stats.log_coverage, 'none');
});
