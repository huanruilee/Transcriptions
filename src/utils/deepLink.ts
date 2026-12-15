export interface DeepLinkParams {
  time: number | null;
  sentenceId: string | null;
}

export interface TimedSegment {
  id: string;
  start: number;
  end: number;
}

export function parseDeepLink(search: string): DeepLinkParams {
  const params = new URLSearchParams(search);
  const rawTime = params.get('t');
  const time = rawTime !== null && /^\d+$/.test(rawTime) ? Number(rawTime) : null;
  return { time: Number.isInteger(time) && time >= 0 ? time : null, sentenceId: params.get('segId') || params.get('sentence') || params.get('segment') };
}

export function buildDeepLink(path: string, time: number, sentenceId?: string | null): string {
  const url = new URL(path, 'https://reader.invalid');
  url.searchParams.set('t', String(Math.max(0, Math.floor(time))));
  if (sentenceId) url.searchParams.set('segId', sentenceId);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function resolveSegmentAtTime(segments: TimedSegment[], time: number): TimedSegment | null {
  if (!segments.length || !Number.isFinite(time) || time < 0) return null;
  const ordered = segments.filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end >= s.start).sort((a, b) => a.start - b.start);
  if (!ordered.length) return null;
  const containing = ordered.find((s) => s.start <= time && time < s.end);
  if (containing) return containing;
  if (time < ordered[0].start) return ordered[0];
  return ordered.reduce((nearest, current) => (current.start <= time ? current : nearest), ordered[0]);
}
