/**
 * Reader trust vocabulary (UX Stage 1).
 *
 * Single reader-facing status language. Existing workflow fields
 * (transcriptStatus / status / publicationState ...) are mapped through
 * this adapter only; unknown or missing values fail closed to 初稿 so an
 * unmarked transcript is never presented as reviewed or final.
 * No pending-review percentage is ever derived or displayed here.
 */
export const TRUST_TIERS = Object.freeze({
  DRAFT: '初稿',
  REVIEW: '待閱校版',
  PUBLISHED: '已發布',
  FINAL: '定稿',
} as const);

export type TrustTier = (typeof TRUST_TIERS)[keyof typeof TRUST_TIERS];

const VALUE_MAP = new Map<string, TrustTier>([
  // Draft / unmarked
  ['初稿', TRUST_TIERS.DRAFT],
  ['draft', TRUST_TIERS.DRAFT],
  ['unmarked', TRUST_TIERS.DRAFT],
  ['unspecified', TRUST_TIERS.DRAFT],
  ['not-transcribed', TRUST_TIERS.DRAFT],
  // Awaiting human review (all legacy reader terms collapse to one)
  ['待閱校版', TRUST_TIERS.REVIEW],
  ['待閱校', TRUST_TIERS.REVIEW],
  ['待審閱候選稿', TRUST_TIERS.REVIEW],
  ['待審閱', TRUST_TIERS.REVIEW],
  ['待聽核', TRUST_TIERS.REVIEW],
  ['待核定', TRUST_TIERS.REVIEW],
  ['候選稿', TRUST_TIERS.REVIEW],
  ['candidate', TRUST_TIERS.REVIEW],
  ['candidate-review-required', TRUST_TIERS.REVIEW],
  ['review-ready', TRUST_TIERS.REVIEW],
  ['review-required', TRUST_TIERS.REVIEW],
  // Published through the release gate
  ['已發布', TRUST_TIERS.PUBLISHED],
  ['published', TRUST_TIERS.PUBLISHED],
  // Approved / final
  ['定稿', TRUST_TIERS.FINAL],
  ['已校勘核定', TRUST_TIERS.FINAL],
  ['approved', TRUST_TIERS.FINAL],
  ['confirmed', TRUST_TIERS.FINAL],
  ['final', TRUST_TIERS.FINAL],
]);

const FIELD_NAMES = [
  'trustTier',
  'qualityTier',
  'transcriptStatus',
  'reviewStatus',
  'status',
  'transcriptPublicationState',
  'publicationState',
] as const;

export type TrustStatusInput =
  | string
  | null
  | undefined
  | Partial<Record<(typeof FIELD_NAMES)[number], unknown>>;

export function resolveTrustTier(input: TrustStatusInput = null): TrustTier {
  if (typeof input === 'string') {
    return VALUE_MAP.get(input.trim()) ?? TRUST_TIERS.DRAFT;
  }
  if (input && typeof input === 'object') {
    for (const field of FIELD_NAMES) {
      const value = input[field];
      if (typeof value === 'string' && value.trim()) {
        // A present-but-unknown value must not fall through to a later,
        // more flattering field: fail closed.
        return VALUE_MAP.get(value.trim()) ?? TRUST_TIERS.DRAFT;
      }
    }
  }
  return TRUST_TIERS.DRAFT;
}

/** Discrete vocabulary shared by article, list and annotation gates. */
export const TRUST_METADATA: Record<TrustTier, {order:number;label:TrustTier;icon:string;color:string}> = {
  [TRUST_TIERS.DRAFT]: {order:0,label:TRUST_TIERS.DRAFT,icon:'◇',color:'--text-muted'},
  [TRUST_TIERS.REVIEW]: {order:1,label:TRUST_TIERS.REVIEW,icon:'△',color:'--accent-color'},
  [TRUST_TIERS.PUBLISHED]: {order:2,label:TRUST_TIERS.PUBLISHED,icon:'●',color:'--text-main'},
  [TRUST_TIERS.FINAL]: {order:3,label:TRUST_TIERS.FINAL,icon:'✓',color:'--text-main'},
};
