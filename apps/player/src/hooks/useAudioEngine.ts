import { useEffect, useMemo, useRef, useState } from "react";
import {
  useSyncRoom,
  type AudioSyncAdapter,
  type SyncHostController,
  type SyncTrack,
  type UseSyncRoomResult
} from "@soqaro/sync-room";
import { playerBridge, isTauriRuntime } from "@/lib/bridge";
import { syncTrackToTrackItem } from "@/lib/format";
import { getCurrentTrack, usePlayerStore } from "@/stores/player-store";
import { useLibraryStore } from "@/stores/library-store";
import { useSettingsStore } from "@/stores/settings-store";
import type { MusicProvider, TrackItem } from "@/lib/types";

export const DESKTOP_LYRICS_CHANNEL = "soqaro-desktop-lyrics";

export interface DesktopLyricsPayload {
  type: "state";
  trackTitle: string;
  trackArtist: string;
  artworkUrl: string | null;
  durationMs: number;
  isPlaying: boolean;
  positionMs: number;
  anchorAt: number;
  wordSyncedLyric: string | null;
  plainLyric: string | null;
  translatedLyric: string | null;
  romanizedLyric: string | null;
  showTranslation: boolean;
  showRomanized: boolean;
}

export interface DesktopLyricsCommand {
  type: "command";
  action: "toggle-play" | "prev" | "next" | "close";
}

