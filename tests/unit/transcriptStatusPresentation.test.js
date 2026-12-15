import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = fs.readFileSync(path.join(ROOT, 'src/App.vue'), 'utf8');
const TRUST = fs.readFileSync(path.join(ROOT, 'src/utils/trustStatus.ts'), 'utf8');

// UX Stage 1: one reader-facing status vocabulary via resolveTrustTier.
// Legacy terms (待審閱候選稿/待聽核/待核定) collapse to 待閱校版 and
// missing/unknown status fails closed to 初稿; no percentage is shown.
test('reader status label goes through the trust-tier adapter', () => {
  assert.match(APP, /resolveTrustTier\(currentSessionInfo\.value/);
  assert.match(APP, /文字狀態：\$\{currentTrustTier\.value\}/);
  assert.doesNotMatch(APP, /待審閱候選稿|尚未標示校勘狀態/);
});

test('trust adapter maps workflow states and fails closed to draft', () => {
  assert.match(TRUST, /'candidate-review-required', TRUST_TIERS\.REVIEW/);
  assert.match(TRUST, /'review-ready', TRUST_TIERS\.REVIEW/);
  assert.match(TRUST, /'published', TRUST_TIERS\.PUBLISHED/);
  assert.match(TRUST, /'approved', TRUST_TIERS\.FINAL/);
  assert.match(TRUST, /DRAFT: '初稿'/);
  assert.match(TRUST, /REVIEW: '待閱校版'/);
});
