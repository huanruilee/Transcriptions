import { describe, it, expect, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { createPinia, setActivePinia } from 'pinia';
import {
  SECRET_ENTRY_HASH,
  SECRET_ENTRY_STORAGE_KEY,
  sha256Hex,
  matchesSecretHash,
  isSecretEntryUnlocked,
  persistSecretEntryUnlock,
  clearSecretEntryUnlock,
} from '../../src/utils/secretEntry';
import { useSecretEntryStore } from '../../src/stores/secretEntry';
import { useCourseStore } from '../../src/stores/course';

const nodeSha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

describe('首頁暗語入口：SHA-256 比對與解鎖狀態', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    window.localStorage.clear();
  });

  it('sha256Hex 與 node:crypto 對同一輸入（含中文、空字串、長字串）一致', () => {
    for (const sample of ['', 'abc', '朝聖正行', 'mix 中英 123 !@#', 'x'.repeat(1000), '👍 ok']) {
      expect(sha256Hex(sample)).toBe(nodeSha256(sample));
    }
    // 已知向量
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('只存摘要：目標常數是 64 位 hex，且比對邏輯可用自訂摘要驗證（不需明文）', () => {
    expect(SECRET_ENTRY_HASH).toMatch(/^[0-9a-f]{64}$/);
    expect(matchesSecretHash('anything')).toBe(false);
    const probe = 'probe-passphrase';
    expect(matchesSecretHash(probe, sha256Hex(probe))).toBe(true);
    expect(matchesSecretHash(probe, sha256Hex(probe + 'x'))).toBe(false);
    // 忽略前後空白
    expect(matchesSecretHash(`  ${probe} `, sha256Hex(probe))).toBe(true);
  });

  it('錯誤暗語不解鎖；解鎖後寫入 localStorage，清除後回到未解鎖', () => {
    const store = useSecretEntryStore();
    expect(store.unlocked).toBe(false);
    expect(store.unlock('wrong-secret')).toBe(false);
    expect(store.unlocked).toBe(false);
    expect(isSecretEntryUnlocked()).toBe(false);
    // 用摘要值預置 localStorage 模擬「先前已輸入正確暗語的裝置」
    window.localStorage.setItem(SECRET_ENTRY_STORAGE_KEY, SECRET_ENTRY_HASH);
    expect(isSecretEntryUnlocked()).toBe(true);
    clearSecretEntryUnlock();
    expect(isSecretEntryUnlocked()).toBe(false);
    persistSecretEntryUnlock();
    expect(isSecretEntryUnlocked()).toBe(true);
  });

  it('解鎖後課程目錄才包含隱藏講次；未解鎖時與公開目錄一致', () => {
    const secretEntry = useSecretEntryStore();
    const course = useCourseStore();
    const hidden = course.catalog.filter((c) => c.id.startsWith('cs-')).map((c) => c.id);
    expect(hidden.length).toBe(2);
    expect(course.visibleCatalog.map((c) => c.id)).toEqual(course.listedCatalog.map((c) => c.id));
    expect(course.visibleCatalog.some((c) => hidden.includes(c.id))).toBe(false);
    secretEntry.unlocked = true;
    expect(course.visibleCatalog.length).toBe(course.catalog.length);
    for (const id of hidden) expect(course.visibleCatalog.some((c) => c.id === id)).toBe(true);
  });
});
