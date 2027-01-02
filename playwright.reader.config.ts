import {defineConfig} from '@playwright/test';
import {readFileSync} from 'node:fs';
const phase=process.env.READER_SMOKE_PHASE === 'deployed' ? 'deployed' : 'artifact';
// 選測白名單單一真相＝tests/browser/spec-manifest.json（Lee 2027-01-02 核准需 Lee 核准項 #2）
const specManifest = JSON.parse(readFileSync(new URL('./tests/browser/spec-manifest.json', import.meta.url), 'utf8'));
const FULL_MATCH: string[] = specManifest.full;
const CORE_MATCH: string[] = specManifest.core;
export default defineConfig({
  testDir: './tests/browser',
  testMatch: process.env.READER_SMOKE_SCOPE === 'hidden-index' ? ['hiddenSearchIndex.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'p0-search' ? ['crossSearchPaging.spec.ts','uxStage5a.spec.ts','uxStage8a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'pure-reading' ? ['pureReadingMode.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'soft-hide' ? ['courseVisibility.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage8b' ? ['uxStage8b.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage8a' ? ['uxStage8a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage4b' ? ['uxStage4b.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage6' ? ['uxStage6.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage5a' ? ['uxStage5a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage4a' ? ['uxStage4a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage3' ? ['uxStage3.spec.ts'] : (process.env.READER_SMOKE_SCOPE === 'core' ? CORE_MATCH : FULL_MATCH),
  timeout: 45000,
  expect: {timeout: 15000},
  retries: phase === 'deployed' ? 1 : 0,
  workers: process.env.CI ? 4 : 2,
  forbidOnly: Boolean(process.env.CI),
  outputDir: `test-results/${phase}`, 
  reporter: [['list'], ['json', {outputFile: `test-results/${phase}.json`}]],
  use: {
    baseURL: process.env.READER_BASE_URL || 'http://127.0.0.1:4173/Transcriptions/',
    browserName: 'chromium',
    serviceWorkers: 'allow',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {name: 'desktop', use: {viewport: {width: 1280, height: 900}}},
    {name: 'mobile', use: {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}},
  ],
});
