import {defineConfig} from '@playwright/test';
const phase=process.env.READER_SMOKE_PHASE === 'deployed' ? 'deployed' : 'artifact';
const FULL_MATCH = ['hiddenSearchIndex.spec.ts','crossSearchPaging.spec.ts','courseVisibility.spec.ts','proofreadMode.spec.ts','pureReadingMode.spec.ts','readerSuggestions.spec.ts','uxStage8b.spec.ts','uxStage8a.spec.ts','uxStage7.spec.ts','uxStage6.spec.ts', 'readerRelease.spec.ts', 'uxStage2.spec.ts', 'ruzhong01Release.spec.ts', 'ruzhong38aRelease.spec.ts', 'ruzhong38bRelease.spec.ts', 'ruzhong39aRelease.spec.ts', 'ruzhong39bRelease.spec.ts', 'ruzhong40aRelease.spec.ts', 'ruzhong40bRelease.spec.ts', 'ruzhong41aRelease.spec.ts', 'ruzhong41bRelease.spec.ts', 'ruzhong42aRelease.spec.ts', 'ruzhong42bRelease.spec.ts', 'ruzhong43aRelease.spec.ts', 'ruzhong43bRelease.spec.ts', 'ruzhong44aRelease.spec.ts', 'ruzhong44bRelease.spec.ts', 'ruzhong45aRelease.spec.ts', 'ruzhong45bRelease.spec.ts', 'ruzhong46aRelease.spec.ts', 'ruzhong46bRelease.spec.ts', 'ruzhong47aRelease.spec.ts', 'ruzhong47bRelease.spec.ts', 'ruzhong48aRelease.spec.ts', 'ruzhong48bRelease.spec.ts', 'ruzhong49aRelease.spec.ts', 'ruzhong49bRelease.spec.ts', 'ruzhong50aRelease.spec.ts', 'ruzhong50bRelease.spec.ts', 'ruzhong51aRelease.spec.ts', 'ruzhong51bRelease.spec.ts', 'ruzhong52aRelease.spec.ts', 'ruzhong52bRelease.spec.ts', 'ruzhong53aRelease.spec.ts', 'ruzhong53bRelease.spec.ts', 'ruzhong54aRelease.spec.ts', 'ruzhong54bRelease.spec.ts', 'ruzhong55aRelease.spec.ts', 'ruzhong55bRelease.spec.ts', 'ruzhong56aRelease.spec.ts', 'ruzhong56bRelease.spec.ts', 'ruzhong57aRelease.spec.ts', 'ruzhong57bRelease.spec.ts', 'ruzhong58aRelease.spec.ts', 'ruzhong58bRelease.spec.ts', 'ruzhong59aRelease.spec.ts', 'ruzhong60aRelease.spec.ts', 'mobilePlayerRows.spec.ts','p2AcceptanceMatrix.spec.ts'];
const CORE_MATCH = ['uxStage4a.spec.ts', 'floatingReturnOneTap.spec.ts', 'readerRelease.spec.ts', 'uxStage2.spec.ts', 'ruzhong01Release.spec.ts', 'ruzhong60aRelease.spec.ts'];
export default defineConfig({
  testDir: './tests/browser',
  testMatch: process.env.READER_SMOKE_SCOPE === 'hidden-index' ? ['hiddenSearchIndex.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'p0-search' ? ['crossSearchPaging.spec.ts','uxStage5a.spec.ts','uxStage8a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'pure-reading' ? ['pureReadingMode.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'soft-hide' ? ['courseVisibility.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage8b' ? ['uxStage8b.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage8a' ? ['uxStage8a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage4b' ? ['uxStage4b.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage6' ? ['uxStage6.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage5a' ? ['uxStage5a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage4a' ? ['uxStage4a.spec.ts'] : process.env.READER_SMOKE_SCOPE === 'stage3' ? ['uxStage3.spec.ts'] : (process.env.READER_SMOKE_SCOPE === 'core' ? CORE_MATCH : [...FULL_MATCH, 'floatingReturnOneTap.spec.ts', 'readerNotice.spec.ts', 'uxStage3.spec.ts', 'uxStage4a.spec.ts', 'uxStage4b.spec.ts', 'uxStage5a.spec.ts']),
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
