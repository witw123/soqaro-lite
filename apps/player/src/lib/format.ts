import type { MusicProvider, TrackCandidate, TrackItem } from "./types";
import type { SyncTrack } from "@soqaro/sync-room";

export function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 || idx === 0 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

export function getProviderLabel(provider: MusicProvider): string {
  if (provider === "bilibili") return "哔哩哔哩";
  if (provider === "netease") return "网易云音乐";
  return "QQ 音乐";
}

export function candidateToTrackItem(candidate: TrackCandidate): TrackItem {
  return {
    id: candidate.id || `${candidate.provider}:${candidate.providerTrackId}`,
    title: candidate.title,
    artist: candidate.artist,
    album: candidate.album,
    durationMs: candidate.durationMs,
    artworkUrl: candidate.artworkUrl,
    sourceType: candidate.provider,
    providerTrackId: candidate.providerTrackId,
    quality: candidate.quality
  };
}

export function trackToSyncTrack(track: TrackItem): SyncTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    artworkUrl: track.artworkUrl,
    sourceType: track.sourceType,
    sourceRef: {
      provider: track.sourceType,
      trackId: track.providerTrackId
    }
  };
}

export function syncTrackToTrackItem(track: SyncTrack): TrackItem {
  const providerCandidate = track.sourceRef?.provider ?? track.sourceType;
  const sourceType: MusicProvider =
    providerCandidate === "netease" || providerCandidate === "qqmusic"
      ? providerCandidate
      : "bilibili";
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album ?? null,
    durationMs: track.durationMs,
    artworkUrl: track.artworkUrl ?? null,
    sourceType,
    providerTrackId: track.sourceRef?.trackId ?? track.id,
    lyrics: track.lyrics ?? null,
    translatedLyrics: track.translatedLyrics ?? null,
    romanizedLyrics: track.romanizedLyrics ?? null
  };
}
