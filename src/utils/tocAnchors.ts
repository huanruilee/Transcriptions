export interface TocAnchorNode {
  timestamp?: unknown;
  start_time?: unknown;
  sessionId?: string | null;
  children?: TocAnchorNode[];
}

/** 取本講最早的真實科判時間錨點；空字串／null／undefined／非數字一律略過（不得當成 0）。 */
export function firstTocAnchorTime(nodes: TocAnchorNode[], sessionId: string | null | undefined): number | null {
  const candidates: number[] = [];
  const visit = (list: TocAnchorNode[]) => {
    for (const node of list) {
      const raw = node.timestamp ?? node.start_time;
      const stamp = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
      if (Number.isFinite(stamp) && stamp >= 0 && (!node.sessionId || node.sessionId === sessionId)) candidates.push(stamp);
      if (Array.isArray(node.children)) visit(node.children);
    }
  };
  visit(nodes || []);
  return candidates.length ? Math.min(...candidates) : null;
}

/** 目前沒有即時命中（active 為空）但預先顯示了祖先鏈 → 屬預覽，不是即時位置。 */
export function isTocChainPreview(activeLength: number, visibleLength: number): boolean {
  return activeLength === 0 && visibleLength > 0;
}
