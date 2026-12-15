import { describe, it, expect } from 'vitest';
import { resolveTrustTier, TRUST_TIERS } from '../../src/utils/trustStatus';

describe('resolveTrustTier (UX Stage 1 single status vocabulary)', () => {
  it('maps existing workflow values to one reader vocabulary', () => {
    expect(resolveTrustTier('candidate')).toBe(TRUST_TIERS.REVIEW);
    expect(resolveTrustTier('candidate-review-required')).toBe(TRUST_TIERS.REVIEW);
    expect(resolveTrustTier('review-ready')).toBe(TRUST_TIERS.REVIEW);
    expect(resolveTrustTier('published')).toBe(TRUST_TIERS.PUBLISHED);
    expect(resolveTrustTier('approved')).toBe(TRUST_TIERS.FINAL);
  });

  it('collapses legacy reader terms to 待閱校版', () => {
    for (const legacy of ['待閱校版', '待審閱候選稿', '待聽核', '待核定']) {
      expect(resolveTrustTier(legacy)).toBe('待閱校版');
    }
  });

  it('fails closed to 初稿 when missing, unknown, or carrying a percentage', () => {
    expect(resolveTrustTier()).toBe('初稿');
    expect(resolveTrustTier(null)).toBe('初稿');
    expect(resolveTrustTier('')).toBe('初稿');
    expect(resolveTrustTier('unmarked')).toBe('初稿');
    expect(resolveTrustTier('待核定 82%')).toBe('初稿');
    expect(resolveTrustTier({})).toBe('初稿');
  });

  it('reads existing session fields and never falls through to a flattering field', () => {
    expect(resolveTrustTier({ transcriptStatus: 'review-ready' })).toBe('待閱校版');
    expect(resolveTrustTier({ status: 'published' })).toBe('已發布');
    expect(resolveTrustTier({ transcriptStatus: 'mystery', status: 'published' })).toBe('初稿');
  });
});
