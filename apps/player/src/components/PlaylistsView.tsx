import { useState, type FormEvent } from "react";
import { Clock, Heart, ListMusic, ListPlus, Play, Plus, Search, X } from "lucide-react";
import { trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { LocalPlaylist, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { PlaylistDetailPanel, SquarePlaylistCard } from "./library/PlaylistComponents";
import { TrackTable, type TrackTableRow } from "./library/TrackTable";

type LibraryTab = "playlists" | "favorites" | "history";

export function PlaylistsView({
  controller,
  onQuickSearch
}: {
  controller: UnifiedAudioController;
  onQuickSearch?: (keyword: string) => void;
}) {
  const [tab, setTab] = useState<LibraryTab>("playlists");
  const [quickQuery, setQuickQuery] = useState("");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const history = useLibraryStore((s) => s.history);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const enqueueTrack = usePlayerStore((s) => s.enqueueTrack);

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

  const enqueueItems = (tracks: TrackItem[]) => {
    if (tracks.length === 0) return;
    if (controller.isSyncMode) {
      const syncTracks = tracks.map(trackToSyncTrack);
      controller.sync.upsertTracks(syncTracks);
      controller.sync.addToQueue(syncTracks.map((t) => t.id));
      return;
    }
    for (const t of tracks) enqueueTrack(t);
  };

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    const title = newPlaylistTitle.trim();
    if (!title) return;
    setCreating(true);
    try {
      const created = await createPlaylist(title);
      setNewPlaylistTitle("");
      setCreateDialogOpen(false);
      setSelectedPlaylistId(created.id);
    } finally {
      setCreating(false);
    }
  };

  const tabs: ReadonlyArray<{ id: LibraryTab; label: string; icon: typeof ListMusic }> = [
    { id: "playlists", label: "我的歌单", icon: ListMusic },
    { id: "favorites", label: "我的收藏", icon: Heart },
    { id: "history", label: "最近播放", icon: Clock }
  ];

  const toRows = (tracks: TrackItem[]): TrackTableRow[] =>
    tracks.map((t) => ({
      id: t.id,
      provider: t.sourceType,
      providerTrackId: t.providerTrackId,
      title: t.title,
      artist: t.artist,
      album: t.album,
      durationMs: t.durationMs,
      artworkUrl: t.artworkUrl
    }));

  return (
    <div className="flex h-full flex-col gap-4">
      {onQuickSearch ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (quickQuery.trim()) {
              onQuickSearch(quickQuery.trim());
              setQuickQuery("");
            }
          }}
          className="flex w-full items-center gap-2"
        >
          <div className="flex h-10 flex-1 items-center gap-2.5 rounded-xl border border-surface-border bg-background-secondary px-3.5 transition-colors focus-within:border-accent">
            <Search size={16} className="shrink-0 text-foreground-muted" />
            <input
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="搜索全网歌曲、歌手或 B 站 BV 号"
              className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-foreground-muted"
            />
          </div>
        </form>
      ) : null}

      <header className="flex flex-wrap items-center justify-between gap-2">
        <div
          aria-label="歌单分类"
          className="hide-scrollbar flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-surface-border bg-background-secondary p-0.5"
          role="tablist"
        >
          {tabs.map(({ id, label, icon: IconComp }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setTab(id);
                  setSelectedPlaylistId(null);
                }}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                  active
                    ? "border border-surface-border bg-surface-active text-foreground"
                    : "border border-transparent text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                <IconComp
                  size={14}
                  className={active ? "text-accent" : "text-foreground-muted"}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {tab === "playlists" && !selectedLocal ? (
          <button
            type="button"
            onClick={() => setCreateDialogOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-white cursor-pointer"
            style={{ backgroundColor: "var(--accent)" }}
          >
            <Plus size={14} />
            <span>新建歌单</span>
          </button>
        ) : null}
      </header>

      <div className="app-scroll flex-1 overflow-y-auto pb-4">
        {tab === "playlists" ? (
          selectedLocal ? (
            <PlaylistDetailPanel
              title={selectedLocal.title}
              subtitle={`本地歌单 / ${selectedLocal.tracks.length} 首歌曲`}
              artworkUrls={selectedLocal.tracks.map((t) => t.artworkUrl)}
              tracks={selectedLocal.tracks}
              activeTrackId={controller.activeTrack?.id}
              isSyncMode={controller.isSyncMode}
              isFavorite={(id) => favorites.some((f) => f.id === id)}
              onBack={() => setSelectedPlaylistId(null)}
              onPlayAll={() => playItems(selectedLocal.tracks)}
              onEnqueueAll={() => enqueueItems(selectedLocal.tracks)}
              onDelete={async () => {
                await deletePlaylist(selectedLocal.id);
                setSelectedPlaylistId(null);
              }}
              onPlayRow={(row) => {
                const found = selectedLocal.tracks.find((t) => t.id === row.id);
                if (found) playItems(selectedLocal.tracks, found);
              }}
              onEnqueueRow={(row) => {
                const found = selectedLocal.tracks.find((t) => t.id === row.id);
                if (found) enqueueItems([found]);
              }}
              onToggleFavorite={(row) => {
                const found = selectedLocal.tracks.find((t) => t.id === row.id);
                if (found) void toggleFavorite(found);
              }}
              onRemoveRow={(row) => void removeTrackFromPlaylist(selectedLocal.id, row.id)}
            />
          ) : playlists.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-surface-border bg-surface/30 py-16 text-center">
              <ListMusic size={28} className="mb-3 text-foreground-muted/50" />
              <p className="text-sm font-medium text-foreground">暂无本地歌单</p>
              <button
                type="button"
                onClick={() => setCreateDialogOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                style={{ backgroundColor: "var(--accent)" }}
              >
                <Plus size={14} />
                <span>新建歌单</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {playlists.map((pl) => (
                <SquarePlaylistCard
                  key={pl.id}
                  title={pl.title}
                  subtitle={`我的歌单 / ${pl.tracks.length} 首歌曲`}
                  artworkUrls={pl.tracks.map((t) => t.artworkUrl)}
                  onOpen={() => setSelectedPlaylistId(pl.id)}
                  onDelete={() => void deletePlaylist(pl.id)}
                />
              ))}
            </div>
          )
        ) : null}

        {tab === "favorites" ? (
          <div className="flex flex-col gap-3">
            {favorites.length > 0 ? (
              <div className="flex items-center justify-between">
                <span className="text-xs text-foreground-muted">共 {favorites.length} 首收藏</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playItems(favorites)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                    style={{ backgroundColor: "var(--accent)" }}
                  >
                    <Play size={13} fill="currentColor" />
                    <span>播放全部</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => enqueueItems(favorites)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-surface-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
                  >
                    <ListPlus size={13} />
                    <span>加入队列</span>
                  </button>
                </div>
              </div>
            ) : null}
            <TrackTable
              rows={toRows(favorites)}
              activeTrackId={controller.activeTrack?.id}
              emptyText="暂无喜欢的曲目"
              isSyncMode={controller.isSyncMode}
              isFavorite={() => true}
              onPlay={(row) => {
                const found = favorites.find((t) => t.id === row.id);
                if (found) playItems(favorites, found);
              }}
              onEnqueue={(row) => {
                const found = favorites.find((t) => t.id === row.id);
                if (found) enqueueItems([found]);
              }}
              onToggleFavorite={(row) => {
                const found = favorites.find((t) => t.id === row.id);
                if (found) void toggleFavorite(found);
              }}
            />
          </div>
        ) : null}

        {tab === "history" ? (
          <div className="flex flex-col gap-3">
            {history.length > 0 ? (
              <div className="flex items-center justify-between">
                <span className="text-xs text-foreground-muted">最近播放 {history.length} 首</span>
                <button
                  type="button"
                  onClick={() => playItems(history)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Play size={13} fill="currentColor" />
                  <span>播放全部</span>
                </button>
              </div>
            ) : null}
            <TrackTable
              rows={toRows(history)}
              activeTrackId={controller.activeTrack?.id}
              emptyText="暂无播放记录"
              isSyncMode={controller.isSyncMode}
              isFavorite={(id) => favorites.some((f) => f.id === id)}
              onPlay={(row) => {
                const found = history.find((t) => t.id === row.id);
                if (found) playItems(history, found);
              }}
              onEnqueue={(row) => {
                const found = history.find((t) => t.id === row.id);
                if (found) enqueueItems([found]);
              }}
              onToggleFavorite={(row) => {
                const found = history.find((t) => t.id === row.id);
                if (found) void toggleFavorite(found);
              }}
            />
          </div>
        ) : null}
      </div>

      {createDialogOpen ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setCreateDialogOpen(false)}
        >
          <form
            onSubmit={handleCreatePlaylist}
            className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-surface-border bg-background-secondary p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">新建本地歌单</span>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setCreateDialogOpen(false)}
                className="text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <input
              autoFocus
              value={newPlaylistTitle}
              onChange={(e) => setNewPlaylistTitle(e.target.value)}
              maxLength={48}
              placeholder="输入歌单名称"
              className="h-9 rounded-lg border border-surface-border bg-background px-3 text-sm outline-none focus:border-accent"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateDialogOpen(false)}
                className="h-8 rounded-lg border border-surface-border px-3 text-xs text-foreground-muted hover:text-foreground cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={creating || !newPlaylistTitle.trim()}
                className="h-8 rounded-lg px-4 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
                style={{ backgroundColor: "var(--accent)" }}
              >
                {creating ? "创建中…" : "创建"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
