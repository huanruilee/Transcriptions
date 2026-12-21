/** Optional sentence attachments; malformed metadata must never initiate requests. */
export interface ReaderFigure {
  id: string;
  image: string;
  width: number;
  height: number;
  caption: string;
  videoTimeSec: number;
  transcriptTimeSec: number;
  source: { videoId: string; label: string };
  frameSha256: string;
  imageUrl: string;
  sourceUrl: string;
}
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const seconds = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const dimension = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0 && Number(value) <= 10000;

export function readerFigures(value: unknown, coursePath: string, baseUrl = '/'): ReaderFigure[] {
  if (!Array.isArray(value)) return [];
  // Course roots and build base are trusted configuration, but still fail closed.
  if (!/^courses\/[\p{L}\p{N}_-]+$/u.test(coursePath) || !/^\/(?:[\w-]+\/)*$/.test(baseUrl)) return [];
  const seen = new Set<string>();
  return value.flatMap((figure) => {
    if (!figure || typeof figure !== 'object'
      || !text(figure.id) || !/^[\w-]+$/.test(figure.id)
      || seen.has(figure.id)
      || typeof figure.image !== 'string'
      || !/^figures\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:webp|png|jpe?g)$/.test(figure.image)
      || !dimension(figure.width) || !dimension(figure.height)
      || !text(figure.caption) || !seconds(figure.videoTimeSec) || !seconds(figure.transcriptTimeSec)
      || !figure.source || typeof figure.source.videoId !== 'string'
      || !/^[A-Za-z0-9_-]{11}$/.test(figure.source.videoId) || !text(figure.source.label)
      || typeof figure.frameSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(figure.frameSha256)) return [];
    seen.add(figure.id);
    return [{ id: figure.id, image: figure.image, width: figure.width, height: figure.height,
      caption: figure.caption, videoTimeSec: figure.videoTimeSec, transcriptTimeSec: figure.transcriptTimeSec,
      source: { videoId: figure.source.videoId, label: figure.source.label }, frameSha256: figure.frameSha256,
      imageUrl: `${baseUrl}${coursePath}/${figure.image}`,
      sourceUrl: `https://www.youtube.com/watch?v=${figure.source.videoId}&t=${Math.floor(figure.videoTimeSec)}s`,
    }];
  });
}
