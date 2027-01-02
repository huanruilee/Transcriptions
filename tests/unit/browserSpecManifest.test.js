import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const manifestPath = path.join(root, 'tests/browser/spec-manifest.json');
const browserDir = path.join(root, 'tests/browser');

function readManifest() {
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

function diskSpecs() {
  return readdirSync(browserDir)
    .filter((name) => name.endsWith('.spec.ts'))
    .sort();
}

test('browser spec manifest: 磁碟上每支 spec 都已登記（未註冊數 === 0）', () => {
  const manifest = readManifest();
  const registered = new Set([...(manifest.full || []), ...(manifest.core || [])]);
  const orphans = diskSpecs().filter((name) => !registered.has(name));
  assert.deepEqual(orphans, [], `未登記的 browser spec：${orphans.join(', ')}`);
  assert.equal(orphans.length, 0);
});

test('browser spec manifest: full 與磁碟清單一致且無重複', () => {
  const manifest = readManifest();
  const full = manifest.full || [];
  const disk = diskSpecs();
  assert.equal(new Set(full).size, full.length, 'full 有重複條目');
  assert.deepEqual([...full].sort(), disk, 'full 必須與 tests/browser/*.spec.ts 完全一致');
  assert.equal(manifest.counts?.full, full.length, 'counts.full 與 full 長度不符');
  assert.equal(manifest.counts?.on_disk, disk.length, 'counts.on_disk 與磁碟檔數不符');
});

test('browser spec manifest: core 是 full 的子集且都在磁碟上', () => {
  const manifest = readManifest();
  const full = new Set(manifest.full || []);
  const core = manifest.core || [];
  const disk = new Set(diskSpecs());
  assert.ok(core.length > 0, 'core 不可為空');
  const notInFull = core.filter((name) => !full.has(name));
  assert.deepEqual(notInFull, [], `core 有不在 full 的條目：${notInFull.join(', ')}`);
  const missing = core.filter((name) => !disk.has(name));
  assert.deepEqual(missing, [], `core 有磁碟上不存在的條目：${missing.join(', ')}`);
  assert.equal(manifest.counts?.core, core.length, 'counts.core 與 core 長度不符');
});

test('browser spec manifest: 先前未登記的孤兒 spec 已納入 full', () => {
  const manifest = readManifest();
  const full = new Set(manifest.full || []);
  assert.ok(full.has('ruzhong59bRelease.spec.ts'), 'ruzhong59bRelease.spec.ts 必須在 full');
  for (const orphan of manifest._orphan_specs || []) {
    assert.ok(full.has(orphan), `_orphan_specs 列出的 ${orphan} 必須在 full`);
  }
});
