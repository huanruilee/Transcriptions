export type MediaSessionState = 'none' | 'paused' | 'playing';

export interface MediaSessionMetadata {
  title: string;
  course: string;
  speaker: string;
}

export interface MediaSessionCallbacks {
  onPlay: () => void;
  onPause: () => void;
  onSeekBy: (delta: number) => void;
  onSeekTo: (time: number) => void;
}

interface MediaSessionLike {
  metadata: unknown;
  playbackState: MediaSessionState;
  setActionHandler?: (action: string, handler: ((details?: any) => void) | null) => void;
  setPositionState?: (state: { duration: number; position: number; playbackRate: number }) => void;
}

interface MediaMetadataConstructor {
  new (input: { title: string; album: string; artist: string }): unknown;
}

export interface MediaSessionController {
  available: boolean;
  setMetadata(metadata: MediaSessionMetadata): void;
  updatePlayback(input: {
    state: MediaSessionState;
    currentTime: number;
    duration: number;
    playbackRate: number;
  }): void;
  dispose(): void;
}

const ACTIONS = ['play', 'pause', 'seekbackward', 'seekforward', 'seekto'] as const;

function defaultMediaSession(): MediaSessionLike | null {
  try {
    return typeof navigator !== 'undefined' && 'mediaSession' in navigator
      ? (navigator as Navigator & { mediaSession?: MediaSessionLike }).mediaSession || null
      : null;
  } catch {
    return null;
  }
}

function defaultMetadataConstructor(): MediaMetadataConstructor | null {
  try {
    return typeof MediaMetadata !== 'undefined' ? MediaMetadata : null;
  } catch {
    return null;
  }
}

export function createMediaSessionController(options: {
  mediaSession?: MediaSessionLike | null;
  MediaMetadataCtor?: MediaMetadataConstructor | null;
  callbacks: MediaSessionCallbacks;
}): MediaSessionController {
  const mediaSession = options.mediaSession === undefined ? defaultMediaSession() : options.mediaSession;
  const MetadataCtor = options.MediaMetadataCtor === undefined ? defaultMetadataConstructor() : options.MediaMetadataCtor;
  const available = Boolean(mediaSession && typeof mediaSession.setActionHandler === 'function');

  const controller: MediaSessionController = {
    available,
    setMetadata(metadata) {
      if (!mediaSession || !MetadataCtor) return;
      try {
        mediaSession.metadata = new MetadataCtor({
          title: metadata.title,
          album: metadata.course,
          artist: metadata.speaker,
        });
      } catch {
        // Media Session is an enhancement; a missing platform API must not break playback.
      }
    },
    updatePlayback(input) {
      if (!mediaSession) return;
      try {
        mediaSession.playbackState = input.state;
      } catch {
        // Ignore unsupported playbackState implementations.
      }
      if (!mediaSession.setPositionState || !Number.isFinite(input.duration) || input.duration <= 0) return;
      const playbackRate = Number.isFinite(input.playbackRate) && input.playbackRate > 0 ? input.playbackRate : 1;
      const position = Math.max(0, Math.min(input.duration, Number.isFinite(input.currentTime) ? input.currentTime : 0));
      try {
        mediaSession.setPositionState({ duration: input.duration, position, playbackRate });
      } catch {
        // Safari and embedded WebViews can reject invalid or transient position states.
      }
    },
    dispose() {
      if (!mediaSession?.setActionHandler) return;
      for (const action of ACTIONS) {
        try { mediaSession.setActionHandler(action, null); } catch { /* unsupported action */ }
      }
    },
  };

  if (available && mediaSession?.setActionHandler) {
    const handlers: Record<typeof ACTIONS[number], (details?: any) => void> = {
      play: () => options.callbacks.onPlay(),
      pause: () => options.callbacks.onPause(),
      seekbackward: (details) => options.callbacks.onSeekBy(-(Number(details?.seekOffset) || 15)),
      seekforward: (details) => options.callbacks.onSeekBy(Number(details?.seekOffset) || 15),
      seekto: (details) => {
        if (Number.isFinite(details?.seekTime)) options.callbacks.onSeekTo(Number(details.seekTime));
      },
    };
    for (const action of ACTIONS) {
      try { mediaSession.setActionHandler(action, handlers[action]); } catch { /* action not supported */ }
    }
  }

  return controller;
}
