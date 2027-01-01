import { useMemo, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Clock,
  FolderPlus,
  Heart,
  ListMusic,
  ListPlus,
  Play,
  Plus,
  Search,
  Trash2,
  X
} from "lucide-react";
import { playerBridge } from "@/lib/bridge";
import { candidateToTrackItem, formatDurationMs, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { LocalPlaylist, ProviderPlaylistDetail, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { TrackTable, type TrackTableRow } from "./library/TrackTable";
import { getArtworkSourceUrl } from "./player/artwork-colors";

type LibraryTab = "playlists" | "favorites" | "history" | "netease" | "qqmusic";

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
  const [providerDetail, setProviderDetail] = useState<ProviderPlaylistDetail | null>(null);
  const [loadingProviderDetail, setLoadingProviderDetail] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [savingToLocal, setSavingToLocal] = useState(false);

  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const history = useLibraryStore((s) => s.history);
  const accounts = useLibraryStore((s) => s.accounts);
  const providerPlaylists = useLibraryStore((s) => s.providerPlaylists);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);
  const addTracksToPlaylist = useLibraryStore((s) => s.addTracksToPlaylist);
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

  const openProviderPlaylist = async (provider: "netease" | "qqmusic", id: string) => {
    setLoadingProviderDetail(true);
    try {
      const detail = await playerBridge.getProviderPlaylistDetail(provider, id);
      setProviderDetail(detail);
    } finally {
      setLoadingProviderDetail(false);
    }
  };

  const saveProviderPlaylistLocally = async (detail: ProviderPlaylistDetail) => {
    setSavingToLocal(true);
    try {
      const created = await createPlaylist(detail.title);
      const items = detail.tracks.map(candidateToTrackItem);
      if (items.length > 0) {
        await addTracksToPlaylist(created.id, items);
      }
      setProviderDetail(null);
      setTab("playlists");
      setSelectedPlaylistId(created.id);
    } finally {
      setSavingToLocal(false);
    }
  };

  const tabs: Array<{ id: LibraryTab; label: string; icon: typeof ListMusic }> = [
    { id: "playlists", label: "我的歌单", icon: ListMusic },
    { id: "favorites", label: "我的收藏", icon: Heart },
    { id: "history", label: "最近播放", icon: Clock }
  ];
  if (accounts.netease.connected) {
    tabs.push({ id: "netease", label: "网易云歌单", icon: ListMusic });
  }
  if (accounts.qqmusic.connected) {
    tabs.push({ id: "qqmusic", label: "QQ 音乐歌单", icon: ListMusic });
  }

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

  const providerDetailTracks = useMemo(
    () => (providerDetail ? providerDetail.tracks.map(candidateToTrackItem) : []),
    [providerDetail]
  );

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Embedded Quick Search Bar (matching original PlaylistsLibraryPage) */}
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
          <div className="flex flex-1 items-center gap-2.5 rounded-xl border border-surface-border bg-background-secondary px-3.5 h-10 focus-within:border-accent transition-colors">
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

      {/* Pill Tab Header (1:1 with original PlaylistsLibraryPage) */}
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div
          aria-label="歌单分类"
          className="flex items-center gap-0.5 rounded-lg border-[0.5px] border-surface-border bg-background-secondary p-0.5 max-w-full overflow-x-auto hide-scrollbar"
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
                  setProviderDetail(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-250 ease-out cursor-pointer ${
                  active
                    ? "bg-surface-active text-foreground font-semibold border-[0.5px] border-surface-border"
                    : "border-[0.5px] border-transparent text-foreground-muted hover:text-foreground hover:bg-surface-hover"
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
        {/* Local Playlists */}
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
            <div className="flex flex-col items-center justify-center rounded-2xl border border-surface-border bg-surface/30 py-16 text-center">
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

        {/* Favorites */}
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

        {/* History */}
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

        {/* Linked NetEase / QQ Music Playlists */}
        {tab === "netease" || tab === "qqmusic" ? (
          loadingProviderDetail ? (
            <div className="py-16 text-center text-xs text-foreground-muted">正在加载歌单…</div>
          ) : providerDetail ? (
            <PlaylistDetailPanel
              title={providerDetail.title}
              subtitle={`${tab === "netease" ? "网易云音乐" : "QQ 音乐"} / ${providerDetailTracks.length} 首歌曲`}
              artworkUrls={[providerDetail.coverUrl, ...providerDetailTracks.map((t) => t.artworkUrl)]}
              tracks={providerDetailTracks}
              activeTrackId={controller.activeTrack?.id}
              isSyncMode={controller.isSyncMode}
              isFavorite={(id) => favorites.some((f) => f.id === id)}
              onBack={() => setProviderDetail(null)}
              onPlayAll={() => playItems(providerDetailTracks)}
              onEnqueueAll={() => enqueueItems(providerDetailTracks)}
              onSaveLocal={() => void saveProviderPlaylistLocally(providerDetail)}
              savingLocal={savingToLocal}
              onPlayRow={(row) => {
                const found = providerDetailTracks.find((t) => t.id === row.id);
                if (found) playItems(providerDetailTracks, found);
              }}
              onEnqueueRow={(row) => {
                const found = providerDetailTracks.find((t) => t.id === row.id);
                if (found) enqueueItems([found]);
              }}
              onToggleFavorite={(row) => {
                const found = providerDetailTracks.find((t) => t.id === row.id);
                if (found) void toggleFavorite(found);
              }}
            />
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {providerPlaylists[tab].map((pl) => (
                <SquarePlaylistCard
                  key={pl.providerPlaylistId}
                  title={pl.title}
                  subtitle={`${tab === "netease" ? "网易云音乐" : "QQ 音乐"} / ${pl.trackCount} 首歌曲`}
                  artworkUrls={[pl.coverUrl]}
                  onOpen={() => void openProviderPlaylist(tab, pl.providerPlaylistId)}
                />
              ))}
            </div>
          )
        ) : null}
      </div>

      {/* Create Local Playlist Modal */}
      {createDialogOpen ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setCreateDialogOpen(false)}
        >
          <form
            onSubmit={handleCreatePlaylist}
            className="w-full max-w-sm rounded-xl border border-surface-border bg-background-secondary p-4 flex flex-col gap-3 shadow-2xl"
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

function PlaylistCollageArtwork({
  artworkUrls,
  title
}: {
  artworkUrls: ReadonlyArray<string | null | undefined>;
  title: string;
}) {
  const uniqueUrls = useMemo(() => {
    const out: string[] = [];
    for (const raw of artworkUrls) {
      if (!raw) continue;
      const safe = getArtworkSourceUrl(raw);
      if (safe && !out.includes(safe)) out.push(safe);
      if (out.length >= 4) break;
    }
    return out;
  }, [artworkUrls]);

  if (uniqueUrls.length >= 4) {
    return (
      <div className="grid h-full w-full grid-cols-2 grid-rows-2">
        {uniqueUrls.slice(0, 4).map((url, idx) => (
          <img
            key={`${url}-${idx}`}
            src={url}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        ))}
      </div>
    );
  }

  if (uniqueUrls.length > 0) {
    return (
      <img
        src={uniqueUrls[0]}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-surface text-2xl font-bold text-foreground-muted">
      {title.slice(0, 1).toUpperCase()}
    </div>
  );
}

function SquarePlaylistCard({
  title,
  subtitle,
  artworkUrls,
  onOpen,
  onDelete
}: {
  title: string;
  subtitle: string;
  artworkUrls: ReadonlyArray<string | null | undefined>;
  onOpen: () => void;
  onDelete?: () => void;
}) {
  return (
    <article className="group relative min-w-0">
      <button
        type="button"
        aria-label={`打开歌单 ${title}`}
        onClick={onOpen}
        className="block w-full min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl"
      >
        <div className="relative aspect-square overflow-hidden rounded-xl border-[0.5px] border-surface-border bg-surface transition-transform duration-200 group-hover:-translate-y-0.5">
          <PlaylistCollageArtwork artworkUrls={artworkUrls} title={title} />
        </div>
        <div className="min-w-0 px-0.5 pt-2">
          <strong className="block truncate text-xs sm:text-sm font-medium text-foreground">
            {title}
          </strong>
          <p className="mt-0.5 truncate text-xs text-foreground-muted">{subtitle}</p>
        </div>
      </button>
      {onDelete ? (
        <button
          type="button"
          aria-label={`删除歌单 ${title}`}
          title="删除歌单"
          onClick={onDelete}
          className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md border-[0.5px] border-surface-border bg-background/80 text-foreground-muted opacity-100 backdrop-blur-md transition-opacity sm:opacity-0 sm:group-hover:opacity-100 hover:text-red-400 cursor-pointer"
        >
          <Trash2 size={13} />
        </button>
      ) : null}
    </article>
  );
}

function PlaylistDetailPanel({
  title,
  subtitle,
  artworkUrls,
  tracks,
  activeTrackId,
  isSyncMode,
  isFavorite,
  onBack,
  onPlayAll,
  onEnqueueAll,
  onDelete,
  onSaveLocal,
  savingLocal = false,
  onPlayRow,
  onEnqueueRow,
  onToggleFavorite,
  onRemoveRow
}: {
  title: string;
  subtitle: string;
  artworkUrls: ReadonlyArray<string | null | undefined>;
  tracks: TrackItem[];
  activeTrackId?: string | null;
  isSyncMode: boolean;
  isFavorite: (id: string) => boolean;
  onBack: () => void;
  onPlayAll: () => void;
  onEnqueueAll: () => void;
  onDelete?: () => void;
  onSaveLocal?: () => void;
  savingLocal?: boolean;
  onPlayRow: (row: TrackTableRow) => void;
  onEnqueueRow: (row: TrackTableRow) => void;
  onToggleFavorite: (row: TrackTableRow) => void;
  onRemoveRow?: (row: TrackTableRow) => void;
}) {
  const totalMs = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.durationMs || 0), 0),
    [tracks]
  );

  const rows = useMemo<TrackTableRow[]>(
    () =>
      tracks.map((t) => ({
        id: t.id,
        provider: t.sourceType,
        providerTrackId: t.providerTrackId,
        title: t.title,
        artist: t.artist,
        album: t.album,
        durationMs: t.durationMs,
        artworkUrl: t.artworkUrl
      })),
    [tracks]
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-surface-border bg-surface/40 p-4 sm:flex-row sm:items-end">
        <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl border-[0.5px] border-surface-border bg-surface sm:h-36 sm:w-36">
          <PlaylistCollageArtwork artworkUrls={artworkUrls} title={title} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex w-fit items-center gap-1 rounded-md border border-surface-border px-2 py-1 text-xs text-foreground-muted hover:bg-surface-hover hover:text-foreground cursor-pointer"
          >
            <ArrowLeft size={13} />
            <span>返回全部歌单</span>
          </button>

          <h2 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
          <p className="text-xs text-foreground-muted">
            {subtitle}
            {totalMs > 0 ? ` / 总时长 ${formatDurationMs(totalMs)}` : ""}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            {tracks.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={onPlayAll}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: "var(--accent)" }}
                >
                  <Play size={13} fill="currentColor" />
                  <span>播放全部</span>
                </button>
                <button
                  type="button"
                  onClick={onEnqueueAll}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-surface-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-hover cursor-pointer"
                >
                  <ListPlus size={13} />
                  <span>全部加入队列</span>
                </button>
              </>
            ) : null}
            {onSaveLocal ? (
              <button
                type="button"
                disabled={savingLocal}
                onClick={onSaveLocal}
                className="inline-flex items-center gap-1.5 rounded-lg border border-surface-border px-3 py-1.5 text-xs text-foreground hover:bg-surface-hover disabled:opacity-50 cursor-pointer"
              >
                <FolderPlus size={13} />
                <span>{savingLocal ? "保存中…" : "存为本地歌单"}</span>
              </button>
            ) : null}
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-1 rounded-lg border border-surface-border px-3 py-1.5 text-xs cursor-pointer"
                style={{ color: "var(--red-11)" }}
              >
                <Trash2 size={13} />
                <span>删除歌单</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <TrackTable
        rows={rows}
        activeTrackId={activeTrackId}
        emptyText="歌单暂无曲目，可在搜索页添加"
        isSyncMode={isSyncMode}
        isFavorite={isFavorite}
        onPlay={onPlayRow}
        onEnqueue={onEnqueueRow}
        onToggleFavorite={onToggleFavorite}
        onRemove={onRemoveRow}
      />
    </div>
  );
}
