// 只跑資料驅動的 ruzhongRelease.spec.ts 用的 runner config。
//
// 為什麼需要：playwright.reader.config.ts 的 FULL_MATCH／CORE_MATCH 是硬寫檔名白名單，
// 本輪不得改（需 Lee 核准），所以新增的 ruzhongRelease.spec.ts 在原本的 testMatch 下
// 收集不到（CLI 檔名引數是 testMatch 之後的過濾，--list 回 Total: 0 tests）。
// 這支 config 只繼承原 config 的 projects／baseURL／timeout／expect timeout（門檻全部不變），
// 把 testMatch 指到新 spec，輸出目錄分開避免覆蓋主 suite 的 json 報告。
// 不改 CI 選測：CI 仍只跑 playwright.reader.config.ts。
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {defineConfig} from '@playwright/test';
import base from '../../playwright.reader.config';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const phase = process.env.READER_SMOKE_PHASE === 'deployed' ? 'deployed' : 'artifact';

export default defineConfig({
  ...base,
  testDir: here,
  testMatch: ['ruzhongRelease.spec.ts'],
  outputDir: path.join(repoRoot, 'test-results', `${phase}-ruzhong`),
  reporter: [['list'], ['json', {outputFile: path.join(repoRoot, 'test-results', `${phase}-ruzhong.json`)}]],
});
