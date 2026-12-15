interface AiTocNode {
  sessionId?: string;
  sessionIds?: string[];
  outlineSource?: string;
  reviewStatus?: string;
  children?: AiTocNode[];
}

export function shouldShowAiTocNotice(nodes: AiTocNode[], activeSessionId: string): boolean {
  if (!activeSessionId) return false;
  return nodes.some(node =>
    ((node.sessionId === activeSessionId || node.sessionIds?.includes(activeSessionId)) &&
      node.outlineSource === 'ai-generated' && node.reviewStatus !== 'verified') ||
    shouldShowAiTocNotice(node.children ?? [], activeSessionId),
  );
}
