/**
 * 純閱讀模式（P0-3）：狀態持久化 + 視口錨點擷取／還原。
 * 獨立 key `szyd-pure-reading-v1`（不污染既有 `transcriptions-reader:v1` 形狀）。
 */

export const PURE_READING_MODE_KEY = 'szyd-pure-reading-v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPureReadingMode(storage?: StorageLike | null): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    return target.getItem(PURE_READING_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function savePureReadingMode(enabled: boolean, storage?: StorageLike | null): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;
  try {
    target.setItem(PURE_READING_MODE_KEY, enabled ? 'true' : 'false');
    return true;
  } catch {
    return false;
  }
}

export interface PureReadingBodyDoc {
  body?: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void } | null;
}

export function applyPureReadingBodyFlag(enabled: boolean, doc: PureReadingBodyDoc | null | undefined = typeof document !== 'undefined' ? (document as unknown as PureReadingBodyDoc) : null): void {
  try {
    const body = doc?.body;
    if (!body) return;
    if (enabled) body.setAttribute('data-pure-reading', 'true');
    else body.removeAttribute('data-pure-reading');
  } catch {
    /* noop */
  }
}

export interface ReadingAnchor {
  id: string | null;
  offset: number;
  scrollY: number;
}

interface AnchorDoc {
  querySelectorAll(selector: string): ArrayLike<{ id?: string; getBoundingClientRect(): { top: number; bottom: number } }>;
  getElementById(id: string): { getBoundingClientRect(): { top: number; bottom: number } } | null;
}

interface AnchorWin {
  scrollY?: number;
  pageYOffset?: number;
  scrollBy?(x: number, y: number): void;
  scrollTo?(x: number, y: number): void;
}

export function captureReadingAnchor(
  win: AnchorWin | null | undefined = typeof window !== 'undefined' ? (window as unknown as AnchorWin) : null,
  doc: AnchorDoc | null | undefined = typeof document !== 'undefined' ? (document as unknown as AnchorDoc) : null,
): ReadingAnchor {
  const scrollY = Number(win?.scrollY ?? win?.pageYOffset ?? 0) || 0;
  try {
    const nodes = doc?.querySelectorAll('.paragraph-block[id]');
    if (nodes) {
      // 錨點＝「跨過視口上緣的最後一段」（top<=0 且 bottom>0）。
      // 用「第一個 bottom>0」會在段落高度變動時挑到不同段落（例如寬度重排後
      // 前一段變短滑出視口），導致進入／退出時對位到別的段落、視口位置漂移。
      let best: { id: string; offset: number } | null = null;
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (!node.id) continue;
        const rect = node.getBoundingClientRect();
        if (rect.bottom <= 0) continue;
        if (rect.top <= 0) {
          // 取 top 最大者（最接近視口上緣）
          if (!best || rect.top > best.offset) best = { id: node.id, offset: rect.top };
        } else if (!best) {
          best = { id: node.id, offset: rect.top };
        }
      }
      if (best) return { id: best.id, offset: best.offset, scrollY };
    }
  } catch {
    /* noop */
  }
  return { id: null, offset: 0, scrollY };
}

export function restoreReadingAnchor(
  anchor: ReadingAnchor | null | undefined,
  win: AnchorWin | null | undefined = typeof window !== 'undefined' ? (window as unknown as AnchorWin) : null,
  doc: AnchorDoc | null | undefined = typeof document !== 'undefined' ? (document as unknown as AnchorDoc) : null,
): void {
  restoreAnchorOnce(anchor, win, doc);
}

