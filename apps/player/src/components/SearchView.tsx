import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { playerBridge, isTauriRuntime } from "@/lib/bridge";
import { candidateToTrackItem, trackToSyncTrack } from "@/lib/format";
import { useLibraryStore } from "@/stores/library-store";
import { usePlayerStore } from "@/stores/player-store";
import type { BilibiliVideoParts, MusicProvider, TrackCandidate, TrackItem } from "@/lib/types";
import type { UnifiedAudioController } from "@/hooks/useAudioEngine";
import { PlaylistDetailPanel } from "./library/PlaylistComponents";
import { TrackTable, type TrackTableRow } from "./library/TrackTable";

const PROVIDERS: ReadonlyArray<{ id: MusicProvider; label: string; dotColor: string }> = [
  { id: "netease", label: "网易云音乐", dotColor: "var(--red-9)" },
  { id: "qqmusic", label: "QQ 音乐", dotColor: "var(--green-9)" },
  { id: "bilibili", label: "哔哩哔哩", dotColor: "var(--accent)" }
];

export function SearchView({
  controller,
  initialQuery = "",
  onConsumedInitialQuery
}: {
  controller: UnifiedAudioController;
  initialQuery?: string;
  onConsumedInitialQuery?: () => void;
}) {
  const [provider, setProvider] = useState<MusicProvider>("bilibili");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<TrackCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partsView, setPartsView] = useState<BilibiliVideoParts | null>(null);
  const [loadingParts, setLoadingParts] = useState(false);
  const [savingCollection, setSavingCollection] = useState(false);
  const [savedCollection, setSavedCollection] = useState(false);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<TrackItem | null>(null);

  const playlists = useLibraryStore((s) => s.playlists);
  const favorites = useLibraryStore((s) => s.favorites);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const addTracksToPlaylist = useLibraryStore((s) => s.addTracksToPlaylist);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const enqueueTrack = usePlayerStore((s) => s.enqueueTrack);

  const isDesktop = isTauriRuntime();
  const lanBaseUrl =
    !isDesktop || (controller.isSyncMode && !controller.sync.isHosting)
      ? controller.sync.state.serverHttpUrl
      : null;

  const runSearch = useCallback(
    async (targetProvider: MusicProvider, queryText: string, targetPage = 1) => {
      const trimmed = queryText.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      setPartsView(null);
      setSavedCollection(false);
      setPage(targetPage);
      try {
        const items = await playerBridge.searchTracks(targetProvider, trimmed, {
          page: targetPage,
          pageSize: 25,
          lanBaseUrl
        });
        setResults(items);
      } catch (err) {
        setError(err instanceof Error ? err.message : "搜索失败");
      } finally {
        setLoading(false);
      }
    },
    [lanBaseUrl]
  );

  useEffect(() => {
    const trimmed = initialQuery.trim();
    if (!trimmed) return;
    setKeyword(trimmed);
    void runSearch(provider, trimmed, 1);
    onConsumedInitialQuery?.();
  }, [initialQuery, onConsumedInitialQuery, provider, runSearch]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(provider, keyword, 1);
  };

  const openBilibiliParts = useCallback(
    async (bvid: string) => {
      setLoadingParts(true);
      setError(null);
      setSavedCollection(false);
      try {
        const detail = await playerBridge.getBilibiliParts(bvid, lanBaseUrl);
        setPartsView(detail);
      } catch (err) {
        setError(err instanceof Error ? err.message : "读取合集曲目失败");
      } finally {
        setLoadingParts(false);
      }
    },
    [lanBaseUrl]
  );

  const resultById = useMemo(() => {
    const map = new Map<string, TrackCandidate>();
    for (const c of results) map.set(c.id, c);
    return map;
  }, [results]);

  const resultRows = useMemo<TrackTableRow[]>(
    () =>
      results.map((c) => ({
        id: c.id,
        provider: c.provider,
        providerTrackId: c.providerTrackId,
        title: c.title,
        artist: c.artist,
        album: c.album,
        durationMs: c.durationMs,
        artworkUrl: c.artworkUrl,
        bvid: c.bvid,
        pageCount: c.pageCount
      })),
    [results]
  );

  const collectionTracks = useMemo<TrackItem[]>(
    () => (partsView ? partsView.parts.map(candidateToTrackItem) : []),
    [partsView]
  );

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

  const handlePlaySearchRow = (row: TrackTableRow) => {
    if (row.provider === "bilibili" && row.bvid && (row.pageCount ?? 1) > 1) {
      void openBilibiliParts(row.bvid);
      return;
    }
    const cand = resultById.get(row.id);
    if (!cand) return;
    const item = candidateToTrackItem(cand);
    if (controller.isSyncMode) {
      const syncTrack = trackToSyncTrack(item);
      controller.sync.upsertTracks([syncTrack]);
      controller.sync.sendPlaybackCommand({ action: "play", trackId: syncTrack.id });
      return;
    }
    playTrack(item);
  };

  const handleEnqueueSearchRow = (row: TrackTableRow) => {
    const cand = resultById.get(row.id);
    if (!cand) return;
    enqueueItems([candidateToTrackItem(cand)]);
  };

  const handleSaveCollectionLocally = async () => {
    if (!partsView || collectionTracks.length === 0) return;
    setSavingCollection(true);
    setError(null);
    try {
      const existing = playlists.find((p) => p.title === partsView.title);
      if (existing) {
        const existingIds = new Set(existing.tracks.map((t) => t.id));
        const delta = collectionTracks.filter((t) => !existingIds.has(t.id));
        if (delta.length > 0) {
          await addTracksToPlaylist(existing.id, delta);
        }
      } else {
        const created = await createPlaylist(partsView.title);
        await addTracksToPlaylist(created.id, collectionTracks);
      }
      setSavedCollection(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存到本地歌单失败");
    } finally {
      setSavingCollection(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {/* Secondary View: Bilibili Collection / Multi-P Detail */}
      {loadingParts || partsView ? (
        <div className="app-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-4">
          {loadingParts ? (
            <div className="flex flex-col gap-4">
              <button
                type="button"
                onClick={() => {
                  setLoadingParts(false);
                  setPartsView(null);
                }}
                className="inline-flex w-fit items-center gap-1 rounded-md border border-surface-border px-2.5 py-1 text-xs text-foreground-muted transition-colors duration-250 ease-out hover:bg-surface-hover hover:text-foreground cursor-pointer"
              >
                <ArrowLeft size={13} aria-hidden="true" />
                <span>返回搜索结果</span>
              </button>
              <div className="rounded-xl border border-surface-border bg-background-secondary/40 py-20 text-center text-xs text-foreground-muted">
                正在解析 B 站合集曲目…
              </div>
            </div>
          ) : partsView ? (
            <>
              {error ? (
                <div
                  role="alert"
                  className="rounded-lg px-3.5 py-2 text-xs"
                  style={{
                    border: "0.5px solid var(--red-6)",
                    backgroundColor: "var(--red-3)",
                    color: "var(--red-11)"
                  }}
                >
                  {error}
                </div>
              ) : null}

              <PlaylistDetailPanel
                title={partsView.title}
                subtitle={`哔哩哔哩合集 / ${partsView.artist} / ${collectionTracks.length} 首曲目`}
                backLabel="返回搜索结果"
                artworkUrls={[partsView.artworkUrl, ...collectionTracks.map((t) => t.artworkUrl)]}
                tracks={collectionTracks}
                activeTrackId={controller.activeTrack?.id}
                isSyncMode={controller.isSyncMode}
                isFavorite={(id) => favorites.some((f) => f.id === id)}
                onBack={() => {
                  setPartsView(null);
                  setSavedCollection(false);
                }}
                onPlayAll={() => playItems(collectionTracks)}
                onEnqueueAll={() => enqueueItems(collectionTracks)}
                onSaveLocal={isDesktop ? () => void handleSaveCollectionLocally() : undefined}
                savingLocal={savingCollection}
                savedLocal={savedCollection}
                onRefreshTracks={() => void openBilibiliParts(partsView.bvid)}
                refreshingTracks={loadingParts}
                onPlayRow={(row) => {
                  const found = collectionTracks.find((t) => t.id === row.id);
                  if (found) playItems(collectionTracks, found);
                }}
                onEnqueueRow={(row) => {
                  const found = collectionTracks.find((t) => t.id === row.id);
                  if (found) enqueueItems([found]);
                }}
                onToggleFavorite={(row) => {
                  const found = collectionTracks.find((t) => t.id === row.id);
                  if (found) void toggleFavorite(found);
                }}
                onAddToPlaylist={
                  isDesktop && playlists.length > 0
                    ? (row) => {
                        const found = collectionTracks.find((t) => t.id === row.id);
                        if (found) setPlaylistPickerTrack(found);
                      }
                    : undefined
                }
              />
            </>
          ) : null}
        </div>
      ) : (
        <>
          {/* Primary Search View */}
          <div className="flex flex-col gap-3">
            <form onSubmit={handleSubmit} className="flex w-full items-center gap-2">
              <div className="flex h-10 flex-1 items-center gap-2.5 rounded-xl border border-surface-border bg-background-secondary px-3.5 transition-colors focus-within:border-accent">
                <Search size={16} className="shrink-0 text-foreground-muted" />
                <input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={
                    provider === "bilibili"
                      ? "搜索歌曲、歌手或粘贴 BV 号"
                      : "搜索歌曲、歌手或专辑"
                  }
                  className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-foreground-muted"
                />
                {keyword ? (
                  <button
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      setKeyword("");
                      setResults([]);
                      setPartsView(null);
                      setPage(1);
                    }}
                    className="text-foreground-muted hover:text-foreground cursor-pointer"
                  >
                    <X size={15} />
                  </button>
                ) : null}
              </div>
              <button
                type="submit"
                disabled={loading || !keyword.trim()}
                className="h-10 rounded-xl px-5 text-xs font-medium text-white transition-colors duration-250 ease-out cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)" }}
              >
                {loading ? "搜索中…" : "搜索"}
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex items-center gap-0.5 rounded-lg border border-surface-border bg-background-secondary p-0.5"
                role="tablist"
                aria-label="音乐平台"
              >
                {PROVIDERS.map((p) => {
                  const active = provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setProvider(p.id);
                        setPartsView(null);
                        setPage(1);
                        if (keyword.trim()) void runSearch(p.id, keyword, 1);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-250 ease-out cursor-pointer ${
                        active
                          ? "bg-surface-active text-foreground"
                          : "text-foreground-muted hover:bg-surface-hover hover:text-foreground"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: p.dotColor }}
                      />
                      <span>{p.label}</span>
                    </button>
                  );
                })}
              </div>

              {results.length > 0 ? (
                <div className="flex items-center gap-1.5 text-xs text-foreground-muted">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => void runSearch(provider, keyword, page - 1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-surface-border hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
                    aria-label="上一页"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span className="px-1.5 tabular-nums">第 {page} 页</span>
                  <button
                    type="button"
                    disabled={results.length < 20 || loading}
                    onClick={() => void runSearch(provider, keyword, page + 1)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-surface-border hover:bg-surface-hover disabled:opacity-35 cursor-pointer"
                    aria-label="下一页"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-lg px-3.5 py-2 text-xs"
              style={{
                border: "0.5px solid var(--red-6)",
                backgroundColor: "var(--red-3)",
                color: "var(--red-11)"
              }}
            >
              {error}
            </div>
          ) : null}

          <div className="app-scroll flex-1 overflow-y-auto pb-4">
            {loading ? (
              <div className="py-16 text-center text-xs text-foreground-muted">正在加载…</div>
            ) : (
              <TrackTable
                rows={resultRows}
                activeTrackId={controller.activeTrack?.id}
                emptyText={keyword.trim() ? "未找到相关曲目" : "输入关键词开始搜索"}
                showDesktopActions={isDesktop}
                isSyncMode={controller.isSyncMode}
                isFavorite={(id) => favorites.some((f) => f.id === id)}
                onPlay={handlePlaySearchRow}
                onEnqueue={handleEnqueueSearchRow}
                onToggleFavorite={(row) => {
                  const cand = resultById.get(row.id);
                  if (cand) void toggleFavorite(candidateToTrackItem(cand));
                }}
                onAddToPlaylist={
                  playlists.length > 0
                    ? (row) => {
                        const cand = resultById.get(row.id);
                        if (cand) setPlaylistPickerTrack(candidateToTrackItem(cand));
                      }
                    : undefined
                }
                onOpenBilibiliParts={(row) => {
                  if (row.bvid) void openBilibiliParts(row.bvid);
                }}
              />
            )}
          </div>
        </>
      )}

      {/* Add to Local Playlist Dialog */}
      {playlistPickerTrack ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPlaylistPickerTrack(null)}
        >
          <div
            className="flex w-full max-w-xs flex-col gap-3 rounded-xl border border-surface-border bg-background-secondary p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">添加到本地歌单</span>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setPlaylistPickerTrack(null)}
                className="text-foreground-muted hover:text-foreground cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="app-scroll flex max-h-60 flex-col gap-1 overflow-y-auto">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={async () => {
                    await addTracksToPlaylist(pl.id, [playlistPickerTrack]);
                    setPlaylistPickerTrack(null);
                  }}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-xs hover:bg-surface-hover cursor-pointer"
                >
                  <span className="truncate font-medium">{pl.title}</span>
                  <span className="text-foreground-muted">{pl.tracks.length} 首</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
