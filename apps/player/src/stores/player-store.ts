import { create } from "zustand";
import type { PlayMode, ProviderLyrics, TrackItem } from "@/lib/types";

interface PlayerState {
  queue: TrackItem[];
  currentIndex: number;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  playMode: PlayMode;
  resolving: boolean;
  errorMessage: string | null;
  lyrics: ProviderLyrics | null;
  lyricsTrackId: string | null;
  lyricsOpen: boolean;
  queueOpen: boolean;
  desktopLyricsOpen: boolean;

  playTrack: (track: TrackItem, replaceQueue?: TrackItem[]) => void;
  enqueueTrack: (track: TrackItem) => void;
  removeFromQueue: (trackId: string) => void;
  clearQueue: () => void;
  setCurrentIndex: (index: number, autoPlay?: boolean) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  setPlaying: (playing: boolean) => void;
  setPositionMs: (ms: number) => void;
  setDurationMs: (ms: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  cyclePlayMode: () => void;
  setResolving: (resolving: boolean) => void;
  setError: (error: string | null) => void;
  setLyrics: (trackId: string | null, lyrics: ProviderLyrics | null) => void;
  setLyricsOpen: (open: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  setDesktopLyricsOpen: (open: boolean) => void;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  positionMs: 0,
  durationMs: 0,
  volume: 0.85,
  muted: false,
  playMode: "sequence",
  resolving: false,
  errorMessage: null,
  lyrics: null,
  lyricsTrackId: null,
  lyricsOpen: false,
  queueOpen: false,
  desktopLyricsOpen: false,

  playTrack(track, replaceQueue) {
    if (replaceQueue && replaceQueue.length > 0) {
      const idx = replaceQueue.findIndex((t) => t.id === track.id);
      set({
        queue: replaceQueue,
        currentIndex: idx >= 0 ? idx : 0,
        isPlaying: true,
        positionMs: 0,
        durationMs: track.durationMs,
        errorMessage: null
      });
      return;
    }

    const existing = get().queue;
    const foundIdx = existing.findIndex((t) => t.id === track.id);
    if (foundIdx >= 0) {
      set({
        currentIndex: foundIdx,
        isPlaying: true,
        positionMs: 0,
        durationMs: track.durationMs,
        errorMessage: null
      });
      return;
    }

    const nextQueue = [...existing, track];
    set({
      queue: nextQueue,
      currentIndex: nextQueue.length - 1,
      isPlaying: true,
      positionMs: 0,
      durationMs: track.durationMs,
      errorMessage: null
    });
  },

  enqueueTrack(track) {
    const existing = get().queue;
    if (existing.some((t) => t.id === track.id)) return;
    const nextQueue = [...existing, track];
    if (get().currentIndex < 0) {
      set({
        queue: nextQueue,
        currentIndex: 0,
        durationMs: track.durationMs
      });
    } else {
      set({ queue: nextQueue });
    }
  },

  removeFromQueue(trackId) {
    const { queue, currentIndex } = get();
    const removeIdx = queue.findIndex((t) => t.id === trackId);
    if (removeIdx < 0) return;
    const nextQueue = queue.filter((t) => t.id !== trackId);
    let nextIndex = currentIndex;
    if (nextQueue.length === 0) {
      nextIndex = -1;
    } else if (removeIdx < currentIndex) {
      nextIndex = currentIndex - 1;
    } else if (removeIdx === currentIndex) {
      nextIndex = Math.min(currentIndex, nextQueue.length - 1);
    }
    set({
      queue: nextQueue,
      currentIndex: nextIndex,
      isPlaying: nextIndex >= 0 ? get().isPlaying : false
    });
  },

  clearQueue() {
    set({
      queue: [],
      currentIndex: -1,
      isPlaying: false,
      positionMs: 0,
      durationMs: 0,
      errorMessage: null
    });
  },

  setCurrentIndex(index, autoPlay = true) {
    const queue = get().queue;
    if (index < 0 || index >= queue.length) return;
    const track = queue[index];
    set({
      currentIndex: index,
      isPlaying: autoPlay,
      positionMs: 0,
      durationMs: track?.durationMs ?? 0,
      errorMessage: null
    });
  },

  nextTrack() {
    const { queue, currentIndex, playMode } = get();
    if (queue.length === 0) return;
    if (playMode === "single" && currentIndex >= 0) {
      set({ positionMs: 0, isPlaying: true });
      return;
    }
    if (playMode === "shuffle" && queue.length > 1) {
      let next = Math.floor(Math.random() * queue.length);
      if (next === currentIndex) next = (currentIndex + 1) % queue.length;
      set({
        currentIndex: next,
        positionMs: 0,
        durationMs: queue[next]?.durationMs ?? 0,
        isPlaying: true,
        errorMessage: null
      });
      return;
    }
    const next = currentIndex >= 0 ? (currentIndex + 1) % queue.length : 0;
    set({
      currentIndex: next,
      positionMs: 0,
      durationMs: queue[next]?.durationMs ?? 0,
      isPlaying: true,
      errorMessage: null
    });
  },

  prevTrack() {
    const { queue, currentIndex } = get();
    if (queue.length === 0) return;
    const prev = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    set({
      currentIndex: prev,
      positionMs: 0,
      durationMs: queue[prev]?.durationMs ?? 0,
      isPlaying: true,
      errorMessage: null
    });
  },

  setPlaying: (isPlaying) => set({ isPlaying }),
  setPositionMs: (positionMs) => set({ positionMs }),
  setDurationMs: (durationMs) => set({ durationMs }),
  setVolume: (volume) => set({ volume: Math.max(0, Math.min(1, volume)), muted: false }),
  toggleMute: () => set((s) => ({ muted: !s.muted })),
  cyclePlayMode: () =>
    set((s) => ({
      playMode:
        s.playMode === "sequence"
          ? "shuffle"
          : s.playMode === "shuffle"
            ? "single"
            : "sequence"
    })),
  setResolving: (resolving) => set({ resolving }),
  setError: (errorMessage) => set({ errorMessage }),
  setLyrics: (lyricsTrackId, lyrics) => set({ lyricsTrackId, lyrics }),
  setLyricsOpen: (lyricsOpen) => set({ lyricsOpen }),
  setQueueOpen: (queueOpen) => set({ queueOpen }),
  setDesktopLyricsOpen: (desktopLyricsOpen) => set({ desktopLyricsOpen })
}));

export function getCurrentTrack(state: PlayerState): TrackItem | null {
  if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return null;
  return state.queue[state.currentIndex] ?? null;
}
