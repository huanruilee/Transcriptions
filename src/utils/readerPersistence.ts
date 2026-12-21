import type { ThemeId } from '../styles/themeTokens';

export const READER_PERSISTENCE_KEY = 'transcriptions-reader:v1';

export interface ReaderPreferences {
  fontSizeRatio: number;
  theme: ThemeId;
  playbackRate: number;
  autoFollow: boolean;
  showReviewMarks: boolean;
  showTransitionNotes: boolean;
}

interface ReaderPersistenceState {
  version: 1;
  preferences: ReaderPreferences;
  positions: Record<string, number>;
}

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = {
  fontSizeRatio: 1,
  theme: 'parchment',
  playbackRate: 1,
  autoFollow: true,
  showReviewMarks: true,
  showTransitionNotes: true,
};

const VALID_THEMES = new Set<ThemeId>(['parchment', 'zen-dark', 'sepia']);
export const READER_RATES = [.75, 1, 1.2, 1.25, 1.5, 2];

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

function sanitizePreferences(input: unknown): ReaderPreferences {
  const value = (input && typeof input === 'object') ? input as Partial<ReaderPreferences> : {};
  return {
    fontSizeRatio: typeof value.fontSizeRatio === 'number' && Number.isFinite(value.fontSizeRatio)
      ? Math.max(0.8, Math.min(1.5, value.fontSizeRatio))
      : DEFAULT_READER_PREFERENCES.fontSizeRatio,
    theme: typeof value.theme === 'string' && VALID_THEMES.has(value.theme as ThemeId)
      ? value.theme as ThemeId
      : DEFAULT_READER_PREFERENCES.theme,
    playbackRate: typeof value.playbackRate === 'number' && READER_RATES.includes(value.playbackRate)
      ? value.playbackRate
      : DEFAULT_READER_PREFERENCES.playbackRate,
    showReviewMarks: typeof value.showReviewMarks === 'boolean' ? value.showReviewMarks : true,
    showTransitionNotes: typeof value.showTransitionNotes === 'boolean' ? value.showTransitionNotes : true,
    autoFollow: typeof value.autoFollow === 'boolean'
      ? value.autoFollow
      : DEFAULT_READER_PREFERENCES.autoFollow,
  };
}

function emptyState(): ReaderPersistenceState {
  return {
    version: 1,
    preferences: { ...DEFAULT_READER_PREFERENCES },
    positions: {},
  };
}

function readState(storage?: StorageLike): ReaderPersistenceState {
  const target = resolveStorage(storage);
  if (!target) return emptyState();
  try {
    const raw = target.getItem(READER_PERSISTENCE_KEY);
    if (!raw) {
      const state = emptyState();
      state.preferences.showTransitionNotes = target.getItem('transcriptions-reader:v1:transition-notes-hidden') !== 'true';
      return state;
    }
    const parsed = JSON.parse(raw) as Partial<ReaderPersistenceState>;
    const positions = parsed.positions && typeof parsed.positions === 'object'
      ? Object.fromEntries(
        Object.entries(parsed.positions).filter(([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0),
      )
      : {};
    return {
      version: 1,
      preferences: sanitizePreferences({ ...parsed.preferences, showTransitionNotes: typeof parsed.preferences?.showTransitionNotes === 'boolean' ? parsed.preferences.showTransitionNotes : target.getItem('transcriptions-reader:v1:transition-notes-hidden') !== 'true' }),
      positions,
    };
  } catch {
    return emptyState();
  }
}

function writeState(state: ReaderPersistenceState, storage?: StorageLike): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.setItem(READER_PERSISTENCE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function loadReaderPreferences(storage?: StorageLike): ReaderPreferences {
  return readState(storage).preferences;
}

export function saveReaderPreferences(
  updates: Partial<ReaderPreferences>,
  storage?: StorageLike,
): boolean {
  const state = readState(storage);
  state.preferences = sanitizePreferences({ ...state.preferences, ...updates });
  return writeState(state, storage);
}

function positionKey(courseId: string, sessionId: string): string {
  return `${courseId}::${sessionId}`;
}

export function loadPlaybackPosition(courseId: string, sessionId: string, storage?: StorageLike): number {
  const position = readState(storage).positions[positionKey(courseId, sessionId)];
  return typeof position === 'number' && Number.isFinite(position) && position > 0 ? position : 0;
}

export function savePlaybackPosition(
  courseId: string,
  sessionId: string,
  position: number,
  storage?: StorageLike,
): boolean {
  if (!courseId || !sessionId || !Number.isFinite(position) || position < 0) return false;
  const state = readState(storage);
  state.positions[positionKey(courseId, sessionId)] = Math.max(0, position);
  return writeState(state, storage);
}
