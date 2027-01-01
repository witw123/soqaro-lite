export type MusicProvider = "bilibili" | "netease" | "qqmusic";

export type PlayMode = "sequence" | "shuffle" | "single";

export type AudioQuality = "standard" | "high" | "exhigh" | "lossless" | "hires";

export type ThemePreference =
  | "system"
  | "dark"
  | "light"
  | "sage-dark"
  | "sage-light"
  | "obsidian"
  | "midnight-dark"
  | "midnight-light"
  | "paper";

export type ResolvedTheme = Exclude<ThemePreference, "system">;

export type UiTheme = "default" | "soft-glass";

export type PlayerStyle = "square-cover" | "vinyl";

/** Matches Rust `StoredTrack` in `storage.rs` */
export interface TrackItem {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  artworkUrl: string | null;
  sourceType: MusicProvider;
  providerTrackId: string;
  quality?: string | null;
  lyrics?: string | null;
  translatedLyrics?: string | null;
  romanizedLyrics?: string | null;
}

/** Matches Rust `TrackCandidate` in `providers/mod.rs` */
export interface TrackCandidate {
  id: string;
  provider: MusicProvider;
  providerTrackId: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  artworkUrl: string | null;
  quality: string | null;
  bvid: string | null;
  cid: number | null;
  pageCount: number | null;
}

/** Matches Rust `BilibiliVideoParts` in `providers/mod.rs` */
export interface BilibiliVideoParts {
  bvid: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  pageCount: number;
  parts: TrackCandidate[];
}

export interface ResolvedAudio {
  url: string;
  mimeType: string;
  quality: string;
  requiresReferer?: boolean;
}

export interface ProviderLyrics {
  plainLyric: string | null;
  wordSyncedLyric: string | null;
  translatedLyric: string | null;
  romanizedLyric: string | null;
}

export interface ProviderAccountStatus {
  provider: MusicProvider;
  connected: boolean;
  userId: string | null;
  nickname: string | null;
  avatarUrl: string | null;
}

export interface QrStartResult {
  provider: MusicProvider;
  attemptId: string;
  qrUrl: string | null;
  qrImageDataUrl: string | null;
}

export interface QrPollResult {
  status: "pending" | "scanned" | "connected" | "expired" | "failed";
  message: string | null;
  account: ProviderAccountStatus | null;
}

export interface ProviderPlaylistSummary {
  provider: MusicProvider;
  providerPlaylistId: string;
  title: string;
  coverUrl: string | null;
  trackCount: number;
  creator: string | null;
}

export interface ProviderPlaylistDetail {
  provider: MusicProvider;
  providerPlaylistId: string;
  title: string;
  coverUrl: string | null;
  tracks: TrackCandidate[];
}

export interface LocalPlaylist {
  id: string;
  title: string;
  description: string | null;
  coverUrl: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  tracks: TrackItem[];
}

export interface CachedAudioEntry {
  fileName: string;
  sizeBytes: number;
  modifiedMs: number;
}

export interface StorageBreakdown {
  dataDir: string;
  dbBytes: number;
  audioCacheBytes: number;
  audioCacheCount: number;
  totalBytes: number;
  audioFiles: CachedAudioEntry[];
}
