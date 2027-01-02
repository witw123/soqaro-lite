import { create } from "zustand";
import { playerBridge } from "@/lib/bridge";
import type {
  LocalPlaylist,
  MusicProvider,
  ProviderAccountStatus,
  ProviderPlaylistSummary,
  TrackItem
} from "@/lib/types";

interface LibraryState {
  playlists: LocalPlaylist[];
  favorites: TrackItem[];
  history: TrackItem[];
  accounts: Record<"netease" | "qqmusic", ProviderAccountStatus>;
  providerPlaylists: Record<"netease" | "qqmusic", ProviderPlaylistSummary[]>;
  loading: boolean;
  refreshAll: () => Promise<void>;
  refreshAccounts: () => Promise<void>;
  refreshProviderPlaylists: (
    provider: "netease" | "qqmusic",
    options?: { throwOnError?: boolean }
  ) => Promise<ProviderPlaylistSummary[]>;
  createPlaylist: (title: string, description?: string) => Promise<LocalPlaylist>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addTracksToPlaylist: (playlistId: string, tracks: TrackItem[]) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  toggleFavorite: (track: TrackItem) => Promise<boolean>;
  isFavorite: (trackId: string) => boolean;
  recordHistory: (track: TrackItem) => Promise<void>;
}

const emptyAccount = (provider: MusicProvider): ProviderAccountStatus => ({
  provider,
  connected: false,
  userId: null,
  nickname: null,
  avatarUrl: null
});

export const useLibraryStore = create<LibraryState>((set, get) => ({
  playlists: [],
  favorites: [],
  history: [],
  accounts: {
    netease: emptyAccount("netease"),
    qqmusic: emptyAccount("qqmusic")
  },
  providerPlaylists: {
    netease: [],
    qqmusic: []
  },
  loading: false,

  async refreshAll() {
    if (!playerBridge.isDesktop()) return;
    set({ loading: true });
    try {
      const [playlists, favorites, history, neteaseAcc, qqAcc] = await Promise.all([
        playerBridge.listPlaylists(),
        playerBridge.listFavorites(),
        playerBridge.listHistory(60),
        playerBridge.getProviderAccountStatus("netease"),
        playerBridge.getProviderAccountStatus("qqmusic")
      ]);
      set({
        playlists,
        favorites,
        history,
        accounts: { netease: neteaseAcc, qqmusic: qqAcc }
      });
      if (neteaseAcc.connected) void get().refreshProviderPlaylists("netease");
      if (qqAcc.connected) void get().refreshProviderPlaylists("qqmusic");
    } finally {
      set({ loading: false });
    }
  },

  async refreshAccounts() {
    if (!playerBridge.isDesktop()) return;
    const [netease, qqmusic] = await Promise.all([
      playerBridge.getProviderAccountStatus("netease"),
      playerBridge.getProviderAccountStatus("qqmusic")
    ]);
    set({ accounts: { netease, qqmusic } });
    if (netease.connected) void get().refreshProviderPlaylists("netease");
    else set((s) => ({ providerPlaylists: { ...s.providerPlaylists, netease: [] } }));
    if (qqmusic.connected) void get().refreshProviderPlaylists("qqmusic");
    else set((s) => ({ providerPlaylists: { ...s.providerPlaylists, qqmusic: [] } }));
  },

  async refreshProviderPlaylists(provider, options) {
    if (!playerBridge.isDesktop()) return [];
    try {
      const list = await playerBridge.listProviderPlaylists(provider);
      set((s) => ({
        providerPlaylists: { ...s.providerPlaylists, [provider]: list }
      }));
      return list;
    } catch (err) {
      if (options?.throwOnError) throw err;
      return get().providerPlaylists[provider];
    }
  },

  async createPlaylist(title, description) {
    const created = await playerBridge.createPlaylist(title, description);
    set((s) => ({ playlists: [created, ...s.playlists] }));
    return created;
  },

  async deletePlaylist(playlistId) {
    await playerBridge.deletePlaylist(playlistId);
    set((s) => ({ playlists: s.playlists.filter((p) => p.id !== playlistId) }));
  },

  async addTracksToPlaylist(playlistId, tracks) {
    const updated = await playerBridge.addTracksToPlaylist(playlistId, tracks);
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p))
    }));
  },

  async removeTrackFromPlaylist(playlistId, trackId) {
    await playerBridge.removeTrackFromPlaylist(playlistId, trackId);
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === playlistId
          ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) }
          : p
      )
    }));
  },

  async toggleFavorite(track) {
    const liked = await playerBridge.toggleFavorite(track);
    set((s) => ({
      favorites: liked
        ? [track, ...s.favorites.filter((t) => t.id !== track.id)]
        : s.favorites.filter((t) => t.id !== track.id)
    }));
    return liked;
  },

  isFavorite(trackId) {
    return get().favorites.some((t) => t.id === trackId);
  },

  async recordHistory(track) {
    if (!playerBridge.isDesktop()) return;
    await playerBridge.recordHistory(track);
    set((s) => ({
      history: [track, ...s.history.filter((t) => t.id !== track.id)].slice(0, 60)
    }));
  }
}));
