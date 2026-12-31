import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { DiscoveredSyncHost, SyncHostInfo, SyncTrack } from "@soqaro/sync-room";
import type {
  AudioQuality,
  BilibiliVideoParts,
  LocalPlaylist,
  MusicProvider,
  ProviderAccountStatus,
  ProviderLyrics,
  ProviderPlaylistDetail,
  ProviderPlaylistSummary,
  QrPollResult,
  QrStartResult,
  ResolvedAudio,
  StorageBreakdown,
  TrackCandidate,
  TrackItem
} from "./types";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

export function isNativeAndroidBilibiliDirectRuntime(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("SoqaroLiteNative/");
}

function resolveLanOrigin(baseUrl?: string | null): string {
  if (baseUrl?.trim()) {
    return baseUrl.trim().replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "";
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const text = await res.text();
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) message = parsed.error;
    } catch {
      if (text.trim()) message = text.trim();
    }
    throw new Error(message);
  }
  return JSON.parse(text) as T;
}

export const playerBridge = {
  isDesktop(): boolean {
    return isTauriRuntime();
  },

  async getAppVersion(): Promise<string> {
    if (!isTauriRuntime()) return "3.0.0";
    return invoke<string>("get_app_version");
  },

  async openExternalUrl(url: string): Promise<void> {
    if (isTauriRuntime()) {
      await invoke("open_external_url", { url });
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  },

  // ---------- Desktop Lyrics & System Media ----------
  async toggleDesktopLyrics(): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("toggle_desktop_lyrics");
  },

  async hideDesktopLyrics(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("hide_desktop_lyrics_window");
  },

  async dragDesktopLyrics(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("drag_desktop_lyrics_window");
  },

  async updateSystemMediaMeta(input: {
    title: string;
    artist?: string | null;
    album?: string | null;
    artworkUrl?: string | null;
    durationSecs?: number | null;
  }): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("system_media_update_meta", {
      title: input.title,
      artist: input.artist ?? null,
      album: input.album ?? null,
      artworkUrl: input.artworkUrl ?? null,
      durationSecs: input.durationSecs ?? null
    }).catch(() => {});
  },

  async updateSystemMediaPlayback(isPlaying: boolean, positionMs: number): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("system_media_update_playback", { isPlaying, positionMs }).catch(() => {});
  },

  async clearSystemMedia(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("system_media_clear").catch(() => {});
  },

  async subscribeDesktopMediaEvents(
    onMediaKey: (key: string) => void
  ): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const unlistenKey = await listen<string>("media-key", (event) => {
      if (typeof event.payload === "string") onMediaKey(event.payload);
    });
    const unlistenAction = await listen<string>("system-media-action", (event) => {
      if (typeof event.payload === "string") onMediaKey(event.payload);
    });
    return () => {
      unlistenKey();
      unlistenAction();
    };
  },

  // ---------- Local SQLite Library (Desktop Only) ----------
  async listPlaylists(): Promise<LocalPlaylist[]> {
    if (!isTauriRuntime()) return [];
    return invoke<LocalPlaylist[]>("db_list_playlists");
  },

  async createPlaylist(title: string, description?: string | null): Promise<LocalPlaylist> {
    return invoke<LocalPlaylist>("db_create_playlist", {
      title,
      description: description ?? null
    });
  },

  async renamePlaylist(playlistId: string, title: string, description?: string | null): Promise<void> {
    await invoke("db_rename_playlist", {
      playlistId,
      title,
      description: description ?? null
    });
  },

  async deletePlaylist(playlistId: string): Promise<void> {
    await invoke("db_delete_playlist", { playlistId });
  },

  async addTracksToPlaylist(playlistId: string, tracks: TrackItem[]): Promise<LocalPlaylist> {
    return invoke<LocalPlaylist>("db_add_tracks_to_playlist", {
      playlistId,
      tracks
    });
  },

  async removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<void> {
    await invoke("db_remove_track_from_playlist", { playlistId, trackId });
  },

  async listFavorites(): Promise<TrackItem[]> {
    if (!isTauriRuntime()) return [];
    return invoke<TrackItem[]>("db_list_favorites");
  },

  async toggleFavorite(track: TrackItem): Promise<boolean> {
    if (!isTauriRuntime()) return false;
    return invoke<boolean>("db_toggle_favorite", { track });
  },

  async listHistory(limit = 50): Promise<TrackItem[]> {
    if (!isTauriRuntime()) return [];
    return invoke<TrackItem[]>("db_list_history", { limit });
  },

  async recordHistory(track: TrackItem): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("db_record_history", { track }).catch(() => {});
  },

  async getSetting<T>(key: string): Promise<T | null> {
    if (!isTauriRuntime()) {
      try {
        const raw = localStorage.getItem(`soqaro:${key}`);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch {
        return null;
      }
    }
    return invoke<T | null>("db_get_setting", { key });
  },

  async setSetting(key: string, value: unknown): Promise<void> {
    if (!isTauriRuntime()) {
      try {
        localStorage.setItem(`soqaro:${key}`, JSON.stringify(value));
      } catch {
        // ignore
      }
      return;
    }
    await invoke("db_set_setting", { key, value });
  },

  // ---------- Storage Breakdown ----------
  async getStorageBreakdown(): Promise<StorageBreakdown | null> {
    if (!isTauriRuntime()) return null;
    return invoke<StorageBreakdown>("storage_get_breakdown");
  },

  async clearAudioCache(): Promise<number> {
    if (!isTauriRuntime()) return 0;
    return invoke<number>("storage_clear_audio_cache");
  },

  async removeCachedFile(fileName: string): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("storage_remove_cached_file", { fileName });
  },

  // ---------- Music Providers (Desktop Native OR LAN Host Relay) ----------
  async searchTracks(
    provider: MusicProvider,
    keyword: string,
    options?: { page?: number; pageSize?: number; lanBaseUrl?: string | null }
  ): Promise<TrackCandidate[]> {
    if (isTauriRuntime() && !options?.lanBaseUrl) {
      return invoke<TrackCandidate[]>("provider_search", {
        provider,
        keyword,
        page: options?.page ?? 1,
        pageSize: options?.pageSize ?? 20
      });
    }
    const origin = resolveLanOrigin(options?.lanBaseUrl);
    const params = new URLSearchParams({
      q: keyword,
      page: String(options?.page ?? 1),
      limit: String(options?.pageSize ?? 20)
    });
    const res = await fetchJson<{ items: TrackCandidate[] }>(
      `${origin}/api/lan/search/${provider}?${params.toString()}`
    );
    return Array.isArray(res.items) ? res.items : [];
  },

  async getBilibiliParts(bvid: string, lanBaseUrl?: string | null): Promise<BilibiliVideoParts> {
    if (isTauriRuntime() && !lanBaseUrl) {
      return invoke<BilibiliVideoParts>("provider_bilibili_parts", { bvid });
    }
    const origin = resolveLanOrigin(lanBaseUrl);
    return fetchJson<BilibiliVideoParts>(
      `${origin}/api/lan/bilibili/parts/${encodeURIComponent(bvid)}`
    );
  },

  async resolveAudio(
    provider: MusicProvider,
    providerTrackId: string,
    options?: { quality?: AudioQuality; lanBaseUrl?: string | null }
  ): Promise<ResolvedAudio> {
    if (isTauriRuntime() && !options?.lanBaseUrl) {
      return invoke<ResolvedAudio>("provider_resolve_audio", {
        provider,
        providerTrackId,
        quality: options?.quality ?? "exhigh"
      });
    }
    const origin = resolveLanOrigin(options?.lanBaseUrl);
    const params = new URLSearchParams();
    if (options?.quality) params.set("quality", options.quality);
    const resolved = await fetchJson<{
      provider: string;
      url: string;
      proxyPath?: string | null;
      mimeType: string;
      requiresReferer?: boolean;
    }>(
      `${origin}/api/lan/resolve/${provider}/${encodeURIComponent(providerTrackId)}?${params.toString()}`
    );
    // On Android APK WebView with native Referer injection, prefer direct CDN URL for Bilibili;
    // on standard web browsers, route through host's `/bilibili/stream/{token}` proxy.
    let finalUrl = resolved.url;
    if (provider === "bilibili" && resolved.proxyPath && !isNativeAndroidBilibiliDirectRuntime()) {
      finalUrl = resolved.proxyPath.startsWith("/")
        ? `${origin}${resolved.proxyPath}`
        : resolved.proxyPath;
    } else if (finalUrl.startsWith("/")) {
      finalUrl = `${origin}${finalUrl}`;
    }
    return {
      url: finalUrl,
      mimeType: resolved.mimeType || "audio/mp4",
      quality: options?.quality ?? "exhigh",
      requiresReferer: resolved.requiresReferer
    };
  },

  async getLyrics(
    provider: MusicProvider,
    providerTrackId: string,
    options?: { title?: string; artist?: string; lanBaseUrl?: string | null }
  ): Promise<ProviderLyrics> {
    if (isTauriRuntime() && !options?.lanBaseUrl) {
      return invoke<ProviderLyrics>("provider_get_lyrics", {
        provider,
        providerTrackId,
        title: options?.title ?? null,
        artist: options?.artist ?? null
      });
    }
    const origin = resolveLanOrigin(options?.lanBaseUrl);
    const params = new URLSearchParams();
    if (options?.title) params.set("title", options.title);
    if (options?.artist) params.set("artist", options.artist);
    return fetchJson<ProviderLyrics>(
      `${origin}/api/lan/lyrics/${provider}/${encodeURIComponent(providerTrackId)}?${params.toString()}`
    );
  },

  // ---------- Third-Party Provider Accounts (Desktop Only) ----------
  async getProviderAccountStatus(provider: MusicProvider): Promise<ProviderAccountStatus> {
    if (!isTauriRuntime()) {
      return { provider, connected: false, userId: null, nickname: null, avatarUrl: null };
    }
    return invoke<ProviderAccountStatus>("provider_account_status", { provider });
  },

  async startProviderQr(provider: MusicProvider): Promise<QrStartResult> {
    return invoke<QrStartResult>("provider_qr_start", { provider });
  },

  async pollProviderQr(provider: MusicProvider, attemptId: string): Promise<QrPollResult> {
    return invoke<QrPollResult>("provider_qr_poll", { provider, attemptId });
  },

  async logoutProvider(provider: MusicProvider): Promise<void> {
    await invoke("provider_logout", { provider });
  },

  async listProviderPlaylists(provider: MusicProvider): Promise<ProviderPlaylistSummary[]> {
    if (!isTauriRuntime()) return [];
    return invoke<ProviderPlaylistSummary[]>("provider_list_playlists", { provider });
  },

  async getProviderPlaylistDetail(
    provider: MusicProvider,
    playlistId: string
  ): Promise<ProviderPlaylistDetail> {
    return invoke<ProviderPlaylistDetail>("provider_playlist_detail", { provider, playlistId });
  },

  // ---------- Sync Room Host & mDNS LAN Discovery ----------
  async startSyncHost(options: {
    roomName: string;
    port?: number;
    initialTracks?: SyncTrack[];
  }): Promise<SyncHostInfo & { hostSecret: string }> {
    return invoke<SyncHostInfo & { hostSecret: string }>("sync_start_host", {
      roomName: options.roomName,
      port: options.port ?? null,
      initialTracks: options.initialTracks ?? []
    });
  },

  async stopSyncHost(): Promise<void> {
    if (!isTauriRuntime()) return;
    await invoke("sync_stop_host");
  },

  async getSyncHostInfo(): Promise<SyncHostInfo | null> {
    if (!isTauriRuntime()) return null;
    return invoke<SyncHostInfo | null>("sync_get_host_info");
  },

  async discoverLanHosts(timeoutMs = 1800): Promise<DiscoveredSyncHost[]> {
    if (!isTauriRuntime()) return [];
    return invoke<DiscoveredSyncHost[]>("sync_discover_lan_hosts", { timeoutMs });
  }
};
