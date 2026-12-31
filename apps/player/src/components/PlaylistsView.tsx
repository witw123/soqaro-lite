import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Clock,
  Heart,
  ListMusic,
  Play,
  Plus,
  Trash2
} from "lucide-react";
import { playerBridge } from "@/lib/bridge";
import { candidateToTrackItem, formatDurationMs, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { LocalPlaylist, ProviderPlaylistDetail, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";

type LibraryTab = "playlists" | "favorites" | "history" | "netease" | "qqmusic";

export function PlaylistsView({ controller }: { controller: UnifiedAudioController }) {
  const [tab, setTab] = useState<LibraryTab>("playlists");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [providerDetail, setProviderDetail] = useState<ProviderPlaylistDetail | null>(null);
  const [loadingProviderDetail, setLoadingProviderDetail] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const history = useLibraryStore((s) => s.history);
  const accounts = useLibraryStore((s) => s.accounts);
  const providerPlaylists = useLibraryStore((s) => s.providerPlaylists);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const playTrack = usePlayerStore((s) => s.playTrack);

  const selectedLocal: LocalPlaylist | null =
    playlists.find((p) => p.id === selectedPlaylistId) ?? null;

  const playItems = (tracks: TrackItem[], startTrack?: TrackItem) => {
    if (tracks.length === 0) return;
    const target = startTrack ?? tracks[0];
    if (controller.isSyncMode) {
      const syncTracks = tracks.map(trackToSyncTrack);
      controller.sync.upsertTracks(syncTracks);
      controller.sync.sendPlaybackCommand({ action: "play", trackId: target.id });
      return;
    }
    playTrack(target, tracks);
  };

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    const title = newPlaylistTitle.trim();
    if (!title) return;
    setCreating(true);
    try {
      const created = await createPlaylist(title);
      setNewPlaylistTitle("");
      setSelectedPlaylistId(created.id);
    } finally {
      setCreating(false);
    }
  };

  const openProviderPlaylist = async (provider: "netease" | "qqmusic", id: string) => {
    setLoadingProviderDetail(true);
    try {
      const detail = await playerBridge.getProviderPlaylistDetail(provider, id);
      setProviderDetail(detail);
    } finally {
      setLoadingProviderDetail(false);
    }
  };

  const tabs: Array<{ id: LibraryTab; label: string }> = [
    { id: "playlists", label: "本地歌单" },
    { id: "favorites", label: "我喜欢的" },
    { id: "history", label: "最近播放" }
  ];
  if (accounts.netease.connected) tabs.push({ id: "netease", label: "网易云歌单" });
  if (accounts.qqmusic.connected) tabs.push({ id: "qqmusic", label: "QQ 音乐歌单" });

  return (
    <div className="flex h-full flex-col gap-4">
      <div
        className="inline-flex self-start rounded-lg p-0.5"
        style={{
          border: "0.5px solid var(--surface-border)",
          backgroundColor: "var(--background-secondary)"
        }}
        role="tablist"
      >
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setSelectedPlaylistId(null);
                setProviderDetail(null);
              }}
              className="rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors duration-[250ms] ease-out"
              style={{
                backgroundColor: active ? "var(--accent-subtle)" : "transparent",
                color: active ? "var(--accent-muted)" : "var(--foreground-muted)"
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="app-scroll flex-1 overflow-y-auto">
        {tab === "playlists" ? (
          selectedLocal ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedPlaylistId(null)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
                    style={{ border: "0.5px solid var(--surface-border)" }}
                  >
                    <ArrowLeft size={13} />
                    <span>全部歌单</span>
                  </button>
                  <h2 className="truncate text-base font-semibold">{selectedLocal.title}</h2>
                  <span className="text-xs text-foreground-muted">
                    {selectedLocal.tracks.length} 首
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {selectedLocal.tracks.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => playItems(selectedLocal.tracks)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                      style={{ backgroundColor: "var(--accent)" }}
                    >
                      <Play size={13} />
                      <span>播放全部</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={async () => {
                      await deletePlaylist(selectedLocal.id);
                      setSelectedPlaylistId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs cursor-pointer"
                    style={{
                      border: "0.5px solid var(--surface-border)",
                      color: "var(--red-11)"
                    }}
                  >
                    <Trash2 size={13} />
                    <span>删除</span>
                  </button>
                </div>
              </div>

              <TrackList
                tracks={selectedLocal.tracks}
                emptyText="歌单暂无曲目，可在搜歌页添加"
                onPlay={(track) => playItems(selectedLocal.tracks, track)}
                onRemove={(track) => void removeTrackFromPlaylist(selectedLocal.id, track.id)}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <form onSubmit={handleCreatePlaylist} className="flex max-w-md items-center gap-2">
                <input
                  value={newPlaylistTitle}
                  onChange={(e) => setNewPlaylistTitle(e.target.value)}
                  maxLength={48}
                  placeholder="新建本地歌单名称"
                  className="h-9 flex-1 rounded-lg px-3 text-xs outline-none"
                  style={{
                    border: "0.5px solid var(--surface-border)",
                    backgroundColor: "var(--background-secondary)"
                  }}
                />
                <button
                  type="submit"
                  disabled={creating || !newPlaylistTitle.trim()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Plus size={14} />
                  <span>新建</span>
                </button>
              </form>

              {playlists.length === 0 ? (
                <div className="py-12 text-center text-xs text-foreground-muted">
                  暂无本地歌单
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className="flex items-center gap-3 rounded-xl p-3 text-left hover:bg-surface-hover cursor-pointer transition-colors duration-[250ms] ease-out"
                      style={{
                        border: "0.5px solid var(--surface-border)",
                        backgroundColor: "var(--background-secondary)"
                      }}
                    >
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface text-foreground-muted">
                        <ListMusic size={18} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{pl.title}</div>
                        <div className="text-xs text-foreground-muted">
                          {pl.tracks.length} 首曲目
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        ) : null}

        {tab === "favorites" ? (
          <div className="flex flex-col gap-3">
            {favorites.length > 0 ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => playItems(favorites)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Heart size={13} />
                  <span>播放全部喜欢</span>
                </button>
              </div>
            ) : null}
            <TrackList
              tracks={favorites}
              emptyText="暂无喜欢的曲目"
              onPlay={(track) => playItems(favorites, track)}
              onRemove={(track) => void toggleFavorite(track)}
            />
          </div>
        ) : null}

        {tab === "history" ? (
          <div className="flex flex-col gap-3">
            {history.length > 0 ? (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => playItems(history)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
                  style={{
                    border: "0.5px solid var(--surface-border)",
                    backgroundColor: "var(--background-secondary)"
                  }}
                >
                  <Clock size={13} />
                  <span>播放全部</span>
                </button>
              </div>
            ) : null}
            <TrackList
              tracks={history}
              emptyText="暂无播放记录"
              onPlay={(track) => playItems(history, track)}
            />
          </div>
        ) : null}

        {tab === "netease" || tab === "qqmusic" ? (
          loadingProviderDetail ? (
            <div className="py-12 text-center text-xs text-foreground-muted">正在加载歌单…</div>
          ) : providerDetail ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setProviderDetail(null)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
                    style={{ border: "0.5px solid var(--surface-border)" }}
                  >
                    <ArrowLeft size={13} />
                    <span>返回</span>
                  </button>
                  <h2 className="truncate text-base font-semibold">{providerDetail.title}</h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    playItems(providerDetail.tracks.map(candidateToTrackItem))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Play size={13} />
                  <span>播放全部</span>
                </button>
              </div>
              <TrackList
                tracks={providerDetail.tracks.map(candidateToTrackItem)}
                emptyText="歌单暂无曲目"
                onPlay={(track) =>
                  playItems(providerDetail.tracks.map(candidateToTrackItem), track)
                }
              />
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {providerPlaylists[tab].map((pl) => (
                <button
                  key={pl.providerPlaylistId}
                  type="button"
                  onClick={() => void openProviderPlaylist(tab, pl.providerPlaylistId)}
                  className="flex items-center gap-3 rounded-xl p-3 text-left hover:bg-surface-hover cursor-pointer transition-colors duration-[250ms] ease-out"
                  style={{
                    border: "0.5px solid var(--surface-border)",
                    backgroundColor: "var(--background-secondary)"
                  }}
                >
                  {pl.coverUrl ? (
                    <img
                      src={pl.coverUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface text-foreground-muted">
                      <ListMusic size={18} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{pl.title}</div>
                    <div className="text-xs text-foreground-muted">{pl.trackCount} 首</div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

function TrackList({
  tracks,
  emptyText,
  onPlay,
  onRemove
}: {
  tracks: TrackItem[];
  emptyText: string;
  onPlay: (track: TrackItem) => void;
  onRemove?: (track: TrackItem) => void;
}) {
  if (tracks.length === 0) {
    return <div className="py-12 text-center text-xs text-foreground-muted">{emptyText}</div>;
  }
  return (
    <div
      className="divide-y rounded-xl overflow-hidden"
      style={{
        border: "0.5px solid var(--surface-border)",
        backgroundColor: "var(--background-secondary)"
      }}
    >
      {tracks.map((track) => (
        <div
          key={track.id}
          className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-surface-hover transition-colors duration-[250ms] ease-out"
        >
          <button
            type="button"
            onClick={() => onPlay(track)}
            className="flex flex-1 min-w-0 items-center gap-3 text-left cursor-pointer"
          >
            {track.artworkUrl ? (
              <img
                src={track.artworkUrl}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-9 w-9 shrink-0 rounded-md object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface text-xs text-foreground-muted">
                ♪
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{track.title}</div>
              <div className="truncate text-xs text-foreground-muted">{track.artist}</div>
            </div>
          </button>
          <div className="flex shrink-0 items-center gap-2">
            {track.durationMs > 0 ? (
              <span className="text-xs tabular-nums text-foreground-muted">
                {formatDurationMs(track.durationMs)}
              </span>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                aria-label="移除"
                onClick={() => onRemove(track)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <Trash2 size={13} />
              </button>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