function getOrCreateClientId(): string {
  const key = "soqaro-sync-client-id";
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `client-${Math.random().toString(36).slice(2)}-${Date.now()}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return `client-${Date.now()}`;
  }
}

export interface UnifiedAudioController {
  sync: UseSyncRoomResult;
  isSyncMode: boolean;
  activeTrack: TrackItem | null;
  activeIsPlaying: boolean;
  activePositionMs: number;
  activeDurationMs: number;
  seekTo: (positionMs: number) => void;
  togglePlayPause: () => void;
  playNext: () => void;
  playPrev: () => void;
  cycleMode: () => void;
}

export function useAudioEngine(): UnifiedAudioController {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current && typeof Audio !== "undefined") {
    const el = new Audio();
    el.preload = "auto";
    audioRef.current = el;
  }

  const [clientId] = useState(() => getOrCreateClientId());
  const nickname = useSettingsStore((s) => s.nickname);
  const quality = useSettingsStore((s) => s.quality);
  const showTranslation = useSettingsStore((s) => s.showTranslation);
  const showRomanized = useSettingsStore((s) => s.showRomanized);

  const localQueue = usePlayerStore((s) => s.queue);
  const localIndex = usePlayerStore((s) => s.currentIndex);
  const localIsPlaying = usePlayerStore((s) => s.isPlaying);
  const localPositionMs = usePlayerStore((s) => s.positionMs);
  const localDurationMs = usePlayerStore((s) => s.durationMs);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsTrackId = usePlayerStore((s) => s.lyricsTrackId);

  const localTrack = useMemo(
    () => (localIndex >= 0 && localIndex < localQueue.length ? localQueue[localIndex] ?? null : null),
    [localQueue, localIndex]
  );

  const loadedTrackIdRef = useRef<string | null>(null);
  const lanOriginRef = useRef<string | null>(null);
  const syncModeRef = useRef(false);
  const isHostingRef = useRef(false);

  // Determine whether we are running inside a LAN browser guest window (non-Tauri)
  const autoConnectUrl = useMemo(() => {
    if (isTauriRuntime() || typeof window === "undefined") return null;
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
      return window.location.origin;
    }
    return null;
  }, []);

  const hostController = useMemo<SyncHostController | null>(() => {
    if (!isTauriRuntime()) return null;
    return {
      async startHost({ roomName, port, initialTracks }) {
        return playerBridge.startSyncHost({ roomName, port, initialTracks });
      },
      async stopHost() {
        await playerBridge.stopSyncHost();
      },
      async getHostInfo() {
        return playerBridge.getSyncHostInfo();
      },
      async discoverLanHosts() {
        return playerBridge.discoverLanHosts(1800);
      }
    };
  }, []);

  const adapter = useMemo<AudioSyncAdapter | null>(() => {
    const audio = audioRef.current;
    if (!audio) return null;

    return {
      getLoadedTrackId: () => loadedTrackIdRef.current,
      getCurrentTimeSec: () => (Number.isFinite(audio.currentTime) ? audio.currentTime : 0),
      isPaused: () => audio.paused,
      isReady: () => audio.readyState >= 2,
      isSeeking: () => audio.seeking,
      setPlaybackRate: (rate: number) => {
        audio.playbackRate = rate;
      },
      async loadTrack(
        track: SyncTrack,
        options: { startPositionSec: number; autoplay: boolean; refresh?: boolean }
      ) {
        const store = usePlayerStore.getState();
        store.setResolving(true);
        store.setError(null);
        try {
          const providerCandidate = track.sourceRef?.provider ?? track.sourceType;
          const provider: MusicProvider =
            providerCandidate === "netease" || providerCandidate === "qqmusic"
              ? providerCandidate
              : "bilibili";
          const providerTrackId = track.sourceRef?.trackId ?? track.id;
          // Desktop host resolves locally; desktop guest & LAN browser resolve via host LAN API
          const useLanUrl = !isTauriRuntime() || Boolean(lanOriginRef.current && !isHostingRef.current);
          const resolved = await playerBridge.resolveAudio(provider, providerTrackId, {
            quality: useSettingsStore.getState().quality,
            lanBaseUrl: useLanUrl ? lanOriginRef.current : null
          });
          loadedTrackIdRef.current = track.id;
          audio.playbackRate = 1;
          if (options.refresh || audio.src !== resolved.url) {
            audio.src = resolved.url;
            audio.load();
          }
          if (options.startPositionSec > 0) {
            const seekTarget = options.startPositionSec;
            const applyInitialSeek = () => {
              try {
                audio.currentTime = seekTarget;
              } catch {
                // ignore until metadata settles
              }
            };
            if (audio.readyState >= 1) {
              applyInitialSeek();
            } else {
              audio.addEventListener("loadedmetadata", applyInitialSeek, { once: true });
            }
          }
          store.setDurationMs(track.durationMs);
          if (options.autoplay) {
            await audio.play().catch(() => {});
          }
        } catch (err) {
          store.setError(err instanceof Error ? err.message : "加载同步音频失败");
          throw err;
        } finally {
          store.setResolving(false);
        }
      },
      async play(): Promise<boolean> {
        try {
          await audio.play();
          return true;
        } catch {
          return false;
        }
      },
      pause() {
        audio.pause();
      },
      seek(sec: number) {
        if (Number.isFinite(sec) && sec >= 0) {
          try {
            audio.currentTime = sec;
          } catch {
            // Audio metadata may not be ready yet; drift loop will retry cleanly.
          }
        }
      },
      unload() {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        loadedTrackIdRef.current = null;
      }
    };
  }, []);

  const sync = useSyncRoom({
    adapter,
    clientId,
    nickname,
    hostController,
    autoConnectUrl
  });

  const isSyncMode = sync.state.connectionState === "connected" && Boolean(sync.state.snapshot);
  syncModeRef.current = isSyncMode;
  isHostingRef.current = sync.isHosting;
  lanOriginRef.current = sync.state.serverHttpUrl;

  const syncActiveTrack = useMemo<TrackItem | null>(() => {
    const snap = sync.state.snapshot;
    if (!snap || !snap.playback.trackId) return null;
    const found = snap.tracks.find((t) => t.id === snap.playback.trackId);
    return found ? syncTrackToTrackItem(found) : null;
  }, [sync.state.snapshot]);

  const activeTrack = isSyncMode ? syncActiveTrack : localTrack;
  const activeIsPlaying = isSyncMode
    ? sync.state.snapshot?.playback.status === "playing"
    : localIsPlaying;

  // Apply volume & mute
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : volume;
  }, [volume, muted]);

  // Wire audio DOM events once
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => {
      const ms = Math.round((audio.currentTime || 0) * 1000);
      usePlayerStore.getState().setPositionMs(ms);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        usePlayerStore.getState().setDurationMs(Math.round(audio.duration * 1000));
      }
    };

    const onEnded = () => {
      if (syncModeRef.current) {
        // Only the host (or a member with playback permission) advances the room track
        if (sync.isHosting) {
          sync.sendPlaybackCommand({ action: "next" });
        }
        return;
      }
      usePlayerStore.getState().nextTrack();
    };

    const onPlay = () => {
      if (!syncModeRef.current) usePlayerStore.getState().setPlaying(true);
    };
    const onPause = () => {
      if (!syncModeRef.current) usePlayerStore.getState().setPlaying(false);
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    return () => {
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
    };
  }, [sync]);

  // Standalone single-player track loader
  useEffect(() => {
    if (isSyncMode) return;
    const audio = audioRef.current;
    if (!audio) return;

    if (!localTrack) {
      audio.pause();
      audio.removeAttribute("src");
      loadedTrackIdRef.current = null;
      void playerBridge.clearSystemMedia();
      return;
    }

    let cancelled = false;
    const track = localTrack;

    const loadAndMaybePlay = async () => {
      if (loadedTrackIdRef.current === track.id && audio.src) {
        if (usePlayerStore.getState().isPlaying) {
          audio.play().catch(() => {});
        }
        return;
      }
      usePlayerStore.getState().setResolving(true);
      usePlayerStore.getState().setError(null);
      try {
        const resolved = await playerBridge.resolveAudio(track.sourceType, track.providerTrackId, {
          quality
        });
        if (cancelled) return;
        loadedTrackIdRef.current = track.id;
        audio.playbackRate = 1;
        audio.src = resolved.url;
        audio.load();
        void useLibraryStore.getState().recordHistory(track);
        if (usePlayerStore.getState().isPlaying) {
          await audio.play().catch((err) => {
            usePlayerStore
              .getState()
              .setError(err instanceof Error ? err.message : "播放启动失败，请点击播放按钮重试");
            usePlayerStore.getState().setPlaying(false);
          });
        }
      } catch (err) {
        if (cancelled) return;
        usePlayerStore
          .getState()
          .setError(err instanceof Error ? err.message : "音源解析失败，请切换音源或重试");
        usePlayerStore.getState().setPlaying(false);
      } finally {
        if (!cancelled) usePlayerStore.getState().setResolving(false);
      }
    };

    void loadAndMaybePlay();
    return () => {
      cancelled = true;
    };
  }, [isSyncMode, localTrack, quality]);

  // Standalone play/pause sync with HTMLAudioElement
  useEffect(() => {
    if (isSyncMode) return;
    const audio = audioRef.current;
    if (!audio || !localTrack || loadedTrackIdRef.current !== localTrack.id) return;
    if (localIsPlaying && audio.paused) {
      audio.play().catch(() => {});
    } else if (!localIsPlaying && !audio.paused) {
      audio.pause();
    }
  }, [isSyncMode, localIsPlaying, localTrack]);

  // Fetch lyrics automatically whenever active track changes
  useEffect(() => {
    if (!activeTrack) {
      usePlayerStore.getState().setLyrics(null, null);
      return;
    }
    if (lyricsTrackId === activeTrack.id) return;

    let cancelled = false;
    const lanUrl = !isTauriRuntime() || (isSyncMode && !sync.isHosting) ? lanOriginRef.current : null;

    playerBridge
      .getLyrics(activeTrack.sourceType, activeTrack.providerTrackId, {
        title: activeTrack.title,
        artist: activeTrack.artist,
        lanBaseUrl: lanUrl
      })
      .then((res) => {
        if (!cancelled) {
          usePlayerStore.getState().setLyrics(activeTrack.id, res);
        }
      })
      .catch(() => {
        if (!cancelled) {
          usePlayerStore.getState().setLyrics(activeTrack.id, null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeTrack, isSyncMode, lyricsTrackId, sync.isHosting]);

  // System Media Transport Controls (Windows SMTC)
  useEffect(() => {
    if (!activeTrack) {
      void playerBridge.clearSystemMedia();
      return;
    }
    void playerBridge.updateSystemMediaMeta({
      title: activeTrack.title,
      artist: activeTrack.artist,
      album: activeTrack.album,
      artworkUrl: activeTrack.artworkUrl,
      durationSecs: activeTrack.durationMs > 0 ? activeTrack.durationMs / 1000 : null
    });
  }, [activeTrack]);

  useEffect(() => {
    if (!activeTrack) return;
    void playerBridge.updateSystemMediaPlayback(activeIsPlaying, localPositionMs);
  }, [activeIsPlaying, activeTrack, Math.floor(localPositionMs / 1000)]);

  // Broadcast live state to Desktop Lyrics window (throttled ~120ms)
  const lastPostRef = useRef(0);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(DESKTOP_LYRICS_CHANNEL);
    const now = performance.now();
    if (now - lastPostRef.current >= 100 || !activeIsPlaying) {
      lastPostRef.current = now;
      const payload: DesktopLyricsPayload = {
        type: "state",
        trackTitle: activeTrack?.title ?? "",
        trackArtist: activeTrack?.artist ?? "",
        artworkUrl: activeTrack?.artworkUrl ?? null,
        durationMs: localDurationMs || activeTrack?.durationMs || 0,
        isPlaying: activeIsPlaying,
        positionMs: localPositionMs,
        anchorAt: Date.now(),
        wordSyncedLyric: lyrics?.wordSyncedLyric ?? null,
        plainLyric: lyrics?.plainLyric ?? null,
        translatedLyric: lyrics?.translatedLyric ?? null,
        romanizedLyric: lyrics?.romanizedLyric ?? null,
        showTranslation,
        showRomanized
      };
      channel.postMessage(payload);
    }
    return () => channel.close();
  }, [activeTrack, activeIsPlaying, localDurationMs, localPositionMs, lyrics, showRomanized, showTranslation]);

  const seekTo = (positionMs: number) => {
    const clamped = Math.max(0, Math.round(positionMs));
    if (isSyncMode) {
      sync.sendPlaybackCommand({ action: "seek", positionMs: clamped });
      return;
    }
    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = clamped / 1000;
    }
    usePlayerStore.getState().setPositionMs(clamped);
  };

  const togglePlayPause = () => {
    if (isSyncMode) {
      const playing = sync.state.snapshot?.playback.status === "playing";
      sync.sendPlaybackCommand({
        action: playing ? "pause" : "play",
        trackId: sync.state.snapshot?.playback.trackId ?? undefined
      });
      return;
    }
    const store = usePlayerStore.getState();
    if (!getCurrentTrack(store)) return;
    store.setPlaying(!store.isPlaying);
  };

  const playNext = () => {
    if (isSyncMode) {
      sync.sendPlaybackCommand({ action: "next" });
      return;
    }
    usePlayerStore.getState().nextTrack();
  };

  const playPrev = () => {
    if (isSyncMode) {
      sync.sendPlaybackCommand({ action: "prev" });
      return;
    }
    usePlayerStore.getState().prevTrack();
  };

  const cycleMode = () => {
    if (isSyncMode) {
      const cur = sync.state.snapshot?.playback.mode ?? "sequence";
      const next = cur === "sequence" ? "shuffle" : cur === "shuffle" ? "single" : "sequence";
      sync.sendPlaybackCommand({ action: "set-mode", mode: next });
      return;
    }
    usePlayerStore.getState().cyclePlayMode();
  };

  // Subscribe to global media keys + Desktop Lyrics commands
  useEffect(() => {
    let unsubDesktop: (() => void) | undefined;
    void playerBridge
      .subscribeDesktopMediaEvents((key) => {
        if (key === "play-pause") togglePlayPause();
        else if (key === "next-track") playNext();
        else if (key === "previous-track") playPrev();
        else if (key === "stop") {
          if (syncModeRef.current) sync.sendPlaybackCommand({ action: "pause" });
          else usePlayerStore.getState().setPlaying(false);
        }
      })
      .then((fn) => {
        unsubDesktop = fn;
      });

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(DESKTOP_LYRICS_CHANNEL);
      channel.onmessage = (event) => {
        const msg = event.data as DesktopLyricsCommand;
        if (msg?.type !== "command") return;
        if (msg.action === "toggle-play") togglePlayPause();
        else if (msg.action === "next") playNext();
        else if (msg.action === "prev") playPrev();
        else if (msg.action === "close") {
          void playerBridge.hideDesktopLyrics();
          usePlayerStore.getState().setDesktopLyricsOpen(false);
        }
      };
    }

    return () => {
      unsubDesktop?.();
      channel?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSyncMode, sync]);

  return {
    sync,
    isSyncMode,
    activeTrack,
    activeIsPlaying,
    activePositionMs: localPositionMs,
    activeDurationMs: localDurationMs || activeTrack?.durationMs || 0,
    seekTo,
    togglePlayPause,
    playNext,
    playPrev,
    cycleMode
  };
}
