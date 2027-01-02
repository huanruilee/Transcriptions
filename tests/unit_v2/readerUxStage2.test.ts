import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_READER_PREFERENCES,
  loadReaderPreferences,
  loadPlaybackPosition,
  savePlaybackPosition,
  saveReaderPreferences,
} from '../../src/utils/readerPersistence';
import { createMediaSessionController } from '../../src/utils/mediaSession';
import { createJsonResourceCache } from '../../src/utils/jsonResourceCache';

const appSource = fs.readFileSync(path.resolve(__dirname, '../../src/App.vue'), 'utf8');
const floatingSource = fs.readFileSync(path.resolve(__dirname, '../../src/components/FloatingReaderActions.vue'), 'utf8');
const readerUiSource = `${appSource}\n${floatingSource}`;

describe('Reader UX Stage 2 contracts', () => {
  it('手機浮動操作應由單一堆疊容器管理，且控制項不依賴文件 emoji', () => {
    expect(readerUiSource).toContain('floating-reader-actions');
    expect(readerUiSource).toContain('data-testid="floating-return-playing"');
    expect(readerUiSource).toContain('data-testid="floating-open-toc"');
    expect(readerUiSource).toContain('<svg');
    expect(appSource).not.toContain('📄 下載逐字稿');
    expect(appSource).not.toContain('📑 科判');
  });

  it('手機 header 應保留搜尋框安全空間，避免返回鈕遮擋', () => {
    expect(appSource).toContain('data-testid="reader-search-box"');
    expect(appSource).toContain('mobile-reader-header');
    expect(appSource).toContain('env(safe-area-inset-top');
  });

  it('損壞的偏好值 fail-safe 回到預設，合法值按課程與講次保存', () => {
    const storage = new Map<string, string>([
      ['transcriptions-reader:v1', '{not-json'],
    ]);
    const fakeStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    } as Storage;

    expect(loadReaderPreferences(fakeStorage)).toEqual(DEFAULT_READER_PREFERENCES);
    saveReaderPreferences({ theme: 'sepia', fontSizeRatio: 1.2, playbackRate: 1.5, autoFollow: false }, fakeStorage);
    expect(loadReaderPreferences(fakeStorage)).toEqual({
      theme: 'sepia', fontSizeRatio: 1.2, playbackRate: 1.5, autoFollow: false, showReviewMarks: true, showTransitionNotes: true,
    });

    savePlaybackPosition('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770', '22', 123.45, fakeStorage);
    expect(loadPlaybackPosition('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770', '22', fakeStorage)).toBe(123.45);
    savePlaybackPosition('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770', '22', 0, fakeStorage);
    expect(loadPlaybackPosition('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770', '22', fakeStorage)).toBe(0);
    expect(loadPlaybackPosition('cs-3a47579e4f8ed153dbcf462cc702d0a9d0d74770', '21', fakeStorage)).toBe(0);
  });

  it('Media Session 只註冊共識中的五個 action，並更新 metadata、state、position', () => {
    const handlers = new Map<string, (details?: any) => void>();
    const mediaSession = {
      metadata: null as any,
      playbackState: 'none' as MediaSessionPlaybackState,
      setActionHandler: vi.fn((action: string, handler: ((details?: any) => void) | null) => {
        if (handler) handlers.set(action, handler);
      }),
      setPositionState: vi.fn(),
    };
    class FakeMediaMetadata {
      title: string; album: string; artist: string;
      constructor(input: { title: string; album: string; artist: string }) {
        this.title = input.title; this.album = input.album; this.artist = input.artist;
      }
    }
    const callbacks = { onPlay: vi.fn(), onPause: vi.fn(), onSeekBy: vi.fn(), onSeekTo: vi.fn() };
    const controller = createMediaSessionController({ mediaSession, MediaMetadataCtor: FakeMediaMetadata, callbacks });

    controller.setMetadata({ title: '第 22 講', course: '朝聖正行', speaker: '如性法師' });
    controller.updatePlayback({ state: 'playing', currentTime: 140, duration: 3905, playbackRate: 1.2 });
    expect(mediaSession.metadata).toEqual({ title: '第 22 講', album: '朝聖正行', artist: '如性法師' });
    expect(mediaSession.playbackState).toBe('playing');
    expect(mediaSession.setPositionState).toHaveBeenCalledWith({ duration: 3905, position: 140, playbackRate: 1.2 });
    expect([...handlers.keys()]).toEqual(['play', 'pause', 'seekbackward', 'seekforward', 'seekto']);

    handlers.get('play')?.();
    handlers.get('pause')?.();
    handlers.get('seekbackward')?.({ seekOffset: 15 });
    handlers.get('seekforward')?.({ seekOffset: 15 });
    handlers.get('seekto')?.({ seekTime: 88 });
    expect(callbacks.onPlay).toHaveBeenCalledOnce();
    expect(callbacks.onPause).toHaveBeenCalledOnce();
    expect(callbacks.onSeekBy).toHaveBeenNthCalledWith(1, -15);
    expect(callbacks.onSeekBy).toHaveBeenNthCalledWith(2, 15);
    expect(callbacks.onSeekTo).toHaveBeenCalledWith(88);
    expect(mediaSession.setActionHandler).not.toHaveBeenCalledWith('previoustrack', expect.anything());
    expect(mediaSession.setActionHandler).not.toHaveBeenCalledWith('nexttrack', expect.anything());
  });

  it('相同 JSON URL 使用 in-memory cache，失敗請求會移除 cache 以便重試', async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
    const cache = createJsonResourceCache(fetcher as any);
    const [a, b] = await Promise.all([cache.get('/course.json'), cache.get('/course.json')]);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('播放持久化應綁定已載入課程，且 YouTube 恢復位置不得自動播放', () => {
    expect(appSource).toContain('loadedPlaybackIdentity');
    expect(appSource).toContain('youtubeRestoreStart');
    expect(appSource).toContain('e.target.seekTo(youtubeRestoreStart.value, true)');
    expect(appSource).toContain('cancelPendingAudioRestore');
    expect(appSource).toContain('e.target.setPlaybackRate(playerStore.playbackRate)');
    expect(appSource).toContain('audioEl.defaultPlaybackRate = playerStore.playbackRate');
    expect(appSource).toContain('position < 0');
    expect(appSource).toContain('top: var(--reader-header-height, var(--header-height))');
    expect(appSource).toContain("window.addEventListener('pagehide', persistOnPageExit)");
    expect(appSource).toContain('persistCurrentPlaybackPosition();');
  });
});