/** 回傳本次校正後錨點仍偏離目標的像素數（0 或找不到元素＝收斂）。 */
function restoreAnchorOnce(
  anchor: ReadingAnchor | null | undefined,
  win: AnchorWin | null | undefined,
  doc: AnchorDoc | null | undefined,
): number {
  if (!anchor) return 0;
  try {
    if (anchor.id) {
      // 同一段落可能同時存在桌機／手機兩份 DOM，必須挑「可見」那一份再對位。
      let el: { getBoundingClientRect(): { top: number; bottom: number } } | null = null;
      try {
        const nodes = doc?.querySelectorAll('.paragraph-block[id]');
        if (nodes) {
          for (let i = 0; i < nodes.length; i += 1) {
            const node = nodes[i];
            if (node.id !== anchor.id) continue;
            const rect = node.getBoundingClientRect();
            if (!el) el = node;
            if (rect.bottom > 0 && rect.top < 1e6) {
              el = node;
              break;
            }
          }
        }
      } catch {
        /* noop */
      }
      if (!el && doc && typeof doc.getElementById === 'function') el = doc.getElementById(anchor.id);
      if (el) {
        const delta = el.getBoundingClientRect().top - anchor.offset;
        if (delta === 0) return 0;
        if (typeof win?.scrollBy === 'function') win.scrollBy(0, delta);
        else if (typeof win?.scrollTo === 'function') win.scrollTo(0, (win.scrollY ?? 0) + delta);
        return Math.abs(delta);
      }
    }
    if (typeof win?.scrollTo === 'function') win.scrollTo(0, anchor.scrollY);
  } catch {
    /* noop */
  }
  return 0;
}

/**
 * 版面在隱藏 chrome 後仍會持續位移（字體／圖片／重排），
 * 單次還原會偏移；此函式在 durationMs 時間窗內逐幀把錨點拉回原視口位置
 * （窗內持續校正，因為版面可能晚於第一幀才穩定），逾時或使用者介入即清理 listener。
 * 回傳取消函式（同時移除 listener 並 cancel 已排的 rAF）。
 */
export function restoreReadingAnchorStably(
  anchor: ReadingAnchor | null | undefined,
  win: AnchorWin | null | undefined = typeof window !== 'undefined' ? (window as unknown as AnchorWin) : null,
  doc: AnchorDoc | null | undefined = typeof document !== 'undefined' ? (document as unknown as AnchorDoc) : null,
  durationMs = 3000,
  onDelta?: (delta: number) => void,
): () => void {
  if (!anchor) return () => {};
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;
  if (!raf) {
    restoreAnchorOnce(anchor, win, doc);
    return () => {};
  }
  let stopped = false;
  let cleaned = false;
  let handle = 0;
  const started = Date.now();
  const target = win as unknown as {
    addEventListener?: (type: string, fn: () => void, options?: { passive?: boolean }) => void;
    removeEventListener?: (type: string, fn: () => void) => void;
  };
  // 逾時、使用者介入與外部取消都走同一條清理：移除 listener 並停止 rAF，
  // 否則每次進出純閱讀都會留下三個 listener 疊加到會話結束。
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    stopped = true;
    if (handle && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(handle);
    handle = 0;
    try {
      target?.removeEventListener?.('wheel', onUserInput);
      target?.removeEventListener?.('touchstart', onUserInput);
      target?.removeEventListener?.('keydown', onUserInput);
    } catch {
      /* noop */
    }
  };
  // 使用者主動捲動就停止校正，避免與使用者操作競爭。
  const onUserInput = () => { cleanup(); };
  try {
    target?.addEventListener?.('wheel', onUserInput, { passive: true });
    target?.addEventListener?.('touchstart', onUserInput, { passive: true });
    target?.addEventListener?.('keydown', onUserInput);
  } catch {
    /* noop */
  }
  const step = () => {
    if (stopped) return;
    // 逐幀校正：版面（字體／圖片／重排）持續位移時，每幀把錨點拉回原視口位置。
    const delta = restoreAnchorOnce(anchor, win, doc);
    if (onDelta) onDelta(delta);
    if (Date.now() - started < durationMs) handle = raf(step);
    else cleanup();
  };
  handle = raf(step);
  return cleanup;
}
