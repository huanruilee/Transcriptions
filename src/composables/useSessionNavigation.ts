export interface SessionNavItem {
  session_id: string;
  displaySessionId?: string;
  /** 顯示順序鍵：只管排序、不改講次標籤（見 naturalSortSessions）。 */
  displayOrder?: number;
  title: string;
  [key: string]: any;
}

function explicitDisplayOrder(session: { displayOrder?: number }): number | undefined {
  return typeof session.displayOrder === 'number' && Number.isFinite(session.displayOrder)
    ? session.displayOrder
    : undefined;
}

// 未標示 displayOrder 的講次，以顯示講次（或 ID）的開頭數字作為隱含順序，
// 使後補插入講只需標小數（如 10.5）即可夾入第 10/11 講之間。
function implicitDisplayOrder(session: { session_id: string; displaySessionId?: string }): number | undefined {
  const match = (session.displaySessionId || session.session_id).match(/^\s*(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : undefined;
}

/**
 * 講次排序：displayOrder 優先，只管顯示順序、不改講次標籤。
 * - 兩講都標示 displayOrder：依 displayOrder 升冪（可全課程逐講標連續序號）。
 * - 僅一講標示：與另一講的隱含順序（顯示講次開頭數字）比較，
 *   後補插入講可用小數夾入時間序位置（如 session_23 標 10.5 夾在 10/11 之間）。
 * - 都未標示（或同值、非有限數值、隱含順序無法推導）：退回原自然排序，
 *   無此欄位的課程行為零影響。
 */
export function naturalSortSessions<
  T extends { session_id: string; displaySessionId?: string; displayOrder?: number },
>(sessions: T[]): T[] {
  return [...sessions].sort((a, b) => {
    const aExplicit = explicitDisplayOrder(a);
    const bExplicit = explicitDisplayOrder(b);
    if (aExplicit !== undefined || bExplicit !== undefined) {
      const aOrder = aExplicit ?? implicitDisplayOrder(a);
      const bOrder = bExplicit ?? implicitDisplayOrder(b);
      if (aOrder !== undefined && bOrder !== undefined && aOrder !== bOrder) {
        return aOrder - bOrder;
      }
    }
    const aKey = a.displaySessionId || a.session_id;
    const bKey = b.displaySessionId || b.session_id;
    const naturalOrder = aKey.localeCompare(bKey, 'zh-Hant', {
      numeric: true,
      sensitivity: 'base',
    });
    if (naturalOrder !== 0) return naturalOrder;
    return a.session_id.localeCompare(b.session_id, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

export function getPrevNextSessions<T extends { session_id: string }>(
  sessions: T[],
  currentSessionId: string
): {
  prev: T | null;
  next: T | null;
  hasPrev: boolean;
  hasNext: boolean;
  currentIndex: number;
} {
  const currentIndex = sessions.findIndex(s => s.session_id === currentSessionId);
  if (currentIndex === -1) {
    return {
      prev: null,
      next: null,
      hasPrev: false,
      hasNext: false,
      currentIndex: -1,
    };
  }

  const prev = currentIndex > 0 ? sessions[currentIndex - 1] : null;
  const next = currentIndex < sessions.length - 1 ? sessions[currentIndex + 1] : null;

  return {
    prev,
    next,
    hasPrev: prev !== null,
    hasNext: next !== null,
    currentIndex,
  };
}
